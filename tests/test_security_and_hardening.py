"""Security, hardening, data-integrity, and scalability tests (C1-C4, H1-H8)."""

from __future__ import annotations

import io
import json
import os
import stat
import zipfile
from datetime import datetime, timedelta, timezone
from pathlib import Path

import httpx
import pytest
from fastapi.testclient import TestClient

from backend.database import Database
from backend.providers.csv_importer import (
    MAX_ZIP_TOTAL_UNCOMPRESSED_BYTES,
    import_studio_files,
)
from backend.providers.studio_session import (
    normalize_cookies_to_storage_state,
    resolve_session_path,
    save_session_storage_state,
)
from backend.providers.youtube_api import YouTubeApiError, YouTubeApiProvider
from backend.services.queue_feed import validate_queue_feed_source
from backend.services.sync_service import SyncService


@pytest.mark.asyncio
async def test_youtube_api_uses_header_and_sanitizes_errors() -> None:
    secret_key = "AIzaSySUPER_SECRET_TEST_KEY_999"
    seen_headers: dict[str, str] = {}
    seen_queries: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen_headers.update(dict(request.headers))
        seen_queries.append(str(request.url.query))
        return httpx.Response(
            403,
            json={"error": {"message": "API key not valid."}},
            request=request,
        )

    provider = YouTubeApiProvider(secret_key, transport=httpx.MockTransport(handler))
    with pytest.raises(YouTubeApiError) as exc_info:
        await provider.resolve_channel("@example")

    assert seen_headers.get("x-goog-api-key") == secret_key
    assert all(secret_key not in q for q in seen_queries)
    assert secret_key not in str(exc_info.value)
    assert "403" in str(exc_info.value)
    assert "API key not valid" in str(exc_info.value)


def test_connect_api_does_not_persist_invalid_key_or_leak_secret(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    secret_key = "AIzaSyDO_NOT_LEAK_ME"

    async def fake_resolve(self: YouTubeApiProvider, ident: str):  # type: ignore[no-untyped-def]
        raise RuntimeError(f"Upstream error on https://googleapis.com/x?key={secret_key}")

    monkeypatch.setattr(YouTubeApiProvider, "resolve_channel", fake_resolve)
    resp = client.post(
        "/api/channels/connect-api",
        json={"youtube_channel_id": "UC1234567890", "api_key": secret_key},
    )
    assert resp.status_code == 400
    assert secret_key not in resp.text
    assert "[REDACTED]" in resp.json()["detail"]

    # Key must NOT have been persisted on failed verification
    db: Database = client.app.state.db  # type: ignore[attr-defined]
    assert db.get_setting("youtube_api_key", "") == ""


def test_queue_feed_ssrf_and_path_traversal_blocked(tmp_path: Path) -> None:
    queue_dir = tmp_path / "queue"
    queue_dir.mkdir()
    outside = tmp_path / "secret.json"
    outside.write_text("{}", encoding="utf-8")

    # Local traversal & outside paths rejected
    with pytest.raises(ValueError):
        validate_queue_feed_source("../secret.json", queue_dir=queue_dir)
    with pytest.raises(ValueError):
        validate_queue_feed_source(str(outside), queue_dir=queue_dir)
    with pytest.raises(ValueError):
        validate_queue_feed_source("sessions/main.json", queue_dir=queue_dir)
    with pytest.raises(ValueError):
        validate_queue_feed_source("feed.txt", queue_dir=queue_dir)

    # Valid path inside queue_dir (both bare filename and legacy queue/ prefix)
    kind, resolved = validate_queue_feed_source("queue/feed.json", queue_dir=queue_dir)
    assert kind == "local"
    assert resolved == (queue_dir / "feed.json").resolve()

    kind2, resolved2 = validate_queue_feed_source("feed.json", queue_dir=queue_dir)
    assert kind2 == "local"
    assert resolved2 == (queue_dir / "feed.json").resolve()

    # Loopback, private, and cloud metadata IPs blocked by default
    for blocked_url in (
        "http://127.0.0.1:8080/queue.json",
        "http://169.254.169.254/latest/meta-data/",
        "http://10.0.0.1/queue.json",
        "http://[::1]/queue.json",
        "http://localhost:8420/api/settings",
    ):
        with pytest.raises(ValueError):
            validate_queue_feed_source(blocked_url, queue_dir=queue_dir)

    # Explicitly allowlisted host passes
    kind3, url3 = validate_queue_feed_source(
        "http://127.0.0.1:9000/queue.json",
        queue_dir=queue_dir,
        allowed_hosts=("127.0.0.1",),
    )
    assert kind3 == "http"
    assert url3 == "http://127.0.0.1:9000/queue.json"


def test_settings_endpoint_rejects_disallowed_queue_feed_source(client: TestClient) -> None:
    res = client.patch("/api/settings", json={"queue_feed_source": "/etc/passwd"})
    assert res.status_code == 400
    res2 = client.patch(
        "/api/settings",
        json={"queue_feed_source": "http://169.254.169.254/latest/meta-data/"},
    )
    assert res2.status_code == 400


def test_cors_blocks_untrusted_origin_and_allows_localhost(client: TestClient) -> None:
    allowed = client.options(
        "/api/health",
        headers={
            "Origin": "http://localhost:8420",
            "Access-Control-Request-Method": "GET",
        },
    )
    assert allowed.headers.get("access-control-allow-origin") == "http://localhost:8420"

    blocked = client.options(
        "/api/health",
        headers={
            "Origin": "https://evil.example.com",
            "Access-Control-Request-Method": "GET",
        },
    )
    assert blocked.headers.get("access-control-allow-origin") is None


def test_upload_rejects_disallowed_extension_and_zip_bomb(
    client: TestClient, db: Database
) -> None:
    bad_ext = client.post(
        "/api/imports/csv",
        files=[("files", ("payload.exe", b"MZ...", "application/octet-stream"))],
    )
    assert bad_ext.status_code == 400

    # Highly compressible ZIP bomb exceeding MAX_ZIP_TOTAL_UNCOMPRESSED_BYTES
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("Table data.csv", b"A" * (MAX_ZIP_TOTAL_UNCOMPRESSED_BYTES + 1024))
    summary = import_studio_files(db, [("bomb.zip", buf.getvalue())])
    assert summary.videos_upserted == 0
    assert any("uncompressed" in w.lower() or "size limit" in w.lower() for w in summary.warnings)


def test_csv_importer_exact_headers_avoid_substring_collisions(db: Database) -> None:
    # Average view duration appears BEFORE Duration; Subscribers lost BEFORE Subscribers
    csv_text = (
        "Content,Video title,Video publish time,Average view duration,Duration,Subscribers lost,Subscribers,Views\n"
        "vidExact001,Precision Test,2026-10-01,0:12,1:45,3,27,1500\n"
    )
    summary = import_studio_files(db, [("Table data.csv", csv_text.encode("utf-8"))])
    assert summary.videos_upserted == 1

    with db.connection() as conn:
        row = dict(
            conn.execute(
                "SELECT duration_seconds, avd_seconds, subs_gained, subs_lost FROM videos WHERE video_id = 'vidExact001'"
            ).fetchone()
        )
    assert row["duration_seconds"] == 105
    assert row["avd_seconds"] == 12.0
    assert row["subs_gained"] == 27
    assert row["subs_lost"] == 3


def test_session_path_containment_permissions_domain_and_cleanup(
    client: TestClient, tmp_path: Path
) -> None:
    # Reject lookalike domain containing youtube.com as substring
    with pytest.raises(ValueError):
        normalize_cookies_to_storage_state(
            [{"name": "SAPISID", "value": "x", "domain": "evil-youtube.com"}],
            platform="youtube",
        )

    # Atomic save sets 0o600 permissions
    sessions_dir = tmp_path / "sessions"
    saved, count = save_session_storage_state(
        sessions_dir,
        "perm-test",
        [{"name": "SAPISID", "value": "secret", "domain": ".youtube.com"}],
        platform="youtube",
    )
    assert count == 1
    assert stat.S_IMODE(os.stat(saved).st_mode) == 0o600

    # resolve_session_path rejects traversal outside sessions/
    with pytest.raises(ValueError):
        resolve_session_path("../studio.db", tmp_path)
    with pytest.raises(ValueError):
        resolve_session_path("/etc/passwd", tmp_path)

    # Deleting a channel unlinks its cookie file on disk
    imp = client.post(
        "/api/channels/import-cookies",
        json={
            "account_name": "Cleanup Channel",
            "cookies_json": [{"name": "SAPISID", "value": "abc", "domain": ".youtube.com"}],
        },
    )
    assert imp.status_code == 200
    ch = imp.json()
    cfg = client.app.state.config  # type: ignore[attr-defined]
    cookie_file = resolve_session_path(ch["studio_session_path"], cfg.data_dir)
    assert cookie_file.exists()

    del_res = client.delete(f"/api/channels/{ch['id']}")
    assert del_res.status_code == 200
    assert not cookie_file.exists()


@pytest.mark.asyncio
async def test_instagram_skipped_and_tiktok_live_pulse_gated(db: Database) -> None:
    db.upsert_channel(
        "ig-test",
        "IG Account",
        platform="instagram",
        studio_session_path="sessions/ig-test.json",
        session_status="active",
    )
    db.upsert_channel(
        "tt-test",
        "TikTok Account",
        platform="tiktok",
        studio_session_path="sessions/tt-test.json",
        session_status="active",
    )
    db.upsert_video(
        video_id="tt_vid_99",
        channel_id="tt-test",
        platform="tiktok",
        title="TikTok Clip",
        views=500,
    )

    service = SyncService(db)
    ig_pulse = await service.sync_channel(db.get_channel("ig-test"), tier="live_pulse")  # type: ignore[arg-type]
    assert ig_pulse["status"] == "skipped"
    assert db.get_channel("ig-test")["session_status"] == "active"  # type: ignore[index]

    ig_manual = await service.sync_channel(db.get_channel("ig-test"), tier="manual")  # type: ignore[arg-type]
    assert ig_manual["status"] == "session_expired"
    assert db.get_channel("ig-test")["session_status"] == "expired"  # type: ignore[index]

    tt_pulse = await service.sync_channel(db.get_channel("tt-test"), tier="live_pulse")  # type: ignore[arg-type]
    assert tt_pulse["status"] == "skipped"

    with pytest.raises(ValueError, match="only supported for YouTube"):
        await service.refresh_video_deep("tt_vid_99")


def test_compilation_candidates_accept_null_duration_and_empty_tag_replace(
    client: TestClient,
) -> None:
    db: Database = client.app.state.db  # type: ignore[attr-defined]
    db.upsert_channel("yt-null-dur", "Null Dur Channel", platform="youtube")
    db.upsert_video(
        video_id="shortNullDur",
        channel_id="yt-null-dur",
        platform="youtube",
        title="Short Without Duration #shorts",
        content_type="short",
        duration_seconds=None,
        views=5000,
        viewed_pct=70.0,
        avg_pct_viewed=92.0,
    )
    cand = client.get("/api/analytics/compilation-candidates?channel_id=yt-null-dur&min_views=500")
    assert cand.status_code == 200
    items = cand.json()["candidates"]
    assert len(items) == 1
    assert items[0]["duration_seconds"] is None

    # Adding a tag then clearing via replace_tags=True with empty dict {} must clear tags
    r1 = client.post(
        "/api/metadata",
        json={"items": [{"video_id": "shortNullDur", "tags": {"hook": "fast"}}]},
    )
    assert r1.status_code == 200
    assert db.get_video_tags("shortNullDur") == {"hook": "fast"}

    r2 = client.post(
        "/api/metadata",
        json={"items": [{"video_id": "shortNullDur", "tags": {}, "replace_tags": True}]},
    )
    assert r2.status_code == 200
    assert db.get_video_tags("shortNullDur") == {}


def test_chunked_in_queries_and_snapshot_pruning(db: Database) -> None:
    db.upsert_channel("ch-scale", "Scale Channel")
    # Insert > 1000 videos to verify SQLite 999-param limit is handled by chunking
    video_ids = [f"v_scale_{i:04d}" for i in range(1050)]
    for vid in video_ids[:5]:
        db.upsert_video(video_id=vid, channel_id="ch-scale", title=vid, views=100)
        db.set_video_tags(vid, {"batch": "1"})

    tags_map = db.get_video_tags_map(video_ids)
    assert len(tags_map) == 5

    # Insert 5 old snapshots on the same day (> 14 days ago) + 3 recent snapshots
    old_day = (datetime.now(timezone.utc) - timedelta(days=30)).replace(
        hour=10, minute=0, second=0, microsecond=0
    )
    recent_day = (datetime.now(timezone.utc) - timedelta(days=1)).replace(
        hour=10, minute=0, second=0, microsecond=0
    )
    with db.connection() as conn:
        conn.execute("DELETE FROM video_snapshots WHERE video_id = 'v_scale_0000'")
        for h in range(5):
            conn.execute(
                "INSERT INTO video_snapshots (video_id, channel_id, captured_at, views, source) VALUES (?, ?, ?, ?, ?)",
                ("v_scale_0000", "ch-scale", (old_day + timedelta(hours=h)).isoformat(), 100 + h * 10, "test"),
            )
        for h in range(3):
            conn.execute(
                "INSERT INTO video_snapshots (video_id, channel_id, captured_at, views, source) VALUES (?, ?, ?, ?, ?)",
                ("v_scale_0000", "ch-scale", (recent_day + timedelta(hours=h)).isoformat(), 500 + h * 10, "test"),
            )

    pruned = db.prune_old_snapshots(keep_full_days=14)
    assert pruned == 4  # 5 old snapshots on the same day compacted down to 1

    remaining = db.get_video_snapshots("v_scale_0000")
    assert len(remaining) == 4  # 1 kept from old day + 3 recent
    assert remaining[0]["views"] == 140  # latest snapshot of that old day kept
