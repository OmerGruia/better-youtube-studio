"""Dependency helpers accessing FastAPI app.state services."""

from __future__ import annotations

from fastapi import Request

from backend.config import AppConfig
from backend.database import Database
from backend.scheduler import SyncScheduler
from backend.services.sync_service import SyncService


def get_config(request: Request) -> AppConfig:
    return request.app.state.config


def get_db(request: Request) -> Database:
    return request.app.state.db


def get_sync_service(request: Request) -> SyncService:
    return request.app.state.sync_service


def get_scheduler(request: Request) -> SyncScheduler:
    return request.app.state.scheduler
