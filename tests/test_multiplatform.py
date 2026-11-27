"""Tests for multi-platform schema, TikTok Studio extractor, and Cross-Platform analytics."""

from __future__ import annotations

from fastapi.testclient import TestClient

from backend.database import Database
from backend.providers.tiktok_session import extract_tiktok_metrics_from_payloads


def test_extract_tiktok_metrics_from_payloads() -> None:
    payload = {
        "user": {
            "uniqueId": "sirgru_gta",
            "nickname": "SirGru TikTok",
            "followerCount": 1420,
            "avatarThumb": "https://cdn.tiktok.com/avatar.jpg",
        },
        "itemList": [
            {
                "id": "7441122334455667788",
                "desc": "Throwing a Chameleon at Random People in GTA 6 #gta6 #gaming #fyp",
                "createTime": 1795600000,
                "video": {
                    "duration": 18,
                    "cover": "https://cdn.tiktok.com/cover1.jpg",
                },
                "stats": {
                    "playCount": 18400,
                    "diggCount": 1420,
                    "commentCount": 64,
                    "shareCount": 215,
                    "collectCount": 310,
                    "average_watch_time": 16.2,
                    "full_video_watched_rate": 0.62,
                },
            },
            {
                "id": "7449988776655443322",
                "desc": "Scheduled Bike Stunt in GTA 6 #gta6",
                "schedule_time": 1795900000,
                "video": {"duration": 19},
            },
        ],
        "daily": [
            {"date": "2026-11-26", "video_views": 18400, "net_followers": 95},
        ],
    }

    channel, videos, scheduled, daily = extract_tiktok_metrics_from_payloads(
        [payload], "tiktok-sirgru", now_ts=1795700000.0
    )
    assert channel is not None
    assert channel.platform == "tiktok"
    assert channel.handle == "@sirgru_gta"
    assert channel.subscriber_count == 1420

    assert len(videos) == 1
    v = videos[0]
    assert v.video_id == "tt_7441122334455667788"
    assert v.title == "Throwing a Chameleon at Random People in GTA 6"
    assert v.views == 18400
    assert v.shares == 215
    assert v.saves == 310
    assert v.avg_pct_viewed == 62.0

    assert len(scheduled) == 1
    assert scheduled[0].video_id == "tt_7449988776655443322"

    assert len(daily) == 1
    assert daily[0].views == 18400
    assert daily[0].subs_gained == 95


def test_extract_tiktok_creator_manage_item_list_v1_payload() -> None:
    """Verify live TikTok Studio /tiktok/creator/manage/item_list/v1/ + /aweme/v2/data/insight/ shapes."""
    payloads = [
        {
            "item_list": [
                {
                    "item_id": "7712943011755281672",
                    "desc": "Truck Crashes Into Semi-Trailer in GTA 6 #gta6 #fyp",
                    "cover_url": ["https://image-sg.tiktok.com/scheduled-thumb.jpeg"],
                    "duration": 19311,
                    "play_count": "0",
                    "like_count": "0",
                    "comment_count": "0",
                    "share_count": "0",
                    "favorite_count": "0",
                    "create_time": "1795809497",
                    "post_time": "1796068800",
                    "schedule_time": "1796068800",
                    "status": 140,
                },
                {
                    "item_id": "7712943700984286516",
                    "desc": "GTA 6 Street Fight Escalates Into Insane Flight! #gta6 #gaming #fyp",
                    "cover_url": ["https://p16-common-sign.tiktokcdn.com/live-thumb.webp"],
                    "duration": 33878,
                    "play_count": "412",
                    "like_count": "38",
                    "comment_count": "5",
                    "share_count": "7",
                    "favorite_count": "12",
                    "create_time": "1795809655",
                    "post_time": "1795809655",
                    "schedule_time": "1795809655",
                    "status": 102,
                },
            ]
        },
        {"follower_num": {"status": 0, "value": 42}},
    ]
    channel, videos, scheduled, _ = extract_tiktok_metrics_from_payloads(
        payloads, "tiktok-sirgru", now_ts=1795809700.0
    )
    assert channel is not None
    assert channel.subscriber_count == 42

    assert len(videos) == 1
    assert videos[0].video_id == "tt_7712943700984286516"
    assert videos[0].title == "GTA 6 Street Fight Escalates Into Insane Flight!"
    assert videos[0].duration_seconds == 34
    assert videos[0].thumbnail_url == "https://p16-common-sign.tiktokcdn.com/live-thumb.webp"
    assert videos[0].views == 412
    assert videos[0].likes == 38
    assert videos[0].saves == 12

    assert len(scheduled) == 1
    assert scheduled[0].video_id == "tt_7712943011755281672"
    assert scheduled[0].title == "Truck Crashes Into Semi-Trailer in GTA 6"
    assert scheduled[0].thumbnail_url == "https://image-sg.tiktok.com/scheduled-thumb.jpeg"
    assert scheduled[0].duration_seconds == 19


def test_tiktok_cookie_import_and_cross_platform_analytics(client: TestClient) -> None:
    # 1. Import TikTok session cookies via API
    tt_res = client.post(
        "/api/channels/import-cookies",
        json={
            "account_name": "SirGru TikTok",
            "platform": "tiktok",
            "cookies_json": [
                {
                    "name": "sessionid",
                    "value": "tt_secret_123",
                    "domain": ".tiktok.com",
                    "path": "/",
                }
            ],
        },
    )
    assert tt_res.status_code == 200
    tt_ch = tt_res.json()
    assert tt_ch["platform"] == "tiktok"
    assert tt_ch["id"] == "tiktok-sirgru-tiktok"

    # 2. Seed matching clip on YouTube + TikTok and verify cross-platform comparison & filtering
    db: Database = client.app.state.db  # type: ignore[attr-defined]
    db.upsert_channel(
        "yt-sirgru",
        "SirGru YT",
        platform="youtube",
        subscriber_count=361,
    )
    db.upsert_channel(
        tt_ch["id"],
        "SirGru TikTok",
        platform="tiktok",
        subscriber_count=1420,
    )
    db.upsert_video(
        video_id="yt_vid_1",
        channel_id="yt-sirgru",
        platform="youtube",
        title="Throwing a Chameleon at Random People in GTA 6 #Shorts",
        content_type="short",
        published_at="2026-11-26T16:00:00+00:00",
        views=1874,
        likes=20,
        avg_pct_viewed=81.2,
        viewed_pct=56.5,
        source="studio_session",
    )
    db.upsert_video(
        video_id="tt_vid_1",
        channel_id=tt_ch["id"],
        platform="tiktok",
        title="Throwing a Chameleon at Random People in GTA 6",
        content_type="short",
        published_at="2026-11-26T16:00:00+00:00",
        views=18400,
        likes=1420,
        shares=215,
        saves=310,
        avg_pct_viewed=62.0,
        source="tiktok_session",
    )

    # Platform filter on /api/videos
    tt_vids = client.get("/api/videos?platform=tiktok&date_range=all").json()
    assert len(tt_vids) == 1
    assert tt_vids[0]["video_id"] == "tt_vid_1"
    assert tt_vids[0]["saves"] == 310

    yt_vids = client.get("/api/videos?platform=youtube&date_range=all").json()
    assert len(yt_vids) == 1
    assert yt_vids[0]["video_id"] == "yt_vid_1"

    # Overview platform breakdown
    ov = client.get("/api/analytics/overview?platform=all&date_range=all").json()
    assert ov["kpis"]["total_views"] == 1874 + 18400
    assert ov["kpis"]["total_saves"] == 310
    assert len(ov["kpis"]["platform_breakdown"]) == 2

    # Cross-platform comparison matches same clip across YouTube & TikTok automatically
    cp = client.get("/api/analytics/cross-platform?date_range=all").json()
    assert cp["matched_multi_platform_count"] == 1
    assert len(cp["clips"]) == 1
    clip = cp["clips"][0]
    assert clip["platform_count"] == 2
    assert clip["winning_platform"] == "tiktok"
    assert clip["total_views"] == 1874 + 18400
    assert "youtube" in clip["platforms"]
    assert "tiktok" in clip["platforms"]
