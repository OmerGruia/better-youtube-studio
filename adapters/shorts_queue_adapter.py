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


def build_queue_feed(
    queue_payload: Any, schedule_state: Any = None
) -> tuple[dict[str, Any], list[dict[str, Any]]]:
    """Convert raw pipeline JSON files into Better YouTube Studio feed + metadata payload."""
    raw_items: list[dict[str, Any]] = []
    if isinstance(queue_payload, list):
        raw_items = [x for x in queue_payload if isinstance(x, dict)]
    elif isinstance(queue_payload, dict):
        for key in ("items", "queue", "jobs", "videos"):
            if isinstance(queue_payload.get(key), list):
                raw_items = [x for x in queue_payload[key] if isinstance(x, dict)]
                break

    schedule_map = _extract_schedule_map(schedule_state)
    feed_items: list[dict[str, Any]] = []
    metadata_items: list[dict[str, Any]] = []

    for idx, raw in enumerate(raw_items):
        item_id = str(raw.get("id") or raw.get("job_id") or raw.get("slug") or f"item-{idx + 1}")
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
            "hook_type",
            "voice",
            "template",
            "series",
            "publish_hour",
        ):
            val = raw.get(field_name) or (raw.get("metadata") or {}).get(field_name)
            if val is not None and str(val).strip():
                tags[field_name] = str(val).strip()

        if isinstance(raw.get("tags"), dict):
            for k, v in raw["tags"].items():
                if v is not None and str(v).strip():
                    tags[str(k)] = str(v).strip()

        if scheduled_for and "publish_hour" not in tags:
            try:
                iso = str(scheduled_for).replace("Z", "+00:00")
                dt = datetime.fromisoformat(iso)
                tags["publish_hour"] = f"{dt.hour:02d}:00"
            except ValueError:
                pass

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
        description="Convert external pipeline queue.json / schedule_state.json for Better YouTube Studio"
    )
    parser.add_argument("--queue-json", required=True, help="Path to pipeline queue.json")
    parser.add_argument("--schedule-state", default=None, help="Optional path to schedule_state.json")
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

    queue_payload = _load_json(Path(args.queue_json))
    schedule_payload = _load_json(Path(args.schedule_state)) if args.schedule_state else None
    feed, metadata_items = build_queue_feed(queue_payload, schedule_payload)

    out_path = Path(args.output)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(feed, indent=2), encoding="utf-8")
    print(f"Wrote {len(feed['items'])} queue item(s) to {out_path}")

    if args.api_url and metadata_items:
        resp = push_metadata_to_api(args.api_url, metadata_items)
        print(f"Pushed {len(metadata_items)} tagged video(s) to {args.api_url}: {resp}")

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
