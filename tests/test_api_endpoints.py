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
            "min_views_for_rate_metrics": 250,
            "default_channel_id": "studio-main-channel",
        },
    )
    assert patch.status_code == 200
    s_body = patch.json()
    assert s_body["youtube_api_key_configured"] is True
    assert s_body["youtube_api_key_masked"].startswith("AIza")
    assert s_body["live_pulse_studio_interval_sec"] == 90
    assert s_body["min_views_for_rate_metrics"] == 250
    assert s_body["default_channel_id"] == "studio-main-channel"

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
        {"id": "kpi_metric_views_24h", "size": "compact", "height": "sm", "visible": False},
    ]
    saved = client.put("/api/settings/overview-layout", json={"widgets": custom})
    assert saved.status_code == 200
    expected = [
        {"id": "subscribers", "size": "full", "height": "md", "visible": True},
        {"id": "kpi_views", "size": "compact", "height": "sm", "visible": False},
        {"id": "kpi_metric_views_24h", "size": "compact", "height": "sm", "visible": False},
    ]
    assert saved.json()["widgets"] == expected

    reloaded = client.get("/api/settings/overview-layout")
    assert reloaded.status_code == 200
    assert reloaded.json()["widgets"] == expected


def test_monetization_progress_and_compilation_candidates(client: TestClient) -> None:
    from datetime import datetime, timedelta, timezone

    now = datetime.now(timezone.utc)
    d_ancient = (now - timedelta(days=1200)).strftime("%Y-%m-%d")
    d_recent_long = (now - timedelta(days=10)).strftime("%Y-%m-%d")
    d_short_1 = (now - timedelta(days=4)).strftime("%Y-%m-%d")
    d_short_2 = (now - timedelta(days=3)).strftime("%Y-%m-%d")

    csv_data = (
        "Content,Video title,Video publish time,Duration,Views,Watch time (hours),Subscribers,Viewed (vs. swiped away) (%),Average percentage viewed (%),Likes\n"
        f"oldLong0001,Ancient Minecraft Video,{d_ancient},8:00,15000,600.0,100,,42.0,400\n"
        f"newLong0001,GTA 6 Top 15 NPC Fails,{d_recent_long},10:00,25000,1800.0,320,,45.0,950\n"
        f"shortWin001,Throwing a Chameleon in GTA 6 #shorts,{d_short_1},0:19,8000,14.5,18,68.0,95.0,320\n"
        f"shortWin002,Giant Easter Egg Off Tower #shorts,{d_short_2},0:22,4000,7.2,9,55.0,80.0,110\n"
        f"shortLow003,Generic Driving Clip #shorts,{d_short_2},0:20,120,0.2,0,15.0,25.0,1\n"
    )
    upload = client.post(
        "/api/imports/csv",
        data={"channel_name": "SirGru Test"},
        files=[("files", ("Table data.csv", csv_data.encode("utf-8"), "text/csv"))],
    )
    assert upload.status_code == 200
    channel_id = upload.json()["channel_id"]

    # Monetization progress should exclude 2021 watch hours from rolling 365d total
    mon = client.get(f"/api/analytics/monetization?channel_id={channel_id}")
    assert mon.status_code == 200
    mbody = mon.json()
    assert len(mbody["channels"]) == 1
    ch = mbody["channels"][0]
    assert ch["longform_watch_hours_365d"] == 1800.0
    assert ch["shorts_views_90d"] == 12120
    assert ch["est_monthly_revenue_low_usd"] > 0
    assert ch["est_monthly_revenue_high_usd"] > ch["est_monthly_revenue_low_usd"]
    assert mbody["combined_monthly_views_28d"] >= 37120

    # Compilation candidates should rank winning Shorts and filter out low-view clips
    cand = client.get(
        f"/api/analytics/compilation-candidates?channel_id={channel_id}&min_views=500"
    )
    assert cand.status_code == 200
    cbody = cand.json()
    assert cbody["total_available"] == 2
    assert [c["video_id"] for c in cbody["candidates"]] == ["shortWin001", "shortWin002"]

    # Tagging shortWin001 as compiled_into excludes it from subsequent candidate fetches
    tag_res = client.post(
        "/api/metadata",
        json={"items": [{"video_id": "shortWin001", "tags": {"compiled_into": "newLong0001"}}]},
    )
    assert tag_res.status_code == 200
    cand2 = client.get(
        f"/api/analytics/compilation-candidates?channel_id={channel_id}&min_views=500"
    )
    assert cand2.status_code == 200
    assert [c["video_id"] for c in cand2.json()["candidates"]] == ["shortWin002"]


def test_session_expiry_metadata_and_refresh_endpoint(
    client: TestClient, monkeypatch: object
) -> None:
    import time

    future_short = int(time.time()) + 10 * 86400
    future_long = int(time.time()) + 300 * 86400
    ephemeral_soon = int(time.time()) + 60

    imp = client.post(
        "/api/channels/import-cookies",
        json={
            "account_name": "Expiry Check Channel",
            "cookies_json": [
                {"name": "SAPISID", "value": "x", "domain": ".youtube.com", "expires": future_long},
                {"name": "SIDCC", "value": "y", "domain": ".google.com", "expires": future_short - 86400},
                {"name": "SIDCC", "value": "y2", "domain": ".youtube.com", "expires": future_short},
                {"name": "ST-ephem", "value": "z", "domain": ".youtube.com", "expires": ephemeral_soon},
            ],
        },
    )
    assert imp.status_code == 200
    ch = imp.json()
    assert ch["session_expires_at"] is not None
    # Ephemeral ST-ephem ignored; .youtube.com SIDCC supersedes older .google.com copy (~10d)
    assert 9 <= ch["session_expires_in_days"] <= 10
    assert ch["session_refreshed_at"] is not None

    # Mock refresh_studio_session to verify active refresh path and expired redirect path
    import backend.routers.channels as ch_router

    async def fake_refresh_ok(*args, **kwargs):  # type: ignore[no-untyped-def]
        return True, "Session verified and auth cookies rotated successfully."

    monkeypatch.setattr(ch_router, "refresh_studio_session", fake_refresh_ok)  # type: ignore[attr-defined]
    ref_ok = client.post(f"/api/channels/{ch['id']}/refresh-session")
    assert ref_ok.status_code == 200
    body_ok = ref_ok.json()
    assert body_ok["ok"] is True
    assert body_ok["refreshed"] is True
    assert body_ok["channel"]["session_status"] == "active"

    async def fake_refresh_expired(*args, **kwargs):  # type: ignore[no-untyped-def]
        return False, "Session has expired server-side and redirected to sign-in."

    monkeypatch.setattr(ch_router, "refresh_studio_session", fake_refresh_expired)  # type: ignore[attr-defined]
    ref_exp = client.post(f"/api/channels/{ch['id']}/refresh-session")
    assert ref_exp.status_code == 200
    body_exp = ref_exp.json()
    assert body_exp["ok"] is False
    assert body_exp["channel"]["session_status"] == "expired"


def test_pending_metadata_auto_applies_on_video_sync(client: TestClient) -> None:
    """Tags/notes pushed for newly scheduled videos survive in pending storage and apply once synced."""
    db = client.app.state.db  # type: ignore[attr-defined]
    ch = db.upsert_channel(channel_id="ch-pending", name="Pending Test")

    res = client.post(
        "/api/metadata",
        json={
            "items": [
                {
                    "video_id": "schedShort01",
                    "tags": {"pipeline_version": "v4", "music_mood": "phonk_hype"},
                    "notes": "Hook before publish",
                }
            ]
        },
    )
    assert res.status_code == 200
    body = res.json()
    assert body["updated"] == 0
    assert body["skipped"] == ["schedShort01"]
    assert body["queued_pending"] == ["schedShort01"]

    # Later, when the scheduled Short publishes and is synced into `videos`, pending metadata auto-applies
    db.upsert_video(
        video_id="schedShort01",
        channel_id=ch["id"],
        title="Scheduled Short Published",
        content_type="short",
        views=500,
    )
    assert db.get_video_tags("schedShort01") == {
        "music_mood": "phonk_hype",
        "pipeline_version": "v4",
    }
    vid_resp = client.get("/api/videos/schedShort01")
    assert vid_resp.status_code == 200
    assert vid_resp.json()["notes"] == "Hook before publish"


