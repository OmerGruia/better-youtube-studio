"""Tests for SQLite snapshots, velocity curves, outlier scores, and A/B tag aggregation."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

from backend.analytics import (
    _compute_scoreboard_streak,
    _compute_video_performance_score,
    get_enriched_videos,
    get_experiments,
    get_overview,
    get_video_detail,
)
from backend.database import Database
from backend.models import VideoPerformanceScoreOut, VideoRowOut


def test_zero_demo_data_on_fresh_database(db: Database) -> None:
    assert db.list_channels() == []
    assert get_enriched_videos(db) == []
    overview = get_overview(db)
    assert overview.kpis.total_views == 0
    assert overview.kpis.video_count == 0
    assert overview.daily_trends == []
    assert overview.live_watchlist == []


def test_outlier_score_badges_and_velocity_curve(db: Database) -> None:
    now = datetime(2026, 11, 20, 12, 0, 0, tzinfo=timezone.utc)
    db.upsert_channel("ch-1", "Test Shorts Channel", add_source_type="csv")

    # 4 baseline Shorts around 10,000 views, 1 breakout at 32,000 (3.2x), 1 flatlined at 2,500 (0.25x)
    samples = [
        ("vid_base_1", 9000, 120, 74.0, 108.0, "tight"),
        ("vid_base_2", 10000, 144, 72.0, 102.0, "tight"),
        ("vid_base_3", 11000, 168, 70.0, 99.0, "wide"),
        ("vid_breakout", 32000, 10, 86.5, 134.0, "tight"),
        ("vid_flat", 2500, 36, 48.0, 62.0, "wide"),
    ]
    for vid, views, age_h, vvsa, avg_pct, framing in samples:
        pub = (now - timedelta(hours=age_h)).isoformat()
        db.upsert_video(
            video_id=vid,
            channel_id="ch-1",
            title=f"Short {vid}",
            published_at=pub,
            duration_seconds=42,
            content_type="short",
            views=views,
            likes=int(views * 0.06),
            comments=int(views * 0.005),
            watch_time_hours=round(views * 0.011, 2),
            subs_gained=int(views * 0.002),
            viewed_pct=vvsa,
            avg_pct_viewed=avg_pct,
            record_snapshot=False,
        )
        db.set_video_tags(vid, {"framing": framing})

    # Record velocity snapshots for vid_breakout at 1h, 6h, 10h post-publish
    pub_breakout = now - timedelta(hours=10)
    for h_offset, v_count in [(1, 2200), (6, 15000), (10, 32000)]:
        db.upsert_video(
            video_id="vid_breakout",
            channel_id="ch-1",
            title="Short vid_breakout",
            views=v_count,
            record_snapshot=True,
            snapshot_time=(pub_breakout + timedelta(hours=h_offset)).isoformat(),
        )

    rows = get_enriched_videos(db, content_type="short", date_range="28d", now=now)
    by_id = {r.video_id: r for r in rows}

    # Mature (>=24h) median of [2500, 9000, 10000, 11000] = 9500 (vid_breakout is 10h old)
    assert by_id["vid_breakout"].outlier_score == 3.37
    assert by_id["vid_breakout"].status_badge == "breakout"
    assert by_id["vid_breakout"].loop_pct == 34.0
    assert by_id["vid_breakout"].swiped_away_pct == 13.5
    assert by_id["vid_breakout"].views_per_hour is not None
    assert by_id["vid_breakout"].views_per_hour > 0

    assert by_id["vid_flat"].outlier_score == 0.26
    assert by_id["vid_flat"].status_badge == "flatlined"

    detail = get_video_detail(db, "vid_breakout", now=now)
    assert detail is not None
    assert detail.milestones.views_1h == 2200
    assert detail.milestones.views_6h == 15000
    assert len(detail.velocity_curve) == 3

    # Overview <24h watchlist should include vid_breakout (10h old) and not vid_flat (36h old)
    overview = get_overview(db, content_type="short", date_range="28d", now=now)
    watch_ids = [v.video_id for v in overview.live_watchlist]
    assert "vid_breakout" in watch_ids
    assert "vid_flat" not in watch_ids
    assert overview.kpis.breakout_count == 1

    # Experiments aggregation by `framing`
    exp = get_experiments(db, tag_key="framing", content_type="short", now=now)
    assert exp.selected_key == "framing"
    assert exp.available_keys == ["framing"]
    variants = {v.tag_value: v for v in exp.variants}
    assert variants["tight"].video_count == 3
    assert variants["wide"].video_count == 2
    assert variants["tight"].avg_views > variants["wide"].avg_views
    assert variants["tight"].avg_viewed_pct is not None
    assert variants["tight"].avg_viewed_pct > variants["wide"].avg_viewed_pct


def test_lagging_view_count_never_overwrites_or_sawtooths_velocity_curve(
    db: Database,
) -> None:
    db.upsert_channel("ch_live", "Live Channel")
    now = datetime(2026, 11, 27, 14, 0, 0, tzinfo=timezone.utc)
    pub = now - timedelta(hours=2)

    # 1. Earlier lagging externalViewCount snapshot at 86m
    db.upsert_video(
        video_id="short_live",
        channel_id="ch_live",
        title="Fresh Short",
        published_at=pub.isoformat(),
        content_type="short",
        views=422,
        source="studio_session",
        snapshot_time=(pub + timedelta(minutes=86)).isoformat(),
    )
    # 2. Realtime hub_overview sync at 90m + backfilled smooth realtime history
    db.upsert_video(
        video_id="short_live",
        channel_id="ch_live",
        title="Fresh Short",
        published_at=pub.isoformat(),
        content_type="short",
        views=601,
        source="studio_session",
        snapshot_time=(pub + timedelta(minutes=90)).isoformat(),
    )
    db.upsert_historical_snapshots(
        "short_live",
        "ch_live",
        [
            ((pub + timedelta(minutes=60)).isoformat(), 192),
            ((pub + timedelta(minutes=75)).isoformat(), 462),
            ((pub + timedelta(minutes=85)).isoformat(), 566),
            ((pub + timedelta(minutes=90)).isoformat(), 601),
        ],
        source="studio_session_history",
    )
    # 3. Subsequent live lagging externalViewCount (snapshot_time=None) must NOT overwrite 601
    db.upsert_video(
        video_id="short_live",
        channel_id="ch_live",
        title="Fresh Short",
        published_at=pub.isoformat(),
        content_type="short",
        views=492,
        source="studio_session",
    )
    mid_detail = get_video_detail(db, "short_live", now=now)
    assert mid_detail is not None
    assert mid_detail.views == 601

    # 4. Newer realtime pull reaches 926
    db.upsert_video(
        video_id="short_live",
        channel_id="ch_live",
        title="Fresh Short",
        published_at=pub.isoformat(),
        content_type="short",
        views=926,
        source="studio_session",
        snapshot_time=(pub + timedelta(minutes=112)).isoformat(),
    )

    detail = get_video_detail(db, "short_live", now=now)
    assert detail is not None
    assert detail.views == 926
    curve_views = [p.views for p in detail.velocity_curve]
    # Strictly non-decreasing — no 566 -> 422 or 601 -> 492 dips
    assert curve_views == sorted(curve_views)
    assert 422 not in curve_views
    assert 492 not in curve_views
    assert curve_views[-1] == 926


def test_low_view_videos_excluded_from_rate_metrics(db: Database) -> None:
    db.upsert_channel("ch_noise", "Noise Guard Channel", add_source_type="studio_session")
    now = datetime(2026, 11, 29, 12, 0, tzinfo=timezone.utc)

    # Two real videos (>= 100 views)
    db.upsert_video(
        video_id="real_1",
        channel_id="ch_noise",
        title="Real Short 1",
        published_at=(now - timedelta(days=2)).isoformat(),
        content_type="short",
        views=1200,
        likes=60,
        viewed_pct=40.0,
        avg_pct_viewed=70.0,
        ctr_pct=4.0,
        avd_seconds=14.0,
    )
    db.upsert_video(
        video_id="real_2",
        channel_id="ch_noise",
        title="Real Short 2",
        published_at=(now - timedelta(days=1)).isoformat(),
        content_type="short",
        views=800,
        likes=40,
        viewed_pct=50.0,
        avg_pct_viewed=80.0,
        ctr_pct=6.0,
        avd_seconds=16.0,
    )
    # Two throttled / low-view videos (< 100 views) with extreme noisy rates
    db.upsert_video(
        video_id="tiny_1",
        channel_id="ch_noise",
        title="Throttled 2-view Short",
        published_at=(now - timedelta(hours=18)).isoformat(),
        content_type="short",
        views=2,
        likes=2,
        viewed_pct=100.0,
        avg_pct_viewed=101.0,
        ctr_pct=0.0,
        avd_seconds=21.0,
    )
    db.upsert_video(
        video_id="tiny_2",
        channel_id="ch_noise",
        title="Throttled 20-view Short",
        published_at=(now - timedelta(hours=10)).isoformat(),
        content_type="short",
        views=20,
        likes=10,
        viewed_pct=30.0,
        avg_pct_viewed=101.4,
        ctr_pct=0.0,
        avd_seconds=22.0,
    )
    for vid in ("real_1", "real_2", "tiny_1", "tiny_2"):
        db.set_video_tags(vid, {"pipeline": "v2"})

    # Default min_views_for_rate_metrics = 100
    ov = get_overview(db, channel_id="ch_noise", date_range="28d", now=now)
    assert ov.kpis.video_count == 4
    assert ov.kpis.total_views == 2022
    assert ov.kpis.rate_metrics_min_views == 100
    assert ov.kpis.rate_metrics_sample_count == 2
    assert ov.kpis.rate_metrics_excluded_count == 2
    assert ov.kpis.avg_pct_viewed == 75.0
    assert ov.kpis.avg_viewed_pct == 45.0
    assert ov.kpis.avg_ctr_pct == 5.0
    assert ov.kpis.avg_avd_seconds == 15.0
    assert ov.kpis.platform_breakdown[0].avg_pct_viewed == 75.0
    assert {v.video_id for v in ov.top_performers} == {"real_1", "real_2"}

    # Experiments rate metrics also protected while keeping total video_count and reach
    exp = get_experiments(db, tag_key="pipeline", channel_id="ch_noise", now=now)
    assert exp.min_views_for_rate_metrics == 100
    v2 = exp.variants[0]
    assert v2.video_count == 4
    assert v2.qualified_video_count == 2
    assert v2.total_views == 2022
    assert v2.avg_pct_viewed == 75.0
    assert v2.avg_viewed_pct == 45.0
    assert v2.avg_ctr_pct == 5.0
    assert v2.avg_avd_seconds == 15.0
    assert v2.avg_likes_per_view_pct == 5.0

    # Setting threshold to 0 restores raw unfiltered averages
    db.update_settings({"min_views_for_rate_metrics": "0"})
    ov_raw = get_overview(db, channel_id="ch_noise", date_range="28d", now=now)
    assert ov_raw.kpis.rate_metrics_min_views == 0
    assert ov_raw.kpis.rate_metrics_sample_count == 4
    assert ov_raw.kpis.rate_metrics_excluded_count == 0
    assert ov_raw.kpis.avg_pct_viewed == 88.1


def test_studio_short_and_live_views_preserved_on_api_and_csv_upserts(db: Database) -> None:
    db.upsert_channel("ch_short", "Shorts Channel", add_source_type="studio_session")
    db.upsert_video(
        video_id="short_90s",
        channel_id="ch_short",
        title="90s Short",
        duration_seconds=90,
        content_type="short",
        views=5000,
        source="studio_session",
    )

    # Heuristic API sync (<=60s) must not downgrade Studio-verified Short to long_form
    db.upsert_video(
        video_id="short_90s",
        channel_id="ch_short",
        title="90s Short",
        duration_seconds=90,
        content_type="long_form",
        views=4900,
        source="youtube_api",
    )
    with db.connection() as conn:
        row = conn.execute("SELECT * FROM videos WHERE video_id = ?", ("short_90s",)).fetchone()
    assert row is not None
    assert row["content_type"] == "short"
    assert row["views"] == 5000

    # Older CSV import must not roll back views or downgrade studio_session source
    db.upsert_video(
        video_id="short_90s",
        channel_id="ch_short",
        title="90s Short",
        duration_seconds=90,
        content_type="long_form",
        views=3200,
        source="csv",
    )
    with db.connection() as conn:
        row = conn.execute("SELECT * FROM videos WHERE video_id = ?", ("short_90s",)).fetchone()
    assert row is not None
    assert row["content_type"] == "short"
    assert row["views"] == 5000
    assert row["source"] == "studio_session"


def test_csv_importer_rejects_all_channel_id(db: Database) -> None:
    import pytest
    from backend.providers.csv_importer import import_studio_files

    with pytest.raises(ValueError, match="cannot be 'all'"):
        import_studio_files(db, [("Table data.csv", b"Content,Views\nabc,10\n")], channel_id="all")


def test_persist_provider_result_skips_deleted_channel(db: Database) -> None:
    from backend.providers.base import NormalizedChannel, NormalizedVideo, ProviderSyncResult
    from backend.services.sync_service import SyncService

    svc = SyncService(db)
    res = ProviderSyncResult(
        provider="studio_session",
        channel=NormalizedChannel(channel_id="ch_deleted", name="Gone Channel"),
        videos=[NormalizedVideo(video_id="v_gone", channel_id="ch_deleted", title="Gone", views=10)],
    )
    updated, snaps = svc._persist_provider_result("ch_deleted", res)
    assert (updated, snaps) == (0, 0)
    assert db.get_channel("ch_deleted") is None
    with db.connection() as conn:
        assert conn.execute("SELECT 1 FROM videos WHERE video_id = ?", ("v_gone",)).fetchone() is None


def test_overview_views_last_24h(db: Database) -> None:
    now = datetime(2026, 3, 15, 12, 0, tzinfo=timezone.utc)
    db.upsert_channel("ch_24h", "24h Test Channel", add_source_type="studio_session")

    def _insert_snap(video_id: str, captured_at: str, views: int, source: str = "studio_session") -> None:
        with db.connection() as conn:
            conn.execute(
                "INSERT INTO video_snapshots (video_id, channel_id, captured_at, source, views) VALUES (?, ?, ?, ?, ?)",
                (video_id, "ch_24h", captured_at, source, views),
            )

    # 1. Video published within last 24h -> all views count (even if first snapshot was higher than 0)
    db.upsert_video(
        video_id="v_fresh",
        channel_id="ch_24h",
        title="Fresh Short",
        published_at=(now - timedelta(hours=4)).isoformat(),
        content_type="short",
        views=350,
        record_snapshot=False,
    )
    _insert_snap("v_fresh", (now - timedelta(hours=2)).isoformat(), 200)
    _insert_snap("v_fresh", (now - timedelta(minutes=10)).isoformat(), 350)

    # 2. Older video (outside 7d date_range!) with pre-24h snapshots including a sawtooth dip
    db.upsert_video(
        video_id="v_catalog",
        channel_id="ch_24h",
        title="Catalog Short",
        published_at=(now - timedelta(days=40)).isoformat(),
        content_type="short",
        views=1500,
        record_snapshot=False,
    )
    _insert_snap(
        "v_catalog",
        (now - timedelta(hours=26)).isoformat(),
        1200,
        source="studio_session_history",
    )
    # Lagging lower snapshot before cutoff must not inflate 24h delta
    _insert_snap(
        "v_catalog",
        (now - timedelta(hours=24, minutes=5)).isoformat(),
        1150,
        source="studio_session",
    )
    _insert_snap(
        "v_catalog",
        (now - timedelta(hours=1)).isoformat(),
        1500,
        source="studio_session",
    )

    # 3. Long-form video with views gained only inside 24h (no pre-24h baseline)
    db.upsert_video(
        video_id="v_long",
        channel_id="ch_24h",
        title="Long Video",
        published_at=(now - timedelta(days=10)).isoformat(),
        content_type="long_form",
        views=580,
        record_snapshot=False,
    )
    _insert_snap("v_long", (now - timedelta(hours=12)).isoformat(), 500)
    _insert_snap("v_long", (now - timedelta(hours=1)).isoformat(), 580)

    # All content types, even with date_range='7d' (catalog video still contributes its 300 24h views)
    ov_all = get_overview(db, channel_id="ch_24h", date_range="7d", now=now)
    assert ov_all.kpis.views_last_24h == 350 + 300 + 80

    # Content type filter applies to views_last_24h
    ov_shorts = get_overview(
        db, channel_id="ch_24h", content_type="short", date_range="7d", now=now
    )
    assert ov_shorts.kpis.views_last_24h == 350 + 300

    ov_long = get_overview(
        db, channel_id="ch_24h", content_type="long_form", date_range="7d", now=now
    )
    assert ov_long.kpis.views_last_24h == 80


def test_video_min_published_date_cap_and_null_sort_order(db: Database) -> None:
    db.upsert_channel("ch_cap", "Cap Channel")
    db.upsert_video(
        video_id="v_old",
        channel_id="ch_cap",
        title="Old Video",
        published_at="2026-10-15T12:00:00+00:00",
        views=500,
    )
    db.upsert_video(
        video_id="v_new",
        channel_id="ch_cap",
        title="New Video",
        published_at="2026-11-10T12:00:00+00:00",
        views=400,
    )
    db.upsert_video(
        video_id="v_nodate",
        channel_id="ch_cap",
        title="Dateless Video",
        published_at=None,
        views=300,
    )

    # Without cap: dateless video sorts LAST, not first
    all_vids = get_enriched_videos(db, channel_id="ch_cap", date_range="all")
    assert [v.video_id for v in all_vids] == ["v_new", "v_old", "v_nodate"]

    # With editable Nov 1 2026 cap: only videos on/after 2026-11-01 appear
    db.update_settings({"video_min_published_date": "2026-11-01"})
    capped = get_enriched_videos(db, channel_id="ch_cap", date_range="all")
    assert [v.video_id for v in capped] == ["v_new"]


def test_views_24h_breakdown_respects_min_published_date_and_sorts(db: Database) -> None:
    db.upsert_channel("ch_bd", "Breakdown Channel", platform="youtube")
    now = datetime(2026, 12, 4, 12, 0, tzinfo=timezone.utc)

    def _snap(video_id: str, captured_at: str, views: int) -> None:
        with db.connection() as conn:
            conn.execute(
                "INSERT INTO video_snapshots (video_id, channel_id, captured_at, source, views) VALUES (?, ?, ?, ?, ?)",
                (video_id, "ch_bd", captured_at, "studio_session", views),
            )

    # Pre-cutoff video that gained 500 views in last 24h -> excluded once video_min_published_date is set
    db.upsert_video(
        video_id="v_pre_cap",
        channel_id="ch_bd",
        title="Pre-Cap Catalog",
        published_at="2026-10-15T12:00:00+00:00",
        content_type="short",
        views=1500,
        record_snapshot=False,
    )
    _snap("v_pre_cap", (now - timedelta(hours=30)).isoformat(), 1000)
    _snap("v_pre_cap", (now - timedelta(hours=1)).isoformat(), 1500)

    # Dateless video with 24h gain -> excluded once video_min_published_date is set
    db.upsert_video(
        video_id="v_nodate_bd",
        channel_id="ch_bd",
        title="Dateless Video",
        published_at=None,
        content_type="short",
        views=400,
        record_snapshot=False,
    )
    _snap("v_nodate_bd", (now - timedelta(hours=30)).isoformat(), 300)
    _snap("v_nodate_bd", (now - timedelta(hours=1)).isoformat(), 400)

    # Eligible video A: gained 75 views in 24h
    db.upsert_video(
        video_id="v_a",
        channel_id="ch_bd",
        title="Video A",
        published_at="2026-11-20T12:00:00+00:00",
        content_type="short",
        views=275,
        record_snapshot=False,
    )
    _snap("v_a", (now - timedelta(hours=26)).isoformat(), 200)
    _snap("v_a", (now - timedelta(hours=1)).isoformat(), 275)

    # Eligible video B: published within last 24h, 25 views
    db.upsert_video(
        video_id="v_b",
        channel_id="ch_bd",
        title="Video B",
        published_at=(now - timedelta(hours=5)).isoformat(),
        content_type="long_form",
        views=25,
        record_snapshot=False,
    )

    # Eligible video C: 0 views gained in 24h -> omitted from breakdown
    db.upsert_video(
        video_id="v_zero",
        channel_id="ch_bd",
        title="Flat Video",
        published_at="2026-11-18T12:00:00+00:00",
        content_type="short",
        views=100,
        record_snapshot=False,
    )
    _snap("v_zero", (now - timedelta(hours=30)).isoformat(), 100)
    _snap("v_zero", (now - timedelta(hours=1)).isoformat(), 100)

    db.update_settings({"video_min_published_date": "2026-11-01"})
    ov = get_overview(db, channel_id="ch_bd", date_range="28d", now=now)

    assert ov.kpis.views_last_24h == 100
    assert [item.video_id for item in ov.views_24h_breakdown] == ["v_a", "v_b"]
    assert sum(item.views_gained_24h for item in ov.views_24h_breakdown) == ov.kpis.views_last_24h
    assert ov.views_24h_breakdown[0].views_gained_24h == 75
    assert ov.views_24h_breakdown[0].share_pct == 75.0
    assert ov.views_24h_breakdown[1].views_gained_24h == 25
    assert ov.views_24h_breakdown[1].share_pct == 25.0


def test_upsert_video_preserves_real_title_over_video_id_placeholder(db: Database) -> None:
    db.upsert_channel("ch_title", "Title Channel")
    db.upsert_video(
        video_id="OqsOCLwJXZw",
        channel_id="ch_title",
        title="Real GTA 6 Short Title",
        views=100,
    )
    # Subsequent analytics-only upsert passing video_id as title must not clobber real title
    db.upsert_video(
        video_id="OqsOCLwJXZw",
        channel_id="ch_title",
        title="OqsOCLwJXZw",
        views=250,
    )
    with db.connection() as conn:
        row = conn.execute(
            "SELECT title, views FROM videos WHERE video_id = ?", ("OqsOCLwJXZw",)
        ).fetchone()
    assert row is not None
    assert row["title"] == "Real GTA 6 Short Title"
    assert row["views"] == 250


def _make_video_row(
    *,
    video_id: str,
    content_type: str = "short",
    views: int = 1000,
    age_hours: float | None = 48.0,
    outlier_score: float | None = 1.0,
    viewed_pct: float | None = None,
    ctr_pct: float | None = None,
    avg_pct_viewed: float | None = None,
    published_at: str | None = None,
) -> VideoRowOut:
    return VideoRowOut(
        video_id=video_id,
        channel_id="ch_score",
        channel_name="Score Channel",
        title=f"Video {video_id}",
        published_at=published_at,
        age_hours=age_hours,
        content_type=content_type,  # type: ignore[arg-type]
        views=views,
        likes=10,
        comments=1,
        shares=0,
        watch_time_hours=1.0,
        subs_gained=0,
        outlier_score=outlier_score,
        viewed_pct=viewed_pct,
        ctr_pct=ctr_pct,
        avg_pct_viewed=avg_pct_viewed,
    )


def test_video_performance_score_breakout_vs_weak_short() -> None:
    now = datetime(2026, 12, 7, 12, 0, 0, tzinfo=timezone.utc)
    pub_recent = (now - timedelta(days=5)).isoformat()

    peers = [
        _make_video_row(
            video_id=f"p{i}",
            views=1000 * (i + 1),
            outlier_score=0.8 + 0.2 * i,
            viewed_pct=55.0 + i * 3.0,
            avg_pct_viewed=72.0 + i * 4.0,
            published_at=pub_recent,
        )
        for i in range(4)
    ]
    breakout = _make_video_row(
        video_id="short_breakout",
        views=12000,
        age_hours=72.0,
        outlier_score=4.5,
        viewed_pct=78.0,
        avg_pct_viewed=105.0,
        published_at=pub_recent,
    )
    weak = _make_video_row(
        video_id="short_weak",
        views=300,
        age_hours=72.0,
        outlier_score=0.3,
        viewed_pct=30.0,
        avg_pct_viewed=40.0,
        published_at=pub_recent,
    )
    cohort = peers + [breakout, weak]

    b_res = _compute_video_performance_score(breakout, cohort, min_views=100, breakout_threshold=1.8, now=now)
    assert b_res.status == "scored"
    assert b_res.verdict == "Breakout"
    assert b_res.score is not None and b_res.score >= 7.5
    assert b_res.cohort_size == 6
    assert "Strongest:" in b_res.diagnostic

    w_res = _compute_video_performance_score(weak, cohort, min_views=100, breakout_threshold=1.8, now=now)
    assert w_res.status == "scored"
    assert w_res.verdict == "Weak"
    assert w_res.score is not None and w_res.score < 3.8
    assert "Main lever:" in w_res.diagnostic


def test_video_performance_score_early_age_weights() -> None:
    now = datetime(2026, 12, 7, 12, 0, 0, tzinfo=timezone.utc)
    pub_recent = (now - timedelta(hours=10)).isoformat()

    early = _make_video_row(
        video_id="early_short",
        views=500,
        age_hours=10.0,
        outlier_score=1.2,
        viewed_pct=65.0,
        avg_pct_viewed=90.0,
        published_at=pub_recent,
    )
    mature = _make_video_row(
        video_id="mature_short",
        views=500,
        age_hours=48.0,
        outlier_score=1.2,
        viewed_pct=65.0,
        avg_pct_viewed=90.0,
        published_at=(now - timedelta(days=2)).isoformat(),
    )

    early_res = _compute_video_performance_score(early, [early], min_views=100, now=now)
    assert early_res.age_weighted_early is True
    assert {p.key: p.weight_pct for p in early_res.pillars} == {"reach": 20, "hook": 40, "hold": 40}

    mature_res = _compute_video_performance_score(mature, [mature], min_views=100, now=now)
    assert mature_res.age_weighted_early is False
    assert {p.key: p.weight_pct for p in mature_res.pillars} == {"reach": 40, "hook": 30, "hold": 30}


def test_video_performance_score_guard_states() -> None:
    now = datetime(2026, 12, 7, 12, 0, 0, tzinfo=timezone.utc)

    too_early = _make_video_row(
        video_id="too_early",
        views=40,
        age_hours=1.5,
        outlier_score=0.1,
        viewed_pct=50.0,
        avg_pct_viewed=70.0,
        published_at=(now - timedelta(hours=1, minutes=30)).isoformat(),
    )
    te_res = _compute_video_performance_score(too_early, [too_early], min_views=100, now=now)
    assert te_res.status == "too_early"
    assert te_res.verdict == "Too Early"
    assert te_res.score is None
    assert len(te_res.pillars) == 3

    not_seeded = _make_video_row(
        video_id="not_seeded",
        views=40,
        age_hours=12.0,
        outlier_score=0.1,
        viewed_pct=50.0,
        avg_pct_viewed=70.0,
        published_at=(now - timedelta(hours=12)).isoformat(),
    )
    ns_res = _compute_video_performance_score(not_seeded, [not_seeded], min_views=100, now=now)
    assert ns_res.status == "not_seeded"
    assert ns_res.verdict == "Not Seeded"
    assert ns_res.score is None
    assert len(ns_res.pillars) == 3


def test_video_performance_score_long_form_targets(db: Database) -> None:
    now = datetime(2026, 12, 7, 12, 0, 0, tzinfo=timezone.utc)
    db.upsert_channel("ch_lf", "Long Form Channel")
    for idx, views in enumerate([1000, 1200, 1100]):
        db.upsert_video(
            video_id=f"lf_peer_{idx}",
            channel_id="ch_lf",
            title=f"LF Peer {idx}",
            published_at=(now - timedelta(days=10 + idx)).isoformat(),
            content_type="long_form",
            views=views,
            ctr_pct=4.5,
            avg_pct_viewed=32.0,
        )
    db.upsert_video(
        video_id="lf_target",
        channel_id="ch_lf",
        title="LF Strong Video",
        published_at=(now - timedelta(days=3)).isoformat(),
        content_type="long_form",
        views=3000,
        ctr_pct=7.2,
        avg_pct_viewed=48.0,
    )

    detail = get_video_detail(db, "lf_target", now=now)
    assert detail is not None
    assert detail.performance_score is not None
    ps = detail.performance_score
    assert ps.status == "scored"
    assert ps.verdict == "Breakout"
    by_key = {p.key: p for p in ps.pillars}
    assert by_key["hook"].target_display == "≥6%"
    assert by_key["hook"].value_display == "7.2%"
    assert by_key["hold"].target_display == "≥40%"
    assert by_key["hold"].value_display == "48.0%"


def _make_streak_video(
    video_id: str,
    *,
    status: str = "scored",
    score: float | None = 6.0,
) -> VideoRowOut:
    return VideoRowOut(
        video_id=video_id,
        channel_id="ch_streak",
        channel_name="Streak Channel",
        title=video_id,
        content_type="short",
        views=1000,
        likes=10,
        comments=1,
        shares=0,
        watch_time_hours=1.0,
        subs_gained=1,
        performance_score=VideoPerformanceScoreOut(
            score=score,
            status=status,  # type: ignore[arg-type]
            verdict="Strong",
            diagnostic="test",
        ),
    )


def test_enriched_videos_populates_performance_score(db: Database) -> None:
    now = datetime(2026, 12, 7, 12, 0, 0, tzinfo=timezone.utc)
    db.upsert_channel("ch_ps", "Perf Score Channel")
    db.upsert_video(
        video_id="ps_recent_early",
        channel_id="ch_ps",
        title="Brand New",
        published_at=(now - timedelta(hours=1)).isoformat(),
        content_type="short",
        views=20,
    )
    db.upsert_video(
        video_id="ps_scored",
        channel_id="ch_ps",
        title="Scored Video",
        published_at=(now - timedelta(days=2)).isoformat(),
        content_type="short",
        views=4000,
        viewed_pct=76.0,
        avg_pct_viewed=92.0,
    )

    rows = get_enriched_videos(db, channel_id="ch_ps", date_range="28d", now=now)
    by_id = {r.video_id: r for r in rows}
    assert by_id["ps_recent_early"].performance_score is not None
    assert by_id["ps_recent_early"].performance_score.status == "too_early"
    assert by_id["ps_scored"].performance_score is not None
    assert by_id["ps_scored"].performance_score.status == "scored"
    assert by_id["ps_scored"].performance_score.score is not None


def test_compute_scoreboard_streak_logic() -> None:
    videos_newest_first = [
        _make_streak_video("v_too_early", status="too_early", score=None),
        _make_streak_video("v_hit_1", status="scored", score=7.8),
        _make_streak_video("v_hit_2", status="scored", score=5.5),
        _make_streak_video("v_break_low", status="scored", score=5.4),
        _make_streak_video("v_old_hit_1", status="scored", score=8.1),
        _make_streak_video("v_old_hit_2", status="scored", score=6.4),
        _make_streak_video("v_old_hit_3", status="scored", score=5.9),
        _make_streak_video("v_not_seeded", status="not_seeded", score=None),
        _make_streak_video("v_oldest_hit", status="scored", score=7.0),
    ]
    streak = _compute_scoreboard_streak(videos_newest_first, threshold=5.5)
    assert streak.current_streak == 2
    assert streak.best_streak == 3
    assert streak.threshold == 5.5


def test_overview_scoreboard_streak_ignores_date_range_clipping(db: Database) -> None:
    now = datetime(2026, 12, 7, 12, 0, 0, tzinfo=timezone.utc)
    db.upsert_channel("ch_ov_streak", "Overview Streak Channel")
    # 2 hits within 7d + 2 hits older than 7d (10d and 14d ago)
    for idx, days_ago in enumerate([1, 3, 10, 14]):
        db.upsert_video(
            video_id=f"ov_s_{idx}",
            channel_id="ch_ov_streak",
            title=f"Strong Video {idx}",
            published_at=(now - timedelta(days=days_ago)).isoformat(),
            content_type="short",
            views=5000,
            viewed_pct=78.0,
            avg_pct_viewed=95.0,
        )

    ov_7d = get_overview(db, channel_id="ch_ov_streak", date_range="7d", now=now)
    assert ov_7d.scoreboard_streak is not None
    assert ov_7d.scoreboard_streak.current_streak == 4
    assert ov_7d.scoreboard_streak.best_streak == 4








