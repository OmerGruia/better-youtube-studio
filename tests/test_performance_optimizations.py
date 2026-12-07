"""Tests for Phases 1 & 2 performance optimizations."""

from __future__ import annotations

import asyncio
import sqlite3
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import MagicMock

from fastapi.testclient import TestClient

from backend.analytics import (
    get_enriched_videos,
    get_experiments,
    get_overview,
    get_video_detail,
)
from backend.config import AppConfig
from backend.database import Database
from backend.main import create_app
from backend.services.sync_service import SyncService


def test_gzip_caching_headers_and_nullable_json(temp_config: AppConfig) -> None:
    assets_dir = temp_config.static_dir / "assets"
    assets_dir.mkdir(parents=True, exist_ok=True)
    (assets_dir / "app-abc123.js").write_text("console.log('ok');" * 80, encoding="utf-8")
    (temp_config.static_dir / "index.html").write_text(
        "<!doctype html><html><body>Studio</body></html>", encoding="utf-8"
    )
    (temp_config.static_dir / "favicon.svg").write_text(
        "<svg xmlns='http://www.w3.org/2000/svg'></svg>", encoding="utf-8"
    )
    (temp_config.static_dir / "manifest.webmanifest").write_text("{}", encoding="utf-8")

    app = create_app(temp_config)
    with TestClient(app) as tc:
        # Static asset cache headers
        r_asset = tc.get("/assets/app-abc123.js")
        assert r_asset.status_code == 200
        assert r_asset.headers["cache-control"] == "public, max-age=31536000, immutable"

        r_spa = tc.get("/")
        assert r_spa.status_code == 200
        assert r_spa.headers["cache-control"] == "no-cache"

        r_fav = tc.get("/favicon.svg")
        assert r_fav.status_code == 200
        assert r_fav.headers["cache-control"] == "public, max-age=86400"

        r_man = tc.get("/manifest.webmanifest")
        assert r_man.status_code == 200
        assert r_man.headers["cache-control"] == "public, max-age=86400"

        # GZip + nullable JSON fields preserved
        db: Database = app.state.db
        db.upsert_channel("ch-hdr", "Header Channel")
        for i in range(12):
            db.upsert_video(
                video_id=f"vid_hdr_{i}",
                channel_id="ch-hdr",
                title=f"Long Descriptive Title For Compression Check #{i}",
                published_at=datetime.now(timezone.utc).isoformat(),
                content_type="short",
                views=100 + i,
            )

        r_ov = tc.get(
            "/api/analytics/overview?date_range=all&include_videos=true",
            headers={"Accept-Encoding": "gzip"},
        )
        assert r_ov.status_code == 200
        assert r_ov.headers.get("content-encoding") == "gzip"
        payload = r_ov.json()
        assert "avg_ctr_pct" in payload["kpis"]
        assert payload["kpis"]["avg_ctr_pct"] is None
        assert isinstance(payload["videos"], list)
        assert len(payload["videos"]) == 12

        # Default include_videos=false keeps videos=None
        r_ov_default = tc.get("/api/analytics/overview?date_range=all")
        assert r_ov_default.status_code == 200
        assert r_ov_default.json()["videos"] is None


def test_covering_index_migration_and_connection_reuse(tmp_path: Path) -> None:
    db_path = tmp_path / "legacy.db"
    # Simulate legacy DB with old idx_snapshots_video_time
    raw = sqlite3.connect(str(db_path))
    raw.executescript(
        """
        CREATE TABLE channels (id TEXT PRIMARY KEY, name TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
        CREATE TABLE videos (video_id TEXT PRIMARY KEY, channel_id TEXT NOT NULL, title TEXT NOT NULL, published_at TEXT, content_type TEXT NOT NULL DEFAULT 'short', views INTEGER NOT NULL DEFAULT 0, likes INTEGER NOT NULL DEFAULT 0, comments INTEGER NOT NULL DEFAULT 0, shares INTEGER NOT NULL DEFAULT 0, watch_time_hours REAL NOT NULL DEFAULT 0, subs_gained INTEGER NOT NULL DEFAULT 0, notes TEXT NOT NULL DEFAULT '', source TEXT NOT NULL DEFAULT 'csv', created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
        CREATE TABLE video_snapshots (id INTEGER PRIMARY KEY AUTOINCREMENT, video_id TEXT NOT NULL, channel_id TEXT NOT NULL, captured_at TEXT NOT NULL, source TEXT NOT NULL, views INTEGER NOT NULL DEFAULT 0, likes INTEGER NOT NULL DEFAULT 0, comments INTEGER NOT NULL DEFAULT 0, watch_time_hours REAL, subs_gained INTEGER, impressions INTEGER, ctr_pct REAL, avd_seconds REAL, avg_pct_viewed REAL, viewed_pct REAL, realtime_views_60m INTEGER);
        CREATE INDEX idx_snapshots_video_time ON video_snapshots(video_id, captured_at DESC);
        """
    )
    raw.close()

    db = Database(db_path)
    try:
        with db.connection() as c1:
            with db.connection() as c2:
                assert c1 is c2
            indexes = {
                r["name"]
                for r in c1.execute(
                    "SELECT name FROM sqlite_master WHERE type = 'index'"
                ).fetchall()
            }
            assert "idx_snapshots_video_time" not in indexes
            assert "idx_snapshots_video_time_id_views" in indexes
            assert "idx_daily_metrics_vid_date_ch" in indexes
            assert c1.execute("PRAGMA temp_store;").fetchone()[0] == 2  # MEMORY
            assert c1.execute("PRAGMA cache_size;").fetchone()[0] == -8192

        db.close()
        # Recover transparently after close()
        with db.connection() as c3:
            assert c3.execute("SELECT 1").fetchone()[0] == 1
    finally:
        db.close()


def test_versioned_analytics_cache_and_toctou(db: Database) -> None:
    db.upsert_channel("ch-cache", "Cache Channel")
    pub = datetime.now(timezone.utc).isoformat()
    db.upsert_video(
        video_id="v_c1",
        channel_id="ch-cache",
        title="Video 1",
        published_at=pub,
        content_type="short",
        views=500,
    )

    v0 = db.data_version
    ov1 = get_overview(db, channel_id="ch-cache", date_range="28d", include_videos=True)
    ov2 = get_overview(db, channel_id="ch-cache", date_range="28d", include_videos=True)
    assert ov1 is ov2  # cache hit
    assert db.data_version == v0

    # TOCTOU: stale expected_version must be discarded
    db.upsert_video(
        video_id="v_c2",
        channel_id="ch-cache",
        title="Video 2",
        published_at=pub,
        content_type="short",
        views=700,
    )
    assert db.data_version > v0
    db.cache_set(("stale",), "bad", expected_version=v0)
    assert db.cache_get(("stale",)) is None

    ov3 = get_overview(db, channel_id="ch-cache", date_range="28d", include_videos=True)
    assert ov3 is not ov1
    assert ov3.kpis.video_count == 2
    assert ov3.videos is not None and len(ov3.videos) == 2

    # Returning list from get_enriched_videos does not allow mutating cache
    vids_a = get_enriched_videos(db, channel_id="ch-cache", include_sparklines=False)
    assert vids_a[0].sparkline_24h == []
    vids_a.clear()
    vids_b = get_enriched_videos(db, channel_id="ch-cache", include_sparklines=False)
    assert len(vids_b) == 2


def test_video_detail_single_query_min_date_and_downsampling(db: Database) -> None:
    db.upsert_channel("ch-det", "Detail Channel")
    now = datetime(2026, 12, 1, 12, 0, 0, tzinfo=timezone.utc)
    pub = now - timedelta(hours=60)
    db.upsert_video(
        video_id="v_many",
        channel_id="ch-det",
        title="Dense Curve",
        published_at=pub.isoformat(),
        content_type="short",
        views=10000,
        record_snapshot=False,
    )
    # 250 monotonic points across 60h including 1h, 6h, 24h, 48h windows
    pts = [
        ((pub + timedelta(minutes=14 * i)).isoformat(), 100 + i * 40)
        for i in range(1, 251)
    ]
    db.upsert_historical_snapshots("v_many", "ch-det", pts, source="studio_session_history")

    detail = get_video_detail(db, "v_many", now=now)
    assert detail is not None
    assert len(detail.velocity_curve) == 180
    assert detail.velocity_curve[0].views == 140
    assert detail.velocity_curve[-1].views == 100 + 250 * 40
    labels = {p.window_label for p in detail.velocity_curve if p.window_label}
    assert {"1h", "6h", "24h", "48h"}.issubset(labels)
    assert detail.milestones.views_1h is not None
    assert detail.milestones.views_24h is not None

    # video_min_published_date excludes older video with None return (404 semantics)
    db.update_settings({"video_min_published_date": "2026-12-01"})
    assert get_video_detail(db, "v_many", now=now) is None


def test_write_time_snapshot_dedup_heartbeat(db: Database) -> None:
    db.upsert_channel("ch-dedup", "Dedup Channel")
    t0 = datetime.now(timezone.utc).replace(microsecond=0) - timedelta(minutes=20)
    db.upsert_video(
        video_id="v_dd",
        channel_id="ch-dedup",
        title="Dedup Video",
        views=500,
        likes=20,
        comments=3,
        realtime_views_60m=40,
        source="studio_session",
        snapshot_time=t0.isoformat(),
    )
    # Identical poll within 1h heartbeat (snapshot_time=None) -> skipped
    db.upsert_video(
        video_id="v_dd",
        channel_id="ch-dedup",
        title="Dedup Video",
        views=500,
        likes=20,
        comments=3,
        realtime_views_60m=40,
        source="studio_session",
    )
    assert len(db.get_video_snapshots("v_dd")) == 1

    # Different source -> recorded
    db.upsert_video(
        video_id="v_dd",
        channel_id="ch-dedup",
        title="Dedup Video",
        views=500,
        likes=20,
        comments=3,
        realtime_views_60m=40,
        source="youtube_api",
    )
    assert len(db.get_video_snapshots("v_dd")) == 2

    # Metric changed -> recorded
    db.upsert_video(
        video_id="v_dd",
        channel_id="ch-dedup",
        title="Dedup Video",
        views=505,
        likes=20,
        comments=3,
        realtime_views_60m=40,
        source="youtube_api",
    )
    assert len(db.get_video_snapshots("v_dd")) == 3

    # Older than 1h heartbeat -> recorded even with identical metrics
    t_old = datetime.now(timezone.utc).replace(microsecond=0) - timedelta(hours=2)
    db.upsert_video(
        video_id="v_old_hb",
        channel_id="ch-dedup",
        title="Heartbeat",
        views=100,
        source="studio_session",
        snapshot_time=t_old.isoformat(),
    )
    db.upsert_video(
        video_id="v_old_hb",
        channel_id="ch-dedup",
        title="Heartbeat",
        views=100,
        source="studio_session",
    )
    assert len(db.get_video_snapshots("v_old_hb")) == 2


def test_compact_snapshots_and_historical_sync_integration(db: Database) -> None:
    db.upsert_channel("ch-cmp", "Compact Channel")
    now = datetime(2026, 12, 1, 12, 0, 0, tzinfo=timezone.utc)
    db.upsert_video(
        video_id="v_cmp",
        channel_id="ch-cmp",
        title="Compact Video",
        views=1000,
        record_snapshot=False,
    )
    db.upsert_video(
        video_id="v_other",
        channel_id="ch-cmp",
        title="Other Video",
        views=200,
        record_snapshot=False,
    )

    with db.transaction() as conn:
        # 1. Plateau >48h with NULL realtime_views_60m: middle row deleted, endpoints kept;
        #    also rows inside 48h are never deduped even if identical.
        for h in (72, 70, 68):
            conn.execute(
                "INSERT INTO video_snapshots (video_id, channel_id, captured_at, source, views, likes, comments, realtime_views_60m) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                ("v_cmp", "ch-cmp", (now - timedelta(hours=h)).isoformat(), "studio_session", 500, 10, 1, None),
            )
        for h in (30, 20, 10):
            conn.execute(
                "INSERT INTO video_snapshots (video_id, channel_id, captured_at, source, views, likes, comments, realtime_views_60m) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                ("v_cmp", "ch-cmp", (now - timedelta(hours=h)).isoformat(), "studio_session", 900, 20, 2, None),
            )
        # 2. Hourly rollup window (10 days ago, same hour): studio_session_history wins tie over studio_session
        base_10d = (now - timedelta(days=10)).replace(minute=0, second=0)
        conn.execute(
            "INSERT INTO video_snapshots (video_id, channel_id, captured_at, source, views) VALUES (?, ?, ?, ?, ?)",
            ("v_cmp", "ch-cmp", (base_10d + timedelta(minutes=5)).isoformat(), "studio_session_history", 400),
        )
        conn.execute(
            "INSERT INTO video_snapshots (video_id, channel_id, captured_at, source, views) VALUES (?, ?, ?, ?, ?)",
            ("v_cmp", "ch-cmp", (base_10d + timedelta(minutes=25)).isoformat(), "studio_session", 400),
        )
        # 3. Daily rollup >30d: oldest (day -40, 100 views) is protected even with higher views later that day
        base_40d = (now - timedelta(days=40)).replace(hour=1, minute=0, second=0)
        conn.execute(
            "INSERT INTO video_snapshots (video_id, channel_id, captured_at, source, views) VALUES (?, ?, ?, ?, ?)",
            ("v_cmp", "ch-cmp", base_40d.isoformat(), "csv", 100),
        )
        conn.execute(
            "INSERT INTO video_snapshots (video_id, channel_id, captured_at, source, views) VALUES (?, ?, ?, ?, ?)",
            ("v_cmp", "ch-cmp", (base_40d + timedelta(hours=4)).isoformat(), "csv", 250),
        )
        # Different video boundary should not mix in PARTITION BY video_id
        conn.execute(
            "INSERT INTO video_snapshots (video_id, channel_id, captured_at, source, views) VALUES (?, ?, ?, ?, ?)",
            ("v_other", "ch-cmp", (now - timedelta(hours=70)).isoformat(), "studio_session", 500),
        )
        for i in range(6):
            conn.execute(
                "INSERT INTO sync_runs (channel_id, tier, provider, status, started_at) VALUES (?, ?, ?, ?, ?)",
                ("ch-cmp", "live_pulse", "studio", "ok", (now - timedelta(minutes=i)).isoformat()),
            )

    summary = db.compact_snapshots(keep_full_days=7, keep_hourly_days=30, max_sync_runs=3, now=now)
    assert summary["deduped"] == 1  # -70h plateau middle row
    assert summary["hourly_rolled_up"] == 1  # lagging studio_session evicted
    assert summary["sync_runs_pruned"] == 3
    assert len(db.list_sync_runs(limit=10)) == 3

    snaps = db.get_video_snapshots("v_cmp")
    snap_hours = {s["captured_at"]: (s["source"], s["views"]) for s in snaps}
    # Plateau endpoints preserved, middle deleted
    assert (now - timedelta(hours=72)).isoformat() in snap_hours
    assert (now - timedelta(hours=70)).isoformat() not in snap_hours
    assert (now - timedelta(hours=68)).isoformat() in snap_hours
    # Inside 48h untouched
    assert (now - timedelta(hours=30)).isoformat() in snap_hours
    assert (now - timedelta(hours=20)).isoformat() in snap_hours
    assert (now - timedelta(hours=10)).isoformat() in snap_hours
    # studio_session_history won tie-break at -10d
    assert snap_hours[(base_10d + timedelta(minutes=5)).isoformat()] == ("studio_session_history", 400)
    assert (base_10d + timedelta(minutes=25)).isoformat() not in snap_hours
    # Oldest snapshot protected at -40d
    assert base_40d.isoformat() in snap_hours
    assert (base_40d + timedelta(hours=4)).isoformat() in snap_hours
    # Other video untouched
    assert len(db.get_video_snapshots("v_other")) == 1

    # SyncService.sync_all on tier="historical" calls compact_snapshots
    service = SyncService(db, studio_provider=MagicMock(), tiktok_provider=MagicMock())
    spy = MagicMock(return_value={"deduped": 0, "hourly_rolled_up": 0, "daily_rolled_up": 0, "sync_runs_pruned": 0, "total_snapshots_deleted": 0})
    db.compact_snapshots = spy  # type: ignore[method-assign]
    asyncio.run(service.sync_all(tier="historical"))
    spy.assert_called_once()
    # Keep experiments callable cleanly
    assert get_experiments(db).variants == []
