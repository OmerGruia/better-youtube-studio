"""Analytics computations: velocity curves, outlier scores, KPIs, and A/B tag comparisons."""

from __future__ import annotations

from bisect import bisect_left, bisect_right
import re
import statistics
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from typing import Any

from backend.database import Database
from backend.models import (
    CompilationCandidateOut,
    CompilationCandidatesResponse,
    ContentFilter,
    CrossPlatformClipOut,
    CrossPlatformEntryOut,
    CrossPlatformResponse,
    DailyTrendPoint,
    DateRangeFilter,
    ExperimentsResponse,
    ExperimentVariantOut,
    KpiSummary,
    MonetizationResponse,
    OverviewResponse,
    PlatformFilter,
    PlatformSummaryOut,
    PlatformType,
    ScoreboardStreakOut,
    SparklinePoint,
    VelocityCurvePoint,
    VelocityMilestones,
    VideoDetailOut,
    VideoPerformanceScoreOut,
    VideoRowOut,
    VideoScorePillarOut,
    Views24hBreakdownItem,
    YppChannelProgressOut,
)


def parse_iso_dt(value: str | None) -> datetime | None:
    if not value:
        return None
    raw = value.strip()
    if raw.endswith("Z"):
        raw = raw[:-1] + "+00:00"
    try:
        dt = datetime.fromisoformat(raw)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt.astimezone(timezone.utc)
    except ValueError:
        for fmt in ("%Y-%m-%d", "%b %d, %Y", "%Y/%m/%d"):
            try:
                return datetime.strptime(raw, fmt).replace(tzinfo=timezone.utc)
            except ValueError:
                continue
        return None


def date_range_cutoff(date_range: DateRangeFilter, now: datetime | None = None) -> datetime | None:
    ref = now or datetime.now(timezone.utc)
    if date_range == "7d":
        return ref - timedelta(days=7)
    if date_range == "28d":
        return ref - timedelta(days=28)
    if date_range == "90d":
        return ref - timedelta(days=90)
    return None


def _compute_channel_medians(
    all_videos: list[dict[str, Any]], now: datetime
) -> tuple[dict[tuple[str, str], float], dict[str, float]]:
    """Compute 30-day rolling medians per (channel_id, content_type) and per channel_id.

    Excludes immature videos (< 24h old) from the 30-day pool so freshly published uploads
    don't drag down the baseline; falls back to all videos with views > 0 if < 3 mature videos exist.
    """
    cutoff_30d = now - timedelta(days=30)
    mature_cutoff = now - timedelta(hours=24)

    by_ch_type_30d: dict[tuple[str, str], list[int]] = {}
    by_ch_30d: dict[str, list[int]] = {}
    by_ch_type_all: dict[tuple[str, str], list[int]] = {}
    by_ch_all: dict[str, list[int]] = {}

    for v in all_videos:
        views = int(v.get("views") or 0)
        if views <= 0:
            continue
        cid = v["channel_id"]
        ctype = v.get("content_type") or "long_form"
        by_ch_type_all.setdefault((cid, ctype), []).append(views)
        by_ch_all.setdefault(cid, []).append(views)

        pub = parse_iso_dt(v.get("published_at"))
        if pub is not None and cutoff_30d <= pub <= mature_cutoff:
            by_ch_type_30d.setdefault((cid, ctype), []).append(views)
            by_ch_30d.setdefault(cid, []).append(views)

    ch_type_medians: dict[tuple[str, str], float] = {}
    for key, all_vals in by_ch_type_all.items():
        recent = by_ch_type_30d.get(key, [])
        pool = recent if len(recent) >= 3 else all_vals
        if pool:
            ch_type_medians[key] = float(statistics.median(pool))

    ch_medians: dict[str, float] = {}
    for cid, all_vals in by_ch_all.items():
        recent = by_ch_30d.get(cid, [])
        pool = recent if len(recent) >= 3 else all_vals
        if pool:
            ch_medians[cid] = float(statistics.median(pool))

    return ch_type_medians, ch_medians


def _clean_snapshot_series(
    snapshots: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    """Eliminate sawtooth dips caused by interleaving lagging public view counts
    (studio_session / externalViewCount) with authoritative realtime Studio
    Analytics curves (studio_session_history)."""
    if len(snapshots) <= 1:
        return snapshots

    parsed_dts = [parse_iso_dt(s.get("captured_at")) for s in snapshots]
    history_dts = [
        dt
        for s, dt in zip(snapshots, parsed_dts)
        if dt is not None and s.get("source") == "studio_session_history"
    ]
    max_history_dt = max(history_dts) if history_dts else None

    cleaned: list[dict[str, Any]] = []
    running_max = -1

    for snap, dt in zip(snapshots, parsed_dts):
        source = snap.get("source") or ""
        views = int(snap.get("views") or 0)

        # Within the time range covered by Studio's authoritative realtime curve,
        # ignore interleaved non-history snapshots (which may come from lagging externalViewCount).
        if max_history_dt is not None and dt is not None and dt <= max_history_dt:
            if source != "studio_session_history":
                continue

        if views < running_max:
            continue

        running_max = views
        cleaned.append(snap)

    return cleaned


def _load_snapshots_for_videos(
    db: Database, video_ids: list[str], since_iso: str | None = None
) -> dict[str, list[dict[str, Any]]]:
    if not video_ids:
        return {}
    grouped: dict[str, list[dict[str, Any]]] = {}
    chunk_size = 500
    with db.connection() as conn:
        for start in range(0, len(video_ids), chunk_size):
            chunk = video_ids[start : start + chunk_size]
            placeholders = ",".join("?" for _ in chunk)
            params: list[Any] = list(chunk)
            where_clause = f"video_id IN ({placeholders})"
            if since_iso:
                where_clause += " AND captured_at >= ?"
                params.append(since_iso)
            rows = conn.execute(
                f"""
                SELECT video_id, captured_at, source, views
                FROM video_snapshots
                WHERE {where_clause}
                ORDER BY captured_at ASC, id ASC
                """,
                params,
            ).fetchall()
            for row in rows:
                grouped.setdefault(row[0], []).append(
                    {"captured_at": row[1], "source": row[2], "views": row[3]}
                )
    return {vid: _clean_snapshot_series(items) for vid, items in grouped.items()}


def _load_recent_snapshots_for_videos(
    db: Database, video_ids: list[str], per_video_limit: int = 48
) -> dict[str, list[dict[str, Any]]]:
    """Load only the most recent N snapshots per video using indexed per-video seeks."""
    if not video_ids:
        return {}
    grouped: dict[str, list[dict[str, Any]]] = {}
    with db.connection() as conn:
        for vid in video_ids:
            rows = conn.execute(
                """
                SELECT captured_at, source, views
                FROM video_snapshots
                WHERE video_id = ?
                ORDER BY captured_at DESC, id DESC
                LIMIT ?
                """,
                (vid, per_video_limit),
            ).fetchall()
            if rows:
                items = [
                    {"captured_at": row[0], "source": row[1], "views": row[2]}
                    for row in reversed(rows)
                ]
                grouped[vid] = _clean_snapshot_series(items)
    return grouped


def _downsample_sparkline(
    snapshots: list[dict[str, Any]], max_points: int = 24
) -> list[SparklinePoint]:
    if not snapshots:
        return []
    if len(snapshots) <= max_points:
        return [
            SparklinePoint(ts=s["captured_at"], views=int(s["views"] or 0))
            for s in snapshots
        ]
    step = (len(snapshots) - 1) / (max_points - 1)
    selected = [snapshots[round(i * step)] for i in range(max_points)]
    return [
        SparklinePoint(ts=s["captured_at"], views=int(s["views"] or 0))
        for s in selected
    ]


def _recent_views_per_hour(
    snapshots: list[dict[str, Any]],
    views: int,
    age_hours: float | None,
    realtime_60m: int | None,
) -> float | None:
    if realtime_60m is not None and realtime_60m >= 0:
        return round(float(realtime_60m), 1)
    if len(snapshots) >= 2:
        newest = snapshots[-1]
        newest_dt = parse_iso_dt(newest["captured_at"])
        # Look back ~1h..24h to compute stable rate
        if newest_dt is not None:
            for candidate in reversed(snapshots[:-1]):
                cand_dt = parse_iso_dt(candidate["captured_at"])
                if cand_dt is None:
                    continue
                hours = (newest_dt - cand_dt).total_seconds() / 3600.0
                if hours >= 0.25:
                    delta = max(0, int(newest["views"] or 0) - int(candidate["views"] or 0))
                    return round(delta / hours, 1)
    if age_hours is not None and 0.1 <= age_hours <= 72.0:
        return round(views / age_hours, 1)
    return None


def _downsample_velocity_points(
    points: list[VelocityCurvePoint], max_points: int = 180
) -> list[VelocityCurvePoint]:
    if len(points) <= max_points:
        return points
    mandatory: set[int] = {0, len(points) - 1}
    for idx, pt in enumerate(points):
        if pt.window_label is not None:
            mandatory.add(idx)
    remaining = max_points - len(mandatory)
    if remaining <= 0:
        return [points[i] for i in sorted(mandatory)]
    non_mandatory = [i for i in range(len(points)) if i not in mandatory]
    selected = set(mandatory)
    step = len(non_mandatory) / remaining
    for k in range(remaining):
        selected.add(non_mandatory[min(int(k * step), len(non_mandatory) - 1)])
    return [points[i] for i in sorted(selected)]


def _build_velocity_curve(
    snapshots: list[dict[str, Any]], published_dt: datetime | None
) -> tuple[list[VelocityCurvePoint], VelocityMilestones]:
    if not snapshots:
        return [], VelocityMilestones()

    parsed_dts = [parse_iso_dt(s.get("captured_at")) for s in snapshots]
    points: list[VelocityCurvePoint] = []
    first_dt = parsed_dts[0]
    anchor_dt = published_dt or first_dt

    prev_dt: datetime | None = None
    prev_views: int | None = None

    for snap, dt in zip(snapshots, parsed_dts):
        if dt is None or anchor_dt is None:
            continue
        hours = max(0.0, (dt - anchor_dt).total_seconds() / 3600.0)
        views = int(snap["views"] or 0)
        if prev_dt is not None and prev_views is not None:
            dt_hours = max((dt - prev_dt).total_seconds() / 3600.0, 1e-4)
            delta = max(0, views - prev_views)
            vph = round(delta / dt_hours, 1)
        else:
            delta = views if published_dt is not None and hours <= 24 else 0
            vph = round(views / max(hours, 0.25), 1) if hours > 0 else 0.0

        label = None
        if abs(hours - 1.0) <= 0.35:
            label = "1h"
        elif abs(hours - 6.0) <= 0.75:
            label = "6h"
        elif abs(hours - 24.0) <= 1.5:
            label = "24h"
        elif abs(hours - 48.0) <= 2.5:
            label = "48h"

        points.append(
            VelocityCurvePoint(
                hours_since_publish=round(hours, 2),
                captured_at=snap["captured_at"],
                views=views,
                delta_views=delta,
                views_per_hour=vph,
                window_label=label,
            )
        )
        prev_dt = dt
        prev_views = views

    def _views_at_horizon(target_h: float, tolerance_h: float) -> int | None:
        candidates = [
            p for p in points if abs(p.hours_since_publish - target_h) <= tolerance_h
        ]
        if not candidates:
            # Interpolate if points bracket target_h
            before = [p for p in points if p.hours_since_publish <= target_h]
            after = [p for p in points if p.hours_since_publish >= target_h]
            if before and after:
                b = before[-1]
                a = after[0]
                if a.hours_since_publish == b.hours_since_publish:
                    return b.views
                ratio = (target_h - b.hours_since_publish) / (
                    a.hours_since_publish - b.hours_since_publish
                )
                return int(round(b.views + ratio * (a.views - b.views)))
            return None
        closest = min(candidates, key=lambda p: abs(p.hours_since_publish - target_h))
        return closest.views

    delta_1h: int | None = None
    delta_24h: int | None = None
    recent_vph: float | None = None

    if len(snapshots) >= 2:
        last_snap = snapshots[-1]
        last_dt = parsed_dts[-1]
        last_views = int(last_snap["views"] or 0)
        if last_dt is not None:
            min_gap_dt = last_dt - timedelta(minutes=15)
            older = [
                (s, sdt)
                for s, sdt in zip(snapshots[:-1], parsed_dts[:-1])
                if sdt is not None and sdt <= min_gap_dt
            ]
            if older:
                for horizon_h, attr in ((1.0, "1h"), (24.0, "24h")):
                    target_dt = last_dt - timedelta(hours=horizon_h)
                    best_snap, best_dt = min(
                        older,
                        key=lambda item: abs((item[1] - target_dt).total_seconds()),
                    )
                    elapsed_h = (last_dt - best_dt).total_seconds() / 3600.0
                    if attr == "1h" and elapsed_h <= 3.0:
                        delta_1h = max(0, last_views - int(best_snap["views"] or 0))
                        recent_vph = round(delta_1h / max(elapsed_h, 0.1), 1)
                    elif attr == "24h" and elapsed_h <= 36.0:
                        delta_24h = max(0, last_views - int(best_snap["views"] or 0))

    milestones = VelocityMilestones(
        views_1h=_views_at_horizon(1.0, 0.5),
        views_6h=_views_at_horizon(6.0, 1.5),
        views_24h=_views_at_horizon(24.0, 3.0),
        views_48h=_views_at_horizon(48.0, 4.0),
        delta_1h=delta_1h,
        delta_24h=delta_24h,
        views_per_hour_recent=recent_vph,
    )
    return _downsample_velocity_points(points, max_points=180), milestones


def _mean_optional(values: list[float | None]) -> float | None:
    clean = [float(v) for v in values if v is not None]
    if not clean:
        return None
    return round(sum(clean) / len(clean), 2)


def _get_min_views_for_rate_metrics(db: Database) -> int:
    raw = db.get_settings().get("min_views_for_rate_metrics")
    if raw is None or not str(raw).strip():
        return 100
    try:
        return max(0, int(raw))
    except (TypeError, ValueError):
        return 100


def _filter_rate_qualified(
    videos: list[VideoRowOut], min_views: int
) -> list[VideoRowOut]:
    if min_views <= 0:
        return list(videos)
    return [v for v in videos if v.views >= min_views]


def _build_video_row_out(
    row: dict[str, Any],
    *,
    ref_now: datetime,
    ch_type_medians: dict[tuple[str, str], float],
    ch_medians: dict[str, float],
    breakout_th: float,
    breakout_min_views: int,
    flatlined_th: float,
    snaps: list[dict[str, Any]],
    tags: dict[str, str],
    include_sparkline: bool = True,
) -> VideoRowOut:
    vid = row["video_id"]
    views = int(row.get("views") or 0)
    likes = int(row.get("likes") or 0)
    pub_dt = parse_iso_dt(row.get("published_at"))
    age_hours = (
        round(max(0.0, (ref_now - pub_dt).total_seconds() / 3600.0), 2)
        if pub_dt is not None
        else None
    )

    median = ch_type_medians.get((row["channel_id"], row["content_type"])) or ch_medians.get(
        row["channel_id"]
    )
    outlier_score = (
        round(views / median, 2) if median and median > 0 and views > 0 else None
    )

    badge: str = "normal"
    if outlier_score is not None:
        if outlier_score >= breakout_th and views >= breakout_min_views:
            badge = "breakout"
        elif outlier_score <= flatlined_th and (age_hours is None or age_hours >= 12.0):
            badge = "flatlined"

    likes_per_view_pct = round((likes / views) * 100.0, 2) if views > 0 else None
    vph = _recent_views_per_hour(
        snaps if include_sparkline else [],
        views,
        age_hours,
        row.get("realtime_views_60m"),
    )

    return VideoRowOut(
        video_id=vid,
        channel_id=row["channel_id"],
        channel_name=row["channel_name"],
        platform=(row.get("resolved_platform") or "youtube"),  # type: ignore[arg-type]
        canonical_clip_id=row.get("canonical_clip_id"),
        title=row["title"],
        thumbnail_url=row.get("thumbnail_url"),
        published_at=row.get("published_at"),
        age_hours=age_hours,
        duration_seconds=row.get("duration_seconds"),
        content_type=row["content_type"],
        views=views,
        realtime_views_48h=row.get("realtime_views_48h"),
        realtime_views_60m=row.get("realtime_views_60m"),
        likes=likes,
        comments=int(row.get("comments") or 0),
        shares=int(row.get("shares") or 0),
        saves=int(row.get("saves") or 0),
        reach=row.get("reach"),
        watch_time_hours=round(float(row.get("watch_time_hours") or 0.0), 2),
        subs_gained=int(row.get("subs_gained") or 0),
        impressions=row.get("impressions"),
        ctr_pct=row.get("ctr_pct"),
        avd_seconds=row.get("avd_seconds"),
        avg_pct_viewed=row.get("avg_pct_viewed"),
        viewed_pct=row.get("viewed_pct"),
        swiped_away_pct=row.get("swiped_away_pct"),
        loop_pct=row.get("loop_pct"),
        likes_per_view_pct=likes_per_view_pct,
        outlier_score=outlier_score,
        status_badge=badge,  # type: ignore[arg-type]
        views_per_hour=vph,
        sparkline_24h=_downsample_sparkline(snaps) if include_sparkline else [],
        tags=tags,
        notes=row.get("notes") or "",
        source=row.get("source") or "csv",
        last_synced_at=row.get("last_synced_at"),
    )


def get_enriched_videos(
    db: Database,
    *,
    channel_id: str | None = None,
    platform: PlatformFilter = "all",
    content_type: ContentFilter = "all",
    date_range: DateRangeFilter = "28d",
    search: str | None = None,
    tag_key: str | None = None,
    tag_value: str | None = None,
    include_sparklines: bool = True,
    now: datetime | None = None,
) -> list[VideoRowOut]:
    use_cache = now is None
    cache_ver = db.data_version if use_cache else 0
    cache_key = (
        "get_enriched_videos",
        cache_ver,
        channel_id,
        platform,
        content_type,
        date_range,
        search,
        tag_key,
        tag_value,
        include_sparklines,
    )
    if use_cache:
        cached = db.cache_get(cache_key, ttl_sec=120.0)
        if cached is not None:
            return list(cached)

    ref_now = now or datetime.now(timezone.utc)
    cutoff = date_range_cutoff(date_range, ref_now)
    settings = db.get_settings()
    breakout_th = float(settings.get("outlier_breakout_threshold", "1.8") or 1.8)
    breakout_min_views = int(float(settings.get("outlier_breakout_min_views", "300") or 300))
    flatlined_th = float(settings.get("outlier_flatlined_threshold", "0.5") or 0.5)
    min_pub_raw = str(settings.get("video_min_published_date", "") or "").strip()
    min_pub_cutoff = parse_iso_dt(f"{min_pub_raw}T00:00:00+00:00") if min_pub_raw else None

    with db.connection() as conn:
        all_rows = [
            dict(r)
            for r in conn.execute(
                """
                SELECT v.*, c.name AS channel_name, COALESCE(c.platform, v.platform, 'youtube') AS resolved_platform
                FROM videos v
                JOIN channels c ON c.id = v.channel_id
                ORDER BY (v.published_at IS NULL) ASC, COALESCE(v.published_at, v.created_at) DESC
                """
            ).fetchall()
        ]

    if not all_rows:
        if use_cache:
            db.cache_set(cache_key, [], expected_version=cache_ver)
        return []

    ch_type_medians, ch_medians = _compute_channel_medians(all_rows, ref_now)

    filtered: list[dict[str, Any]] = []
    search_lower = search.strip().lower() if search else None

    for row in all_rows:
        row_platform = row.get("resolved_platform") or "youtube"
        if platform != "all" and row_platform != platform:
            continue
        if channel_id and channel_id != "all" and row["channel_id"] != channel_id:
            continue
        if content_type != "all" and row["content_type"] != content_type:
            continue
        pub = parse_iso_dt(row.get("published_at"))
        if min_pub_cutoff is not None:
            if pub is None or pub < min_pub_cutoff:
                continue
        if cutoff is not None:
            if pub is not None and pub < cutoff:
                continue
        if search_lower:
            haystack = f"{row.get('title', '')} {row.get('video_id', '')} {row.get('notes', '')}".lower()
            if search_lower not in haystack:
                continue
        filtered.append(row)

    video_ids = [r["video_id"] for r in filtered]
    tags_map = db.get_video_tags_map(video_ids)

    if tag_key:
        filtered = [
            r
            for r in filtered
            if tag_key in tags_map.get(r["video_id"], {})
            and (tag_value is None or tags_map[r["video_id"]][tag_key] == tag_value)
        ]
        video_ids = [r["video_id"] for r in filtered]

    if include_sparklines:
        since_24h = (ref_now - timedelta(hours=24)).replace(microsecond=0).isoformat()
        snaps_24h = _load_snapshots_for_videos(db, video_ids, since_iso=since_24h)
        # Fallback to all recent snapshots for videos without 24h snapshots so sparkline shows available curve
        missing_ids = [vid for vid in video_ids if vid not in snaps_24h]
        if missing_ids:
            fallback_snaps = _load_recent_snapshots_for_videos(db, missing_ids, per_video_limit=48)
            for vid, items in fallback_snaps.items():
                snaps_24h[vid] = items[-24:]
    else:
        snaps_24h = {}

    min_views = _get_min_views_for_rate_metrics(db)
    peers_by_channel_type: dict[tuple[str, str], list[Any]] = {}
    for row in all_rows:
        r_pub = parse_iso_dt(row.get("published_at"))
        if min_pub_cutoff is not None and (r_pub is None or r_pub < min_pub_cutoff):
            continue
        r_age = (
            round(max(0.0, (ref_now - r_pub).total_seconds() / 3600.0), 2)
            if r_pub is not None
            else None
        )
        ctype = row.get("content_type") or "long_form"
        peers_by_channel_type.setdefault((row["channel_id"], ctype), []).append(
            SimpleNamespace(
                content_type=ctype,
                published_at=row.get("published_at"),
                published_dt=r_pub,
                views=int(row.get("views") or 0),
                age_hours=r_age,
                ctr_pct=row.get("ctr_pct"),
                viewed_pct=row.get("viewed_pct"),
                avg_pct_viewed=row.get("avg_pct_viewed"),
            )
        )

    precomputed_cohorts: dict[tuple[str, str], _PrecomputedFormatCohort] = {
        key: _precompute_format_cohort(
            peers,
            is_long=(key[1] == "long_form"),
            min_views=min_views,
            now=ref_now,
        )
        for key, peers in peers_by_channel_type.items()
    }

    results: list[VideoRowOut] = []
    for row in filtered:
        row_out = _build_video_row_out(
            row,
            ref_now=ref_now,
            ch_type_medians=ch_type_medians,
            ch_medians=ch_medians,
            breakout_th=breakout_th,
            breakout_min_views=breakout_min_views,
            flatlined_th=flatlined_th,
            snaps=snaps_24h.get(row["video_id"], []),
            tags=tags_map.get(row["video_id"], {}),
            include_sparkline=include_sparklines,
        )
        cohort_key = (row_out.channel_id, row_out.content_type)
        row_out.performance_score = _compute_video_performance_score(
            row_out,
            [],
            min_views=min_views,
            breakout_threshold=breakout_th,
            now=ref_now,
            precomputed_cohort=precomputed_cohorts.get(cohort_key),
        )
        results.append(row_out)

    if use_cache:
        db.cache_set(cache_key, results, expected_version=cache_ver)
    return list(results)


def _clamp_score(value: float, low: float = 0.0, high: float = 10.0) -> float:
    return max(low, min(high, value))


def _cohort_percentile_score(value: float, peers: list[float]) -> float:
    """Mid-rank percentile mapped to 0.0..10.0."""
    n = len(peers)
    if n == 0:
        return 5.0
    below = sum(1 for x in peers if x < value)
    equal = sum(1 for x in peers if x == value)
    return _clamp_score(((below + 0.5 * equal) / n) * 10.0)


def _linear_target_benchmark(value: float, target: float) -> float:
    """Scale 0 -> 0.0, target -> 8.0, target * 1.25 -> 10.0."""
    if value <= 0 or target <= 0:
        return 0.0
    if value <= target:
        return _clamp_score((value / target) * 8.0)
    return _clamp_score(8.0 + ((value - target) / (target * 0.25)) * 2.0)


def _reach_benchmark(outlier: float, breakout_threshold: float) -> float:
    """Scale 1.0x -> 5.0, breakout_threshold -> 7.5, 5.0x+ -> 10.0."""
    if outlier <= 0:
        return 0.0
    if outlier <= 1.0:
        return _clamp_score(outlier * 5.0)
    bt = max(1.01, breakout_threshold)
    if outlier <= bt:
        return _clamp_score(5.0 + ((outlier - 1.0) / (bt - 1.0)) * 2.5)
    if bt >= 5.0:
        return _clamp_score(7.5 + ((outlier - bt) / max(1.0, bt)) * 2.5)
    return _clamp_score(7.5 + ((outlier - bt) / (5.0 - bt)) * 2.5)


def _blend_pillar_score(benchmark_score: float, value: float, peers: list[float]) -> float:
    if len(peers) >= 3:
        pct_score = _cohort_percentile_score(value, peers)
        return round(_clamp_score(0.5 * benchmark_score + 0.5 * pct_score), 2)
    return round(_clamp_score(benchmark_score), 2)


def _normalize_pillar_weights(
    raw_weights: dict[str, int], active_keys: list[str]
) -> dict[str, int]:
    """Normalize integer weights across active pillars to sum to 100."""
    if not active_keys:
        return {k: 0 for k in raw_weights}
    total = sum(raw_weights[k] for k in active_keys)
    if total <= 0:
        return {k: 0 for k in raw_weights}
    exact = {k: (raw_weights[k] / total) * 100.0 for k in active_keys}
    floored = {k: int(exact[k]) for k in active_keys}
    remainder = 100 - sum(floored.values())
    by_frac = sorted(active_keys, key=lambda k: exact[k] - floored[k], reverse=True)
    for k in by_frac[:remainder]:
        floored[k] += 1
    return {k: floored.get(k, 0) for k in raw_weights}


@dataclass(frozen=True)
class _PrecomputedFormatCohort:
    cohort_size: int
    reach_peers_sorted: list[float]
    hook_peers_sorted: list[float]
    hold_peers_sorted: list[float]


def _cohort_percentile_score_sorted(value: float, sorted_peers: list[float]) -> float:
    """Mid-rank percentile mapped to 0.0..10.0 using O(log n) binary search."""
    n = len(sorted_peers)
    if n == 0:
        return 5.0
    below = bisect_left(sorted_peers, value)
    equal = bisect_right(sorted_peers, value) - below
    return _clamp_score(((below + 0.5 * equal) / n) * 10.0)


def _blend_pillar_score_sorted(
    benchmark_score: float, value: float, sorted_peers: list[float]
) -> float:
    if len(sorted_peers) >= 3:
        pct_score = _cohort_percentile_score_sorted(value, sorted_peers)
        return round(_clamp_score(0.5 * benchmark_score + 0.5 * pct_score), 2)
    return round(_clamp_score(benchmark_score), 2)


def _precompute_format_cohort(
    same_format: list[Any],
    *,
    is_long: bool,
    min_views: int,
    now: datetime,
) -> _PrecomputedFormatCohort:
    cutoff_90d = now - timedelta(days=90)
    recent_90d = []
    for v in same_format:
        pub = getattr(v, "published_dt", None)
        if pub is None and getattr(v, "published_at", None):
            pub = parse_iso_dt(v.published_at)
        if pub is not None and pub >= cutoff_90d:
            recent_90d.append(v)
    cohort = recent_90d if len(recent_90d) >= 3 else same_format

    mature_reach = [
        float(v.views)
        for v in cohort
        if v.views > 0 and (v.age_hours is None or v.age_hours >= 24.0)
    ]
    reach_peers = (
        mature_reach
        if len(mature_reach) >= 3
        else [float(v.views) for v in cohort if v.views > 0]
    )
    hook_peers = [
        float(v.ctr_pct if is_long else v.viewed_pct)
        for v in cohort
        if v.views >= min_views and (v.ctr_pct if is_long else v.viewed_pct) is not None
    ]
    hold_peers = [
        float(v.avg_pct_viewed)
        for v in cohort
        if v.views >= min_views and v.avg_pct_viewed is not None
    ]
    reach_peers.sort()
    hook_peers.sort()
    hold_peers.sort()
    return _PrecomputedFormatCohort(
        cohort_size=len(cohort),
        reach_peers_sorted=reach_peers,
        hook_peers_sorted=hook_peers,
        hold_peers_sorted=hold_peers,
    )


def _compute_video_performance_score(
    video: VideoRowOut,
    cohort_videos: list[VideoRowOut],
    *,
    min_views: int = 100,
    breakout_threshold: float = 1.8,
    now: datetime,
    precomputed_cohort: _PrecomputedFormatCohort | None = None,
) -> VideoPerformanceScoreOut:
    is_long = video.content_type == "long_form"
    if precomputed_cohort is None:
        same_format = [v for v in cohort_videos if v.content_type == video.content_type]
        precomputed_cohort = _precompute_format_cohort(
            same_format,
            is_long=is_long,
            min_views=min_views,
            now=now,
        )
    cohort_size = precomputed_cohort.cohort_size

    # 1. Reach pillar
    reach_target_disp = f"≥{breakout_threshold:g}x"
    if video.outlier_score is not None:
        reach_bench = _reach_benchmark(video.outlier_score, breakout_threshold)
        reach_score: float | None = _blend_pillar_score_sorted(
            reach_bench, float(video.views), precomputed_cohort.reach_peers_sorted
        )
        reach_val_disp = f"{video.outlier_score:.1f}x"
    else:
        reach_score = None
        reach_val_disp = "—"

    # 2. Hook pillar
    hook_target = 6.0 if is_long else 65.0
    hook_target_disp = f"≥{hook_target:g}%"
    hook_val = video.ctr_pct if is_long else video.viewed_pct
    if hook_val is not None:
        hook_bench = _linear_target_benchmark(hook_val, hook_target)
        hook_score: float | None = _blend_pillar_score_sorted(
            hook_bench, float(hook_val), precomputed_cohort.hook_peers_sorted
        )
        hook_val_disp = f"{hook_val:.1f}%"
    else:
        hook_score = None
        hook_val_disp = "—"

    # 3. Hold pillar
    hold_target = 40.0 if is_long else 90.0
    hold_target_disp = f"≥{hold_target:g}%"
    hold_val = video.avg_pct_viewed
    if hold_val is not None:
        hold_bench = _linear_target_benchmark(hold_val, hold_target)
        hold_score: float | None = _blend_pillar_score_sorted(
            hold_bench, float(hold_val), precomputed_cohort.hold_peers_sorted
        )
        hold_val_disp = f"{hold_val:.1f}%"
    else:
        hold_score = None
        hold_val_disp = "—"

    age_weighted_early = video.age_hours is not None and video.age_hours < 24.0
    base_weights = (
        {"reach": 20, "hook": 40, "hold": 40}
        if age_weighted_early
        else {"reach": 40, "hook": 30, "hold": 30}
    )

    raw_pillars: list[tuple[str, str, float | None, str, str]] = [
        ("reach", "Reach", reach_score, reach_val_disp, reach_target_disp),
        ("hook", "Hook", hook_score, hook_val_disp, hook_target_disp),
        ("hold", "Hold", hold_score, hold_val_disp, hold_target_disp),
    ]
    active_keys = [k for k, _, sc, _, _ in raw_pillars if sc is not None]
    norm_weights = _normalize_pillar_weights(base_weights, active_keys)

    pillars = [
        VideoScorePillarOut(
            key=k,  # type: ignore[arg-type]
            label=label,
            score=sc,
            value_display=val_disp,
            target_display=tgt_disp,
            weight_pct=norm_weights[k],
        )
        for k, label, sc, val_disp, tgt_disp in raw_pillars
    ]

    # Guard states when below min_views threshold
    if min_views > 0 and video.views < min_views:
        if video.age_hours is not None and video.age_hours < 3.0:
            return VideoPerformanceScoreOut(
                score=None,
                status="too_early",
                verdict="Too Early",
                diagnostic="Published <3h ago — waiting for initial feed seeding before scoring.",
                cohort_size=cohort_size,
                age_weighted_early=age_weighted_early,
                pillars=pillars,
            )
        return VideoPerformanceScoreOut(
            score=None,
            status="not_seeded",
            verdict="Not Seeded",
            diagnostic=f"Under {min_views} views — feed seeding stalled; check title, hook, or publish slot.",
            cohort_size=cohort_size,
            age_weighted_early=age_weighted_early,
            pillars=pillars,
        )

    scored_pillars = [p for p in pillars if p.score is not None]
    if not scored_pillars:
        return VideoPerformanceScoreOut(
            score=None,
            status="scored",
            verdict="Insufficient Data",
            diagnostic="Insufficient metrics to score this video yet.",
            cohort_size=cohort_size,
            age_weighted_early=age_weighted_early,
            pillars=pillars,
        )

    total_w = sum(base_weights[p.key] for p in scored_pillars)
    weighted = sum((p.score or 0.0) * base_weights[p.key] for p in scored_pillars) / total_w
    final_score = round(_clamp_score(weighted, 1.0, 10.0), 1)

    if final_score >= 7.5:
        verdict = "Breakout"
    elif final_score >= 5.5:
        verdict = "Strong"
    elif final_score >= 3.8:
        verdict = "Solid"
    else:
        verdict = "Weak"

    best = max(scored_pillars, key=lambda p: p.score or 0.0)
    worst = min(scored_pillars, key=lambda p: p.score or 0.0)
    if len(scored_pillars) == 1 or best.key == worst.key or best.score == worst.score:
        if (best.score or 0.0) >= 7.5:
            diagnostic = f"Strong across all pillars — led by {best.label} ({best.value_display})."
        else:
            diagnostic = f"Balanced across pillars — {best.label} at {best.value_display} (target {best.target_display})."
    else:
        diagnostic = (
            f"Strongest: {best.label} ({best.value_display}) · "
            f"Main lever: {worst.label} ({worst.value_display} vs {worst.target_display})."
        )

    return VideoPerformanceScoreOut(
        score=final_score,
        status="scored",
        verdict=verdict,
        diagnostic=diagnostic,
        cohort_size=cohort_size,
        age_weighted_early=age_weighted_early,
        pillars=pillars,
    )


def get_video_detail(
    db: Database, video_id: str, now: datetime | None = None
) -> VideoDetailOut | None:
    use_cache = now is None
    cache_ver = db.data_version if use_cache else 0
    cache_key = ("get_video_detail", cache_ver, video_id)
    if use_cache:
        cached = db.cache_get(cache_key, ttl_sec=120.0)
        if cached is not None:
            return cached

    ref_now = now or datetime.now(timezone.utc)
    settings = db.get_settings()
    breakout_th = float(settings.get("outlier_breakout_threshold", "1.8") or 1.8)
    breakout_min_views = int(float(settings.get("outlier_breakout_min_views", "300") or 300))
    flatlined_th = float(settings.get("outlier_flatlined_threshold", "0.5") or 0.5)
    min_pub_raw = str(settings.get("video_min_published_date", "") or "").strip()
    min_pub_cutoff = parse_iso_dt(f"{min_pub_raw}T00:00:00+00:00") if min_pub_raw else None

    with db.connection() as conn:
        row = conn.execute(
            """
            SELECT v.*, c.name AS channel_name, COALESCE(c.platform, v.platform, 'youtube') AS resolved_platform
            FROM videos v
            JOIN channels c ON c.id = v.channel_id
            WHERE v.video_id = ?
            """,
            (video_id,),
        ).fetchone()
        if row is None:
            return None
        row_dict = dict(row)

        pub_dt = parse_iso_dt(row_dict.get("published_at"))
        if min_pub_cutoff is not None and (pub_dt is None or pub_dt < min_pub_cutoff):
            return None

        channel_videos = [
            dict(r)
            for r in conn.execute(
                """
                SELECT channel_id, content_type, views, published_at, ctr_pct, viewed_pct, avg_pct_viewed
                FROM videos
                WHERE channel_id = ?
                """,
                (row_dict["channel_id"],),
            ).fetchall()
        ]
        snaps = _clean_snapshot_series(
            [
                dict(r)
                for r in conn.execute(
                    """
                    SELECT captured_at, source, views, likes, comments, realtime_views_60m
                    FROM video_snapshots
                    WHERE video_id = ?
                    ORDER BY captured_at ASC, id ASC
                    """,
                    (video_id,),
                ).fetchall()
            ]
        )

    tags = db.get_video_tags_map([video_id]).get(video_id, {})
    ch_type_medians, ch_medians = _compute_channel_medians(channel_videos, ref_now)
    median = ch_type_medians.get((row_dict["channel_id"], row_dict["content_type"])) or ch_medians.get(
        row_dict["channel_id"]
    )

    cutoff_24h = ref_now - timedelta(hours=24)
    snaps_24h = [
        s
        for s in snaps
        if (dt := parse_iso_dt(s.get("captured_at"))) is not None and dt >= cutoff_24h
    ]
    if not snaps_24h:
        snaps_24h = snaps[-24:]

    base = _build_video_row_out(
        row_dict,
        ref_now=ref_now,
        ch_type_medians=ch_type_medians,
        ch_medians=ch_medians,
        breakout_th=breakout_th,
        breakout_min_views=breakout_min_views,
        flatlined_th=flatlined_th,
        snaps=snaps_24h,
        tags=tags,
        include_sparkline=True,
    )
    curve, milestones = _build_velocity_curve(snaps, pub_dt)
    raw_min_views = settings.get("min_views_for_rate_metrics")
    if raw_min_views is None or not str(raw_min_views).strip():
        min_views = 100
    else:
        try:
            min_views = max(0, int(raw_min_views))
        except (TypeError, ValueError):
            min_views = 100

    cohort_peers: list[Any] = []
    for cv in channel_videos:
        cv_pub = parse_iso_dt(cv.get("published_at"))
        if min_pub_cutoff is not None and (cv_pub is None or cv_pub < min_pub_cutoff):
            continue
        cv_age = (
            round(max(0.0, (ref_now - cv_pub).total_seconds() / 3600.0), 2)
            if cv_pub is not None
            else None
        )
        cohort_peers.append(
            SimpleNamespace(
                content_type=cv.get("content_type") or "long_form",
                published_at=cv.get("published_at"),
                views=int(cv.get("views") or 0),
                age_hours=cv_age,
                ctr_pct=cv.get("ctr_pct"),
                viewed_pct=cv.get("viewed_pct"),
                avg_pct_viewed=cv.get("avg_pct_viewed"),
            )
        )

    perf_score = _compute_video_performance_score(
        base,
        cohort_peers,
        min_views=min_views,
        breakout_threshold=breakout_th,
        now=ref_now,
    )

    detail = VideoDetailOut(
        **base.model_dump(exclude={"performance_score"}),
        description=row_dict.get("description"),
        velocity_curve=curve,
        milestones=milestones,
        channel_30d_median_views=median,
        performance_score=perf_score,
    )
    if use_cache:
        db.cache_set(cache_key, detail, expected_version=cache_ver)
    return detail


def _build_platform_breakdown(
    channels: list[dict[str, Any]],
    videos: list[VideoRowOut],
    *,
    min_views: int = 100,
) -> list[PlatformSummaryOut]:
    by_plat: dict[str, PlatformSummaryOut] = {}
    ret_lists: dict[str, list[float]] = {}
    for c in channels:
        p = str(c.get("platform") or "youtube")
        entry = by_plat.setdefault(p, PlatformSummaryOut(platform=p))  # type: ignore[arg-type]
        entry.channel_count += 1
        if c.get("subscriber_count") is not None:
            entry.subscribers += int(c["subscriber_count"])
    for v in videos:
        p = v.platform
        entry = by_plat.setdefault(p, PlatformSummaryOut(platform=p))
        entry.video_count += 1
        entry.total_views += v.views
        entry.total_likes += v.likes
        entry.total_comments += v.comments
        entry.total_shares += v.shares
        entry.total_saves += v.saves
        if v.avg_pct_viewed is not None and v.views >= min_views:
            ret_lists.setdefault(p, []).append(v.avg_pct_viewed)
    for p, entry in by_plat.items():
        vals = ret_lists.get(p) or []
        entry.avg_pct_viewed = round(sum(vals) / len(vals), 2) if vals else None
    order = {"youtube": 0, "tiktok": 1, "instagram": 2}
    return sorted(by_plat.values(), key=lambda x: order.get(x.platform, 99))


def _compute_views_last_24h_breakdown(
    db: Database,
    *,
    channel_id: str | None = None,
    platform: PlatformFilter = "all",
    content_type: ContentFilter = "all",
    now: datetime,
) -> tuple[int, list[Views24hBreakdownItem]]:
    """Compute views gained in the last 24 hours and per-video breakdown (independent of date_range)."""
    cutoff_24h = now - timedelta(hours=24)
    cutoff_iso = cutoff_24h.isoformat()
    now_iso = now.isoformat()

    settings = db.get_settings()
    min_pub_raw = str(settings.get("video_min_published_date", "") or "").strip()
    min_pub_cutoff = parse_iso_dt(f"{min_pub_raw}T00:00:00+00:00") if min_pub_raw else None

    where_parts: list[str] = []
    params: list[Any] = []
    if channel_id and channel_id != "all":
        where_parts.append("v.channel_id = ?")
        params.append(channel_id)
    if platform != "all":
        where_parts.append("COALESCE(c.platform, v.platform, 'youtube') = ?")
        params.append(platform)
    if content_type != "all":
        where_parts.append("v.content_type = ?")
        params.append(content_type)

    where_sql = f"WHERE {' AND '.join(where_parts)}" if where_parts else ""
    with db.connection() as conn:
        video_rows = conn.execute(
            f"""
            SELECT
                v.video_id,
                v.title,
                v.thumbnail_url,
                v.published_at,
                v.content_type,
                v.views,
                COALESCE(c.platform, v.platform, 'youtube') AS resolved_platform
            FROM videos v
            JOIN channels c ON c.id = v.channel_id
            {where_sql}
            """,
            params,
        ).fetchall()

        filtered_rows: list[tuple[Any, datetime | None]] = []
        for row in video_rows:
            pub_dt = parse_iso_dt(row["published_at"])
            if min_pub_cutoff is not None and (pub_dt is None or pub_dt < min_pub_cutoff):
                continue
            filtered_rows.append((row, pub_dt))

        if not filtered_rows:
            return 0, []

        video_ids = [r["video_id"] for r, _ in filtered_rows]
        snap_stats: dict[str, tuple[int | None, int | None, int | None]] = {}
        chunk_size = 500
        for start in range(0, len(video_ids), chunk_size):
            chunk = video_ids[start : start + chunk_size]
            placeholders = ",".join("?" for _ in chunk)
            agg_rows = conn.execute(
                f"""
                SELECT
                    video_id,
                    MAX(CASE WHEN captured_at <= ? THEN views END) AS max_before,
                    MAX(CASE WHEN captured_at >  ? THEN views END) AS max_after,
                    MIN(CASE WHEN captured_at >  ? THEN views END) AS min_after
                FROM video_snapshots
                WHERE video_id IN ({placeholders})
                  AND captured_at <= ?
                GROUP BY video_id
                """,
                [cutoff_iso, cutoff_iso, cutoff_iso, *chunk, now_iso],
            ).fetchall()
            for r in agg_rows:
                snap_stats[r["video_id"]] = (
                    r["max_before"],
                    r["max_after"],
                    r["min_after"],
                )

    total_24h = 0
    contributors: list[tuple[Any, int, int]] = []
    for row, pub_dt in filtered_rows:
        vid = row["video_id"]
        v_views = int(row["views"] or 0)
        max_before, _max_after, min_after = snap_stats.get(vid, (None, None, None))
        current_views = max(v_views, int(_max_after or 0))

        delta = 0
        if pub_dt is not None and cutoff_24h <= pub_dt <= now:
            delta = max(0, current_views)
        elif max_before is not None:
            delta = max(0, current_views - int(max_before))
        elif min_after is not None:
            delta = max(0, current_views - int(min_after))

        if delta > 0:
            total_24h += delta
            contributors.append((row, delta, current_views))

    contributors.sort(key=lambda item: (item[1], item[2], item[0]["video_id"]), reverse=True)
    breakdown = [
        Views24hBreakdownItem(
            video_id=row["video_id"],
            title=row["title"],
            thumbnail_url=row["thumbnail_url"],
            published_at=row["published_at"],
            content_type=row["content_type"] or "short",
            platform=(row["resolved_platform"] or "youtube"),  # type: ignore[arg-type]
            views_gained_24h=delta,
            current_views=current_views,
            share_pct=round((delta / total_24h) * 100.0, 1) if total_24h > 0 else 0.0,
        )
        for row, delta, current_views in contributors
    ]

    return total_24h, breakdown


def _compute_views_last_24h(
    db: Database,
    *,
    channel_id: str | None = None,
    platform: PlatformFilter = "all",
    content_type: ContentFilter = "all",
    now: datetime,
) -> int:
    """Compute views gained in the last 24 hours across matching videos (independent of date_range)."""
    total_24h, _ = _compute_views_last_24h_breakdown(
        db,
        channel_id=channel_id,
        platform=platform,
        content_type=content_type,
        now=now,
    )
    return total_24h


def _compute_scoreboard_streak(
    videos_newest_first: list[VideoRowOut],
    threshold: float = 5.5,
) -> ScoreboardStreakOut:
    """Compute current and best consecutive Strong+ (score >= threshold) upload streaks."""
    current_streak = 0
    best_streak = 0
    running = 0
    current_broken = False

    for v in videos_newest_first:
        ps = v.performance_score
        if ps is None or ps.status == "too_early" or (ps.status == "scored" and ps.score is None):
            continue
        is_hit = ps.status == "scored" and ps.score is not None and ps.score >= threshold
        if is_hit:
            running += 1
            if not current_broken:
                current_streak += 1
            if running > best_streak:
                best_streak = running
        else:
            current_broken = True
            running = 0

    return ScoreboardStreakOut(
        current_streak=current_streak,
        best_streak=best_streak,
        threshold=threshold,
    )


def get_overview(
    db: Database,
    *,
    channel_id: str | None = None,
    platform: PlatformFilter = "all",
    content_type: ContentFilter = "all",
    date_range: DateRangeFilter = "28d",
    include_videos: bool = False,
    now: datetime | None = None,
) -> OverviewResponse:
    use_cache = now is None
    cache_ver = db.data_version if use_cache else 0
    cache_key = (
        "get_overview",
        cache_ver,
        channel_id,
        platform,
        content_type,
        date_range,
        include_videos,
    )
    if use_cache:
        cached = db.cache_get(cache_key, ttl_sec=120.0)
        if cached is not None:
            return cached

    ref_now = now or datetime.now(timezone.utc)
    videos = get_enriched_videos(
        db,
        channel_id=channel_id,
        platform=platform,
        content_type=content_type,
        date_range=date_range,
        now=now,
    )

    channels = db.list_channels(platform=platform)
    if channel_id and channel_id != "all":
        matching_channels = [c for c in channels if c["id"] == channel_id]
    else:
        matching_channels = channels
    sub_counts = [
        int(c["subscriber_count"])
        for c in matching_channels
        if c.get("subscriber_count") is not None
    ]
    total_subscribers = sum(sub_counts) if sub_counts else None

    min_views = _get_min_views_for_rate_metrics(db)
    rate_videos = _filter_rate_qualified(videos, min_views)

    views_last_24h, views_24h_breakdown = _compute_views_last_24h_breakdown(
        db,
        channel_id=channel_id,
        platform=platform,
        content_type=content_type,
        now=ref_now,
    )

    kpis = KpiSummary(
        total_views=sum(v.views for v in videos),
        views_last_24h=views_last_24h,
        total_watch_hours=round(sum(v.watch_time_hours for v in videos), 2),
        total_subs_gained=sum(v.subs_gained for v in videos),
        total_subscribers=total_subscribers,
        total_comments=sum(v.comments for v in videos),
        total_shares=sum(v.shares for v in videos),
        total_saves=sum(v.saves for v in videos),
        avg_viewed_pct=_mean_optional([v.viewed_pct for v in rate_videos]),
        avg_pct_viewed=_mean_optional([v.avg_pct_viewed for v in rate_videos]),
        avg_ctr_pct=_mean_optional([v.ctr_pct for v in rate_videos]),
        avg_avd_seconds=_mean_optional([v.avd_seconds for v in rate_videos]),
        video_count=len(videos),
        shorts_count=sum(1 for v in videos if v.content_type == "short"),
        long_form_count=sum(1 for v in videos if v.content_type == "long_form"),
        posts_count=sum(1 for v in videos if v.content_type == "post"),
        breakout_count=sum(1 for v in videos if v.status_badge == "breakout"),
        rate_metrics_min_views=min_views,
        rate_metrics_sample_count=len(rate_videos),
        rate_metrics_excluded_count=max(0, len(videos) - len(rate_videos)),
        platform_breakdown=_build_platform_breakdown(
            matching_channels, videos, min_views=min_views
        ),
    )

    # Build daily trends from daily_metrics if present, otherwise aggregate by publish date
    cutoff = date_range_cutoff(date_range, ref_now)
    cutoff_date_str = cutoff.strftime("%Y-%m-%d") if cutoff else None

    daily_trends: list[DailyTrendPoint] = []
    with db.connection() as conn:
        params: list[Any] = []
        where_parts = []
        if channel_id and channel_id != "all":
            where_parts.append("dm.channel_id = ?")
            params.append(channel_id)
        if platform != "all":
            where_parts.append("COALESCE(c.platform, 'youtube') = ?")
            params.append(platform)
        if cutoff_date_str:
            where_parts.append("dm.date >= ?")
            params.append(cutoff_date_str)

        if content_type == "all":
            # Prefer channel totals rows; fallback to video-level daily_metrics
            ch_where = " AND ".join(["dm.video_id = '__CHANNEL__'"] + where_parts)
            rows = conn.execute(
                f"""
                SELECT dm.date,
                       SUM(dm.views) AS views,
                       SUM(dm.watch_time_hours) AS watch_time_hours,
                       SUM(dm.subs_gained) AS subs_gained,
                       SUM(dm.impressions) AS impressions,
                       AVG(dm.ctr_pct) AS ctr_pct,
                       AVG(dm.viewed_pct) AS viewed_pct
                FROM daily_metrics dm
                JOIN channels c ON c.id = dm.channel_id
                WHERE {ch_where}
                GROUP BY dm.date
                ORDER BY dm.date ASC
                """,
                params,
            ).fetchall()

            if not rows:
                vid_where = " AND ".join(["dm.video_id != '__CHANNEL__'"] + where_parts)
                rows = conn.execute(
                    f"""
                    SELECT dm.date,
                           SUM(dm.views) AS views,
                           SUM(dm.watch_time_hours) AS watch_time_hours,
                           SUM(dm.subs_gained) AS subs_gained,
                           SUM(dm.impressions) AS impressions,
                           AVG(dm.ctr_pct) AS ctr_pct,
                           AVG(dm.viewed_pct) AS viewed_pct
                    FROM daily_metrics dm
                    JOIN channels c ON c.id = dm.channel_id
                    WHERE {vid_where}
                    GROUP BY dm.date
                    ORDER BY dm.date ASC
                    """,
                    params,
                ).fetchall()
        else:
            vid_where = " AND ".join(
                ["dm.video_id != '__CHANNEL__'", "v.content_type = ?"] + where_parts
            )
            rows = conn.execute(
                f"""
                SELECT dm.date,
                       SUM(dm.views) AS views,
                       SUM(dm.watch_time_hours) AS watch_time_hours,
                       SUM(dm.subs_gained) AS subs_gained,
                       SUM(dm.impressions) AS impressions,
                       AVG(dm.ctr_pct) AS ctr_pct,
                       AVG(dm.viewed_pct) AS viewed_pct
                FROM daily_metrics dm
                JOIN channels c ON c.id = dm.channel_id
                JOIN videos v ON v.video_id = dm.video_id
                WHERE {vid_where}
                GROUP BY dm.date
                ORDER BY dm.date ASC
                """,
                [content_type] + params,
            ).fetchall()

    for r in rows:
        daily_trends.append(
            DailyTrendPoint(
                date=r["date"],
                views=int(r["views"] or 0),
                watch_time_hours=round(float(r["watch_time_hours"] or 0.0), 2),
                subs_gained=int(r["subs_gained"] or 0),
                impressions=int(r["impressions"]) if r["impressions"] is not None else None,
                ctr_pct=round(float(r["ctr_pct"]), 2) if r["ctr_pct"] is not None else None,
                viewed_pct=round(float(r["viewed_pct"]), 2) if r["viewed_pct"] is not None else None,
            )
        )

    # Fallback: if no daily_metrics imported yet, group video totals by published date
    if not daily_trends and videos:
        buckets: dict[str, dict[str, Any]] = {}
        for v in videos:
            dt = parse_iso_dt(v.published_at)
            if dt is None:
                continue
            dkey = dt.strftime("%Y-%m-%d")
            bucket = buckets.setdefault(
                dkey,
                {"views": 0, "watch_time_hours": 0.0, "subs_gained": 0, "viewed_pcts": [], "ctrs": []},
            )
            bucket["views"] += v.views
            bucket["watch_time_hours"] += v.watch_time_hours
            bucket["subs_gained"] += v.subs_gained
            if v.views >= min_views:
                if v.viewed_pct is not None:
                    bucket["viewed_pcts"].append(v.viewed_pct)
                if v.ctr_pct is not None:
                    bucket["ctrs"].append(v.ctr_pct)
        for dkey in sorted(buckets.keys()):
            b = buckets[dkey]
            daily_trends.append(
                DailyTrendPoint(
                    date=dkey,
                    views=b["views"],
                    watch_time_hours=round(b["watch_time_hours"], 2),
                    subs_gained=b["subs_gained"],
                    ctr_pct=_mean_optional(b["ctrs"]),
                    viewed_pct=_mean_optional(b["viewed_pcts"]),
                )
            )

    # Active <24h live velocity watchlist (every date_range includes <=24h uploads)
    live_watchlist = [
        v for v in videos if v.age_hours is not None and v.age_hours <= 24.0
    ]
    live_watchlist.sort(
        key=lambda v: (v.views_per_hour or 0.0, v.views), reverse=True
    )

    top_pool = rate_videos if rate_videos else videos
    top_performers = sorted(
        top_pool,
        key=lambda v: (v.outlier_score or 0.0, v.views),
        reverse=True,
    )[:10]

    streak_videos = (
        videos
        if date_range == "all"
        else get_enriched_videos(
            db,
            channel_id=channel_id,
            platform=platform,
            content_type=content_type,
            date_range="all",
            include_sparklines=False,
            now=now,
        )
    )
    scoreboard_streak = _compute_scoreboard_streak(streak_videos)

    response = OverviewResponse(
        kpis=kpis,
        daily_trends=daily_trends,
        live_watchlist=live_watchlist[:12],
        top_performers=top_performers,
        views_24h_breakdown=views_24h_breakdown,
        videos=list(videos) if include_videos else None,
        scoreboard_streak=scoreboard_streak,
    )
    if use_cache:
        db.cache_set(cache_key, response, expected_version=cache_ver)
    return response


def get_experiments(
    db: Database,
    *,
    tag_key: str | None = None,
    channel_id: str | None = None,
    platform: PlatformFilter = "all",
    content_type: ContentFilter = "all",
    date_range: DateRangeFilter = "all",
    now: datetime | None = None,
) -> ExperimentsResponse:
    use_cache = now is None
    cache_ver = db.data_version if use_cache else 0
    cache_key = (
        "get_experiments",
        cache_ver,
        tag_key,
        channel_id,
        platform,
        content_type,
        date_range,
    )
    if use_cache:
        cached = db.cache_get(cache_key, ttl_sec=120.0)
        if cached is not None:
            return cached

    videos = get_enriched_videos(
        db,
        channel_id=channel_id,
        platform=platform,
        content_type=content_type,
        date_range=date_range,
        include_sparklines=False,
        now=now,
    )
    all_keys_set: set[str] = set()
    tagged_count = 0
    for v in videos:
        if v.tags:
            tagged_count += 1
            all_keys_set.update(v.tags.keys())

    available_keys = sorted(all_keys_set)
    selected = tag_key if (tag_key and tag_key in all_keys_set) else (available_keys[0] if available_keys else None)

    min_views = _get_min_views_for_rate_metrics(db)
    variants: list[ExperimentVariantOut] = []
    if selected:
        grouped: dict[str, list[VideoRowOut]] = {}
        for v in videos:
            val = v.tags.get(selected)
            if val is not None:
                grouped.setdefault(val, []).append(v)

        for val, group in grouped.items():
            views_list = [v.views for v in group]
            qualified = _filter_rate_qualified(group, min_views)
            variants.append(
                ExperimentVariantOut(
                    tag_value=val,
                    video_count=len(group),
                    qualified_video_count=len(qualified),
                    avg_views=round(sum(views_list) / len(views_list), 1),
                    median_views=round(float(statistics.median(views_list)), 1),
                    total_views=sum(views_list),
                    avg_viewed_pct=_mean_optional([v.viewed_pct for v in qualified]),
                    avg_pct_viewed=_mean_optional([v.avg_pct_viewed for v in qualified]),
                    avg_ctr_pct=_mean_optional([v.ctr_pct for v in qualified]),
                    avg_avd_seconds=_mean_optional([v.avd_seconds for v in qualified]),
                    avg_outlier_score=_mean_optional([v.outlier_score for v in group]),
                    avg_likes_per_view_pct=_mean_optional(
                        [v.likes_per_view_pct for v in qualified]
                    ),
                )
            )
        variants.sort(key=lambda item: item.avg_views, reverse=True)

    response = ExperimentsResponse(
        available_keys=available_keys,
        selected_key=selected,
        variants=variants,
        tagged_video_count=tagged_count,
        min_views_for_rate_metrics=min_views,
    )
    if use_cache:
        db.cache_set(cache_key, response, expected_version=cache_ver)
    return response


def _normalize_clip_title(title: str) -> str:
    cleaned = re.sub(r"#[A-Za-z0-9_]+", "", title or "")
    cleaned = re.sub(r"[^a-z0-9]+", " ", cleaned.lower()).strip()
    return cleaned


def get_cross_platform_clips(
    db: Database,
    *,
    date_range: DateRangeFilter = "28d",
    now: datetime | None = None,
) -> CrossPlatformResponse:
    """Group matching clips across YouTube, TikTok, and Instagram for side-by-side comparison."""
    use_cache = now is None
    cache_ver = db.data_version if use_cache else 0
    cache_key = ("get_cross_platform_clips", cache_ver, date_range)
    if use_cache:
        cached = db.cache_get(cache_key, ttl_sec=120.0)
        if cached is not None:
            return cached

    ref_now = now or datetime.now(timezone.utc)
    channels = db.list_channels()
    videos = get_enriched_videos(
        db,
        platform="all",
        content_type="short",
        date_range=date_range,
        include_sparklines=False,
        now=now,
    )
    min_views = _get_min_views_for_rate_metrics(db)
    platform_totals = _build_platform_breakdown(channels, videos, min_views=min_views)

    groups: dict[str, list[VideoRowOut]] = {}
    for v in videos:
        if v.canonical_clip_id:
            key = f"clip:{v.canonical_clip_id}"
        else:
            norm = _normalize_clip_title(v.title)
            key = f"title:{norm}" if len(norm) >= 8 else f"vid:{v.video_id}"
        groups.setdefault(key, []).append(v)

    clips: list[CrossPlatformClipOut] = []
    for key, items in groups.items():
        # Keep the best-performing copy per platform in this group
        by_plat: dict[str, CrossPlatformEntryOut] = {}
        for v in sorted(items, key=lambda x: x.views, reverse=True):
            if v.platform not in by_plat:
                by_plat[v.platform] = CrossPlatformEntryOut(
                    platform=v.platform,
                    video_id=v.video_id,
                    channel_id=v.channel_id,
                    channel_name=v.channel_name,
                    title=v.title,
                    views=v.views,
                    likes=v.likes,
                    comments=v.comments,
                    shares=v.shares,
                    saves=v.saves,
                    avg_pct_viewed=v.avg_pct_viewed,
                    viewed_pct=v.viewed_pct,
                    outlier_score=v.outlier_score,
                    published_at=v.published_at,
                )
        entries = list(by_plat.values())
        winner: PlatformType | None = (
            max(entries, key=lambda e: e.views).platform if entries else None
        )
        rep = sorted(items, key=lambda x: (x.platform != "youtube", -x.views))[0]
        clips.append(
            CrossPlatformClipOut(
                clip_key=key,
                canonical_clip_id=next((v.canonical_clip_id for v in items if v.canonical_clip_id), None),
                title=rep.title,
                thumbnail_url=next((v.thumbnail_url for v in items if v.thumbnail_url), None),
                total_views=sum(e.views for e in entries),
                total_likes=sum(e.likes for e in entries),
                total_comments=sum(e.comments for e in entries),
                total_shares=sum(e.shares for e in entries),
                total_saves=sum(e.saves for e in entries),
                platform_count=len(entries),
                winning_platform=winner,
                published_at=rep.published_at,
                platforms=by_plat,
            )
        )

    clips.sort(key=lambda c: (c.platform_count > 1, c.total_views), reverse=True)
    matched_count = sum(1 for c in clips if c.platform_count > 1)

    response = CrossPlatformResponse(
        platform_totals=platform_totals,
        clips=clips,
        matched_multi_platform_count=matched_count,
    )
    if use_cache:
        db.cache_set(cache_key, response, expected_version=cache_ver)
    return response


def _estimate_days_remaining(current: float, target: float, daily_pace: float) -> int | None:
    if current >= target:
        return 0
    if daily_pace <= 0:
        return None
    remaining = target - current
    days = int((remaining / daily_pace) + 0.9999)
    return min(days, 3650)


def _sponsor_readiness_tier(monthly_views: int) -> tuple[str, int]:
    if monthly_views >= 5_000_000:
        return ("Scale Partner (5M+/mo)", 10_000_000)
    if monthly_views >= 2_000_000:
        return ("Sponsor Ready (2M–5M/mo)", 5_000_000)
    if monthly_views >= 500_000:
        return ("Affiliate Ready (500k–2M/mo)", 2_000_000)
    return ("Pre-Scale (<500k/mo)", 500_000)


def get_monetization_progress(
    db: Database,
    *,
    channel_id: str | None = None,
    now: datetime | None = None,
) -> MonetizationResponse:
    """Compute YPP eligibility progress (1k subs + 4k 365d long-form hours or 10M 90d Shorts views)
    and realistic post-YPP RPM revenue projections."""
    use_cache = now is None
    cache_ver = db.data_version if use_cache else 0
    cache_key = ("get_monetization_progress", cache_ver, channel_id)
    if use_cache:
        cached = db.cache_get(cache_key, ttl_sec=120.0)
        if cached is not None:
            return cached

    ref_now = now or datetime.now(timezone.utc)
    cutoff_365d = ref_now - timedelta(days=365)
    cutoff_90d = ref_now - timedelta(days=90)
    cutoff_28d = ref_now - timedelta(days=28)

    channels = [c for c in db.list_channels() if c.get("enabled", 1)]
    with db.connection() as conn:
        all_videos = [dict(row) for row in conn.execute("SELECT * FROM videos").fetchall()]

    # Cross-platform 28d reach (for sponsor leverage across YT + TikTok + IG)
    combined_28d_views = 0
    for v in all_videos:
        pub = parse_iso_dt(v.get("published_at"))
        if pub is not None and pub >= cutoff_28d:
            combined_28d_views += int(v.get("views") or 0)

    yt_channels = [
        c
        for c in channels
        if (c.get("platform") or "youtube") == "youtube"
        and (not channel_id or channel_id == "all" or c["id"] == channel_id)
    ]

    # Pre-group videos by channel
    videos_by_channel: dict[str, list[dict[str, Any]]] = {}
    for v in all_videos:
        videos_by_channel.setdefault(v["channel_id"], []).append(v)

    progress_list: list[YppChannelProgressOut] = []
    for ch in yt_channels:
        cid = ch["id"]
        ch_videos = videos_by_channel.get(cid, [])
        subs = int(ch.get("subscriber_count") or 0)

        longform_wh_365d = 0.0
        longform_wh_28d = 0.0
        longform_views_28d = 0
        shorts_views_90d = 0
        shorts_views_28d = 0
        subs_gained_28d = 0

        for v in ch_videos:
            pub = parse_iso_dt(v.get("published_at"))
            if pub is None:
                continue
            ctype = v.get("content_type") or "long_form"
            views = int(v.get("views") or 0)
            wh = float(v.get("watch_time_hours") or 0.0)
            sg = int(v.get("subs_gained") or 0)

            if ctype == "long_form" and pub >= cutoff_365d:
                longform_wh_365d += wh
            if ctype == "short" and pub >= cutoff_90d:
                shorts_views_90d += views
            if pub >= cutoff_28d:
                subs_gained_28d += sg
                if ctype == "long_form":
                    longform_wh_28d += wh
                    longform_views_28d += views
                elif ctype == "short":
                    shorts_views_28d += views

        wh_pace = round(longform_wh_28d / 28.0, 2)
        shorts_pace = round(shorts_views_28d / 28.0, 1)
        subs_pace = round(subs_gained_28d / 28.0, 2)

        est_days_subs = _estimate_days_remaining(float(subs), 1000.0, subs_pace)
        est_days_wh = _estimate_days_remaining(longform_wh_365d, 4000.0, wh_pace)
        est_days_shorts = _estimate_days_remaining(
            float(shorts_views_90d), 10_000_000.0, shorts_pace
        )

        ypp_eligible = subs >= 1000 and (
            longform_wh_365d >= 4000.0 or shorts_views_90d >= 10_000_000
        )

        # Monthly (30d) run-rate AdSense estimate using realistic gaming RPMs:
        # Shorts $0.04-$0.10 per 1k views; Long-form $2.00-$5.00 per 1k views.
        monthly_shorts = shorts_views_28d * (30.0 / 28.0)
        monthly_longform = longform_views_28d * (30.0 / 28.0)
        rev_low = round((monthly_shorts / 1000.0) * 0.04 + (monthly_longform / 1000.0) * 2.00, 2)
        rev_high = round((monthly_shorts / 1000.0) * 0.10 + (monthly_longform / 1000.0) * 5.00, 2)

        progress_list.append(
            YppChannelProgressOut(
                channel_id=cid,
                channel_name=ch["name"],
                subscribers=subs,
                subscribers_target=1000,
                longform_watch_hours_365d=round(longform_wh_365d, 2),
                watch_hours_target=4000.0,
                shorts_views_90d=shorts_views_90d,
                shorts_views_target=10_000_000,
                longform_views_28d=longform_views_28d,
                shorts_views_28d=shorts_views_28d,
                watch_hours_pace_28d_per_day=wh_pace,
                shorts_views_pace_28d_per_day=shorts_pace,
                subs_pace_28d_per_day=subs_pace,
                est_days_to_1k_subs=est_days_subs,
                est_days_to_ypp_watch_hours=est_days_wh,
                est_days_to_ypp_shorts=est_days_shorts,
                ypp_eligible=ypp_eligible,
                est_monthly_revenue_low_usd=rev_low,
                est_monthly_revenue_high_usd=rev_high,
            )
        )

    tier_label, next_milestone = _sponsor_readiness_tier(combined_28d_views)
    response = MonetizationResponse(
        channels=progress_list,
        combined_monthly_views_28d=combined_28d_views,
        sponsor_readiness_tier=tier_label,
        sponsor_next_milestone_views=next_milestone,
    )
    if use_cache:
        db.cache_set(cache_key, response, expected_version=cache_ver)
    return response


def get_compilation_candidates(
    db: Database,
    *,
    channel_id: str | None = None,
    min_views: int = 500,
    limit: int = 20,
    exclude_compiled: bool = True,
    date_range: DateRangeFilter = "90d",
    now: datetime | None = None,
) -> CompilationCandidatesResponse:
    """Return top-performing YouTube Shorts eligible for bundling into 8-12 min long-form compilations."""
    videos = get_enriched_videos(
        db,
        channel_id=None if channel_id == "all" else channel_id,
        platform="youtube",
        content_type="short",
        date_range=date_range,
        include_sparklines=False,
        now=now,
    )
    filtered: list[VideoRowOut] = []
    for v in videos:
        if v.views < min_views:
            continue
        if exclude_compiled and v.tags.get("compiled_into"):
            continue
        filtered.append(v)

    filtered.sort(
        key=lambda v: (
            v.outlier_score or 0.0,
            v.viewed_pct or 0.0,
            v.views,
        ),
        reverse=True,
    )
    out = [
        CompilationCandidateOut(
            video_id=v.video_id,
            channel_id=v.channel_id,
            channel_name=v.channel_name,
            title=v.title,
            published_at=v.published_at,
            duration_seconds=v.duration_seconds,
            views=v.views,
            likes=v.likes,
            viewed_pct=v.viewed_pct,
            avg_pct_viewed=v.avg_pct_viewed,
            outlier_score=v.outlier_score,
            tags=v.tags,
        )
        for v in filtered[: max(1, limit)]
    ]
    return CompilationCandidatesResponse(
        candidates=out,
        total_available=len(filtered),
    )


def prewarm_overview_cache(db: Database) -> None:
    """Warm default Overview + monetization cache entries so user requests hit memory."""
    channels = db.list_channels()
    if not channels:
        return
    settings = db.get_settings()
    configured = str(settings.get("default_channel_id", "") or "").strip()
    target_channels: list[str | None] = [None]
    if configured and configured != "all" and any(c["id"] == configured for c in channels):
        target_channels.insert(0, configured)
    else:
        default_ch = next(
            (
                c["id"]
                for c in channels
                if re.search(r"\b(main|default)\b", str(c.get("name") or ""), re.IGNORECASE)
                or re.search(r"(main|default)", str(c.get("id") or ""), re.IGNORECASE)
            ),
            channels[0]["id"],
        )
        target_channels.insert(0, default_ch)

    for cid in dict.fromkeys(target_channels):
        get_overview(
            db,
            channel_id=cid,
            platform="all",
            content_type="all",
            date_range="28d",
            include_videos=True,
        )
        get_monetization_progress(db, channel_id=cid)
