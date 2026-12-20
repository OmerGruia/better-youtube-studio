"""Tests for tiered sync classification, YouTube API 50-video batching, and Studio session expiry."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

import httpx
import pytest

from backend.database import Database
from backend.providers.base import ProviderSyncResult, SessionExpiredError
from backend.providers.studio_session import (
    StudioSessionProvider,
    extract_scheduled_videos_from_payloads,
    extract_studio_comments,
    extract_studio_metrics_from_payloads,
    extract_video_hub_overview,
    resolve_session_path,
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
    ch, vids, dailies = extract_studio_metrics_from_payloads(payloads, "studio-1")
    assert ch is not None
    assert ch.youtube_channel_id == "UCtest9999999999"
    assert len(vids) == 1
    assert dailies == []
    v = vids[0]
    assert v.viewed_pct == 79.5
    assert v.avg_pct_viewed == 118.0
    assert v.ctr_pct == 6.4
    assert v.realtime_views_60m == 620
    assert v.content_type == "short"


def test_studio_extractor_parses_real_list_creator_videos_and_yta_join() -> None:
    payloads = [
        {
            "videos": [
                {
                    "videoId": "fP7aooGb9WU",
                    "channelId": "UCO4qXpA7l_RNsAr8Pmh2rYw",
                    "title": "Sample Short",
                    "privacy": "VIDEO_PRIVACY_PUBLIC",
                    "timePublishedSeconds": "1795759221",
                    "lengthSeconds": "36",
                    "shorts": {"isShortsRenderable": True},
                    "publicMetrics": {
                        "externalViewCount": "354",
                        "likeCount": "9",
                        "commentCount": "1",
                    },
                },
                {
                    "videoId": "draft123456",
                    "title": "Unpublished Draft",
                    "privacy": "VIDEO_PRIVACY_PRIVATE",
                    "timePublishedSeconds": "0",
                    "lengthSeconds": "20",
                },
            ]
        },
        {
            "results": [
                {
                    "key": "1__TOTALS_TIMELINE_QUERY_KEY",
                    "value": {
                        "resultTable": {
                            "dimensionColumns": [
                                {"dimension": {"type": "DAY"}, "dateIds": {"values": [20261125, 20261126]}}
                            ],
                            "metricColumns": [
                                {
                                    "metric": {"type": "EXTERNAL_VIEWS", "asPercentagesOfTotal": False},
                                    "counts": {"values": [120, 234]},
                                }
                            ],
                        }
                    },
                },
                {
                    "key": "2__TOP_ENTITIES_TABLE_QUERY_KEY",
                    "value": {
                        "resultTable": {
                            "dimensionColumns": [
                                {"dimension": {"type": "VIDEO"}, "strings": {"values": ["fP7aooGb9WU"]}}
                            ],
                            "metricColumns": [
                                {
                                    "metric": {"type": "EXTERNAL_VIEWS", "asPercentagesOfTotal": False},
                                    "counts": {"values": [400]},
                                },
                                {
                                    "metric": {"type": "ENGAGED_VIEWS", "asPercentagesOfTotal": False},
                                    "counts": {"values": [320]},
                                },
                                {
                                    "metric": {"type": "EXTERNAL_WATCH_TIME", "asPercentagesOfTotal": False},
                                    "milliseconds": {"values": [7200000]},
                                },
                                {
                                    "metric": {"type": "VIDEO_THUMBNAIL_IMPRESSIONS", "asPercentagesOfTotal": False},
                                    "counts": {"values": [950]},
                                },
                                {
                                    "metric": {"type": "VIDEO_THUMBNAIL_IMPRESSIONS_VTR", "asPercentagesOfTotal": False},
                                    "percentages": {"values": [14.5]},
                                },
                                {
                                    "metric": {"type": "AVERAGE_WATCH_TIME", "asPercentagesOfTotal": False},
                                    "milliseconds": {"values": [31000]},
                                },
                                {
                                    "metric": {"type": "AVERAGE_WATCH_PERCENTAGE", "asPercentagesOfTotal": False},
                                    "percentages": {"values": [86.1]},
                                },
                            ],
                        }
                    },
                },
            ]
        },
    ]

    ch, vids, dailies = extract_studio_metrics_from_payloads(
        payloads, "studio-main", expected_youtube_channel_id="UCO4qXpA7l_RNsAr8Pmh2rYw"
    )
    assert ch is None  # Video object must never be mistaken for channel metadata
    assert len(vids) == 1  # Private unpublished draft skipped
    v = vids[0]
    assert v.video_id == "fP7aooGb9WU"
    assert v.content_type == "short"
    assert v.views == 400
    assert v.viewed_pct is None  # Never derive Stayed-to-watch from ENGAGED_VIEWS/VIEWS
    assert v.watch_time_hours == 2.0
    assert v.impressions == 950
    assert v.ctr_pct == 14.5
    assert v.avd_seconds == 31.0
    assert v.avg_pct_viewed == 86.1
    assert v.likes == 9
    assert len(dailies) == 2
    assert dailies[0].date == "2026-11-25"
    assert dailies[1].views == 234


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


def test_resolve_session_path_portable_between_host_and_docker(tmp_path) -> None:
    data_dir = tmp_path / "data"
    sessions = data_dir / "sessions"
    sessions.mkdir(parents=True)
    session_file = sessions / "main-channel.json"
    session_file.write_text('{"cookies":[]}', encoding="utf-8")

    # Relative path stored in SQLite resolves cleanly under DATA_DIR
    assert resolve_session_path("sessions/main-channel.json", data_dir) == session_file.resolve()
    # Legacy absolute host path from another machine/host resolves inside Docker /app/data/sessions
    assert (
        resolve_session_path("/Users/someone/dev/repo/data/sessions/main-channel.json", data_dir)
        == session_file
    )


def test_extract_video_hub_overview_cards_and_historical_curve() -> None:
    base_ms = 1795708800000
    browse_payload = {
        "cards": [
            {
                "cardViewModel": {
                    "topContent": {"sectionHeaderViewModel": {"headline": {"content": "Views"}}},
                    "bodyContent": {
                        "lineChartViewModel": {
                            "series": [
                                {
                                    "label": "Views",
                                    "dataPoints": [
                                        {"domain": base_ms + i * 3600000, "measure": i * 150}
                                        for i in range(13)
                                    ],
                                }
                            ]
                        }
                    },
                }
            },
            {
                "cardViewModel": {
                    "topContent": {"sectionHeaderViewModel": {"headline": {"content": "Watch time (hours)"}}},
                    "bodyContent": {"simpleMetricViewModel": {"value": {"content": "4.0"}}},
                }
            },
            {
                "cardViewModel": {
                    "topContent": {"sectionHeaderViewModel": {"headline": {"content": "60-minute views"}}},
                    "bodyContent": {"simpleMetricViewModel": {"value": {"content": "10"}}},
                }
            },
            {
                "cardViewModel": {
                    "topContent": {"sectionHeaderViewModel": {"headline": {"content": "How viewers engaged"}}},
                    "bodyContent": [
                        {
                            "simpleMetricViewModel": {
                                "value": {"content": "56.4%"},
                                "subtitle": {"content": "Stayed to watch"},
                            }
                        },
                        {
                            "simpleMetricViewModel": {
                                "value": {"content": "43.6%"},
                                "subtitle": {"content": "Swiped away"},
                            }
                        },
                    ],
                }
            },
            {
                "cardViewModel": {
                    "topContent": {"sectionHeaderViewModel": {"headline": {"content": "Audience retention"}}},
                    "bodyContent": [
                        {"simpleMetricViewModel": {"value": {"content": "175%"}}},
                        {"simpleMetricViewModel": {"value": {"content": "44%"}}},
                        {
                            "simpleMetricViewModel": {
                                "value": {"content": "0:16"},
                                "subtitle": {"content": "Average view duration"},
                            }
                        },
                    ],
                }
            },
        ]
    }

    hv = extract_video_hub_overview(browse_payload, "OqsOCLwJXZw", "studio-main")
    assert hv.views == 1800
    assert hv.watch_time_hours == 4.0
    assert hv.realtime_views_60m == 10
    assert hv.viewed_pct == 56.4
    assert hv.swiped_away_pct == 43.6
    assert hv.avd_seconds == 16.0
    assert hv.avg_pct_viewed is None
    assert len(hv.historical_snapshots) == 13


def test_extract_studio_comments_parses_heart_and_video_id() -> None:
    payload = {
        "items": [
            {
                "commentThreadRenderer": {
                    "comment": {
                        "commentRenderer": {
                            "commentId": "UgyTestComment123",
                            "authorText": {"simpleText": "@viewer"},
                            "authorThumbnail": {"thumbnails": [{"url": "https://yt3.ggpht.com/avatar.jpg"}]},
                            "contentText": {"runs": [{"text": "Great Short!"}]},
                            "publishedTimeText": {"simpleText": "2 hours ago"},
                            "voteCount": {"simpleText": "14"},
                            "videoThumbnail": {"thumbnails": [{"url": "https://i.ytimg.com/vi/OqsOCLwJXZw/hqdefault.jpg"}]},
                            "actionButtons": {
                                "commentActionButtonsRenderer": {
                                    "creatorHeart": {
                                        "creatorHeartRenderer": {"isHearted": True}
                                    }
                                }
                            },
                        }
                    }
                }
            }
        ]
    }
    parsed = extract_studio_comments([payload], "studio-main")
    assert len(parsed) == 1
    c = parsed[0]
    assert c["comment_id"] == "UgyTestComment123"
    assert c["video_id"] == "OqsOCLwJXZw"
    assert c["author_name"] == "@viewer"
    assert c["text"] == "Great Short!"
    assert c["like_count"] == 14
    assert c["is_hearted"] is True


def test_extract_studio_comments_parses_nested_video_thumbnail_and_replies() -> None:
    payload = {
        "contents": {
            "itemSectionRenderer": {
                "contents": [
                    {
                        "commentThreadRenderer": {
                            "comment": {
                                "commentRenderer": {
                                    "commentId": "UgxwTop1",
                                    "authorText": {"simpleText": "@viewer1"},
                                    "contentText": {"runs": [{"text": "Lost the race, won his aura"}]},
                                    "publishedTimeText": {"simpleText": "27 minutes ago"},
                                    "videoThumbnail": {
                                        "commentVideoThumbnailRenderer": {
                                            "videoId": "K0b7i-LALlE",
                                            "thumbnail": {
                                                "thumbnails": [
                                                    {"url": "https://i.ytimg.com/vi_webp/K0b7i-LALlE/default.webp"}
                                                ]
                                            },
                                        }
                                    },
                                }
                            },
                            "replies": {
                                "commentRepliesRenderer": {
                                    "contents": [
                                        {
                                            "commentRenderer": {
                                                "commentId": "UgxwTop1.Reply1",
                                                "authorText": {"simpleText": "@viewer2"},
                                                "contentText": {"runs": [{"text": "fr"}]},
                                                "publishedTimeText": {"simpleText": "10 minutes ago"},
                                            }
                                        }
                                    ]
                                }
                            },
                        }
                    },
                    {
                        "commentThreadRenderer": {
                            "comment": {
                                "commentRenderer": {
                                    "commentId": "UgxwWebpOnly",
                                    "authorText": {"simpleText": "@viewer3"},
                                    "contentText": {"runs": [{"text": "nice"}]},
                                    "videoThumbnail": {
                                        "commentVideoThumbnailRenderer": {
                                            "thumbnail": {
                                                "thumbnails": [
                                                    {"url": "https://i.ytimg.com/vi_webp/TbQOTDmmkrM/hqdefault.webp"}
                                                ]
                                            }
                                        }
                                    },
                                }
                            }
                        }
                    },
                ]
            }
        }
    }
    parsed = {c["comment_id"]: c for c in extract_studio_comments([payload], "studio-main")}
    assert parsed["UgxwTop1"]["video_id"] == "K0b7i-LALlE"
    assert parsed["UgxwTop1.Reply1"]["video_id"] == "K0b7i-LALlE"
    assert parsed["UgxwWebpOnly"]["video_id"] == "TbQOTDmmkrM"


def test_extract_scheduled_videos_from_studio_payload() -> None:
    payload = {
        "videos": [
            {
                "videoId": "5YhByKJiRfM",
                "title": "Scheduled GTA 6 Short",
                "privacy": "VIDEO_PRIVACY_PRIVATE",
                "timePublishedSeconds": "0",
                "lengthSeconds": "34",
                "shorts": {"isShortsRenderable": True},
                "scheduledPublishingDetails": {
                    "scheduledPublishings": [
                        {
                            "scheduledTimeSeconds": "1795800000",
                            "status": "SCHEDULED",
                        }
                    ]
                },
            },
            {
                "videoId": "AlreadyPub1",
                "title": "Already Public Video",
                "privacy": "VIDEO_PRIVACY_PUBLIC",
                "scheduledPublishingDetails": {
                    "scheduledPublishings": [
                        {
                            "scheduledTimeSeconds": "1795800000",
                            "status": "SCHEDULED",
                        }
                    ]
                },
            },
            {
                "videoId": "PastSched12",
                "title": "Past Scheduled Video",
                "privacy": "VIDEO_PRIVACY_PRIVATE",
                "scheduledPublishingDetails": {
                    "scheduledPublishings": [
                        {
                            "scheduledTimeSeconds": "1700000000",
                            "status": "SCHEDULED",
                        }
                    ]
                },
            },
        ]
    }
    scheduled = extract_scheduled_videos_from_payloads(
        [payload], "studio-main", now_ts=1795700000.0
    )
    assert len(scheduled) == 1
    assert scheduled[0].video_id == "5YhByKJiRfM"
    assert scheduled[0].content_type == "short"
    assert scheduled[0].scheduled_for.startswith("2026-11-")


def test_youtubei_direct_http_encoders_and_auth_header(tmp_path) -> None:
    import json
    from backend.providers.studio_session import (
        _build_sapisidhash_header,
        _encode_delegation_context,
        _encode_hub_overview_params,
        _load_youtube_cookies_from_session,
    )

    assert _encode_delegation_context("UCO4qXpA7l_RNsAr8Pmh2rYw") == "EhhVQ080cVhwQTdsX1JOc0FyOFBtaDJyWXcqAggI"
    assert _encode_hub_overview_params("G_I58BEn1sY") == "wgwPCg0KC0dfSTU4QkVuMXNZ"

    header = _build_sapisidhash_header(
        {"SAPISID": "abc", "__Secure-1PAPISID": "def", "__Secure-3PAPISID": "ghi"},
        now_ts=1700000000,
    )
    assert header is not None
    assert "SAPISIDHASH 1700000000_" in header
    assert "SAPISID1PHASH 1700000000_" in header
    assert "SAPISID3PHASH 1700000000_" in header
    assert _build_sapisidhash_header({}) is None

    session_file = tmp_path / "session.json"
    session_file.write_text(
        json.dumps(
            {
                "cookies": [
                    {"name": "SAPISID", "value": "live-token", "domain": ".youtube.com", "expires": 9999999999},
                    {"name": "OLD", "value": "expired", "domain": ".youtube.com", "expires": 1000},
                    {"name": "OTHER", "value": "ignore", "domain": ".example.com", "expires": 9999999999},
                ]
            }
        ),
        encoding="utf-8",
    )
    loaded = _load_youtube_cookies_from_session(session_file)
    assert loaded == {"SAPISID": "live-token"}


@pytest.mark.asyncio
async def test_studio_provider_uses_direct_http_and_falls_back_on_401(tmp_path, monkeypatch) -> None:
    import json
    import httpx

    session_file = tmp_path / "sessions" / "main.json"
    session_file.parent.mkdir(parents=True)
    session_file.write_text(
        json.dumps(
            {
                "cookies": [
                    {"name": "SAPISID", "value": "sapisid-val", "domain": ".youtube.com", "expires": 9999999999},
                ]
            }
        ),
        encoding="utf-8",
    )

    channel = {
        "id": "studio-main",
        "name": "Main",
        "youtube_channel_id": "UCO4qXpA7l_RNsAr8Pmh2rYw",
        "studio_session_path": "sessions/main.json",
    }

    # Case 1: Direct HTTP succeeds -> Playwright fallback is never called
    class _OkClient:
        def __init__(self, *args, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            return False

        async def post(self, url, **kwargs):
            req = httpx.Request("POST", url)
            if "list_creator_videos" in url:
                return httpx.Response(
                    200,
                    request=req,
                    json={
                        "videos": [
                            {
                                "videoId": "vidFast0001",
                                "title": "Fast HTTP Short",
                                "privacy": "VIDEO_PRIVACY_PUBLIC",
                                "timePublishedSeconds": "1795700000",
                                "lengthSeconds": "20",
                                "publicMetrics": {"viewCount": "1234", "likeCount": "50"},
                            }
                        ]
                    },
                )
            if "get_creator_channels" in url:
                return httpx.Response(
                    200,
                    request=req,
                    json={
                        "channels": [
                            {
                                "channelId": "UCO4qXpA7l_RNsAr8Pmh2rYw",
                                "title": "Main",
                                "metric": {"subscriberCount": "361"},
                            }
                        ]
                    },
                )
            return httpx.Response(200, request=req, json={})

    monkeypatch.setattr(httpx, "AsyncClient", _OkClient)
    provider = StudioSessionProvider(data_dir=tmp_path)

    async def _fail_if_playwright(*args, **kwargs):
        raise AssertionError("Playwright fallback should not be called when direct HTTP succeeds")

    monkeypatch.setattr(provider, "_fetch_channel_data_playwright", _fail_if_playwright)
    res = await provider.fetch_channel_data(channel, tier="live_pulse")
    assert len(res.videos) == 1
    assert res.videos[0].video_id == "vidFast0001"
    assert res.videos[0].views == 1234
    assert res.channel is not None and res.channel.subscriber_count == 361
    assert res.scheduled_videos_fetched is True

    # Case 2: Direct HTTP returns 401 -> transparently falls back to Playwright
    class _UnauthClient(_OkClient):
        async def post(self, url, **kwargs):
            return httpx.Response(401, request=httpx.Request("POST", url), json={"error": {"code": 401}})

    monkeypatch.setattr(httpx, "AsyncClient", _UnauthClient)
    fallback_called = False

    async def _fake_playwright(*args, **kwargs):
        nonlocal fallback_called
        fallback_called = True
        return ProviderSyncResult(provider="studio_session", warnings=["fallback-ok"])

    monkeypatch.setattr(provider, "_fetch_channel_data_playwright", _fake_playwright)
    res2 = await provider.fetch_channel_data(channel, tier="live_pulse")
    assert fallback_called is True
    assert res2.warnings == ["fallback-ok"]


@pytest.mark.asyncio
async def test_find_deleted_video_ids_and_db_prune(tmp_path, db: Database, monkeypatch) -> None:
    import json
    import httpx

    session_file = tmp_path / "sessions" / "main.json"
    session_file.parent.mkdir(parents=True)
    session_file.write_text(
        json.dumps(
            {
                "cookies": [
                    {"name": "SAPISID", "value": "sapisid-val", "domain": ".youtube.com", "expires": 9999999999},
                ]
            }
        ),
        encoding="utf-8",
    )

    class _VerifyClient:
        def __init__(self, *args, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            return False

        async def post(self, url, **kwargs):
            req = httpx.Request("POST", url)
            return httpx.Response(
                200,
                request=req,
                json={"videos": [{"videoId": "aliveVid001", "status": "VIDEO_STATUS_PROCESSED"}]},
            )

    monkeypatch.setattr(httpx, "AsyncClient", _VerifyClient)
    provider = StudioSessionProvider(data_dir=tmp_path)
    channel = {
        "id": "studio-del",
        "name": "Del Channel",
        "youtube_channel_id": "UCO4qXpA7l_RNsAr8Pmh2rYw",
        "studio_session_path": "sessions/main.json",
    }
    deleted = await provider.find_deleted_video_ids(channel, ["aliveVid001", "goneVid0002"])
    assert deleted == ["goneVid0002"]

    db.upsert_channel("studio-del", "Del Channel")
    db.upsert_video(video_id="aliveVid001", channel_id="studio-del", title="Alive", views=10)
    db.upsert_video(video_id="goneVid0002", channel_id="studio-del", title="Deleted", views=0)
    assert db.delete_videos("studio-del", deleted) == 1
    with db.connection() as conn:
        rem = [r["video_id"] for r in conn.execute("SELECT video_id FROM videos WHERE channel_id = 'studio-del'").fetchall()]
    assert rem == ["aliveVid001"]
