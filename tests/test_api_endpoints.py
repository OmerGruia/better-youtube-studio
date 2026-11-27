"""FastAPI integration tests covering onboarding, CSV upload, cookies, tags, settings, and queue feed."""

from __future__ import annotations

import json
from pathlib import Path

from fastapi.testclient import TestClient

from backend.config import AppConfig


def test_health_and_clean_first_run(client: TestClient) -> None:
    res = client.get("/api/health")
    assert res.status_code == 200
    body = res.json()
    assert body["status"] == "ok"
    assert body["channels_connected"] == 0

    ch_res = client.get("/api/channels")
    assert ch_res.status_code == 200
    assert ch_res.json() == []


def test_cookie_import_validation_and_persistence(
    client: TestClient, temp_config: AppConfig
) -> None:
    # Reject invalid cookie payload without auth cookies
    bad_res = client.post(
        "/api/channels/import-cookies",
        json={
            "account_name": "Bad Cookies",
            "cookies_json": [{"name": "PREF", "value": "123", "domain": ".youtube.com"}],
        },
    )
    assert bad_res.status_code == 400

    # Accept valid browser cookie array
    good_res = client.post(
        "/api/channels/import-cookies",
        json={
            "account_name": "My Studio Channel",
            "youtube_channel_id": "UC1234567890abcdef",
            "cookies_json": [
                {
                    "name": "SAPISID",
                    "value": "dummy-token-value",
                    "domain": ".youtube.com",
                    "path": "/",
                    "secure": True,
                    "sameSite": "no_restriction",
                },
                {
                    "name": "SID",
                    "value": "dummy-sid",
                    "domain": ".google.com",
                    "path": "/",
                },
            ],
        },
    )
    assert good_res.status_code == 200
    channel = good_res.json()
    assert channel["name"] == "My Studio Channel"
    assert channel["session_status"] == "active"
    assert "studio_session" in channel["source_types"]
    assert channel["studio_session_path"].startswith("sessions/")
    assert (temp_config.data_dir / channel["studio_session_path"]).exists()


def test_csv_upload_metadata_tags_notes_and_experiments(client: TestClient) -> None:
    csv_data = (
        "Content,Video title,Video publish time,Duration,Views,Watch time (hours),Subscribers,Viewed (vs. swiped away) (%),Average percentage viewed (%),Likes\n"
        "vidA1111111,Cold Open Test A #shorts,2026-11-18,0:30,50000,410.0,150,84.0,115.0,3200\n"
        "vidB2222222,Cold Open Test B #shorts,2026-11-19,0:32,18000,130.0,40,62.0,88.0,700\n"
    )
    upload = client.post(
        "/api/imports/csv",
        data={"channel_name": "Alpha Shorts"},
        files=[("files", ("Table data.csv", csv_data.encode("utf-8"), "text/csv"))],
    )
    assert upload.status_code == 200
    assert upload.json()["videos_upserted"] == 2

    # Bulk metadata API ingestion (POST /api/metadata)
    meta = client.post(
        "/api/metadata",
        json={
            "items": [
                {
                    "video_id": "vidA1111111",
                    "tags": {"cold_open": "visual_hook", "music": "phonk"},
                    "notes": "Strong retention in first 2 seconds",
                },
                {
                    "video_id": "vidB2222222",
                    "tags": {"cold_open": "talking_head", "music": "lo_fi"},
                },
                {
                    "video_id": "nonexistent_id",
                    "tags": {"cold_open": "none"},
                },
            ]
        },
    )
    assert meta.status_code == 200
    assert meta.json()["updated"] == 2
    assert meta.json()["skipped"] == ["nonexistent_id"]

    # Update single video notes & tags
    notes_res = client.patch(
        "/api/videos/vidB2222222/notes", json={"notes": "Try tighter crop next time"}
    )
    assert notes_res.status_code == 200

    tag_res = client.put(
        "/api/videos/vidB2222222/tags",
        json={"tags": {"framing": "medium"}, "replace": False},
    )
    assert tag_res.status_code == 200
    assert tag_res.json()["tags"]["cold_open"] == "talking_head"
    assert tag_res.json()["tags"]["framing"] == "medium"

    # Detail endpoint
    detail = client.get("/api/videos/vidA1111111")
    assert detail.status_code == 200
    assert detail.json()["notes"] == "Strong retention in first 2 seconds"
    assert detail.json()["tags"]["cold_open"] == "visual_hook"

    # Experiments endpoint
    exp = client.get("/api/analytics/experiments", params={"tag_key": "cold_open"})
    assert exp.status_code == 200
    exp_body = exp.json()
    assert "cold_open" in exp_body["available_keys"]
    assert exp_body["variants"][0]["tag_value"] == "visual_hook"
    assert exp_body["variants"][0]["avg_views"] == 50000.0


def test_settings_and_external_queue_feed(
    client: TestClient, temp_config: AppConfig
) -> None:
    # Unconfigured queue feed initially
    q0 = client.get("/api/queue")
    assert q0.status_code == 200
    assert q0.json()["status"] == "unconfigured"

    # Write local queue JSON under ./data/queue/
    feed_path = temp_config.queue_dir / "feed.json"
    feed_path.write_text(
        json.dumps(
            {
                "items": [
                    {
                        "id": "job-1",
                        "video_id": "SchedVid001",
                        "title": "Upcoming Viral Short",
                        "channel_name": "Alpha Shorts",
                        "status": "scheduled",
                        "scheduled_for": "2027-01-15T18:00:00Z",
                        "tags": {"framing": "tight"},
                    },
                    {
                        "id": "job-2",
                        "title": "Ready In Buffer",
                        "status": "ready",
                    },
                ]
            }
        ),
        encoding="utf-8",
    )

    patch = client.patch(
        "/api/settings",
        json={
            "queue_feed_source": "queue/feed.json",
            "live_pulse_studio_interval_sec": 90,
            "youtube_api_key": "AIzaSyTestExampleKey123456",
        },
    )
    assert patch.status_code == 200
    s_body = patch.json()
    assert s_body["youtube_api_key_configured"] is True
    assert s_body["youtube_api_key_masked"].startswith("AIza")
    assert s_body["live_pulse_studio_interval_sec"] == 90

    q1 = client.get("/api/queue")
    assert q1.status_code == 200
    q_body = q1.json()
    assert q_body["status"] == "ok"
    assert q_body["summary"]["total"] == 2
    assert q_body["summary"]["scheduled"] == 1
    assert q_body["summary"]["ready"] == 1

    sync_status = client.get("/api/sync/status")
    assert sync_status.status_code == 200
    assert sync_status.json()["active_tier_intervals"]["live_pulse_mode"] == "youtube_api"


def test_disable_channel_stops_fetching_without_deleting(client: TestClient) -> None:
    res = client.post(
        "/api/channels/connect-api",
        json={"youtube_channel_id": "@TestDisable", "name": "Test Disable"},
    )
    assert res.status_code == 200
    cid = res.json()["id"]
    assert res.json()["enabled"] is True

    # Disable channel
    toggle_off = client.patch(f"/api/channels/{cid}/enabled", json={"enabled": False})
    assert toggle_off.status_code == 200
    assert toggle_off.json()["enabled"] is False

    # Syncing should skip disabled channel without deleting it
    sync_res = client.post("/api/sync", json={"channel_id": cid, "tier": "manual"})
    assert sync_res.status_code == 200
    assert sync_res.json()["results"][0]["status"] == "disabled"

    # Re-enable channel
    toggle_on = client.patch(f"/api/channels/{cid}/enabled", json={"enabled": True})
    assert toggle_on.status_code == 200
    assert toggle_on.json()["enabled"] is True


def test_overview_layout_persistence(client: TestClient) -> None:
    initial = client.get("/api/settings/overview-layout")
    assert initial.status_code == 200
    widgets = initial.json()["widgets"]
    assert any(w["id"] == "subscribers" for w in widgets)

    custom = [
        {"id": "subscribers", "size": "full", "height": "md", "visible": True},
        {"id": "subscribers", "size": "compact", "height": "sm", "visible": False},
        {"id": "unknown_widget", "size": "compact", "height": "sm", "visible": True},
        {"id": "kpi_views", "size": "compact", "height": "sm", "visible": False},
    ]
    saved = client.put("/api/settings/overview-layout", json={"widgets": custom})
    assert saved.status_code == 200
    expected = [
        {"id": "subscribers", "size": "full", "height": "md", "visible": True},
        {"id": "kpi_views", "size": "compact", "height": "sm", "visible": False},
    ]
    assert saved.json()["widgets"] == expected

    reloaded = client.get("/api/settings/overview-layout")
    assert reloaded.status_code == 200
    assert reloaded.json()["widgets"] == expected
