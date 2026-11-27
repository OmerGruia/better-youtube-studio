"""CSV/ZIP Studio upload and bulk metadata/tags ingestion endpoints."""

from __future__ import annotations

from datetime import datetime, timezone
from pathlib import Path

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile

from backend.config import AppConfig
from backend.database import Database
from backend.models import MetadataBulkRequest
from backend.providers.csv_importer import import_studio_files
from backend.routers.deps import get_config, get_db

router = APIRouter(tags=["imports"])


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

    file_tuples: list[tuple[str, bytes]] = []
    ts_prefix = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")

    for uf in files:
        fname = Path(uf.filename or "upload.csv").name
        content = await uf.read()
        if not content:
            continue
        # Archive uploaded file into ./data/imports/ for auditability
        saved_file = config.imports_dir / f"{ts_prefix}_{fname}"
        saved_file.write_bytes(content)
        file_tuples.append((fname, content))

    if not file_tuples:
        raise HTTPException(status_code=400, detail="Uploaded files were empty.")

    summary = import_studio_files(
        db,
        file_tuples,
        channel_id=channel_id,
        channel_name=channel_name,
    )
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

    with db.connection() as conn:
        existing_ids = {
            row["video_id"]
            for row in conn.execute("SELECT video_id FROM videos").fetchall()
        }

    for item in payload.items:
        if item.video_id not in existing_ids:
            skipped.append(item.video_id)
            continue
        if item.tags:
            db.set_video_tags(
                item.video_id, item.tags, replace=payload.replace_tags
            )
        if item.notes is not None:
            db.set_video_notes(item.video_id, item.notes)
        updated += 1

    return {
        "updated": updated,
        "skipped": skipped,
        "total_received": len(payload.items),
    }
