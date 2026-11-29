"""Tests for the decoupled optional Shorts queue adapter script."""

from __future__ import annotations

from pathlib import Path

from adapters.shorts_queue_adapter import build_metadata_from_uploads_log, build_queue_feed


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


def test_build_metadata_from_uploads_log(tmp_path: Path) -> None:
    log_file = tmp_path / "uploads_log.jsonl"
    log_file.write_text(
        "\n".join(
            [
                '{"platform":"youtube","video_id":"yt12345","pipeline":"v3","framing":"full_bleed","voice_style":"deadpan","cold_open_applied":true,"duration_sec":19.4,"slot":"2026-11-30T18:00:00+02:00"}',
                '{"platform":"tiktok","video_id":"7712943011755281672","pipeline":"v2","duration_sec":17.5,"slot":"2026-11-30T19:00:00+02:00"}',
                '{"platform":"tiktok","video_id":null,"pipeline":"v2"}',
            ]
        ),
        encoding="utf-8",
    )
    items = build_metadata_from_uploads_log(log_file)
    by_vid = {item["video_id"]: item["tags"] for item in items}
    assert "yt12345" in by_vid
    assert by_vid["yt12345"]["pipeline_version"] == "v3"
    assert by_vid["yt12345"]["voice_style"] == "deadpan"
    assert by_vid["yt12345"]["cold_open"] == "yes"
    assert by_vid["yt12345"]["duration_bucket"] == "sweet_19-24s"
    assert by_vid["yt12345"]["publish_hour"] == "16:00"
    assert "tt_7712943011755281672" in by_vid
    assert by_vid["tt_7712943011755281672"]["duration_bucket"] == "short_<=18s"
