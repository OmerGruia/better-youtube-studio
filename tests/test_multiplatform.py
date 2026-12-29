"""Unit and API tests for Instagram & TikTok multi-platform support."""

from __future__ import annotations

import asyncio
from datetime import datetime, timezone
from pathlib import Path
from unittest.mock import AsyncMock, patch

from fastapi.testclient import TestClient

from backend.config import AppConfig
from backend.database import Database
from backend.main import create_app
from backend.providers.base import (
    NormalizedChannel,
    NormalizedScheduledVideo,
    NormalizedVideo,
    ProviderSyncResult,
    SessionExpiredError,
)
from backend.providers.instagram_session import (
    extract_instagram_comments_from_payloads,
    extract_instagram_metrics_from_payloads,
)
from backend.providers.tiktok_session import extract_tiktok_comments_from_payloads
from backend.services.sync_service import SyncService


def _make_test_app(tmp_path: Path):
    cfg = AppConfig(
        data_dir=tmp_path / "data",
        db_path=tmp_path / "data" / "studio.db",
        sessions_dir=tmp_path / "data" / "sessions",
        imports_dir=tmp_path / "data" / "imports",
        queue_dir=tmp_path / "data" / "queue",
        static_dir=tmp_path / "static",
        scheduler_enabled=False,
        log_level="WARNING",
        default_youtube_api_key="",
        default_queue_feed_source="",
    )
    cfg.sessions_dir.mkdir(parents=True, exist_ok=True)
    app = create_app(cfg)
    return app, cfg


def test_extract_instagram_metrics_profile_reels_posts_scheduled_and_daily():
    now_ts = datetime(2026, 12, 29, 12, 0, 0, tzinfo=timezone.utc).timestamp()
    future_ts = int(now_ts + 7200)
    past_ts = int(now_ts - 86400)

    payloads = [
        # Profile info
        {
            "data": {
                "user": {
                    "username": "creator.ig",
                    "full_name": "Creator IG",
                    "profile_pic_url_hd": "https://cdn.example.com/ig-avatar.jpg",
                    "edge_followed_by": {"count": 12450},
                }
            }
        },
        # REST v1 Reels feed + photo post + carousel post
        {
            "items": [
                {
                    "pk": "111222333",
                    "code": "REEL_ABC",
                    "media_type": 2,
                    "product_type": "clips",
                    "video_duration": 20.0,
                    "taken_at": past_ts,
                    "caption": {"text": "Lighting breakdown #reels #lighting"},
                    "image_versions2": {
                        "candidates": [{"url": "https://cdn.example.com/reel.jpg"}]
                    },
                    "play_count": 18000,
                    "like_count": 920,
                    "comment_count": 44,
                    "reshare_count": 110,
                    "save_count": 230,
                    "insights": {
                        "data": [
                            {"name": "reach", "values": [{"value": 15200}]},
                            {"name": "impressions", "values": [{"value": 19500}]},
                            {"name": "ig_reels_avg_watch_time", "values": [{"value": 12500}]},
                        ]
                    },
                },
                {
                    "pk": "444555666",
                    "code": "PHOTO_XYZ",
                    "media_type": 1,
                    "taken_at": past_ts,
                    "caption": {"text": "Studio desk setup #desk"},
                    "display_url": "https://cdn.example.com/photo.jpg",
                    "like_count": 310,
                    "comment_count": 12,
                    "insights": {"reach": 4200, "saved": 48, "shares": 19},
                },
                {
                    "pk": "777888999",
                    "code": "CAROUSEL_1",
                    "media_type": 8,
                    "taken_at": past_ts,
                    "caption": {"text": "Color grading steps"},
                    "carousel_media": [
                        {
                            "image_versions2": {
                                "candidates": [{"url": "https://cdn.example.com/c1.jpg"}]
                            }
                        }
                    ],
                    "like_count": 520,
                    "comment_count": 18,
                    "insights": {"impressions": 6800, "reach": 5100, "saved": 95},
                },
                {
                    "pk": "999000111",
                    "code": "SCHED_1",
                    "media_type": 2,
                    "product_type": "clips",
                    "caption": {"text": "Upcoming Reel"},
                    "scheduled_publish_time": future_ts,
                    "video_duration": 15.0,
                },
            ]
        },
        # Daily insights
        {
            "metrics": [
                {"date": "2026-12-28", "views": 5400, "follower_delta": 35},
                {"date": "2026-12-29", "reach": 6100, "net_followers": 42},
            ]
        },
    ]

    ch, videos, scheduled, daily = extract_instagram_metrics_from_payloads(
        payloads, "ig-main", fallback_name="Fallback IG", now_ts=now_ts
    )

    assert ch is not None
    assert ch.platform == "instagram"
    assert ch.handle == "@creator.ig"
    assert ch.name == "Creator IG"
    assert ch.subscriber_count == 12450

    by_id = {v.video_id: v for v in videos}
    assert set(by_id.keys()) == {"ig_REEL_ABC", "ig_PHOTO_XYZ", "ig_CAROUSEL_1"}

    reel = by_id["ig_REEL_ABC"]
    assert reel.content_type == "short"
    assert reel.title == "Lighting breakdown"
    assert reel.views == 18000
    assert reel.likes == 920
    assert reel.comments == 44
    assert reel.shares == 110
    assert reel.saves == 230
    assert reel.reach == 15200
    assert reel.impressions == 19500
    assert reel.avd_seconds == 12.5
    assert reel.avg_pct_viewed == 62.5
    assert reel.watch_time_hours == 62.5

    photo = by_id["ig_PHOTO_XYZ"]
    assert photo.content_type == "post"
    assert photo.title == "Studio desk setup"
    assert photo.views == 4200
    assert photo.saves == 48
    assert photo.shares == 19

    carousel = by_id["ig_CAROUSEL_1"]
    assert carousel.content_type == "post"
    assert carousel.thumbnail_url == "https://cdn.example.com/c1.jpg"
    assert carousel.views == 6800

    assert len(scheduled) == 1
    assert scheduled[0].video_id == "ig_sched_SCHED_1"
    assert scheduled[0].content_type == "short"

    assert len(daily) == 2
    assert daily[0].date == "2026-12-28"
    assert daily[0].views == 5400
    assert daily[0].subs_gained == 35
    assert daily[1].views == 6100
    assert daily[1].subs_gained == 42


def test_extract_instagram_and_tiktok_comments():
    now_ts = datetime(2026, 12, 29, 12, 0, 0, tzinfo=timezone.utc).timestamp()

    ig_payloads = [
        {
            "_video_id": "ig_REEL_ABC",
            "comments": [
                {
                    "pk": "1001",
                    "text": "Awesome breakdown!",
                    "created_at": int(now_ts - 3600 * 2),
                    "comment_like_count": 14,
                    "has_liked_comment": True,
                    "user": {
                        "username": "viewer1",
                        "profile_pic_url": "https://cdn.example.com/u1.jpg",
                    },
                }
            ],
        },
        {
            "_video_id": "ig_PHOTO_XYZ",
            "xdt_api__v1__media__media_id__comments__connection": {
                "edges": [
                    {
                        "node": {
                            "pk": "1002",
                            "text": "Clean desk!",
                            "created_at": int(now_ts - 300),
                            "like_count": 3,
                            "user": {"username": "creator.ig"},
                        }
                    }
                ]
            },
        },
    ]
    ig_comments = extract_instagram_comments_from_payloads(
        ig_payloads, "ig-main", owner_username="@creator.ig", now_ts=now_ts
    )
    assert len(ig_comments) == 2
    by_ig = {c["comment_id"]: c for c in ig_comments}
    assert by_ig["igc_1001"]["platform"] == "instagram"
    assert by_ig["igc_1001"]["video_id"] == "ig_REEL_ABC"
    assert by_ig["igc_1001"]["is_hearted"] is True
    assert by_ig["igc_1001"]["author_is_owner"] is False
    assert by_ig["igc_1002"]["author_is_owner"] is True
    assert by_ig["igc_1002"]["video_id"] == "ig_PHOTO_XYZ"

    tt_payloads = [
        {
            "comments": [
                {
                    "cid": "9001",
                    "aweme_id": "7412345678901234567",
                    "text": "Love this edit",
                    "create_time": int(now_ts - 7200),
                    "digg_count": 21,
                    "is_author_digged": True,
                    "user": {
                        "unique_id": "ttfan",
                        "nickname": "TikTok Fan",
                        "avatar_thumb": {"url_list": ["https://cdn.example.com/tt1.jpg"]},
                    },
                }
            ]
        }
    ]
    tt_comments = extract_tiktok_comments_from_payloads(tt_payloads, "tt-main", now_ts=now_ts)
    assert len(tt_comments) == 1
    assert tt_comments[0]["comment_id"] == "ttc_9001"
    assert tt_comments[0]["platform"] == "tiktok"
    assert tt_comments[0]["video_id"] == "tt_7412345678901234567"
    assert tt_comments[0]["author_name"] == "@ttfan"
    assert tt_comments[0]["like_count"] == 21
    assert tt_comments[0]["is_hearted"] is True


def test_sync_service_instagram_lifecycle(tmp_path: Path):
    db = Database(tmp_path / "studio.db")
    db.upsert_channel(
        "ig-main",
        "Creator IG",
        platform="instagram",
        handle="@creator.ig",
        add_source_type="instagram_session",
        studio_session_path="sessions/instagram-main.json",
        session_status="active",
    )
    ch = db.get_channel("ig-main")
    assert ch is not None

    mock_ig = AsyncMock()
    mock_ig.data_dir = tmp_path
    mock_ig.fetch_channel_data.return_value = ProviderSyncResult(
        provider="instagram_session",
        channel=NormalizedChannel(
            channel_id="ig-main",
            name="Creator IG",
            platform="instagram",
            handle="@creator.ig",
            subscriber_count=15000,
        ),
        videos=[
            NormalizedVideo(
                video_id="ig_REEL1",
                channel_id="ig-main",
                platform="instagram",
                title="Shared Hook Clip",
                content_type="short",
                views=9500,
                likes=400,
                comments=20,
                shares=55,
                saves=80,
                published_at="2026-12-28T10:00:00+00:00",
            ),
            NormalizedVideo(
                video_id="ig_POST1",
                channel_id="ig-main",
                platform="instagram",
                title="Behind the scenes photo",
                content_type="post",
                views=3200,
                likes=190,
                comments=9,
                published_at="2026-12-27T10:00:00+00:00",
            ),
        ],
        scheduled_videos=[
            NormalizedScheduledVideo(
                video_id="ig_sched_1",
                channel_id="ig-main",
                title="Tomorrow Reel",
                scheduled_for="2026-12-30T15:00:00+00:00",
                content_type="short",
            )
        ],
        scheduled_videos_fetched=True,
    )

    service = SyncService(db, instagram_provider=mock_ig)

    # 1. live_pulse skipped
    skip_res = asyncio.run(service.sync_channel(ch, tier="live_pulse"))
    assert skip_res["status"] == "skipped"
    mock_ig.fetch_channel_data.assert_not_awaited()

    # 2. manual persists videos, posts, and scheduled videos
    ok_res = asyncio.run(service.sync_channel(ch, tier="manual"))
    assert ok_res["status"] == "success"
    assert ok_res["videos_updated"] == 2
    ch_after = db.get_channel("ig-main")
    assert ch_after is not None
    assert ch_after["shorts_count"] == 1
    assert ch_after["posts_count"] == 1
    assert ch_after["video_count"] == 2

    sched = db.list_scheduled_videos("ig-main")
    assert len(sched) == 1
    assert sched[0]["platform"] == "instagram"

    # 3. SessionExpiredError marks channel expired
    mock_ig.fetch_channel_data.side_effect = SessionExpiredError("Instagram session expired")
    exp_res = asyncio.run(service.sync_channel(ch_after, tier="manual"))
    assert exp_res["status"] == "session_expired"
    assert db.get_channel("ig-main")["session_status"] == "expired"


def test_api_multiplatform_import_refresh_comments_and_cross_platform(tmp_path: Path):
    app, cfg = _make_test_app(tmp_path)
    client = TestClient(app)

    # Import Instagram cookies with handle
    res = client.post(
        "/api/channels/import-cookies",
        json={
            "account_name": "Creator IG",
            "platform": "instagram",
            "handle": "@creator.ig",
            "cookies_json": [
                {
                    "name": "sessionid",
                    "value": "abc123",
                    "domain": ".instagram.com",
                    "path": "/",
                }
            ],
        },
    )
    assert res.status_code == 200
    ig_ch = res.json()
    assert ig_ch["platform"] == "instagram"
    assert ig_ch["handle"] == "@creator.ig"
    ig_id = ig_ch["id"]

    # Refresh Instagram session (mock Playwright helper)
    with patch(
        "backend.routers.channels.refresh_studio_session",
        new=AsyncMock(return_value=(True, "Instagram session active.")),
    ):
        r_ref = client.post(f"/api/channels/{ig_id}/refresh-session")
    assert r_ref.status_code == 200
    assert r_ref.json()["ok"] is True

    # Seed YouTube + TikTok + Instagram channels & matched clip for 3-way cross-platform
    db: Database = app.state.db
    db.upsert_channel("yt-main", "Creator YT", platform="youtube", subscriber_count=50000)
    db.upsert_channel(
        "tt-main",
        "Creator TT",
        platform="tiktok",
        studio_session_path="sessions/tiktok-main.json",
        subscriber_count=20000,
    )
    for vid, cid, plat, views in (
        ("yt_clip_1", "yt-main", "youtube", 12000),
        ("tt_clip_1", "tt-main", "tiktok", 25000),
        ("ig_clip_1", ig_id, "instagram", 18000),
    ):
        db.upsert_video(
            video_id=vid,
            channel_id=cid,
            platform=plat,
            title="Same Viral Hook",
            canonical_clip_id="hook-001",
            content_type="short",
            views=views,
            likes=500,
            comments=25,
            published_at="2026-12-28T10:00:00+00:00",
        )

    # Comment sync dispatches to TikTok & Instagram providers
    sync_service: SyncService = app.state.sync_service
    with (
        patch.object(
            sync_service.tiktok_provider,
            "fetch_comments",
            new=AsyncMock(
                return_value=[
                    {
                        "comment_id": "ttc_1",
                        "channel_id": "tt-main",
                        "platform": "tiktok",
                        "video_id": "tt_clip_1",
                        "author_name": "@ttuser",
                        "text": "TikTok fire!",
                        "like_count": 7,
                        "is_hearted": False,
                        "author_is_owner": False,
                    }
                ]
            ),
        ),
        patch.object(
            sync_service.instagram_provider,
            "fetch_comments",
            new=AsyncMock(
                return_value=[
                    {
                        "comment_id": "igc_1",
                        "channel_id": ig_id,
                        "platform": "instagram",
                        "video_id": "ig_clip_1",
                        "author_name": "@iguser",
                        "text": "IG fire!",
                        "like_count": 9,
                        "is_hearted": False,
                        "author_is_owner": False,
                    }
                ]
            ),
        ),
    ):
        r_tt = client.post("/api/comments/sync", json={"channel_id": "tt-main"})
        assert r_tt.status_code == 200
        assert r_tt.json()[0]["platform"] == "tiktok"

        r_ig = client.post("/api/comments/sync", json={"channel_id": ig_id})
        assert r_ig.status_code == 200
        assert r_ig.json()[0]["platform"] == "instagram"

    # Cross-platform endpoint returns 3-way matched clip
    r_xp = client.get("/api/analytics/cross-platform?date_range=all")
    assert r_xp.status_code == 200
    xp = r_xp.json()
    assert xp["matched_multi_platform_count"] == 1
    assert len(xp["clips"]) == 1
    clip = xp["clips"][0]
    assert set(clip["platforms"].keys()) == {"youtube", "tiktok", "instagram"}
    assert clip["winning_platform"] == "tiktok"
    assert clip["total_views"] == 55000


def test_instagram_extractor_ignores_carousel_children_and_other_users() -> None:
    """Carousel slides must not duplicate as separate posts, and target_username filters out other creators."""
    payload = {
        "data": {
            "other_creator": {
                "username": "celebrity_account",
                "full_name": "Mega Celeb",
                "follower_count": 9_999_999,
            },
            "user": {
                "username": "my_ig_handle",
                "full_name": "My Studio",
                "follower_count": 420,
            },
        },
        "items": [
            {
                "pk": "9001",
                "code": "MY_CAROUSEL",
                "media_type": 8,
                "user": {"username": "my_ig_handle"},
                "caption": {"text": "3-slide carousel post #setup"},
                "taken_at": 1795600000,
                "like_count": 55,
                "comment_count": 4,
                "carousel_media": [
                    {
                        "pk": "9001_1",
                        "media_type": 1,
                        "image_versions2": {"candidates": [{"url": "https://cdn.ig.com/s1.jpg"}]},
                    },
                    {
                        "pk": "9001_2",
                        "media_type": 1,
                        "image_versions2": {"candidates": [{"url": "https://cdn.ig.com/s2.jpg"}]},
                    },
                    {
                        "pk": "9001_3",
                        "media_type": 2,
                        "image_versions2": {"candidates": [{"url": "https://cdn.ig.com/s3.jpg"}]},
                    },
                ],
            },
            {
                "pk": "9002",
                "code": "SUGGESTED_OTHER",
                "media_type": 2,
                "product_type": "clips",
                "user": {"username": "celebrity_account"},
                "caption": {"text": "Someone else's reel"},
                "play_count": 5_000_000,
                "like_count": 200_000,
            },
            {
                "pk": "9003",
                "code": "COAUTHOR_REEL",
                "media_type": 2,
                "product_type": "clips",
                "user": {"username": "friend_creator"},
                "coauthor_producers": [{"username": "my_ig_handle"}],
                "caption": {"text": "Collab reel"},
                "play_count": 3200,
                "like_count": 180,
            },
        ],
    }

    channel, videos, _, _ = extract_instagram_metrics_from_payloads(
        [payload], "instagram-mine", target_username="@my_ig_handle"
    )
    assert channel is not None
    assert channel.handle == "@my_ig_handle"
    assert channel.subscriber_count == 420

    ids = {v.video_id for v in videos}
    assert ids == {"ig_MY_CAROUSEL", "ig_COAUTHOR_REEL"}
    carousel = next(v for v in videos if v.video_id == "ig_MY_CAROUSEL")
    assert carousel.content_type == "post"
    assert carousel.thumbnail_url == "https://cdn.ig.com/s1.jpg"


def test_instagram_xdt_user_scheduled_wrapper_and_subsecond_avd(client: TestClient) -> None:
    """Verify XDTUserDict traversal, scheduled media wrapper de-dup, sub-second ms AVD, monotonicity, posts_count & @handle."""
    payload = {
        "data": {
            "user": {
                "__typename": "XDTUserDict",
                "pk": "12345678",
                "username": "creator_ig",
                "full_name": "Creator IG",
                "follower_count": 777,
                "edge_owner_to_timeline_media": {
                    "edges": [
                        {
                            "node": {
                                "__typename": "GraphVideo",
                                "shortcode": "FAST_REEL",
                                "video_duration": 10.0,
                                "video_view_count": 1200,
                                "edge_liked_by": {"count": 90},
                                "edge_media_to_comment": {"count": 5},
                                "insights": {"ig_reels_avg_watch_time": 850},
                            }
                        },
                        {
                            "node": {
                                "__typename": "GraphImage",
                                "shortcode": "STATIC_POST",
                                "display_url": "https://cdn.ig.com/post.jpg",
                                "edge_liked_by": {"count": 40},
                                "edge_media_to_comment": {"count": 2},
                            }
                        },
                    ]
                },
            }
        },
        "scheduled_items": [
            {
                "id": "sched_42",
                "scheduled_publish_time": 1796500000,
                "media": {
                    "pk": "424242",
                    "code": "UNRELEASED_REEL",
                    "media_type": 2,
                    "product_type": "clips",
                    "caption": {"text": "Upcoming Reel"},
                    "video_duration": 15.0,
                },
            }
        ],
    }

    channel, videos, scheduled, _ = extract_instagram_metrics_from_payloads(
        [payload], "instagram-creator", target_username="creator_ig", now_ts=1796000000.0
    )
    assert channel is not None
    assert channel.subscriber_count == 777
    assert {v.video_id for v in videos} == {"ig_FAST_REEL", "ig_STATIC_POST"}
    assert len(scheduled) == 1
    assert scheduled[0].video_id == "ig_sched_sched_42"
    assert scheduled[0].title == "Upcoming Reel"

    reel = next(v for v in videos if v.video_id == "ig_FAST_REEL")
    assert reel.avd_seconds == 0.85
    assert reel.avg_pct_viewed == 8.5

    # Cookie import normalizes handle with leading '@'
    imp = client.post(
        "/api/channels/import-cookies",
        json={
            "account_name": "Creator IG",
            "platform": "instagram",
            "handle": "creator_ig",
            "cookies_json": [
                {"name": "sessionid", "value": "abc", "domain": ".instagram.com", "path": "/"}
            ],
        },
    )
    assert imp.status_code == 200
    ch = imp.json()
    assert ch["handle"] == "@creator_ig"

    # Monotonic view guard for instagram_session + KpiSummary.posts_count populated
    db: Database = client.app.state.db  # type: ignore[attr-defined]
    db.upsert_video(
        video_id="ig_FAST_REEL",
        channel_id=ch["id"],
        platform="instagram",
        title="Fast Reel",
        content_type="short",
        views=1200,
        source="instagram_session",
    )
    db.upsert_video(
        video_id="ig_FAST_REEL",
        channel_id=ch["id"],
        platform="instagram",
        title="Fast Reel",
        content_type="short",
        views=900,
        source="instagram_session",
    )
    db.upsert_video(
        video_id="ig_STATIC_POST",
        channel_id=ch["id"],
        platform="instagram",
        title="Static Post",
        content_type="post",
        views=0,
        likes=40,
        source="instagram_session",
    )

    ov = client.get(f"/api/analytics/overview?channel_id={ch['id']}&platform=instagram&date_range=all")
    assert ov.status_code == 200
    kpis = ov.json()["kpis"]
    assert kpis["total_views"] == 1200  # monotonic guard kept 1200 over stale 900
    assert kpis["shorts_count"] == 1
    assert kpis["posts_count"] == 1


def test_parse_instagram_json_objects_for_loop_and_ndjson() -> None:
    from backend.providers.instagram_session import _parse_instagram_json_objects

    prefixed = 'for (;;);{"data": {"user": {"username": "chalkin01"}}}'
    objs = _parse_instagram_json_objects(prefixed)
    assert len(objs) == 1
    assert objs[0]["data"]["user"]["username"] == "chalkin01"

    ndjson = '{"data": {"a": 1}}\n{"data": {"b": 2}}\n'
    objs2 = _parse_instagram_json_objects(ndjson)
    assert [o["data"] for o in objs2] == [{"a": 1}, {"b": 2}]



