"""Tests for SyncScheduler, comments router, and local CLI commands."""

from __future__ import annotations

from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from backend import cli
from backend.database import Database
from backend.providers.base import SessionExpiredError
from backend.scheduler import SyncScheduler
from backend.services.sync_service import SyncService


@pytest.mark.asyncio
async def test_sync_scheduler_lifecycle_and_reconfigure(db: Database) -> None:
    service = SyncService(db)
    sched = SyncScheduler(db, service)

    # Default (no API key) uses studio_session mode
    intervals = sched.get_active_intervals()
    assert intervals["live_pulse_mode"] == "studio_session"
    assert intervals["live_pulse_interval_sec"] == 150

    sched.start()
    try:
        job_ids = {j.id for j in sched.scheduler.get_jobs()}
        assert job_ids == {"tier_live_pulse", "tier_deep_studio", "tier_historical"}

        # Enabling API key and reconfiguring switches live_pulse mode cleanly
        db.update_settings({"youtube_api_key": "test-key", "live_pulse_api_interval_sec": "45"})
        sched.reconfigure()
        updated = sched.get_active_intervals()
        assert updated["live_pulse_mode"] == "youtube_api"
        assert updated["live_pulse_interval_sec"] == 45
    finally:
        sched.shutdown()


def test_comments_router_listing_filtering_and_platform_guards(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    db: Database = client.app.state.db  # type: ignore[attr-defined]
    db.upsert_channel(
        "yt-comm",
        "YT Comments",
        platform="youtube",
        studio_session_path="sessions/yt-comm.json",
        session_status="active",
    )
    db.upsert_channel(
        "tt-comm",
        "TikTok Comments",
        platform="tiktok",
        studio_session_path="sessions/tt-comm.json",
        session_status="active",
    )
    db.upsert_video(
        video_id="yt_c_1",
        channel_id="yt-comm",
        platform="youtube",
        title="YT Short",
        content_type="short",
        views=1000,
    )
    db.upsert_video(
        video_id="tt_c_1",
        channel_id="tt-comm",
        platform="tiktok",
        title="TT Clip",
        content_type="short",
        views=2000,
    )
    db.upsert_comments(
        [
            {
                "comment_id": "c_yt_1",
                "channel_id": "yt-comm",
                "video_id": "yt_c_1",
                "author_name": "@alice",
                "text": "Awesome video!",
                "published_text": "2 days ago",
                "like_count": 5,
                "is_hearted": False,
            },
            {
                "comment_id": "c_tt_1",
                "channel_id": "tt-comm",
                "video_id": "tt_c_1",
                "author_name": "@bob",
                "text": "Nice TikTok!",
                "published_text": "2 months ago",
                "like_count": 2,
                "is_hearted": False,
            },
        ]
    )

    # Filter by platform and date_range
    yt_only = client.get("/api/comments?platform=youtube&date_range=7d")
    assert yt_only.status_code == 200
    assert [c["comment_id"] for c in yt_only.json()] == ["c_yt_1"]

    # Hearting a TikTok comment is rejected cleanly with 400
    bad_heart = client.post("/api/comments/c_tt_1/heart", json={"heart": True})
    assert bad_heart.status_code == 400
    assert "YouTube" in bad_heart.json()["detail"]

    # Syncing comments for a TikTok channel now dispatches to TikTokStudioProvider (401 when session missing)
    tt_sync = client.post("/api/comments/sync", json={"channel_id": "tt-comm"})
    assert tt_sync.status_code == 401

    # Syncing comments across all channels only invokes Studio provider for YouTube channels
    called_channels: list[str] = []
    sync_service: SyncService = client.app.state.sync_service  # type: ignore[attr-defined]

    async def fake_fetch_comments(channel: dict, *, video_id: str | None = None):  # type: ignore[no-untyped-def]
        called_channels.append(channel["id"])
        return []

    monkeypatch.setattr(sync_service.studio_provider, "fetch_comments", fake_fetch_comments)
    ok_sync = client.post("/api/comments/sync", json={})
    assert ok_sync.status_code == 200
    assert called_channels == ["yt-comm"]

    # Hearting YouTube comment succeeds via mocked provider and updates DB
    async def fake_toggle_heart(*args, **kwargs) -> bool:  # type: ignore[no-untyped-def]
        return True

    monkeypatch.setattr(sync_service.studio_provider, "toggle_heart_comment", fake_toggle_heart)
    heart_ok = client.post("/api/comments/c_yt_1/heart", json={"heart": True})
    assert heart_ok.status_code == 200
    assert heart_ok.json() == {"comment_id": "c_yt_1", "is_hearted": True}
    assert db.get_comment("c_yt_1")["is_hearted"] is True  # type: ignore[index]

    # Expired session maps to HTTP 401 and marks channel expired
    async def fake_expired(*args, **kwargs):  # type: ignore[no-untyped-def]
        raise SessionExpiredError("Session expired in test")

    monkeypatch.setattr(sync_service.studio_provider, "toggle_heart_comment", fake_expired)
    heart_exp = client.post("/api/comments/c_yt_1/heart", json={"heart": False})
    assert heart_exp.status_code == 401
    assert db.get_channel("yt-comm")["session_status"] == "expired"  # type: ignore[index]


def test_cli_parser_and_import_csv_command(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    parser = cli.build_parser()
    parsed = parser.parse_args(["sync", "--tier", "deep_studio", "--channel-id", "ch1"])
    assert parsed.command == "sync"
    assert parsed.tier == "deep_studio"
    assert parsed.channel_id == "ch1"

    data_dir = tmp_path / "data"
    monkeypatch.setenv("DATA_DIR", str(data_dir))
    csv_file = tmp_path / "Table data.csv"
    csv_file.write_text(
        "Content,Video title,Video publish time,Duration,Views\n"
        "cliVid00001,CLI Imported Short #shorts,2026-10-01,0:25,900\n",
        encoding="utf-8",
    )

    rc = cli.main(["import-csv", "--channel", "CLI Channel", str(csv_file)])
    assert rc == 0
    out = capsys.readouterr().out
    assert "cliVid00001" not in out  # summary prints counts, not raw IDs
    assert '"videos_upserted": 1' in out

    # Missing file returns non-zero exit code
    rc_missing = cli.main(["import-csv", str(tmp_path / "does_not_exist.csv")])
    assert rc_missing == 1
