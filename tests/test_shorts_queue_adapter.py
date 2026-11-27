"""Tests for the decoupled optional Shorts queue adapter script."""

from __future__ import annotations

from adapters.shorts_queue_adapter import build_queue_feed


def test_shorts_queue_adapter_transforms_queue_and_schedule_state() -> None:
    queue_json = {
        "items": [
            {
                "id": "clip-01",
                "title": "Why 90% of Hooks Fail",
                "channel": "Main Shorts",
                "framing": "tight_closeup",
                "cold_open": "pattern_interrupt",
                "music": "dark_synth",
                "video_id": "abc12345678",
                "status": "published",
            },
            {
                "id": "clip-02",
                "title": "Next Scheduled Short",
                "channel": "Main Shorts",
                "framing": "wide",
            },
        ]
    }
    schedule_state = {
        "scheduled": {
            "clip-02": {
                "status": "scheduled",
                "scheduled_for": "2026-12-01T17:00:00Z",
            }
        }
    }

    feed, metadata_items = build_queue_feed(queue_json, schedule_state)
    assert len(feed["items"]) == 2
    assert feed["items"][0]["tags"]["framing"] == "tight_closeup"
    assert feed["items"][1]["status"] == "scheduled"
    assert feed["items"][1]["tags"]["publish_hour"] == "17:00"

    assert len(metadata_items) == 1
    assert metadata_items[0]["video_id"] == "abc12345678"
    assert metadata_items[0]["tags"]["cold_open"] == "pattern_interrupt"
