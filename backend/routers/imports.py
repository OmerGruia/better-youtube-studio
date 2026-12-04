"""CSV/ZIP Studio upload and bulk metadata/tags ingestion endpoints."""

from __future__ import annotations

import asyncio
import uuid
from datetime import datetime, timezone
from pathlib import Path

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile

from backend.config import AppConfig
from backend.database import Database
from backend.models import MetadataBulkRequest
from backend.providers.csv_importer import (
    MAX_UPLOAD_FILE_BYTES,
    MAX_UPLOAD_FILES,
    import_studio_files,
)
from backend.routers.deps import get_config, get_db

router = APIRouter(tags=["imports"])

ALLOWED_EXTENSIONS = {".csv", ".zip"}
CHUNK_SIZE = 1024 * 256  # 256 KB


async def _read_bounded(uf: UploadFile, max_bytes: int) -> bytes:
    chunks: list[bytes] = []
    total = 0
    while True:
        chunk = await uf.read(CHUNK_SIZE)
        if not chunk:
            break
        total += len(chunk)
        if total > max_bytes:
            raise HTTPException(
                status_code=413,
                detail=f"File '{Path(uf.filename or 'upload').name}' exceeds maximum allowed size ({max_bytes // (1024 * 1024)} MB).",
            )
        chunks.append(chunk)
    return b"".join(chunks)


@router.post("/api/imports/csv")
async def upload_studio_csv(
    files: list[UploadFile] = File(...),
    channel_id: str | None = Form(default=None),
    channel_name: str | None = Form(default=None),
    db: Database = Depends(get_db),
    config: AppConfig = Depends(get_config),
) -> dict:
    """Import one or more YouTube Studio CSVs (Table data, Totals, Chart data) or ZIP archive."""
    if not files:
        raise HTTPException(status_code=400, detail="No CSV or ZIP files uploaded.")
    if len(files) > MAX_UPLOAD_FILES:
        raise HTTPException(
            status_code=400,
            detail=f"Too many files uploaded (max {MAX_UPLOAD_FILES} per request).",
        )

    file_tuples: list[tuple[str, bytes]] = []
    ts_prefix = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")

    for uf in files:
        fname = Path(uf.filename or "upload.csv").name
        suffix = Path(fname).suffix.lower()
        if suffix not in ALLOWED_EXTENSIONS:
            raise HTTPException(
                status_code=400,
                detail=f"Unsupported file type '{fname}'. Only .csv and .zip files are allowed.",
            )
        content = await _read_bounded(uf, MAX_UPLOAD_FILE_BYTES)
        if not content:
            continue
        file_tuples.append((fname, content))

    if not file_tuples:
        raise HTTPException(status_code=400, detail="Uploaded files were empty.")

    if channel_id and channel_id.strip().lower() == "all":
        raise HTTPException(status_code=400, detail="channel_id cannot be 'all'.")

    def _archive_and_import():
        for fname, content in file_tuples:
            unique = uuid.uuid4().hex[:8]
            saved_file = config.imports_dir / f"{ts_prefix}_{unique}_{fname}"
            saved_file.write_bytes(content)
        return import_studio_files(
            db,
            file_tuples,
            channel_id=channel_id,
            channel_name=channel_name,
        )

    try:
        summary = await asyncio.to_thread(_archive_and_import)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return {
        "channel_id": summary.channel_id,
        "channel_name": summary.channel_name,
        "files_processed": summary.files_processed,
        "videos_upserted": summary.videos_upserted,
        "daily_rows_upserted": summary.daily_rows_upserted,
        "snapshots_recorded": summary.snapshots_recorded,
        "warnings": summary.warnings,
    }


@router.post("/api/metadata")
def ingest_bulk_metadata(
    payload: MetadataBulkRequest,
    db: Database = Depends(get_db),
) -> dict:
    """Generic bulk key-value tag and note ingestion endpoint for A/B experiments & external adapters."""
    updated = 0
    skipped: list[str] = []
    queued_pending: list[str] = []

    with db.connection() as conn:
        existing_ids = {
            row["video_id"]
            for row in conn.execute("SELECT video_id FROM videos").fetchall()
        }

    for item in payload.items:
        replace = bool(payload.replace_tags or getattr(item, "replace_tags", False))
        if item.video_id not in existing_ids:
            skipped.append(item.video_id)
            if item.tags or replace or item.notes is not None:
                db.upsert_pending_video_metadata(
                    item.video_id,
                    tags=item.tags,
                    notes=item.notes,
                    replace_tags=replace,
                )
                queued_pending.append(item.video_id)
            continue
        did_update = False
        if item.tags or replace:
            db.set_video_tags(
                item.video_id, item.tags, replace=replace
            )
            did_update = True
        if item.notes is not None:
            db.set_video_notes(item.video_id, item.notes)
            did_update = True
        if did_update:
            updated += 1

    return {
        "updated": updated,
        "skipped": skipped,
        "queued_pending": queued_pending,
        "total_received": len(payload.items),
    }
