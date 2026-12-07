"""Pytest fixtures for isolated temporary DB and FastAPI TestClient."""

from __future__ import annotations

from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from backend.config import AppConfig
from backend.database import Database
from backend.main import create_app


@pytest.fixture()
def temp_config(tmp_path: Path) -> AppConfig:
    data_dir = tmp_path / "data"
    sessions_dir = data_dir / "sessions"
    imports_dir = data_dir / "imports"
    queue_dir = data_dir / "queue"
    static_dir = tmp_path / "static"
    for d in (data_dir, sessions_dir, imports_dir, queue_dir, static_dir):
        d.mkdir(parents=True, exist_ok=True)
    return AppConfig(
        data_dir=data_dir,
        db_path=data_dir / "studio.db",
        sessions_dir=sessions_dir,
        imports_dir=imports_dir,
        queue_dir=queue_dir,
        static_dir=static_dir,
        log_level="WARNING",
        default_youtube_api_key="",
        default_queue_feed_source="",
        scheduler_enabled=False,
    )


@pytest.fixture()
def db(temp_config: AppConfig) -> Database:
    database = Database(temp_config.db_path)
    try:
        yield database
    finally:
        database.close()


@pytest.fixture()
def client(temp_config: AppConfig) -> TestClient:
    app = create_app(temp_config)
    with TestClient(app) as tc:
        yield tc
