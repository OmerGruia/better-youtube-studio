"""Overview KPIs, daily trend series, live watchlist, and A/B tag experiments."""

from __future__ import annotations

from fastapi import APIRouter, Depends, Query

from backend.analytics import (
    get_compilation_candidates,
    get_cross_platform_clips,
    get_experiments,
    get_monetization_progress,
    get_overview,
)
from backend.database import Database
from backend.models import (
    CompilationCandidatesResponse,
    ContentFilter,
    CrossPlatformResponse,
    DateRangeFilter,
    ExperimentsResponse,
    MonetizationResponse,
    OverviewResponse,
    PlatformFilter,
)
from backend.routers.deps import get_db

router = APIRouter(prefix="/api/analytics", tags=["analytics"])


@router.get("/overview", response_model=OverviewResponse)
def read_overview(
    channel_id: str | None = Query(default=None),
    platform: PlatformFilter = Query(default="all"),
    content_type: ContentFilter = Query(default="all"),
    date_range: DateRangeFilter = Query(default="28d"),
    include_videos: bool = Query(default=False),
    db: Database = Depends(get_db),
) -> OverviewResponse:
    return get_overview(
        db,
        channel_id=channel_id,
        platform=platform,
        content_type=content_type,
        date_range=date_range,
        include_videos=include_videos,
    )


@router.get("/experiments", response_model=ExperimentsResponse)
def read_experiments(
    tag_key: str | None = Query(default=None),
    channel_id: str | None = Query(default=None),
    platform: PlatformFilter = Query(default="all"),
    content_type: ContentFilter = Query(default="all"),
    date_range: DateRangeFilter = Query(default="all"),
    db: Database = Depends(get_db),
) -> ExperimentsResponse:
    return get_experiments(
        db,
        tag_key=tag_key,
        channel_id=channel_id,
        platform=platform,
        content_type=content_type,
        date_range=date_range,
    )


@router.get("/cross-platform", response_model=CrossPlatformResponse)
def read_cross_platform(
    date_range: DateRangeFilter = Query(default="28d"),
    db: Database = Depends(get_db),
) -> CrossPlatformResponse:
    return get_cross_platform_clips(db, date_range=date_range)


@router.get("/monetization", response_model=MonetizationResponse)
def read_monetization(
    channel_id: str | None = Query(default=None),
    db: Database = Depends(get_db),
) -> MonetizationResponse:
    return get_monetization_progress(db, channel_id=channel_id)


@router.get("/compilation-candidates", response_model=CompilationCandidatesResponse)
def read_compilation_candidates(
    channel_id: str | None = Query(default=None),
    min_views: int = Query(default=500, ge=0),
    limit: int = Query(default=20, ge=1, le=100),
    exclude_compiled: bool = Query(default=True),
    date_range: DateRangeFilter = Query(default="90d"),
    db: Database = Depends(get_db),
) -> CompilationCandidatesResponse:
    return get_compilation_candidates(
        db,
        channel_id=channel_id,
        min_views=min_views,
        limit=limit,
        exclude_compiled=exclude_compiled,
        date_range=date_range,
    )
