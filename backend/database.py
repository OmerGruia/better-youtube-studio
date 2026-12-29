"""SQLite database connection, schema initialization, and query helpers."""

from __future__ import annotations

import json
import sqlite3
import threading
import time
from collections import OrderedDict
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Iterator

from backend.config import DEFAULT_SETTINGS


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat()


def _parse_utc_iso(value: str | None) -> datetime | None:
    if not value:
        return None
    raw = value.strip()
    if raw.endswith("Z"):
        raw = raw[:-1] + "+00:00"
    try:
        dt = datetime.fromisoformat(raw)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt.astimezone(timezone.utc)
    except ValueError:
        return None


SCHEMA_SQL = """
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
PRAGMA busy_timeout = 5000;

CREATE TABLE IF NOT EXISTS channels (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    handle TEXT,
    avatar_url TEXT,
    source_types TEXT NOT NULL DEFAULT '[]',
    studio_session_path TEXT,
    session_status TEXT NOT NULL DEFAULT 'none',
    session_message TEXT,
    youtube_channel_id TEXT,
    uploads_playlist_id TEXT,
    api_enabled INTEGER NOT NULL DEFAULT 0,
    subscriber_count INTEGER,
    total_views INTEGER,
    enabled INTEGER NOT NULL DEFAULT 1,
    last_synced_at TEXT,
    last_deep_synced_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS videos (
    video_id TEXT PRIMARY KEY,
    channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    description TEXT,
    thumbnail_url TEXT,
    published_at TEXT,
    duration_seconds INTEGER,
    content_type TEXT NOT NULL DEFAULT 'long_form',
    views INTEGER NOT NULL DEFAULT 0,
    realtime_views_48h INTEGER,
    realtime_views_60m INTEGER,
    likes INTEGER NOT NULL DEFAULT 0,
    comments INTEGER NOT NULL DEFAULT 0,
    shares INTEGER NOT NULL DEFAULT 0,
    watch_time_hours REAL NOT NULL DEFAULT 0,
    subs_gained INTEGER NOT NULL DEFAULT 0,
    subs_lost INTEGER NOT NULL DEFAULT 0,
    impressions INTEGER,
    ctr_pct REAL,
    avd_seconds REAL,
    avg_pct_viewed REAL,
    viewed_pct REAL,
    swiped_away_pct REAL,
    loop_pct REAL,
    notes TEXT NOT NULL DEFAULT '',
    source TEXT NOT NULL DEFAULT 'csv',
    last_synced_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_videos_channel_published
    ON videos(channel_id, published_at DESC);
CREATE INDEX IF NOT EXISTS idx_videos_content_type
    ON videos(content_type);

CREATE TABLE IF NOT EXISTS video_snapshots (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    video_id TEXT NOT NULL REFERENCES videos(video_id) ON DELETE CASCADE,
    channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
    captured_at TEXT NOT NULL,
    source TEXT NOT NULL,
    views INTEGER NOT NULL DEFAULT 0,
    likes INTEGER NOT NULL DEFAULT 0,
    comments INTEGER NOT NULL DEFAULT 0,
    watch_time_hours REAL,
    subs_gained INTEGER,
    impressions INTEGER,
    ctr_pct REAL,
    avd_seconds REAL,
    avg_pct_viewed REAL,
    viewed_pct REAL,
    realtime_views_60m INTEGER
);

CREATE INDEX IF NOT EXISTS idx_snapshots_video_time_id_views_src
    ON video_snapshots(video_id, captured_at DESC, id DESC, views, source);
DROP INDEX IF EXISTS idx_snapshots_video_time;
DROP INDEX IF EXISTS idx_snapshots_video_time_id_views;
CREATE INDEX IF NOT EXISTS idx_snapshots_channel_time
    ON video_snapshots(channel_id, captured_at DESC);

CREATE TABLE IF NOT EXISTS daily_metrics (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
    video_id TEXT NOT NULL DEFAULT '__CHANNEL__',
    date TEXT NOT NULL,
    views INTEGER NOT NULL DEFAULT 0,
    watch_time_hours REAL NOT NULL DEFAULT 0,
    subs_gained INTEGER NOT NULL DEFAULT 0,
    impressions INTEGER,
    ctr_pct REAL,
    viewed_pct REAL,
    avg_pct_viewed REAL,
    UNIQUE(channel_id, video_id, date)
);

CREATE INDEX IF NOT EXISTS idx_daily_metrics_channel_date
    ON daily_metrics(channel_id, date ASC);
CREATE INDEX IF NOT EXISTS idx_daily_metrics_vid_date_ch
    ON daily_metrics(video_id, date ASC, channel_id);

CREATE TABLE IF NOT EXISTS video_tags (
    video_id TEXT NOT NULL REFERENCES videos(video_id) ON DELETE CASCADE,
    key TEXT NOT NULL,
    value TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    PRIMARY KEY(video_id, key)
);

CREATE INDEX IF NOT EXISTS idx_video_tags_key_val
    ON video_tags(key, value);

CREATE TABLE IF NOT EXISTS sync_runs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    channel_id TEXT,
    tier TEXT NOT NULL,
    provider TEXT NOT NULL,
    status TEXT NOT NULL,
    videos_updated INTEGER NOT NULL DEFAULT 0,
    snapshots_recorded INTEGER NOT NULL DEFAULT 0,
    message TEXT,
    started_at TEXT NOT NULL,
    finished_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_sync_runs_started
    ON sync_runs(started_at DESC);

CREATE TABLE IF NOT EXISTS app_settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS comments (
    comment_id TEXT PRIMARY KEY,
    channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
    video_id TEXT,
    author_name TEXT NOT NULL,
    author_avatar_url TEXT,
    text TEXT NOT NULL,
    published_text TEXT,
    like_count INTEGER NOT NULL DEFAULT 0,
    is_hearted INTEGER NOT NULL DEFAULT 0,
    author_is_owner INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_comments_channel ON comments(channel_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_comments_video ON comments(video_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS scheduled_videos (
    video_id TEXT PRIMARY KEY,
    channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    thumbnail_url TEXT,
    duration_seconds INTEGER,
    content_type TEXT NOT NULL DEFAULT 'short',
    scheduled_for TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_scheduled_channel_time
    ON scheduled_videos(channel_id, scheduled_for ASC);

CREATE TABLE IF NOT EXISTS pending_video_metadata (
    video_id TEXT PRIMARY KEY,
    tags_json TEXT NOT NULL DEFAULT '{}',
    notes TEXT,
    replace_tags INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL
);
"""


class Database:
    """Thread-safe SQLite database wrapper for Better YouTube Studio."""

    def __init__(
        self,
        db_path: Path,
        default_youtube_api_key: str = "",
        default_queue_feed_source: str = "",
    ) -> None:
        self.db_path = db_path
        self._write_lock = threading.RLock()
        self._conns_lock = threading.Lock()
        self._all_conns: set[sqlite3.Connection] = set()
        self._local = threading.local()
        self._write_conn: sqlite3.Connection | None = None
        self._data_version: int = 0
        self._cache_lock = threading.Lock()
        self._analytics_cache: OrderedDict[Any, tuple[float, Any]] = OrderedDict()
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self._init_schema(default_youtube_api_key, default_queue_feed_source)

    @property
    def data_version(self) -> int:
        with self._cache_lock:
            return self._data_version

    def _bump_data_version(self) -> None:
        with self._cache_lock:
            self._data_version += 1
            self._analytics_cache.clear()

    def cache_get(self, key: Any, ttl_sec: float = 30.0) -> Any | None:
        now_mono = time.monotonic()
        with self._cache_lock:
            entry = self._analytics_cache.get(key)
            if entry is None:
                return None
            ts, value = entry
            if now_mono - ts > ttl_sec:
                del self._analytics_cache[key]
                return None
            self._analytics_cache.move_to_end(key)
            return value

    def cache_set(self, key: Any, value: Any, *, expected_version: int) -> None:
        now_mono = time.monotonic()
        with self._cache_lock:
            if expected_version != self._data_version:
                return
            self._analytics_cache[key] = (now_mono, value)
            self._analytics_cache.move_to_end(key)
            while len(self._analytics_cache) > 128:
                self._analytics_cache.popitem(last=False)

    def _connect(self) -> sqlite3.Connection:
        conn = sqlite3.connect(str(self.db_path), timeout=30.0, check_same_thread=False)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA foreign_keys = ON;")
        conn.execute("PRAGMA synchronous = NORMAL;")
        conn.execute("PRAGMA busy_timeout = 5000;")
        conn.execute("PRAGMA cache_size = -8192;")
        conn.execute("PRAGMA temp_store = MEMORY;")
        conn.execute("PRAGMA mmap_size = 268435456;")
        with self._conns_lock:
            self._all_conns.add(conn)
        return conn

    def _get_or_open_read_conn(self) -> tuple[sqlite3.Connection, int]:
        conn = getattr(self._local, "read_conn", None)
        if conn is not None:
            try:
                changes = conn.total_changes
                return conn, changes
            except sqlite3.ProgrammingError:
                with self._conns_lock:
                    self._all_conns.discard(conn)
                self._local.read_conn = None
        conn = self._connect()
        self._local.read_conn = conn
        return conn, conn.total_changes

    def close(self) -> None:
        with self._conns_lock:
            conns = list(self._all_conns)
            self._all_conns.clear()
        with self._write_lock:
            self._write_conn = None
        for conn in conns:
            try:
                conn.close()
            except Exception:
                pass

    @contextmanager
    def connection(self) -> Iterator[sqlite3.Connection]:
        existing = getattr(self._local, "tx_conn", None)
        if existing is not None:
            yield existing
            return
        depth = getattr(self._local, "conn_depth", 0)
        conn, before_changes = self._get_or_open_read_conn()
        self._local.conn_depth = depth + 1
        exited_cleanly = False
        try:
            yield conn
            exited_cleanly = True
        except Exception:
            if depth == 0:
                try:
                    conn.rollback()
                except sqlite3.ProgrammingError:
                    with self._conns_lock:
                        self._all_conns.discard(conn)
                    self._local.read_conn = None
            raise
        finally:
            self._local.conn_depth = depth
            if depth == 0 and exited_cleanly:
                try:
                    conn.commit()
                    if conn.total_changes != before_changes:
                        self._bump_data_version()
                except sqlite3.ProgrammingError:
                    with self._conns_lock:
                        self._all_conns.discard(conn)
                    self._local.read_conn = None

    @contextmanager
    def transaction(self) -> Iterator[sqlite3.Connection]:
        existing = getattr(self._local, "tx_conn", None)
        if existing is not None:
            yield existing
            return
        with self._write_lock:
            conn = self._write_conn
            before_changes = 0
            if conn is not None:
                try:
                    before_changes = conn.total_changes
                except sqlite3.ProgrammingError:
                    with self._conns_lock:
                        self._all_conns.discard(conn)
                    conn = None
            if conn is None:
                conn = self._connect()
                self._write_conn = conn
                before_changes = conn.total_changes
            self._local.tx_conn = conn
            try:
                yield conn
                conn.commit()
                if conn.total_changes != before_changes:
                    self._bump_data_version()
            except Exception:
                try:
                    conn.rollback()
                except sqlite3.ProgrammingError:
                    with self._conns_lock:
                        self._all_conns.discard(conn)
                    self._write_conn = None
                raise
            finally:
                self._local.tx_conn = None

    def _init_schema(
        self, default_youtube_api_key: str, default_queue_feed_source: str
    ) -> None:
        with self.transaction() as conn:
            # Migrate legacy metric_snapshots table to the unified video_snapshots name.
            existing_tables = {
                row["name"]
                for row in conn.execute(
                    "SELECT name FROM sqlite_master WHERE type = 'table'"
                ).fetchall()
            }
            if "metric_snapshots" in existing_tables and "video_snapshots" not in existing_tables:
                conn.execute("ALTER TABLE metric_snapshots RENAME TO video_snapshots")

            conn.executescript(SCHEMA_SQL)

            def _ensure_column(table: str, col: str, ddl: str) -> None:
                cols = {
                    row["name"]
                    for row in conn.execute(f"PRAGMA table_info({table})").fetchall()
                }
                if col not in cols:
                    conn.execute(f"ALTER TABLE {table} ADD COLUMN {col} {ddl}")

            _ensure_column("channels", "enabled", "INTEGER NOT NULL DEFAULT 1")
            _ensure_column("channels", "platform", "TEXT NOT NULL DEFAULT 'youtube'")
            _ensure_column("videos", "platform", "TEXT NOT NULL DEFAULT 'youtube'")
            _ensure_column("videos", "canonical_clip_id", "TEXT")
            _ensure_column("videos", "saves", "INTEGER NOT NULL DEFAULT 0")
            _ensure_column("videos", "reach", "INTEGER")
            _ensure_column("scheduled_videos", "platform", "TEXT NOT NULL DEFAULT 'youtube'")
            _ensure_column("comments", "platform", "TEXT NOT NULL DEFAULT 'youtube'")

            conn.execute(
                "CREATE INDEX IF NOT EXISTS idx_channels_platform ON channels(platform)"
            )
            conn.execute(
                "CREATE INDEX IF NOT EXISTS idx_videos_platform ON videos(platform)"
            )
            conn.execute(
                "CREATE INDEX IF NOT EXISTS idx_videos_canonical_clip ON videos(canonical_clip_id)"
            )

            now = utc_now_iso()
            defaults = dict(DEFAULT_SETTINGS)
            if default_youtube_api_key:
                defaults["youtube_api_key"] = default_youtube_api_key
            if default_queue_feed_source:
                defaults["queue_feed_source"] = default_queue_feed_source

            for key, value in defaults.items():
                conn.execute(
                    """
                    INSERT OR IGNORE INTO app_settings (key, value, updated_at)
                    VALUES (?, ?, ?)
                    """,
                    (key, value, now),
                )

    # ── Settings helpers ──────────────────────────────────────────────

    def get_settings(self) -> dict[str, str]:
        with self.connection() as conn:
            rows = conn.execute("SELECT key, value FROM app_settings").fetchall()
        merged = dict(DEFAULT_SETTINGS)
        for row in rows:
            merged[row["key"]] = row["value"]
        return merged

    def get_setting(self, key: str, default: str = "") -> str:
        with self.connection() as conn:
            row = conn.execute(
                "SELECT value FROM app_settings WHERE key = ?", (key,)
            ).fetchone()
        if row is None:
            return DEFAULT_SETTINGS.get(key, default)
        return str(row["value"])

    def update_settings(self, updates: dict[str, str]) -> dict[str, str]:
        now = utc_now_iso()
        with self.transaction() as conn:
            for key, value in updates.items():
                conn.execute(
                    """
                    INSERT INTO app_settings (key, value, updated_at)
                    VALUES (?, ?, ?)
                    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
                    """,
                    (key, str(value), now),
                )
        return self.get_settings()

    # ── Channel helpers ───────────────────────────────────────────────

    def list_channels(self, *, platform: str | None = None) -> list[dict[str, Any]]:
        params: list[Any] = []
        where_sql = ""
        if platform and platform != "all":
            where_sql = "WHERE c.platform = ?"
            params.append(platform)
        with self.connection() as conn:
            rows = conn.execute(
                f"""
                SELECT c.*,
                       (SELECT COUNT(*) FROM videos v WHERE v.channel_id = c.id) AS video_count,
                       (SELECT COUNT(*) FROM videos v WHERE v.channel_id = c.id AND v.content_type = 'short') AS shorts_count,
                       (SELECT COUNT(*) FROM videos v WHERE v.channel_id = c.id AND v.content_type = 'long_form') AS long_form_count,
                       (SELECT COUNT(*) FROM videos v WHERE v.channel_id = c.id AND v.content_type = 'post') AS posts_count
                FROM channels c
                {where_sql}
                ORDER BY c.created_at ASC
                """,
                params,
            ).fetchall()
        return [self._serialize_channel(row) for row in rows]

    def get_channel(self, channel_id: str) -> dict[str, Any] | None:
        with self.connection() as conn:
            row = conn.execute(
                """
                SELECT c.*,
                       (SELECT COUNT(*) FROM videos v WHERE v.channel_id = c.id) AS video_count,
                       (SELECT COUNT(*) FROM videos v WHERE v.channel_id = c.id AND v.content_type = 'short') AS shorts_count,
                       (SELECT COUNT(*) FROM videos v WHERE v.channel_id = c.id AND v.content_type = 'long_form') AS long_form_count,
                       (SELECT COUNT(*) FROM videos v WHERE v.channel_id = c.id AND v.content_type = 'post') AS posts_count
                FROM channels c
                WHERE c.id = ?
                """,
                (channel_id,),
            ).fetchone()
        return self._serialize_channel(row) if row else None

    def upsert_channel(
        self,
        channel_id: str,
        name: str,
        *,
        platform: str | None = None,
        handle: str | None = None,
        avatar_url: str | None = None,
        add_source_type: str | None = None,
        studio_session_path: str | None = None,
        session_status: str | None = None,
        session_message: str | None = None,
        youtube_channel_id: str | None = None,
        uploads_playlist_id: str | None = None,
        api_enabled: bool | None = None,
        subscriber_count: int | None = None,
        total_views: int | None = None,
    ) -> dict[str, Any]:
        now = utc_now_iso()
        with self.transaction() as conn:
            existing = conn.execute(
                "SELECT * FROM channels WHERE id = ?", (channel_id,)
            ).fetchone()

            if existing is None:
                sources = [add_source_type] if add_source_type else []
                conn.execute(
                    """
                    INSERT INTO channels (
                        id, name, platform, handle, avatar_url, source_types,
                        studio_session_path, session_status, session_message,
                        youtube_channel_id, uploads_playlist_id, api_enabled,
                        subscriber_count, total_views, created_at, updated_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        channel_id,
                        name,
                        platform or "youtube",
                        handle,
                        avatar_url,
                        json.dumps(sources),
                        studio_session_path,
                        session_status or "none",
                        session_message,
                        youtube_channel_id,
                        uploads_playlist_id,
                        1 if api_enabled else 0,
                        subscriber_count,
                        total_views,
                        now,
                        now,
                    ),
                )
            else:
                sources = json.loads(existing["source_types"] or "[]")
                if add_source_type and add_source_type not in sources:
                    sources.append(add_source_type)

                conn.execute(
                    """
                    UPDATE channels SET
                        name = COALESCE(?, name),
                        platform = COALESCE(?, platform),
                        handle = COALESCE(?, handle),
                        avatar_url = COALESCE(?, avatar_url),
                        source_types = ?,
                        studio_session_path = COALESCE(?, studio_session_path),
                        session_status = COALESCE(?, session_status),
                        session_message = COALESCE(?, session_message),
                        youtube_channel_id = COALESCE(?, youtube_channel_id),
                        uploads_playlist_id = COALESCE(?, uploads_playlist_id),
                        api_enabled = COALESCE(?, api_enabled),
                        subscriber_count = COALESCE(?, subscriber_count),
                        total_views = COALESCE(?, total_views),
                        updated_at = ?
                    WHERE id = ?
                    """,
                    (
                        name or None,
                        platform,
                        handle,
                        avatar_url,
                        json.dumps(sources),
                        studio_session_path,
                        session_status,
                        session_message,
                        youtube_channel_id,
                        uploads_playlist_id,
                        (1 if api_enabled else 0) if api_enabled is not None else None,
                        subscriber_count,
                        total_views,
                        now,
                        channel_id,
                    ),
                )
        result = self.get_channel(channel_id)
        assert result is not None
        return result

    def delete_channel(self, channel_id: str) -> bool:
        with self.transaction() as conn:
            cur = conn.execute("DELETE FROM channels WHERE id = ?", (channel_id,))
            return cur.rowcount > 0

    def set_channel_enabled(self, channel_id: str, enabled: bool) -> dict[str, Any] | None:
        now = utc_now_iso()
        with self.transaction() as conn:
            cur = conn.execute(
                "UPDATE channels SET enabled = ?, updated_at = ? WHERE id = ?",
                (1 if enabled else 0, now, channel_id),
            )
            if cur.rowcount == 0:
                return None
        return self.get_channel(channel_id)

    def update_channel_sync_meta(
        self,
        channel_id: str,
        *,
        last_synced_at: str | None = None,
        last_deep_synced_at: str | None = None,
        session_status: str | None = None,
        session_message: str | None = None,
    ) -> None:
        now = utc_now_iso()
        with self.transaction() as conn:
            conn.execute(
                """
                UPDATE channels SET
                    last_synced_at = COALESCE(?, last_synced_at),
                    last_deep_synced_at = COALESCE(?, last_deep_synced_at),
                    session_status = COALESCE(?, session_status),
                    session_message = ?,
                    updated_at = ?
                WHERE id = ?
                """,
                (
                    last_synced_at,
                    last_deep_synced_at,
                    session_status,
                    session_message,
                    now,
                    channel_id,
                ),
            )

    @staticmethod
    def _serialize_channel(row: sqlite3.Row) -> dict[str, Any]:
        item = dict(row)
        item["platform"] = item.get("platform") or "youtube"
        item["source_types"] = json.loads(item.get("source_types") or "[]")
        item["api_enabled"] = bool(item.get("api_enabled"))
        item["enabled"] = bool(item.get("enabled", 1))
        return item

    # ── Video & snapshot helpers ──────────────────────────────────────

    def upsert_video(
        self,
        *,
        video_id: str,
        channel_id: str,
        title: str,
        platform: str | None = None,
        canonical_clip_id: str | None = None,
        description: str | None = None,
        thumbnail_url: str | None = None,
        published_at: str | None = None,
        duration_seconds: int | None = None,
        content_type: str | None = None,
        views: int | None = None,
        realtime_views_48h: int | None = None,
        realtime_views_60m: int | None = None,
        likes: int | None = None,
        comments: int | None = None,
        shares: int | None = None,
        saves: int | None = None,
        reach: int | None = None,
        watch_time_hours: float | None = None,
        subs_gained: int | None = None,
        subs_lost: int | None = None,
        impressions: int | None = None,
        ctr_pct: float | None = None,
        avd_seconds: float | None = None,
        avg_pct_viewed: float | None = None,
        viewed_pct: float | None = None,
        swiped_away_pct: float | None = None,
        loop_pct: float | None = None,
        source: str = "csv",
        record_snapshot: bool = True,
        snapshot_time: str | None = None,
    ) -> None:
        now = utc_now_iso()
        snap_ts = snapshot_time or now
        resolved_platform = platform or "youtube"
        derived_swiped = (
            swiped_away_pct
            if swiped_away_pct is not None
            else (round(100.0 - viewed_pct, 2) if viewed_pct is not None else None)
        )
        derived_loop = (
            loop_pct
            if loop_pct is not None
            else (
                round(max(0.0, avg_pct_viewed - 100.0), 2)
                if avg_pct_viewed is not None and avg_pct_viewed > 100.0
                else None
            )
        )
        default_thumb = (
            thumbnail_url
            or (
                f"https://i.ytimg.com/vi/{video_id}/hqdefault.jpg"
                if resolved_platform == "youtube"
                else None
            )
        )

        with self.transaction() as conn:
            existing = conn.execute(
                "SELECT * FROM videos WHERE video_id = ?", (video_id,)
            ).fetchone()

            if existing is None:
                resolved_type = content_type or ("short" if resolved_platform != "youtube" else "long_form")
                conn.execute(
                    """
                    INSERT INTO videos (
                        video_id, channel_id, platform, canonical_clip_id, title, description, thumbnail_url,
                        published_at, duration_seconds, content_type,
                        views, realtime_views_48h, realtime_views_60m,
                        likes, comments, shares, saves, reach, watch_time_hours,
                        subs_gained, subs_lost, impressions, ctr_pct,
                        avd_seconds, avg_pct_viewed, viewed_pct, swiped_away_pct,
                        loop_pct, source, last_synced_at, created_at, updated_at
                    ) VALUES (
                        ?, ?, ?, ?, ?, ?, ?,
                        ?, ?, ?,
                        ?, ?, ?,
                        ?, ?, ?, ?, ?, ?,
                        ?, ?, ?, ?,
                        ?, ?, ?, ?,
                        ?, ?, ?, ?, ?
                    )
                    """,
                    (
                        video_id,
                        channel_id,
                        resolved_platform,
                        canonical_clip_id,
                        title or video_id,
                        description,
                        default_thumb,
                        published_at,
                        duration_seconds,
                        resolved_type,
                        views if views is not None else 0,
                        realtime_views_48h,
                        realtime_views_60m,
                        likes if likes is not None else 0,
                        comments if comments is not None else 0,
                        shares if shares is not None else 0,
                        saves if saves is not None else 0,
                        reach,
                        watch_time_hours if watch_time_hours is not None else 0.0,
                        subs_gained if subs_gained is not None else 0,
                        subs_lost if subs_lost is not None else 0,
                        impressions,
                        ctr_pct,
                        avd_seconds,
                        avg_pct_viewed,
                        viewed_pct,
                        derived_swiped,
                        derived_loop,
                        source,
                        now,
                        now,
                        now,
                    ),
                )
            else:
                if (
                    views is not None
                    and snapshot_time is None
                    and source
                    in (
                        "studio_session",
                        "youtube_api",
                        "tiktok_session",
                        "instagram_session",
                        "instagram_api",
                        "csv",
                    )
                ):
                    resolved_views: int | None = max(
                        int(views), int(existing["views"] or 0)
                    )
                else:
                    resolved_views = views

                # Preserve Short classification against heuristic API/CSV <=60s overwrites
                if (
                    existing["content_type"] == "short"
                    and content_type == "long_form"
                    and source in ("youtube_api", "csv")
                ):
                    resolved_content_type = existing["content_type"]
                else:
                    resolved_content_type = content_type

                # Don't downgrade an active Studio-synced video's source label to csv or api
                resolved_source = (
                    existing["source"]
                    if existing["source"] == "studio_session" and source in ("youtube_api", "csv")
                    else source
                )

                # Never overwrite an existing real title with an empty or video_id placeholder
                existing_title = (existing["title"] or "").strip()
                incoming_title = (title or "").strip()
                resolved_title = (
                    existing_title
                    if existing_title
                    and existing_title != video_id
                    and (not incoming_title or incoming_title == video_id)
                    else incoming_title
                )

                conn.execute(
                    """
                    UPDATE videos SET
                        platform = COALESCE(?, platform),
                        canonical_clip_id = COALESCE(?, canonical_clip_id),
                        title = COALESCE(NULLIF(?, ''), title),
                        description = COALESCE(?, description),
                        thumbnail_url = COALESCE(?, thumbnail_url),
                        published_at = COALESCE(?, published_at),
                        duration_seconds = COALESCE(?, duration_seconds),
                        content_type = COALESCE(?, content_type),
                        views = COALESCE(?, views),
                        realtime_views_48h = COALESCE(?, realtime_views_48h),
                        realtime_views_60m = COALESCE(?, realtime_views_60m),
                        likes = COALESCE(?, likes),
                        comments = COALESCE(?, comments),
                        shares = COALESCE(?, shares),
                        saves = COALESCE(?, saves),
                        reach = COALESCE(?, reach),
                        watch_time_hours = COALESCE(?, watch_time_hours),
                        subs_gained = COALESCE(?, subs_gained),
                        subs_lost = COALESCE(?, subs_lost),
                        impressions = COALESCE(?, impressions),
                        ctr_pct = COALESCE(?, ctr_pct),
                        avd_seconds = COALESCE(?, avd_seconds),
                        avg_pct_viewed = COALESCE(?, avg_pct_viewed),
                        viewed_pct = COALESCE(?, viewed_pct),
                        swiped_away_pct = COALESCE(?, swiped_away_pct),
                        loop_pct = COALESCE(?, loop_pct),
                        source = ?,
                        last_synced_at = ?,
                        updated_at = ?
                    WHERE video_id = ?
                    """,
                    (
                        platform,
                        canonical_clip_id,
                        resolved_title,
                        description,
                        thumbnail_url,
                        published_at,
                        duration_seconds,
                        resolved_content_type,
                        resolved_views,
                        realtime_views_48h,
                        realtime_views_60m,
                        likes,
                        comments,
                        shares,
                        saves,
                        reach,
                        watch_time_hours,
                        subs_gained,
                        subs_lost,
                        impressions,
                        ctr_pct,
                        avd_seconds,
                        avg_pct_viewed,
                        viewed_pct,
                        derived_swiped,
                        derived_loop,
                        resolved_source,
                        now,
                        now,
                        video_id,
                    ),
                )

            self._apply_pending_metadata_in_conn(conn, video_id, now)

            if record_snapshot:
                # Re-read merged row so snapshot captures complete point-in-time state
                merged = conn.execute(
                    "SELECT * FROM videos WHERE video_id = ?", (video_id,)
                ).fetchone()
                if merged is not None:
                    should_insert = True
                    if snapshot_time is None:
                        latest = conn.execute(
                            """
                            SELECT captured_at, source, views, likes, comments, realtime_views_60m
                            FROM video_snapshots
                            WHERE video_id = ?
                            ORDER BY captured_at DESC, id DESC
                            LIMIT 1
                            """,
                            (video_id,),
                        ).fetchone()
                        if (
                            latest is not None
                            and latest["source"] == source
                            and latest["views"] == merged["views"]
                            and latest["likes"] == merged["likes"]
                            and latest["comments"] == merged["comments"]
                            and latest["realtime_views_60m"] == merged["realtime_views_60m"]
                        ):
                            latest_dt = _parse_utc_iso(latest["captured_at"])
                            snap_dt = _parse_utc_iso(snap_ts)
                            if latest_dt is not None and snap_dt is not None:
                                elapsed_sec = (snap_dt - latest_dt).total_seconds()
                                if 0 <= elapsed_sec < 3600:
                                    should_insert = False
                    if should_insert:
                        conn.execute(
                            """
                            INSERT INTO video_snapshots (
                                video_id, channel_id, captured_at, source,
                                views, likes, comments, watch_time_hours,
                                subs_gained, impressions, ctr_pct, avd_seconds,
                                avg_pct_viewed, viewed_pct, realtime_views_60m
                            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                            """,
                            (
                                video_id,
                                channel_id,
                                snap_ts,
                                source,
                                merged["views"],
                                merged["likes"],
                                merged["comments"],
                                merged["watch_time_hours"],
                                merged["subs_gained"],
                                merged["impressions"],
                                merged["ctr_pct"],
                                merged["avd_seconds"],
                                merged["avg_pct_viewed"],
                                merged["viewed_pct"],
                                merged["realtime_views_60m"],
                            ),
                        )

    def delete_videos(self, channel_id: str, video_ids: list[str]) -> int:
        """Delete removed videos (and cascading snapshots/tags) for a channel."""
        cleaned = [vid for vid in dict.fromkeys(video_ids) if vid]
        if not cleaned:
            return 0
        deleted = 0
        with self.transaction() as conn:
            for start in range(0, len(cleaned), 200):
                chunk = cleaned[start : start + 200]
                placeholders = ",".join("?" for _ in chunk)
                cur = conn.execute(
                    f"DELETE FROM videos WHERE channel_id = ? AND video_id IN ({placeholders})",
                    (channel_id, *chunk),
                )
                deleted += int(cur.rowcount or 0)
        return deleted

    def upsert_historical_snapshots(
        self,
        video_id: str,
        channel_id: str,
        points: list[tuple[str, int]],
        *,
        source: str = "studio_session_history",
    ) -> int:
        """Insert backfilled historical (captured_at_iso, views) points without duplicating timestamps."""
        if not points:
            return 0
        to_insert: list[tuple[str, str, str, str, int]] = []
        with self.transaction() as conn:
            existing_ts = {
                row["captured_at"]
                for row in conn.execute(
                    "SELECT captured_at FROM video_snapshots WHERE video_id = ?",
                    (video_id,),
                ).fetchall()
            }
            for ts_iso, views in points:
                if ts_iso in existing_ts:
                    continue
                to_insert.append((video_id, channel_id, ts_iso, source, int(views)))
                existing_ts.add(ts_iso)
            if to_insert:
                conn.executemany(
                    """
                    INSERT INTO video_snapshots (
                        video_id, channel_id, captured_at, source, views
                    ) VALUES (?, ?, ?, ?, ?)
                    """,
                    to_insert,
                )
        return len(to_insert)

    def upsert_daily_metric(
        self,
        *,
        channel_id: str,
        date: str,
        video_id: str = "__CHANNEL__",
        views: int = 0,
        watch_time_hours: float = 0.0,
        subs_gained: int = 0,
        impressions: int | None = None,
        ctr_pct: float | None = None,
        viewed_pct: float | None = None,
        avg_pct_viewed: float | None = None,
    ) -> None:
        with self.transaction() as conn:
            conn.execute(
                """
                INSERT INTO daily_metrics (
                    channel_id, video_id, date, views, watch_time_hours,
                    subs_gained, impressions, ctr_pct, viewed_pct, avg_pct_viewed
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(channel_id, video_id, date) DO UPDATE SET
                    views = excluded.views,
                    watch_time_hours = CASE
                        WHEN excluded.watch_time_hours > 0 THEN excluded.watch_time_hours
                        ELSE daily_metrics.watch_time_hours
                    END,
                    subs_gained = CASE
                        WHEN excluded.subs_gained != 0 THEN excluded.subs_gained
                        ELSE daily_metrics.subs_gained
                    END,
                    impressions = COALESCE(excluded.impressions, daily_metrics.impressions),
                    ctr_pct = COALESCE(excluded.ctr_pct, daily_metrics.ctr_pct),
                    viewed_pct = COALESCE(excluded.viewed_pct, daily_metrics.viewed_pct),
                    avg_pct_viewed = COALESCE(excluded.avg_pct_viewed, daily_metrics.avg_pct_viewed)
                """,
                (
                    channel_id,
                    video_id,
                    date,
                    views,
                    watch_time_hours,
                    subs_gained,
                    impressions,
                    ctr_pct,
                    viewed_pct,
                    avg_pct_viewed,
                ),
            )

    def set_video_notes(self, video_id: str, notes: str) -> bool:
        now = utc_now_iso()
        with self.transaction() as conn:
            cur = conn.execute(
                "UPDATE videos SET notes = ?, updated_at = ? WHERE video_id = ?",
                (notes, now, video_id),
            )
            return cur.rowcount > 0

    def get_video_tags(self, video_id: str) -> dict[str, str]:
        with self.connection() as conn:
            rows = conn.execute(
                "SELECT key, value FROM video_tags WHERE video_id = ? ORDER BY key ASC",
                (video_id,),
            ).fetchall()
        return {row["key"]: row["value"] for row in rows}

    def set_video_tags(
        self, video_id: str, tags: dict[str, str], replace: bool = False
    ) -> dict[str, str]:
        now = utc_now_iso()
        with self.transaction() as conn:
            if replace:
                conn.execute("DELETE FROM video_tags WHERE video_id = ?", (video_id,))
            for raw_key, raw_val in tags.items():
                key = str(raw_key).strip()
                val = str(raw_val).strip()
                if not key:
                    continue
                if val == "":
                    conn.execute(
                        "DELETE FROM video_tags WHERE video_id = ? AND key = ?",
                        (video_id, key),
                    )
                else:
                    conn.execute(
                        """
                        INSERT INTO video_tags (video_id, key, value, updated_at)
                        VALUES (?, ?, ?, ?)
                        ON CONFLICT(video_id, key) DO UPDATE SET
                            value = excluded.value,
                            updated_at = excluded.updated_at
                        """,
                        (video_id, key, val, now),
                    )
            rows = conn.execute(
                "SELECT key, value FROM video_tags WHERE video_id = ? ORDER BY key ASC",
                (video_id,),
            ).fetchall()
        return {row["key"]: row["value"] for row in rows}

    def delete_video_tag(self, video_id: str, key: str) -> bool:
        with self.transaction() as conn:
            cur = conn.execute(
                "DELETE FROM video_tags WHERE video_id = ? AND key = ?",
                (video_id, key),
            )
            return cur.rowcount > 0

    def upsert_pending_video_metadata(
        self,
        video_id: str,
        tags: dict[str, str] | None = None,
        notes: str | None = None,
        replace_tags: bool = False,
    ) -> None:
        """Store experiment tags/notes for scheduled videos not yet synced into `videos`."""
        now = utc_now_iso()
        clean_tags = {
            str(k).strip(): str(v).strip()
            for k, v in (tags or {}).items()
            if str(k).strip()
        }
        with self.transaction() as conn:
            existing = conn.execute(
                "SELECT tags_json, notes, replace_tags FROM pending_video_metadata WHERE video_id = ?",
                (video_id,),
            ).fetchone()
            merged_tags: dict[str, str] = {}
            if existing is not None and not replace_tags:
                try:
                    loaded = json.loads(existing["tags_json"] or "{}")
                    if isinstance(loaded, dict):
                        merged_tags.update({str(k): str(v) for k, v in loaded.items()})
                except json.JSONDecodeError:
                    pass
            merged_tags.update(clean_tags)
            merged_notes = notes if notes is not None else (existing["notes"] if existing is not None else None)
            merged_replace = 1 if (replace_tags or (existing is not None and existing["replace_tags"])) else 0
            conn.execute(
                """
                INSERT INTO pending_video_metadata (video_id, tags_json, notes, replace_tags, updated_at)
                VALUES (?, ?, ?, ?, ?)
                ON CONFLICT(video_id) DO UPDATE SET
                    tags_json = excluded.tags_json,
                    notes = excluded.notes,
                    replace_tags = excluded.replace_tags,
                    updated_at = excluded.updated_at
                """,
                (
                    video_id,
                    json.dumps(merged_tags, ensure_ascii=False),
                    merged_notes,
                    merged_replace,
                    now,
                ),
            )

    def _apply_pending_metadata_in_conn(
        self, conn: sqlite3.Connection, video_id: str, now: str
    ) -> None:
        row = conn.execute(
            "SELECT tags_json, notes, replace_tags FROM pending_video_metadata WHERE video_id = ?",
            (video_id,),
        ).fetchone()
        if row is None:
            return
        try:
            tags = json.loads(row["tags_json"] or "{}")
        except json.JSONDecodeError:
            tags = {}
        if row["replace_tags"]:
            conn.execute("DELETE FROM video_tags WHERE video_id = ?", (video_id,))
        if isinstance(tags, dict):
            for raw_key, raw_val in tags.items():
                key = str(raw_key).strip()
                val = str(raw_val).strip()
                if not key:
                    continue
                if val == "":
                    conn.execute(
                        "DELETE FROM video_tags WHERE video_id = ? AND key = ?",
                        (video_id, key),
                    )
                else:
                    conn.execute(
                        """
                        INSERT INTO video_tags (video_id, key, value, updated_at)
                        VALUES (?, ?, ?, ?)
                        ON CONFLICT(video_id, key) DO UPDATE SET
                            value = excluded.value,
                            updated_at = excluded.updated_at
                        """,
                        (video_id, key, val, now),
                    )
        if row["notes"] is not None:
            conn.execute(
                "UPDATE videos SET notes = ?, updated_at = ? WHERE video_id = ?",
                (row["notes"], now, video_id),
            )
        conn.execute(
            "DELETE FROM pending_video_metadata WHERE video_id = ?",
            (video_id,),
        )

    def get_video_tags_map(
        self, video_ids: list[str] | None = None
    ) -> dict[str, dict[str, str]]:
        result: dict[str, dict[str, str]] = {}
        with self.connection() as conn:
            if video_ids is not None:
                if not video_ids:
                    return {}
                chunk_size = 500
                for start in range(0, len(video_ids), chunk_size):
                    chunk = video_ids[start : start + chunk_size]
                    placeholders = ",".join("?" for _ in chunk)
                    rows = conn.execute(
                        f"SELECT video_id, key, value FROM video_tags WHERE video_id IN ({placeholders}) ORDER BY key ASC",
                        chunk,
                    ).fetchall()
                    for row in rows:
                        result.setdefault(row["video_id"], {})[row["key"]] = row["value"]
            else:
                rows = conn.execute(
                    "SELECT video_id, key, value FROM video_tags ORDER BY key ASC"
                ).fetchall()
                for row in rows:
                    result.setdefault(row["video_id"], {})[row["key"]] = row["value"]
        return result

    def get_video_snapshots(self, video_id: str) -> list[dict[str, Any]]:
        with self.connection() as conn:
            rows = conn.execute(
                "SELECT * FROM video_snapshots WHERE video_id = ? ORDER BY captured_at ASC, id ASC",
                (video_id,),
            ).fetchall()
        return [dict(row) for row in rows]

    def list_recent_video_metrics(
        self, channel_id: str, limit: int = 15
    ) -> list[dict[str, Any]]:
        """Read-only lookup of the latest N videos and their stored metrics for a channel."""
        with self.connection() as conn:
            rows = conn.execute(
                """
                SELECT video_id, views, likes, comments
                FROM videos
                WHERE channel_id = ?
                ORDER BY COALESCE(published_at, updated_at) DESC
                LIMIT ?
                """,
                (channel_id, max(1, int(limit))),
            ).fetchall()
        return [dict(row) for row in rows]

    def prune_old_snapshots(self, keep_full_days: int = 14) -> int:
        """Downsample video_snapshots older than keep_full_days to at most 1 row per video per day."""
        cutoff = (
            datetime.now(timezone.utc) - timedelta(days=max(1, keep_full_days))
        ).replace(microsecond=0).isoformat()
        with self.transaction() as conn:
            cur = conn.execute(
                """
                DELETE FROM video_snapshots
                WHERE captured_at < ?
                  AND id NOT IN (
                      SELECT id FROM (
                          SELECT
                              id,
                              ROW_NUMBER() OVER (
                                  PARTITION BY video_id, substr(captured_at, 1, 10)
                                  ORDER BY views DESC, captured_at DESC, id DESC
                              ) AS rn
                          FROM video_snapshots
                          WHERE captured_at < ?
                      )
                      WHERE rn = 1
                  )
                """,
                (cutoff, cutoff),
            )
            return int(cur.rowcount or 0)

    def compact_snapshots(
        self,
        *,
        keep_full_days: int = 7,
        keep_hourly_days: int = 30,
        max_sync_runs: int = 500,
        now: datetime | None = None,
    ) -> dict[str, int]:
        """Deduplicate plateau snapshots (>48h), roll up older snapshots, and prune old sync_runs."""
        ref_now = (now or datetime.now(timezone.utc)).astimezone(timezone.utc).replace(microsecond=0)
        full_days = max(1, keep_full_days)
        hourly_days = max(full_days, keep_hourly_days)
        cutoff_48h = (ref_now - timedelta(hours=48)).isoformat()
        cutoff_full = (ref_now - timedelta(days=full_days)).isoformat()
        cutoff_hourly = (ref_now - timedelta(days=hourly_days)).isoformat()

        with self.transaction() as conn:
            before = conn.total_changes
            conn.execute(
                """
                WITH ranked AS (
                    SELECT
                        id,
                        captured_at,
                        substr(captured_at, 1, 14) || (CAST(substr(captured_at, 15, 2) AS INTEGER) / 30) AS bucket_30m,
                        views,
                        likes,
                        comments,
                        realtime_views_60m,
                        source,
                        LAG(id) OVER w AS prev_id,
                        LEAD(id) OVER w AS next_id,
                        LAG(substr(captured_at, 1, 14) || (CAST(substr(captured_at, 15, 2) AS INTEGER) / 30)) OVER w AS prev_bucket,
                        LEAD(substr(captured_at, 1, 14) || (CAST(substr(captured_at, 15, 2) AS INTEGER) / 30)) OVER w AS next_bucket,
                        LAG(views) OVER w AS prev_views,
                        LEAD(views) OVER w AS next_views,
                        LAG(likes) OVER w AS prev_likes,
                        LEAD(likes) OVER w AS next_likes,
                        LAG(comments) OVER w AS prev_comments,
                        LEAD(comments) OVER w AS next_comments,
                        LAG(realtime_views_60m) OVER w AS prev_rt,
                        LEAD(realtime_views_60m) OVER w AS next_rt,
                        LAG(source) OVER w AS prev_source,
                        LEAD(source) OVER w AS next_source
                    FROM video_snapshots
                    WINDOW w AS (PARTITION BY video_id ORDER BY captured_at ASC, id ASC)
                )
                DELETE FROM video_snapshots
                WHERE id IN (
                    SELECT id FROM ranked
                    WHERE (
                        captured_at < ?
                        OR (bucket_30m IS prev_bucket AND bucket_30m IS next_bucket)
                    )
                      AND prev_id IS NOT NULL
                      AND next_id IS NOT NULL
                      AND views IS prev_views AND views IS next_views
                      AND likes IS prev_likes AND likes IS next_likes
                      AND comments IS prev_comments AND comments IS next_comments
                      AND realtime_views_60m IS prev_rt AND realtime_views_60m IS next_rt
                      AND source IS prev_source AND source IS next_source
                )
                """,
                (cutoff_48h,),
            )
            deduped = conn.total_changes - before

            before = conn.total_changes
            conn.execute(
                """
                WITH bounds AS (
                    SELECT
                        id,
                        ROW_NUMBER() OVER (PARTITION BY video_id ORDER BY captured_at ASC, id ASC) AS rn_asc,
                        ROW_NUMBER() OVER (PARTITION BY video_id ORDER BY captured_at DESC, id DESC) AS rn_desc
                    FROM video_snapshots
                ),
                protected AS (
                    SELECT id FROM bounds WHERE rn_asc = 1 OR rn_desc = 1
                ),
                hourly_ranked AS (
                    SELECT
                        id,
                        ROW_NUMBER() OVER (
                            PARTITION BY video_id, substr(captured_at, 1, 13)
                            ORDER BY views DESC, (source = 'studio_session_history') DESC, captured_at DESC, id DESC
                        ) AS rn
                    FROM video_snapshots
                    WHERE captured_at >= ? AND captured_at < ?
                )
                DELETE FROM video_snapshots
                WHERE id IN (SELECT id FROM hourly_ranked WHERE rn > 1)
                  AND id NOT IN (SELECT id FROM protected)
                """,
                (cutoff_hourly, cutoff_full),
            )
            hourly_deleted = conn.total_changes - before

            before = conn.total_changes
            conn.execute(
                """
                WITH bounds AS (
                    SELECT
                        id,
                        ROW_NUMBER() OVER (PARTITION BY video_id ORDER BY captured_at ASC, id ASC) AS rn_asc,
                        ROW_NUMBER() OVER (PARTITION BY video_id ORDER BY captured_at DESC, id DESC) AS rn_desc
                    FROM video_snapshots
                ),
                protected AS (
                    SELECT id FROM bounds WHERE rn_asc = 1 OR rn_desc = 1
                ),
                daily_ranked AS (
                    SELECT
                        id,
                        ROW_NUMBER() OVER (
                            PARTITION BY video_id, substr(captured_at, 1, 10)
                            ORDER BY views DESC, (source = 'studio_session_history') DESC, captured_at DESC, id DESC
                        ) AS rn
                    FROM video_snapshots
                    WHERE captured_at < ?
                )
                DELETE FROM video_snapshots
                WHERE id IN (SELECT id FROM daily_ranked WHERE rn > 1)
                  AND id NOT IN (SELECT id FROM protected)
                """,
                (cutoff_hourly,),
            )
            daily_deleted = conn.total_changes - before

            before = conn.total_changes
            conn.execute(
                """
                DELETE FROM sync_runs
                WHERE id NOT IN (
                    SELECT id FROM sync_runs ORDER BY id DESC LIMIT ?
                )
                """,
                (max(1, max_sync_runs),),
            )
            sync_runs_pruned = conn.total_changes - before

        with self.connection() as conn:
            conn.execute("PRAGMA optimize;")
            conn.execute("PRAGMA wal_checkpoint(PASSIVE);")

        return {
            "deduped": deduped,
            "hourly_rolled_up": hourly_deleted,
            "daily_rolled_up": daily_deleted,
            "sync_runs_pruned": sync_runs_pruned,
            "total_snapshots_deleted": deduped + hourly_deleted + daily_deleted,
        }

    # ── Sync run logging ──────────────────────────────────────────────

    def create_sync_run(
        self, channel_id: str | None, tier: str, provider: str
    ) -> int:
        now = utc_now_iso()
        with self.transaction() as conn:
            cur = conn.execute(
                """
                INSERT INTO sync_runs (channel_id, tier, provider, status, started_at)
                VALUES (?, ?, ?, 'running', ?)
                """,
                (channel_id, tier, provider, now),
            )
            return int(cur.lastrowid)

    def finish_sync_run(
        self,
        run_id: int,
        status: str,
        videos_updated: int = 0,
        snapshots_recorded: int = 0,
        message: str | None = None,
    ) -> None:
        now = utc_now_iso()
        with self.transaction() as conn:
            conn.execute(
                """
                UPDATE sync_runs SET
                    status = ?,
                    videos_updated = ?,
                    snapshots_recorded = ?,
                    message = ?,
                    finished_at = ?
                WHERE id = ?
                """,
                (status, videos_updated, snapshots_recorded, message, now, run_id),
            )

    def list_sync_runs(self, limit: int = 25) -> list[dict[str, Any]]:
        with self.connection() as conn:
            rows = conn.execute(
                "SELECT * FROM sync_runs ORDER BY id DESC LIMIT ?", (limit,)
            ).fetchall()
        return [dict(r) for r in rows]

    # ── Comments helpers ──────────────────────────────────────────────

    def upsert_comments(self, items: list[dict[str, Any]]) -> int:
        if not items:
            return 0
        now = utc_now_iso()
        with self.transaction() as conn:
            for item in items:
                conn.execute(
                    """
                    INSERT INTO comments (
                        comment_id, channel_id, platform, video_id, author_name,
                        author_avatar_url, text, published_text, like_count,
                        is_hearted, author_is_owner, updated_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    ON CONFLICT(comment_id) DO UPDATE SET
                        platform = COALESCE(excluded.platform, comments.platform),
                        video_id = COALESCE(excluded.video_id, comments.video_id),
                        author_name = excluded.author_name,
                        author_avatar_url = COALESCE(excluded.author_avatar_url, comments.author_avatar_url),
                        text = excluded.text,
                        published_text = COALESCE(excluded.published_text, comments.published_text),
                        like_count = excluded.like_count,
                        is_hearted = excluded.is_hearted,
                        author_is_owner = excluded.author_is_owner,
                        updated_at = excluded.updated_at
                    """,
                    (
                        item["comment_id"],
                        item["channel_id"],
                        item.get("platform") or "youtube",
                        item.get("video_id"),
                        item["author_name"],
                        item.get("author_avatar_url"),
                        item["text"],
                        item.get("published_text"),
                        int(item.get("like_count") or 0),
                        1 if item.get("is_hearted") else 0,
                        1 if item.get("author_is_owner") else 0,
                        now,
                    ),
                )
        return len(items)

    def list_comments(
        self,
        *,
        channel_id: str | None = None,
        platform: str | None = None,
        video_id: str | None = None,
        hearted: bool | None = None,
        content_type: str | None = None,
        limit: int = 100,
    ) -> list[dict[str, Any]]:
        clauses: list[str] = []
        params: list[Any] = []
        if channel_id and channel_id != "all":
            clauses.append("cm.channel_id = ?")
            params.append(channel_id)
        if platform and platform != "all":
            clauses.append("COALESCE(c.platform, cm.platform, 'youtube') = ?")
            params.append(platform)
        if video_id:
            clauses.append("cm.video_id = ?")
            params.append(video_id)
        if hearted is not None:
            clauses.append("cm.is_hearted = ?")
            params.append(1 if hearted else 0)
        if content_type and content_type != "all":
            clauses.append("v.content_type = ?")
            params.append(content_type)
        where_sql = f"WHERE {' AND '.join(clauses)}" if clauses else ""
        params.append(limit)
        with self.connection() as conn:
            rows = conn.execute(
                f"""
                SELECT cm.*, v.title AS video_title, COALESCE(c.platform, cm.platform, 'youtube') AS platform
                FROM comments cm
                LEFT JOIN videos v ON v.video_id = cm.video_id
                LEFT JOIN channels c ON c.id = cm.channel_id
                {where_sql}
                ORDER BY cm.updated_at DESC
                LIMIT ?
                """,
                params,
            ).fetchall()
        results: list[dict[str, Any]] = []
        for r in rows:
            d = dict(r)
            d["is_hearted"] = bool(d.get("is_hearted"))
            d["author_is_owner"] = bool(d.get("author_is_owner"))
            results.append(d)
        return results

    def get_comment(self, comment_id: str) -> dict[str, Any] | None:
        with self.connection() as conn:
            row = conn.execute(
                "SELECT * FROM comments WHERE comment_id = ?", (comment_id,)
            ).fetchone()
        if row is None:
            return None
        d = dict(row)
        d["is_hearted"] = bool(d.get("is_hearted"))
        d["author_is_owner"] = bool(d.get("author_is_owner"))
        return d

    def set_comment_hearted(self, comment_id: str, is_hearted: bool) -> bool:
        now = utc_now_iso()
        with self.transaction() as conn:
            cur = conn.execute(
                "UPDATE comments SET is_hearted = ?, updated_at = ? WHERE comment_id = ?",
                (1 if is_hearted else 0, now, comment_id),
            )
            return cur.rowcount > 0

    # ── Scheduled / Queued videos helpers ─────────────────────────────

    def replace_scheduled_videos(
        self, channel_id: str, items: list[dict[str, Any]], *, platform: str = "youtube"
    ) -> int:
        now = utc_now_iso()
        with self.transaction() as conn:
            conn.execute(
                "DELETE FROM scheduled_videos WHERE channel_id = ?", (channel_id,)
            )
            for item in items:
                conn.execute(
                    """
                    INSERT INTO scheduled_videos (
                        video_id, channel_id, platform, title, thumbnail_url,
                        duration_seconds, content_type, scheduled_for, updated_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                    ON CONFLICT(video_id) DO UPDATE SET
                        platform = excluded.platform,
                        title = excluded.title,
                        thumbnail_url = COALESCE(excluded.thumbnail_url, scheduled_videos.thumbnail_url),
                        duration_seconds = COALESCE(excluded.duration_seconds, scheduled_videos.duration_seconds),
                        content_type = excluded.content_type,
                        scheduled_for = excluded.scheduled_for,
                        updated_at = excluded.updated_at
                    """,
                    (
                        item["video_id"],
                        channel_id,
                        item.get("platform") or platform,
                        item["title"],
                        item.get("thumbnail_url"),
                        item.get("duration_seconds"),
                        item.get("content_type") or "short",
                        item["scheduled_for"],
                        now,
                    ),
                )
        return len(items)

    def list_scheduled_videos(
        self, channel_id: str | None = None, *, platform: str | None = None
    ) -> list[dict[str, Any]]:
        clauses: list[str] = []
        params: list[Any] = []
        if channel_id and channel_id != "all":
            clauses.append("sv.channel_id = ?")
            params.append(channel_id)
        if platform and platform != "all":
            clauses.append("COALESCE(c.platform, sv.platform, 'youtube') = ?")
            params.append(platform)
        where_sql = f"WHERE {' AND '.join(clauses)}" if clauses else ""
        with self.connection() as conn:
            rows = conn.execute(
                f"""
                SELECT sv.*, c.name AS channel_name, COALESCE(c.platform, sv.platform, 'youtube') AS platform
                FROM scheduled_videos sv
                JOIN channels c ON c.id = sv.channel_id
                {where_sql}
                ORDER BY sv.scheduled_for ASC
                """,
                params,
            ).fetchall()
        return [dict(r) for r in rows]
