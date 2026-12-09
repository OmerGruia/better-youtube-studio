"""Tests for lightweight live metrics pulse (Studio HTTP, Data API v3 fallback, TTL cache, DB fallback)."""

from __future__ import annotations

import asyncio
import json
from pathlib import Path
from typing import Any

import httpx
import pytest
from fastapi.testclient import TestClient

from backend.config import AppConfig
from backend.database import Database
from backend.main import create_app
from backend.providers.base import RateLimitError
from backend.providers.studio_session import StudioSessionProvider
from backend.providers.youtube_api import YouTubeApiProvider
from backend.routers import channels as channels_router


def _write_session_file(path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(
        json.dumps(
            {
                "cookies": [
                    {"name": "SAPISID", "value": "test-sapisid", "domain": ".youtube.com", "path": "/"},
                    {"name": "SID", "value": "test-sid", "domain": ".google.com", "path": "/"},
                ]
            }
        ),
        encoding="utf-8",
    )


def test_fetch_live_pulse_http_success_and_limits(tmp_path: Path) -> None:
    session_path = tmp_path / "sessions" / "ch1.json"
    _write_session_file(session_path)

    seen_urls: list[str] = []
    seen_video_ids: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen_urls.append(str(request.url))
        body = json.loads(request.content.decode("utf-8"))
        if "get_creator_channels" in request.url.path:
            return httpx.Response(
                200,
                json={
                    "channels": [
                        {
                            "channelId": "UC1234567890abcdef",
                            "title": "Test Creator",
                            "metric": {
                                "subscriberCount": "14285",
                                "viewCount": "987654",
                            },
                        }
                    ]
                },
            )
        if "get_creator_videos" in request.url.path:
            seen_video_ids.extend(body.get("videoIds") or [])
            return httpx.Response(
                200,
                json={
                    "videos": [
                        {
                            "videoId": vid,
                            "title": f"Video {vid}",
                            "publicMetrics": {
                                "viewCount": "1200",
                                "likeCount": "55",
                                "commentCount": "7",
                            },
                        }
                        for vid in (body.get("videoIds") or [])
                    ]
                },
            )
        return httpx.Response(404)

    provider = StudioSessionProvider(
        data_dir=tmp_path,
        transport=httpx.MockTransport(handler),
    )
    channel = {
        "id": "ch-1",
        "youtube_channel_id": "UC1234567890abcdef",
        "studio_session_path": "sessions/ch1.json",
    }
    # Pass 20 video IDs; should cap at 15 and never call yta_web/join or browse
    input_ids = [f"vid_{i:02d}_abcd" for i in range(20)]
    result = asyncio.run(provider.fetch_live_pulse_http(channel, input_ids))

    assert result is not None
    assert result["subscriber_count"] == 14285
    assert result["subscriber_count_exact"] is True
    assert result["total_views"] == 987654
    assert len(result["videos"]) == 15
    assert len(seen_video_ids) == 15
    assert not any("yta_web" in u or "browse" in u for u in seen_urls)


def test_fetch_live_pulse_http_auth_fallback_and_429(tmp_path: Path) -> None:
    session_path = tmp_path / "sessions" / "ch1.json"
    _write_session_file(session_path)
    channel = {
        "id": "ch-1",
        "youtube_channel_id": "UC1234567890abcdef",
        "studio_session_path": "sessions/ch1.json",
    }

    p_401 = StudioSessionProvider(
        data_dir=tmp_path,
        transport=httpx.MockTransport(lambda _req: httpx.Response(401, json={})),
    )
    assert asyncio.run(p_401.fetch_live_pulse_http(channel, ["vid_01_abcd"])) is None

    p_429 = StudioSessionProvider(
        data_dir=tmp_path,
        transport=httpx.MockTransport(lambda _req: httpx.Response(429, json={})),
    )
    with pytest.raises(RateLimitError):
        asyncio.run(p_429.fetch_live_pulse_http(channel, ["vid_01_abcd"]))

    # Missing UC id returns None
    assert asyncio.run(p_401.fetch_live_pulse_http({"id": "ch-1"}, ["vid_01_abcd"])) is None


def test_youtube_api_fetch_live_pulse_exact_flag_and_429() -> None:
    def make_handler(sub_count: str) -> httpx.MockTransport:
        def handler(request: httpx.Request) -> httpx.Response:
            if request.url.path.endswith("/channels"):
                return httpx.Response(
                    200,
                    json={
                        "items": [
                            {
                                "id": "UC1234567890abcdef",
                                "statistics": {"subscriberCount": sub_count, "viewCount": "50000"},
                            }
                        ]
                    },
                )
            if request.url.path.endswith("/videos"):
                return httpx.Response(
                    200,
                    json={
                        "items": [
                            {
                                "id": "vid_01_abcd",
                                "statistics": {"viewCount": "321", "likeCount": "12", "commentCount": "3"},
                            }
                        ]
                    },
                )
            return httpx.Response(404)

        return httpx.MockTransport(handler)

    ch = {"id": "ch-1", "youtube_channel_id": "UC1234567890abcdef"}
    small = YouTubeApiProvider("test-key", transport=make_handler("850"))
    res_small = asyncio.run(small.fetch_live_pulse(ch, ["vid_01_abcd"]))
    assert res_small is not None
    assert res_small["subscriber_count"] == 850
    assert res_small["subscriber_count_exact"] is True
    assert res_small["videos"] == [
        {"video_id": "vid_01_abcd", "views": 321, "likes": 12, "comments": 3}
    ]

    large = YouTubeApiProvider("test-key", transport=make_handler("15000"))
    res_large = asyncio.run(large.fetch_live_pulse(ch, ["vid_01_abcd"]))
    assert res_large is not None
    assert res_large["subscriber_count_exact"] is False

    rl = YouTubeApiProvider(
        "test-key",
        transport=httpx.MockTransport(lambda _req: httpx.Response(429, json={})),
    )
    with pytest.raises(RateLimitError):
        asyncio.run(rl.fetch_live_pulse(ch, ["vid_01_abcd"]))


def test_live_endpoint_cache_fallback_and_404(
    temp_config: AppConfig, monkeypatch: pytest.MonkeyPatch
) -> None:
    app = create_app(temp_config)
    db: Database = app.state.db
    channels_router._LIVE_CACHE.clear()

    with TestClient(app) as tc:
        # 404 for unknown channel
        assert tc.get("/api/channels/nonexistent/live").status_code == 404

        # Create YouTube channel with studio session + 1 video
        session_path = temp_config.sessions_dir / "ch-yt.json"
        _write_session_file(session_path)
        db.upsert_channel(
            "ch-yt",
            "YT Live",
            platform="youtube",
            youtube_channel_id="UC1234567890abcdef",
            studio_session_path="sessions/ch-yt.json",
            subscriber_count=100,
            total_views=1000,
        )
        db.upsert_video(
            video_id="vid_01_abcd",
            channel_id="ch-yt",
            title="Live Video",
            views=50,
            likes=5,
            comments=1,
            published_at="2026-12-09T09:00:00Z",
        )

        # Create TikTok channel
        db.upsert_channel(
            "ch-tt",
            "TT Account",
            platform="tiktok",
            subscriber_count=420,
            total_views=8800,
        )
        db.upsert_video(
            video_id="tt_vid_1",
            channel_id="ch-tt",
            title="TT Video",
            views=777,
            likes=44,
            comments=6,
            published_at="2026-12-09T09:00:00Z",
        )

        # 1. Studio HTTP + 4s TTL cache hit & expiry
        studio_calls = 0

        async def fake_studio_pulse(
            self: StudioSessionProvider, channel: dict[str, Any], video_ids: list[str] | None = None
        ) -> dict[str, Any] | None:
            nonlocal studio_calls
            studio_calls += 1
            return {
                "subscriber_count": 100 + studio_calls,
                "subscriber_count_exact": True,
                "total_views": 1000 + studio_calls,
                "videos": [{"video_id": "vid_01_abcd", "views": 50 + studio_calls, "likes": 5, "comments": 1}],
            }

        monkeypatch.setattr(StudioSessionProvider, "fetch_live_pulse_http", fake_studio_pulse)

        fake_now = [100.0]
        monkeypatch.setattr(channels_router.time, "monotonic", lambda: fake_now[0])

        version_before = db.data_version
        r1 = tc.get("/api/channels/ch-yt/live")
        assert r1.status_code == 200
        b1 = r1.json()
        assert b1["source"] == "studio_http"
        assert b1["recommended_interval_sec"] == 5
        assert b1["subscriber_count"] == 101
        assert studio_calls == 1
        assert db.data_version == version_before  # zero SQLite writes

        # Within 4s TTL -> cached
        fake_now[0] = 102.5
        r2 = tc.get("/api/channels/ch-yt/live")
        assert r2.status_code == 200
        assert r2.json()["subscriber_count"] == 101
        assert studio_calls == 1

        # After 4s TTL -> fresh upstream call
        fake_now[0] = 105.0
        r3 = tc.get("/api/channels/ch-yt/live")
        assert r3.status_code == 200
        assert r3.json()["subscriber_count"] == 102
        assert studio_calls == 2

        # 2. Data API v3 fallback when studio_http returns None
        channels_router._LIVE_CACHE.clear()
        db.update_settings({"youtube_api_key": "fake-api-key"})

        async def fake_studio_none(
            self: StudioSessionProvider, channel: dict[str, Any], video_ids: list[str] | None = None
        ) -> None:
            return None

        async def fake_yt_api(
            self: YouTubeApiProvider, channel: dict[str, Any], video_ids: list[str] | None = None
        ) -> dict[str, Any]:
            return {
                "subscriber_count": 500,
                "subscriber_count_exact": True,
                "total_views": 2000,
                "videos": [{"video_id": "vid_01_abcd", "views": 99, "likes": 10, "comments": 2}],
            }

        monkeypatch.setattr(StudioSessionProvider, "fetch_live_pulse_http", fake_studio_none)
        monkeypatch.setattr(YouTubeApiProvider, "fetch_live_pulse", fake_yt_api)

        r_api = tc.get("/api/channels/ch-yt/live")
        assert r_api.status_code == 200
        b_api = r_api.json()
        assert b_api["source"] == "youtube_api"
        assert b_api["recommended_interval_sec"] == 30
        assert b_api["subscriber_count"] == 500

        # 3. Non-YouTube channel -> db_fallback
        r_tt = tc.get("/api/channels/ch-tt/live")
        assert r_tt.status_code == 200
        b_tt = r_tt.json()
        assert b_tt["source"] == "db_fallback"
        assert b_tt["recommended_interval_sec"] == 30
        assert b_tt["subscriber_count"] == 420
        assert b_tt["videos"][0]["video_id"] == "tt_vid_1"
