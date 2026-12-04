"""YouTube Studio CSV & ZIP importer (Table data.csv, Totals.csv, Chart data.csv)."""

from __future__ import annotations

import csv
import io
import re
import zipfile
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from backend.database import Database
from backend.providers.base import NormalizedDailyMetric, NormalizedVideo


def _slugify(text: str) -> str:
    slug = re.sub(r"[^a-zA-Z0-9]+", "-", text.strip().lower()).strip("-")
    return slug[:48] or "studio-channel"


def _norm_header(header: str) -> str:
    return re.sub(r"\s+", " ", header.strip().lower().replace("\ufeff", ""))


def _parse_int(value: str | None) -> int | None:
    if value is None:
        return None
    cleaned = value.strip().replace(",", "").replace(" ", "")
    if cleaned in ("", "-", "--", "—", "N/A", "n/a"):
        return None
    try:
        return int(round(float(cleaned)))
    except ValueError:
        return None


def _parse_float(value: str | None) -> float | None:
    if value is None:
        return None
    cleaned = value.strip().replace(",", "").replace("%", "").replace(" ", "")
    if cleaned in ("", "-", "--", "—", "N/A", "n/a"):
        return None
    try:
        return float(cleaned)
    except ValueError:
        return None


def _parse_duration_seconds(value: str | None) -> int | None:
    if value is None:
        return None
    raw = value.strip()
    if raw in ("", "-", "--", "—", "N/A"):
        return None
    if ":" in raw:
        parts = raw.split(":")
        try:
            nums = [int(float(p)) for p in parts]
        except ValueError:
            return None
        if len(nums) == 3:
            return nums[0] * 3600 + nums[1] * 60 + nums[2]
        if len(nums) == 2:
            return nums[0] * 60 + nums[1]
        return nums[0]
    try:
        return int(round(float(raw)))
    except ValueError:
        return None


def _parse_publish_time(value: str | None) -> str | None:
    if not value:
        return None
    raw = value.strip()
    if raw in ("", "-", "--", "—"):
        return None
    # Try ISO first
    try:
        iso_candidate = raw[:-1] + "+00:00" if raw.endswith("Z") else raw
        dt = datetime.fromisoformat(iso_candidate)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt.astimezone(timezone.utc).replace(microsecond=0).isoformat()
    except ValueError:
        pass
    for fmt in (
        "%b %d, %Y",
        "%B %d, %Y",
        "%Y-%m-%d %H:%M:%S",
        "%Y-%m-%d",
        "%d %b %Y",
        "%m/%d/%Y",
    ):
        try:
            dt = datetime.strptime(raw, fmt).replace(tzinfo=timezone.utc)
            return dt.replace(microsecond=0).isoformat()
        except ValueError:
            continue
    return None


def _parse_date(value: str | None) -> str | None:
    if not value:
        return None
    raw = value.strip()
    for fmt in ("%Y-%m-%d", "%b %d, %Y", "%m/%d/%Y", "%Y/%m/%d"):
        try:
            return datetime.strptime(raw, fmt).strftime("%Y-%m-%d")
        except ValueError:
            continue
    if re.match(r"^\d{4}-\d{2}-\d{2}", raw):
        return raw[:10]
    return None


def _detect_content_type(
    title: str,
    duration_seconds: int | None,
    viewed_pct: float | None,
    explicit_type: str | None = None,
) -> str:
    if explicit_type:
        low = explicit_type.strip().lower()
        if "short" in low:
            return "short"
        if "long" in low or "video" in low:
            return "long_form"
    if viewed_pct is not None:
        return "short"
    if "#shorts" in title.lower() or "#short" in title.lower():
        return "short"
    if duration_seconds is not None and 0 < duration_seconds <= 60:
        return "short"
    return "long_form"


MAX_UPLOAD_FILES = 20
MAX_UPLOAD_FILE_BYTES = 25 * 1024 * 1024  # 25 MB per uploaded file
MAX_ZIP_MEMBERS = 25
MAX_ZIP_MEMBER_UNCOMPRESSED_BYTES = 25 * 1024 * 1024  # 25 MB per CSV in ZIP
MAX_ZIP_TOTAL_UNCOMPRESSED_BYTES = 50 * 1024 * 1024  # 50 MB total uncompressed per ZIP


def _decode_csv_bytes(raw_bytes: bytes) -> str:
    if raw_bytes.startswith((b"\xff\xfe", b"\xfe\xff")):
        text = raw_bytes.decode("utf-16", errors="replace")
    else:
        text = raw_bytes.decode("utf-8-sig", errors="replace")
    return text.replace("\x00", "")


def _read_zip_member_bounded(zf: zipfile.ZipFile, info: zipfile.ZipInfo, max_bytes: int) -> bytes:
    if info.file_size > max_bytes:
        raise ValueError(f"ZIP entry '{info.filename}' exceeds uncompressed size limit.")
    chunks: list[bytes] = []
    total = 0
    with zf.open(info, "r") as stream:
        while True:
            chunk = stream.read(65536)
            if not chunk:
                break
            total += len(chunk)
            if total > max_bytes:
                raise ValueError(f"ZIP entry '{info.filename}' exceeds uncompressed size limit.")
            chunks.append(chunk)
    return b"".join(chunks)


def _pick(
    row: dict[str, str], candidates: tuple[str, ...], *, allow_substring: bool = False
) -> str | None:
    for key in candidates:
        if key in row and row[key] is not None and row[key].strip() != "":
            return row[key]
    if allow_substring:
        for key in candidates:
            for col, val in row.items():
                if key in col and val is not None and val.strip() != "":
                    return val
    return None


@dataclass
class CsvImportSummary:
    channel_id: str
    channel_name: str
    files_processed: list[str]
    videos_upserted: int
    daily_rows_upserted: int
    snapshots_recorded: int
    warnings: list[str]


def parse_studio_csv_text(
    csv_text: str, channel_id: str, filename: str = "upload.csv"
) -> tuple[list[NormalizedVideo], list[NormalizedDailyMetric], list[str]]:
    """Parse a single YouTube Studio CSV (Table data, Totals, or Chart data)."""
    warnings: list[str] = []
    videos: list[NormalizedVideo] = []
    daily_metrics: list[NormalizedDailyMetric] = []

    try:
        reader = csv.DictReader(io.StringIO(csv_text.lstrip("\ufeff").replace("\x00", "")))
        if not reader.fieldnames:
            warnings.append(f"{filename}: Empty CSV or missing header row.")
            return videos, daily_metrics, warnings

        norm_fields = [_norm_header(f) for f in reader.fieldnames if f]
        header_set = set(norm_fields)

        has_date = any(h == "date" or h.startswith("date") for h in header_set)
        has_content = any(
            h in ("content", "video", "video id", "video_id") for h in header_set
        )

        rows = [
            {_norm_header(k): (v or "").strip() for k, v in raw_row.items() if k is not None}
            for raw_row in reader
        ]
    except csv.Error as exc:
        warnings.append(f"{filename}: Malformed CSV ({exc}).")
        return videos, daily_metrics, warnings

    # Case 1: Totals.csv -> Date + Views/Watch time/Subscribers (no Content/Video ID column)
    if has_date and not has_content:
        for r in rows:
            date_str = _parse_date(_pick(r, ("date",)))
            if not date_str:
                continue
            daily_metrics.append(
                NormalizedDailyMetric(
                    channel_id=channel_id,
                    video_id="__CHANNEL__",
                    date=date_str,
                    views=_parse_int(_pick(r, ("views",))) or 0,
                    watch_time_hours=_parse_float(
                        _pick(r, ("watch time (hours)", "watch time"))
                    )
                    or 0.0,
                    subs_gained=_parse_int(
                        _pick(r, ("subscribers", "subscribers gained"))
                    )
                    or 0,
                    impressions=_parse_int(_pick(r, ("impressions",))),
                    ctr_pct=_parse_float(
                        _pick(r, ("impressions click-through rate (%)", "ctr"))
                    ),
                    viewed_pct=_parse_float(
                        _pick(
                            r,
                            (
                                "viewed (vs. swiped away) (%)",
                                "stayed to watch (%)",
                                "viewed (%)",
                            ),
                        )
                    ),
                    avg_pct_viewed=_parse_float(
                        _pick(r, ("average percentage viewed (%)",))
                    ),
                )
            )
        return videos, daily_metrics, warnings

    # Case 2: Chart data.csv -> Date + Content (video_id) + Views
    if has_date and has_content:
        seen_titles: dict[str, str] = {}
        for r in rows:
            vid = _pick(r, ("content", "video id", "video_id", "video"))
            date_str = _parse_date(_pick(r, ("date",)))
            if not vid or not date_str or vid.lower() == "total":
                continue
            title = _pick(r, ("video title", "title"))
            if title:
                seen_titles[vid] = title
            daily_metrics.append(
                NormalizedDailyMetric(
                    channel_id=channel_id,
                    video_id=vid,
                    date=date_str,
                    views=_parse_int(_pick(r, ("views",))) or 0,
                    watch_time_hours=_parse_float(
                        _pick(r, ("watch time (hours)", "watch time"))
                    )
                    or 0.0,
                    subs_gained=_parse_int(
                        _pick(r, ("subscribers", "subscribers gained"))
                    )
                    or 0,
                    impressions=_parse_int(_pick(r, ("impressions",))),
                    ctr_pct=_parse_float(
                        _pick(r, ("impressions click-through rate (%)", "ctr"))
                    ),
                    viewed_pct=_parse_float(
                        _pick(
                            r,
                            (
                                "viewed (vs. swiped away) (%)",
                                "stayed to watch (%)",
                                "viewed (%)",
                            ),
                        )
                    ),
                    avg_pct_viewed=_parse_float(
                        _pick(r, ("average percentage viewed (%)",))
                    ),
                )
            )
        # Ensure placeholder video records exist if Chart data is uploaded before Table data
        for vid, title in seen_titles.items():
            videos.append(
                NormalizedVideo(
                    video_id=vid,
                    channel_id=channel_id,
                    title=title,
                )
            )
        return videos, daily_metrics, warnings

    # Case 3: Table data.csv -> Content (video_id) + Video title + metrics
    if has_content:
        for r in rows:
            vid = _pick(r, ("content", "video id", "video_id", "video"))
            if not vid or vid.lower() == "total":
                continue
            title = _pick(r, ("video title", "title")) or vid
            duration_sec = _parse_duration_seconds(
                _pick(r, ("duration", "video duration", "duration (seconds)", "length"))
            )
            avd_sec = _parse_duration_seconds(
                _pick(r, ("average view duration", "average view duration (seconds)", "avd"))
            )
            viewed_pct = _parse_float(
                _pick(
                    r,
                    (
                        "viewed (vs. swiped away) (%)",
                        "stayed to watch (%)",
                        "viewed vs. swiped away (%)",
                        "viewed (%)",
                    ),
                )
            )
            swiped_pct = _parse_float(
                _pick(r, ("swiped away (%)", "swiped away"))
            )
            avg_pct_viewed = _parse_float(
                _pick(
                    r,
                    (
                        "average percentage viewed (%)",
                        "average percentage viewed",
                        "avg percentage viewed",
                    ),
                )
            )
            loop_pct = _parse_float(_pick(r, ("loop (%)", "loop rate", "loop rate (%)")))
            explicit_type = _pick(r, ("content type", "type", "format"))
            content_type = _detect_content_type(
                title, duration_sec, viewed_pct, explicit_type
            )

            videos.append(
                NormalizedVideo(
                    video_id=vid,
                    channel_id=channel_id,
                    title=title,
                    published_at=_parse_publish_time(
                        _pick(
                            r,
                            (
                                "video publish time",
                                "publish time",
                                "published at",
                                "published",
                            ),
                        )
                    ),
                    duration_seconds=duration_sec,
                    content_type=content_type,  # type: ignore[arg-type]
                    views=_parse_int(_pick(r, ("views", "engaged views"))),
                    likes=_parse_int(_pick(r, ("likes",))),
                    comments=_parse_int(_pick(r, ("comments added", "comments"))),
                    shares=_parse_int(_pick(r, ("shares",))),
                    watch_time_hours=_parse_float(
                        _pick(r, ("watch time (hours)", "watch time"))
                    ),
                    subs_gained=_parse_int(
                        _pick(r, ("subscribers", "subscribers gained"))
                    ),
                    subs_lost=_parse_int(_pick(r, ("subscribers lost",))),
                    impressions=_parse_int(_pick(r, ("impressions",))),
                    ctr_pct=_parse_float(
                        _pick(r, ("impressions click-through rate (%)", "ctr"))
                    ),
                    avd_seconds=float(avd_sec) if avd_sec is not None else None,
                    avg_pct_viewed=avg_pct_viewed,
                    viewed_pct=viewed_pct,
                    swiped_away_pct=swiped_pct,
                    loop_pct=loop_pct,
                )
            )
        return videos, daily_metrics, warnings

    warnings.append(
        f"{filename}: Unrecognized YouTube Studio CSV headers ({', '.join(norm_fields[:6])})."
    )
    return videos, daily_metrics, warnings


def import_studio_files(
    db: Database,
    files: list[tuple[str, bytes]],
    *,
    channel_id: str | None = None,
    channel_name: str | None = None,
) -> CsvImportSummary:
    """Import one or more YouTube Studio CSV or ZIP exports with deduplicated upserts."""
    resolved_name = (channel_name or "").strip() or "Studio Import"
    resolved_channel_id = (channel_id or "").strip()
    if resolved_channel_id.lower() == "all":
        raise ValueError("channel_id cannot be 'all'.")

    resolved_platform = "youtube"
    if resolved_channel_id:
        existing = db.get_channel(resolved_channel_id)
        if existing:
            resolved_name = existing["name"]
            resolved_platform = str(existing.get("platform") or "youtube")
    else:
        resolved_channel_id = f"csv-{_slugify(resolved_name)}"

    db.upsert_channel(
        resolved_channel_id,
        resolved_name,
        platform=resolved_platform,
        add_source_type="csv",
    )

    expanded_csvs: list[tuple[str, str]] = []
    warnings: list[str] = []

    for filename, raw_bytes in files:
        lower = filename.lower()
        if lower.endswith(".zip"):
            try:
                with zipfile.ZipFile(io.BytesIO(raw_bytes)) as zf:
                    csv_infos = [
                        info
                        for info in zf.infolist()
                        if not info.is_dir()
                        and info.filename.lower().endswith(".csv")
                        and "__MACOSX" not in Path(info.filename).parts
                        and not Path(info.filename).name.startswith("._")
                    ]
                    if len(csv_infos) > MAX_ZIP_MEMBERS:
                        warnings.append(
                            f"{filename}: Archive contains {len(csv_infos)} CSV files (limit {MAX_ZIP_MEMBERS}); skipping archive."
                        )
                        continue
                    total_uncompressed = 0
                    for info in csv_infos:
                        remaining = MAX_ZIP_TOTAL_UNCOMPRESSED_BYTES - total_uncompressed
                        if remaining <= 0:
                            warnings.append(
                                f"{filename}: Total uncompressed ZIP size exceeded 50 MB limit; remaining entries skipped."
                            )
                            break
                        cap = min(MAX_ZIP_MEMBER_UNCOMPRESSED_BYTES, remaining)
                        try:
                            member_bytes = _read_zip_member_bounded(zf, info, cap)
                        except ValueError as size_exc:
                            warnings.append(f"{filename}: {size_exc}")
                            continue
                        total_uncompressed += len(member_bytes)
                        expanded_csvs.append((info.filename, _decode_csv_bytes(member_bytes)))
            except (zipfile.BadZipFile, zipfile.LargeZipFile, RuntimeError):
                warnings.append(f"{filename}: Invalid or encrypted ZIP archive.")
        else:
            expanded_csvs.append((filename, _decode_csv_bytes(raw_bytes)))

    # Process Table data before Chart data so video metadata is populated first
    def _sort_priority(item: tuple[str, str]) -> int:
        fname = item[0].lower()
        if "table" in fname:
            return 0
        if "total" in fname:
            return 1
        return 2

    expanded_csvs.sort(key=_sort_priority)

    videos_upserted = 0
    daily_rows_upserted = 0
    snapshots_recorded = 0
    files_processed: list[str] = []

    run_id = db.create_sync_run(resolved_channel_id, "csv_import", "csv_importer")
    try:
        for fname, text in expanded_csvs:
            files_processed.append(fname)
            videos, dailies, file_warnings = parse_studio_csv_text(
                text, resolved_channel_id, fname
            )
            warnings.extend(file_warnings)

            for v in videos:
                has_metrics = v.views is not None
                db.upsert_video(
                    video_id=v.video_id,
                    channel_id=resolved_channel_id,
                    platform=resolved_platform,
                    title=v.title,
                    published_at=v.published_at,
                    duration_seconds=v.duration_seconds,
                    content_type=v.content_type,
                    views=v.views,
                    likes=v.likes,
                    comments=v.comments,
                    shares=v.shares,
                    watch_time_hours=v.watch_time_hours,
                    subs_gained=v.subs_gained,
                    subs_lost=v.subs_lost,
                    impressions=v.impressions,
                    ctr_pct=v.ctr_pct,
                    avd_seconds=v.avd_seconds,
                    avg_pct_viewed=v.avg_pct_viewed,
                    viewed_pct=v.viewed_pct,
                    swiped_away_pct=v.swiped_away_pct,
                    loop_pct=v.loop_pct,
                    source="csv",
                    record_snapshot=has_metrics,
                )
                videos_upserted += 1
                if has_metrics:
                    snapshots_recorded += 1

            for d in dailies:
                db.upsert_daily_metric(
                    channel_id=resolved_channel_id,
                    video_id=d.video_id,
                    date=d.date,
                    views=d.views,
                    watch_time_hours=d.watch_time_hours,
                    subs_gained=d.subs_gained,
                    impressions=d.impressions,
                    ctr_pct=d.ctr_pct,
                    viewed_pct=d.viewed_pct,
                    avg_pct_viewed=d.avg_pct_viewed,
                )
                daily_rows_upserted += 1

        from backend.database import utc_now_iso

        db.update_channel_sync_meta(
            resolved_channel_id,
            last_synced_at=utc_now_iso(),
            last_deep_synced_at=utc_now_iso(),
        )
        db.finish_sync_run(
            run_id,
            status="partial" if warnings else "success",
            videos_updated=videos_upserted,
            snapshots_recorded=snapshots_recorded,
            message="; ".join(warnings) if warnings else f"Imported {len(files_processed)} CSV file(s)",
        )
    except Exception as exc:
        db.finish_sync_run(run_id, status="error", message=str(exc))
        raise

    return CsvImportSummary(
        channel_id=resolved_channel_id,
        channel_name=resolved_name,
        files_processed=files_processed,
        videos_upserted=videos_upserted,
        daily_rows_upserted=daily_rows_upserted,
        snapshots_recorded=snapshots_recorded,
        warnings=warnings,
    )
