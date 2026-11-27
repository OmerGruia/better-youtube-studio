"""APScheduler smart tiered sync engine with jitter and live reconfiguration."""

from __future__ import annotations

import logging
from typing import Any

from apscheduler.schedulers.asyncio import AsyncIOScheduler
from apscheduler.triggers.interval import IntervalTrigger

from backend.database import Database
from backend.services.sync_service import SyncService

logger = logging.getLogger(__name__)


class SyncScheduler:
    """Manages tiered background sync jobs (Live Pulse, Deep Studio, Historical)."""

    def __init__(self, db: Database, sync_service: SyncService) -> None:
        self.db = db
        self.sync_service = sync_service
        self.scheduler = AsyncIOScheduler(timezone="UTC")
        self._started = False

    def get_active_intervals(self) -> dict[str, Any]:
        settings = self.db.get_settings()
        has_api_key = bool(settings.get("youtube_api_key", "").strip())
        api_sec = max(30, int(settings.get("live_pulse_api_interval_sec", "60") or 60))
        studio_sec = max(
            60, int(settings.get("live_pulse_studio_interval_sec", "150") or 150)
        )
        deep_min = max(5, int(settings.get("deep_studio_interval_min", "30") or 30))
        hist_min = max(30, int(settings.get("historical_interval_min", "360") or 360))

        return {
            "live_pulse_mode": "youtube_api" if has_api_key else "studio_session",
            "live_pulse_interval_sec": api_sec if has_api_key else studio_sec,
            "live_pulse_jitter_sec": 0 if has_api_key else 20,
            "deep_studio_interval_min": deep_min,
            "deep_studio_jitter_sec": 180,
            "historical_interval_min": hist_min,
            "historical_jitter_sec": 600,
        }

    def start(self) -> None:
        if self._started:
            return
        self._configure_jobs()
        self.scheduler.start()
        self._started = True
        logger.info("Smart tiered sync scheduler started: %s", self.get_active_intervals())

    def shutdown(self) -> None:
        if self._started:
            self.scheduler.shutdown(wait=False)
            self._started = False

    def reconfigure(self) -> None:
        if not self._started:
            return
        self._configure_jobs()
        logger.info("Reconfigured sync scheduler: %s", self.get_active_intervals())

    def _configure_jobs(self) -> None:
        intervals = self.get_active_intervals()

        self.scheduler.add_job(
            self._run_tier,
            trigger=IntervalTrigger(
                seconds=intervals["live_pulse_interval_sec"],
                jitter=intervals["live_pulse_jitter_sec"] or None,
            ),
            args=["live_pulse"],
            id="tier_live_pulse",
            replace_existing=True,
            max_instances=1,
            coalesce=True,
        )
        self.scheduler.add_job(
            self._run_tier,
            trigger=IntervalTrigger(
                minutes=intervals["deep_studio_interval_min"],
                jitter=intervals["deep_studio_jitter_sec"],
            ),
            args=["deep_studio"],
            id="tier_deep_studio",
            replace_existing=True,
            max_instances=1,
            coalesce=True,
        )
        self.scheduler.add_job(
            self._run_tier,
            trigger=IntervalTrigger(
                minutes=intervals["historical_interval_min"],
                jitter=intervals["historical_jitter_sec"],
            ),
            args=["historical"],
            id="tier_historical",
            replace_existing=True,
            max_instances=1,
            coalesce=True,
        )

    async def _run_tier(self, tier: str) -> None:
        try:
            channels = self.db.list_channels()
            if not channels:
                return
            await self.sync_service.sync_all(tier=tier)
        except Exception as exc:
            logger.exception("Background sync tier '%s' failed: %s", tier, exc)
