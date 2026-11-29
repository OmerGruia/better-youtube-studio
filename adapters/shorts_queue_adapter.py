#!/usr/bin/env python3
"""Optional, decoupled example adapter for external Shorts automation pipelines.

Shows how an external creator pipeline maintaining `queue.json` and/or
`schedule_state.json` can:
  1. Generate a clean read-only queue feed JSON for Better YouTube Studio's
     Queue view (mounted into `./data/queue/feed.json`).
  2. Optionally push per-video custom A/B experiment tags (e.g., `framing`,
     `cold_open`, `music`, `publish_hour`) to `POST /api/metadata` so they
     appear in the A/B Experiments & Custom Tags view.

This adapter is intentionally decoupled from the core Better YouTube Studio
codebase — customize the field mapping below to match your own pipeline schema.

Usage:
    python adapters/shorts_queue_adapter.py \
        --queue-json /path/to/queue.json \
        --schedule-state /path/to/schedule_state.json \
        --output ./data/queue/feed.json \
        --api-url http://localhost:8420
"""

from __future__ import annotations

import argparse
import json
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from urllib import request


def _load_json(path: Path | None) -> Any:
    if path is None or not path.exists():
        return None
    return json.loads(path.read_text(encoding="utf-8"))


def _extract_schedule_map(schedule_state: Any) -> dict[str, dict[str, Any]]:
    """Index schedule_state.json entries by item id or slug."""
    result: dict[str, dict[str, Any]] = {}
    if not schedule_state:
        return result
    if isinstance(schedule_state, dict):
        entries = (
            schedule_state.get("scheduled")
            or schedule_state.get("slots")
            or schedule_state.get("items")
            or schedule_state
        )
        if isinstance(entries, dict):
            for key, val in entries.items():
                if isinstance(val, dict):
                    result[str(key)] = val
        elif isinstance(entries, list):
            for entry in entries:
                if isinstance(entry, dict):
                    eid = str(entry.get("id") or entry.get("job_id") or entry.get("slug") or "")
                    if eid:
                        result[eid] = entry
    elif isinstance(schedule_state, list):
        for entry in schedule_state:
            if isinstance(entry, dict):
                eid = str(entry.get("id") or entry.get("job_id") or entry.get("slug") or "")
                if eid:
                    result[eid] = entry
    return result


def _duration_bucket(duration_sec: Any) -> str | None:
    try:
        dur = float(duration_sec)
    except (TypeError, ValueError):
        return None
    if dur <= 0:
        return None
    if dur <= 18.0:
        return "short_<=18s"
    if dur <= 24.0:
        return "sweet_19-24s"
    if dur <= 35.0:
        return "medium_25-35s"
    return "long_36s+"


def _hour_utc_tag(iso_value: Any) -> str | None:
    if not iso_value:
        return None
    try:
        dt = datetime.fromisoformat(str(iso_value).replace("Z", "+00:00"))
        if dt.tzinfo is not None:
            dt = dt.astimezone(timezone.utc)
        return f"{dt.hour:02d}:00"
    except ValueError:
        return None


def build_metadata_from_uploads_log(uploads_log_path: Path) -> list[dict[str, Any]]:
    """Parse pipeline uploads_log.jsonl records into Better YouTube Studio /api/metadata items."""
    if not uploads_log_path.is_file():
        return []
    by_vid: dict[str, dict[str, str]] = {}
    for line in uploads_log_path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line:
            continue
        try:
            rec = json.loads(line)
        except json.JSONDecodeError:
            continue
        if not isinstance(rec, dict):
            continue
        raw_vid = rec.get("video_id")
        if not raw_vid:
            continue
        platform = str(rec.get("platform") or "youtube").lower()
        vid = str(raw_vid).strip()
        if platform == "tiktok" and not vid.startswith("tt_"):
            vid = f"tt_{vid}"

        tags: dict[str, str] = {}
        for src_key, dst_key in (
            ("pipeline", "pipeline_version"),
            ("pipeline_version", "pipeline_version"),
            ("framing", "framing"),
            ("voice_style", "voice_style"),
            ("voice_provider", "voice_provider"),
            ("content_angle", "content_angle"),
            ("hook_style", "hook_style"),
            ("music_track", "music_track"),
            ("source_video_id", "source_video_id"),
        ):
            val = rec.get(src_key)
            if val is not None and str(val).strip():
                tags[dst_key] = str(val).strip()

        if rec.get("cold_open_applied") is not None:
            tags["cold_open"] = "yes" if rec.get("cold_open_applied") else "no"
        bucket = _duration_bucket(rec.get("duration_sec") or rec.get("duration_seconds"))
        if bucket:
            tags["duration_bucket"] = bucket
        pub_hr = _hour_utc_tag(rec.get("slot") or rec.get("scheduled_for") or rec.get("at"))
        if pub_hr:
            tags["publish_hour"] = pub_hr
        if isinstance(rec.get("experiment_tags"), dict):
            for k, v in rec["experiment_tags"].items():
                if v is not None and str(v).strip():
                    tags[str(k)] = str(v).strip()

        if tags:
            merged = by_vid.setdefault(vid, {})
            merged.update(tags)

    return [{"video_id": vid, "tags": tags} for vid, tags in by_vid.items()]


def build_queue_feed(
    queue_payload: Any, schedule_state: Any = None
) -> tuple[dict[str, Any], list[dict[str, Any]]]:
    """Convert raw pipeline JSON files into Better YouTube Studio feed + metadata payload."""
    raw_items: list[dict[str, Any]] = []
    if isinstance(queue_payload, list):
        raw_items = [x for x in queue_payload if isinstance(x, dict)]
    elif isinstance(queue_payload, dict):
        for key in ("items", "queue", "jobs", "videos", "clips"):
            if isinstance(queue_payload.get(key), list):
                raw_items = [x for x in queue_payload[key] if isinstance(x, dict)]
                break

    schedule_map = _extract_schedule_map(schedule_state)
    feed_items: list[dict[str, Any]] = []
    metadata_items: list[dict[str, Any]] = []

    for idx, raw in enumerate(raw_items):
        item_id = str(
            raw.get("id") or raw.get("clip_id") or raw.get("job_id") or raw.get("slug") or f"item-{idx + 1}"
        )
        sched = schedule_map.get(item_id, {})

        scheduled_for = (
            raw.get("scheduled_for")
            or raw.get("publish_at")
            or sched.get("scheduled_for")
            or sched.get("publish_at")
        )
        status = str(
            raw.get("status") or sched.get("status") or ("scheduled" if scheduled_for else "ready")
        ).lower()
        video_id = raw.get("video_id") or raw.get("youtube_video_id") or sched.get("video_id")

        tags: dict[str, str] = {}
        # Map common creative/experiment dimensions into generic key-value tags
        for field_name in (
            "framing",
            "cold_open",
            "music",
            "music_track",
            "hook_type",
            "hook_style",
            "content_angle",
            "voice",
            "voice_style",
            "voice_provider",
            "pipeline",
            "pipeline_version",
            "template",
            "series",
            "publish_hour",
        ):
            val = raw.get(field_name) or (raw.get("metadata") or {}).get(field_name)
            if val is not None and str(val).strip():
                key = "pipeline_version" if field_name == "pipeline" else field_name
                tags[key] = str(val).strip()

        if raw.get("cold_open_applied") is not None and "cold_open" not in tags:
            tags["cold_open"] = "yes" if raw.get("cold_open_applied") else "no"
        bucket = _duration_bucket(raw.get("duration_sec") or raw.get("duration_seconds"))
        if bucket and "duration_bucket" not in tags:
            tags["duration_bucket"] = bucket

        if isinstance(raw.get("tags"), dict):
            for k, v in raw["tags"].items():
                if v is not None and str(v).strip():
                    tags[str(k)] = str(v).strip()

        if scheduled_for and "publish_hour" not in tags:
            pub_hr = _hour_utc_tag(scheduled_for)
            if pub_hr:
                tags["publish_hour"] = pub_hr

        feed_items.append(
            {
                "id": item_id,
                "title": raw.get("title") or raw.get("topic") or item_id,
                "channel_name": raw.get("channel_name") or raw.get("channel"),
                "channel_id": raw.get("channel_id"),
                "content_type": raw.get("content_type") or "short",
                "status": status,
                "scheduled_for": scheduled_for,
                "video_id": video_id,
                "tags": tags,
                "notes": raw.get("notes") or raw.get("error"),
            }
        )

        if video_id and tags:
            metadata_items.append({"video_id": str(video_id), "tags": tags})

    feed = {
        "generated_at": datetime.now(timezone.utc).replace(microsecond=0).isoformat(),
        "items": feed_items,
    }
    return feed, metadata_items


def push_metadata_to_api(api_url: str, metadata_items: list[dict[str, Any]]) -> dict[str, Any]:
    endpoint = f"{api_url.rstrip('/')}/api/metadata"
    body = json.dumps({"items": metadata_items, "replace_tags": False}).encode("utf-8")
    req = request.Request(
        endpoint,
        data=body,
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    with request.urlopen(req, timeout=15) as resp:
        return json.loads(resp.read().decode("utf-8"))


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Convert external pipeline queue.json / schedule_state.json / uploads_log.jsonl for Better YouTube Studio"
    )
    parser.add_argument("--queue-json", default=None, help="Path to pipeline queue.json")
    parser.add_argument("--schedule-state", default=None, help="Optional path to schedule_state.json")
    parser.add_argument(
        "--uploads-log",
        default=None,
        help="Optional path to uploads_log.jsonl to backfill experiment tags via /api/metadata",
    )
    parser.add_argument(
        "--output",
        default="./data/queue/feed.json",
        help="Destination path for Better YouTube Studio queue feed JSON",
    )
    parser.add_argument(
        "--api-url",
        default=None,
        help="Optional Better YouTube Studio base URL (e.g. http://localhost:8420) to push video tags",
    )
    args = parser.parse_args(argv)

    metadata_by_vid: dict[str, dict[str, str]] = {}

    if args.queue_json:
        queue_payload = _load_json(Path(args.queue_json))
        schedule_payload = _load_json(Path(args.schedule_state)) if args.schedule_state else None
        feed, queue_meta = build_queue_feed(queue_payload, schedule_payload)

        out_path = Path(args.output)
        out_path.parent.mkdir(parents=True, exist_ok=True)
        out_path.write_text(json.dumps(feed, indent=2), encoding="utf-8")
        print(f"Wrote {len(feed['items'])} queue item(s) to {out_path}")
        for item in queue_meta:
            metadata_by_vid.setdefault(item["video_id"], {}).update(item["tags"])

    if args.uploads_log:
        log_meta = build_metadata_from_uploads_log(Path(args.uploads_log))
        print(f"Parsed {len(log_meta)} tagged video(s) from {args.uploads_log}")
        for item in log_meta:
            metadata_by_vid.setdefault(item["video_id"], {}).update(item["tags"])

    metadata_items = [{"video_id": vid, "tags": tags} for vid, tags in metadata_by_vid.items()]
    if args.api_url and metadata_items:
        resp = push_metadata_to_api(args.api_url, metadata_items)
        print(f"Pushed {len(metadata_items)} tagged video(s) to {args.api_url}: {resp}")

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
