"""Application settings endpoint (sync intervals, optional YouTube API key, queue feed source)."""

from __future__ import annotations

import json
from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException

from backend.config import AppConfig
from backend.database import Database
from backend.models import OverviewLayoutPayload, OverviewWidgetConfig, SettingsOut, SettingsUpdateRequest
from backend.routers.deps import get_config, get_db, get_scheduler
from backend.scheduler import SyncScheduler
from backend.services.queue_feed import validate_queue_feed_source

router = APIRouter(prefix="/api/settings", tags=["settings"])

DEFAULT_OVERVIEW_WIDGETS: list[dict] = [
    {"id": "subscribers", "size": "half", "height": "sm", "visible": True},
    {"id": "ypp_progress", "size": "half", "height": "md", "visible": True},
    {"id": "chart_upload_pulse", "size": "full", "height": "md", "visible": True},
    {"id": "video_scoreboard", "size": "full", "height": "md", "visible": True},
    {"id": "kpi_views", "size": "compact", "height": "sm", "visible": True},
    {"id": "kpi_metric_views", "size": "compact", "height": "sm", "visible": True},
    {"id": "kpi_metric_views_24h", "size": "compact", "height": "sm", "visible": True},
    {"id": "kpi_metric_watch_hours", "size": "compact", "height": "sm", "visible": True},
    {"id": "kpi_metric_subs_gained", "size": "compact", "height": "sm", "visible": True},
    {"id": "kpi_metric_hook", "size": "compact", "height": "sm", "visible": True},
    {"id": "kpi_metric_retention", "size": "compact", "height": "sm", "visible": True},
    {"id": "kpi_metric_breakouts", "size": "compact", "height": "sm", "visible": True},
    {"id": "kpi_watch_hours", "size": "compact", "height": "sm", "visible": True},
    {"id": "kpi_subs_gained", "size": "compact", "height": "sm", "visible": True},
    {"id": "kpi_vvsa_ctr", "size": "compact", "height": "sm", "visible": True},
    {"id": "kpi_avg_pct_viewed", "size": "compact", "height": "sm", "visible": True},
    {"id": "kpi_breakouts", "size": "compact", "height": "sm", "visible": True},
    {"id": "kpi_comments", "size": "half", "height": "md", "visible": True},
    {"id": "chart_daily_views", "size": "half", "height": "md", "visible": False},
    {"id": "chart_watch_hours", "size": "half", "height": "md", "visible": False},
    {"id": "live_watchlist", "size": "half", "height": "md", "visible": True},
    {"id": "queued_videos", "size": "half", "height": "md", "visible": True},
    {"id": "top_performers", "size": "half", "height": "md", "visible": True},
]


def _mask_secret(secret: str) -> str:
    s = secret.strip()
    if not s:
        return ""
    if len(s) <= 8:
        return "•" * len(s)
    return f"{s[:4]}••••{s[-4:]}"


def _serialize_settings(raw: dict[str, str]) -> SettingsOut:
    api_key = raw.get("youtube_api_key", "").strip()
    oauth = raw.get("youtube_oauth_json", "").strip()
    return SettingsOut(
        youtube_api_key_configured=bool(api_key),
        youtube_api_key_masked=_mask_secret(api_key),
        youtube_oauth_configured=bool(oauth),
        live_pulse_api_interval_sec=int(raw.get("live_pulse_api_interval_sec", "60") or 60),
        live_pulse_studio_interval_sec=int(
            raw.get("live_pulse_studio_interval_sec", "150") or 150
        ),
        deep_studio_interval_min=int(raw.get("deep_studio_interval_min", "30") or 30),
        historical_interval_min=int(raw.get("historical_interval_min", "360") or 360),
        queue_feed_source=raw.get("queue_feed_source", ""),
        outlier_breakout_threshold=float(
            raw.get("outlier_breakout_threshold", "1.8") or 1.8
        ),
        outlier_flatlined_threshold=float(
            raw.get("outlier_flatlined_threshold", "0.5") or 0.5
        ),
        min_views_for_rate_metrics=(
            100
            if not str(raw.get("min_views_for_rate_metrics", "")).strip()
            else max(0, int(raw["min_views_for_rate_metrics"]))
        ),
        video_min_published_date=raw.get("video_min_published_date", "").strip(),
        default_channel_id=raw.get("default_channel_id", "").strip(),
    )


@router.get("", response_model=SettingsOut)
def read_settings(db: Database = Depends(get_db)) -> SettingsOut:
    return _serialize_settings(db.get_settings())


@router.patch("", response_model=SettingsOut)
def update_settings(
    payload: SettingsUpdateRequest,
    db: Database = Depends(get_db),
    config: AppConfig = Depends(get_config),
    scheduler: SyncScheduler = Depends(get_scheduler),
) -> SettingsOut:
    updates: dict[str, str] = {}
    data = payload.model_dump(exclude_none=True)
    for key, val in data.items():
        updates[key] = str(val).strip() if isinstance(val, str) else str(val)

    if "video_min_published_date" in updates and updates["video_min_published_date"]:
        try:
            datetime.strptime(updates["video_min_published_date"], "%Y-%m-%d")
        except ValueError as exc:
            raise HTTPException(
                status_code=400,
                detail="video_min_published_date must be YYYY-MM-DD or empty.",
            ) from exc

    if "queue_feed_source" in updates and updates["queue_feed_source"]:
        try:
            validate_queue_feed_source(
                updates["queue_feed_source"],
                config.queue_dir,
                config.queue_feed_allowed_hosts,
            )
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    raw = db.update_settings(updates) if updates else db.get_settings()
    if any(
        k in updates
        for k in (
            "youtube_api_key",
            "live_pulse_api_interval_sec",
            "live_pulse_studio_interval_sec",
            "deep_studio_interval_min",
            "historical_interval_min",
        )
    ):
        scheduler.reconfigure()
    return _serialize_settings(raw)


@router.get("/overview-layout", response_model=OverviewLayoutPayload)
def read_overview_layout(db: Database = Depends(get_db)) -> OverviewLayoutPayload:
    raw = db.get_setting("overview_layout_json", "").strip()
    if raw:
        try:
            parsed = json.loads(raw)
            if isinstance(parsed, list) and parsed:
                return OverviewLayoutPayload(
                    widgets=[OverviewWidgetConfig(**item) for item in parsed]
                )
        except Exception:
            pass
    return OverviewLayoutPayload(
        widgets=[OverviewWidgetConfig(**item) for item in DEFAULT_OVERVIEW_WIDGETS]
    )


@router.put("/overview-layout", response_model=OverviewLayoutPayload)
def save_overview_layout(
    payload: OverviewLayoutPayload,
    db: Database = Depends(get_db),
) -> OverviewLayoutPayload:
    valid_ids = {item["id"] for item in DEFAULT_OVERVIEW_WIDGETS}
    seen: set[str] = set()
    deduped: list[OverviewWidgetConfig] = []
    for w in payload.widgets:
        if w.id in valid_ids and w.id not in seen:
            seen.add(w.id)
            deduped.append(w)
    serialized = [w.model_dump() for w in deduped]
    db.update_settings({"overview_layout_json": json.dumps(serialized)})
    return OverviewLayoutPayload(widgets=deduped)
