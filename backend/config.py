"""Configuration and path management for Better YouTube Studio."""

from __future__ import annotations

import os
from dataclasses import dataclass, field
from pathlib import Path

DEFAULT_CORS_ORIGINS: tuple[str, ...] = (
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    "http://localhost:8420",
    "http://127.0.0.1:8420",
)


def _parse_csv_env(name: str, default: tuple[str, ...] = ()) -> tuple[str, ...]:
    raw = os.environ.get(name, "").strip()
    if not raw:
        return default
    return tuple(part.strip() for part in raw.split(",") if part.strip())


@dataclass(frozen=True)
class AppConfig:
    data_dir: Path
    db_path: Path
    sessions_dir: Path
    imports_dir: Path
    queue_dir: Path
    static_dir: Path
    log_level: str
    default_youtube_api_key: str
    default_queue_feed_source: str
    scheduler_enabled: bool
    cors_origins: tuple[str, ...] = field(default=DEFAULT_CORS_ORIGINS)
    queue_feed_allowed_hosts: tuple[str, ...] = field(default=())


def load_config() -> AppConfig:
    root_dir = Path(__file__).resolve().parent.parent
    data_dir = Path(os.environ.get("DATA_DIR", str(root_dir / "data"))).resolve()
    static_dir_env = os.environ.get("STATIC_DIR")
    static_dir = (
        Path(static_dir_env).resolve()
        if static_dir_env
        else (root_dir / "frontend" / "dist").resolve()
    )

    sessions_dir = data_dir / "sessions"
    imports_dir = data_dir / "imports"
    queue_dir = data_dir / "queue"

    for directory in (data_dir, sessions_dir, imports_dir, queue_dir):
        directory.mkdir(parents=True, exist_ok=True)
    try:
        os.chmod(sessions_dir, 0o700)
    except OSError:
        pass

    return AppConfig(
        data_dir=data_dir,
        db_path=data_dir / "studio.db",
        sessions_dir=sessions_dir,
        imports_dir=imports_dir,
        queue_dir=queue_dir,
        static_dir=static_dir,
        log_level=os.environ.get("LOG_LEVEL", "INFO").upper(),
        default_youtube_api_key=os.environ.get("YOUTUBE_API_KEY", "").strip(),
        default_queue_feed_source=os.environ.get("QUEUE_FEED_SOURCE", "").strip(),
        scheduler_enabled=os.environ.get("SCHEDULER_ENABLED", "true").lower()
        not in ("0", "false", "no"),
        cors_origins=_parse_csv_env("CORS_ORIGINS", DEFAULT_CORS_ORIGINS),
        queue_feed_allowed_hosts=tuple(
            h.lower() for h in _parse_csv_env("QUEUE_FEED_ALLOWED_HOSTS", ())
        ),
    )


DEFAULT_SETTINGS: dict[str, str] = {
    "youtube_api_key": "",
    "youtube_oauth_json": "",
    "live_pulse_api_interval_sec": "60",
    "live_pulse_studio_interval_sec": "150",
    "deep_studio_interval_min": "30",
    "historical_interval_min": "360",
    "queue_feed_source": "",
    "outlier_breakout_threshold": "1.8",
    "outlier_flatlined_threshold": "0.5",
    "min_views_for_rate_metrics": "100",
    "video_min_published_date": "",
    "default_channel_id": "",
    "overview_layout_json": "",
}
