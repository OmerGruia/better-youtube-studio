"""Tests for tiered sync classification, YouTube API 50-video batching, and Studio session expiry."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

import httpx
import pytest

from backend.database import Database
from backend.providers.base import ProviderSyncResult, SessionExpiredError
from backend.providers.studio_session import (
    StudioSessionProvider,
    extract_studio_metrics_from_payloads,
)
from backend.providers.youtube_api import (
    YouTubeApiProvider,
    chunk_video_ids,
    parse_iso8601_duration,
)
from backend.services.sync_service import SyncService, classify_video_ids_by_tier


def test_tiered_video_classification() -> None:
    now = datetime(2026, 11, 20, 12, 0, 0, tzinfo=timezone.utc)
    videos = [
        {"video_id": "v_2h", "published_at": (now - timedelta(hours=2)).isoformat()},
        {"video_id": "v_30h", "published_at": (now - timedelta(hours=30)).isoformat()},
        {"video_id": "v_90h", "published_at": (now - timedelta(hours=90)).isoformat()},
    ]
    buckets = classify_video_ids_by_tier(videos, now=now)
    assert buckets["live_pulse"] == ["v_2h"]
    assert buckets["deep_studio"] == ["v_2h", "v_30h"]
    assert buckets["historical"] == ["v_90h"]


def test_youtube_api_helpers_and_50_video_batching() -> None:
    assert parse_iso8601_duration("PT58S") == 58
    assert parse_iso8601_duration("PT12M4S") == 724
    assert parse_iso8601_duration("PT1H2M3S") == 3723

    ids = [f"vid_{i}" for i in range(120)]
    chunks = chunk_video_ids(ids, 50)
    assert [len(c) for c in chunks] == [50, 50, 20]


@pytest.mark.asyncio
async def test_youtube_api_batched_fetch_uses_one_request_per_50_videos() -> None:
    calls: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        calls.append(request)
        req_ids = request.url.params.get("id", "").split(",")
        items = [
            {
                "id": vid,
                "snippet": {
                    "title": f"Video {vid}",
                    "publishedAt": "2026-11-20T10:00:00Z",
                },
                "contentDetails": {"duration": "PT45S"},
                "statistics": {
                    "viewCount": "1234",
                    "likeCount": "99",
                    "commentCount": "12",
                },
            }
            for vid in req_ids
        ]
        return httpx.Response(200, json={"items": items})

    transport = httpx.MockTransport(handler)
    provider = YouTubeApiProvider("fake-api-key", transport=transport)
    video_ids = [f"v{i:03d}" for i in range(65)]
    videos = await provider.fetch_videos_batched("ch-api", video_ids)

    assert len(calls) == 2  # 50 + 15
    assert len(videos) == 65
    assert videos[0].content_type == "short"
    assert videos[0].views == 1234


def test_studio_payload_extractor() -> None:
    payloads = [
        {
            "channelId": "UCtest9999999999",
            "title": "Studio Creator",
            "subscriberCount": "45000",
            "videos": [
                {
                    "videoId": "xyz12345678",
                    "title": "Short Clip",
                    "lengthSeconds": 35,
                    "metrics": {
                        "views": 18400,
                        "likes": 1200,
                        "comments": 44,
                        "shortsViewedPct": 0.795,
                        "averageViewPercentage": 1.18,
                        "impressionsCtr": 0.064,
                        "realtimeViews48h": 14200,
                        "realtimeViews60m": 620,
                    },
                }
            ],
        }
    ]
    ch, vids = extract_studio_metrics_from_payloads(payloads, "studio-1")
    assert ch is not None
    assert ch.youtube_channel_id == "UCtest9999999999"
    assert len(vids) == 1
    v = vids[0]
    assert v.viewed_pct == 79.5
    assert v.avg_pct_viewed == 118.0
    assert v.ctr_pct == 6.4
    assert v.realtime_views_60m == 620
    assert v.content_type == "short"


class _ExpiredStudioProvider(StudioSessionProvider):
    async def fetch_channel_data(self, channel, *, tier="manual", target_video_ids=None) -> ProviderSyncResult:
        raise SessionExpiredError("Redirected to accounts.google.com")


@pytest.mark.asyncio
async def test_sync_service_marks_expired_studio_session(db: Database) -> None:
    db.upsert_channel(
        "studio-exp",
        "Expired Channel",
        add_source_type="studio_session",
        studio_session_path="/tmp/fake-session.json",
        session_status="active",
    )
    service = SyncService(db, studio_provider=_ExpiredStudioProvider())
    results = await service.sync_all(tier="manual")
    assert results[0]["status"] == "session_expired"

    ch = db.get_channel("studio-exp")
    assert ch is not None
    assert ch["session_status"] == "expired"
    assert "accounts.google.com" in (ch["session_message"] or "")
