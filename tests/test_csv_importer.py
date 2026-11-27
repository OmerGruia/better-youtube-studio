"""Tests for YouTube Studio CSV & ZIP importer (Table data, Totals, Chart data)."""

from __future__ import annotations

import io
import zipfile

from backend.analytics import get_enriched_videos, get_overview
from backend.database import Database
from backend.providers.csv_importer import import_studio_files


TABLE_CSV = """Content,Video title,Video publish time,Duration,Views,Watch time (hours),Subscribers,Impressions,Impressions click-through rate (%),Average view duration,Average percentage viewed (%),Viewed (vs. swiped away) (%),Likes,Comments added
Total,,,,125000,1520.5,410,980000,6.1,0:45,88.2,76.4,5400,210
abc12345678,3-Second Hook Experiment #shorts,"Nov 18, 2026",0:38,85000,710.2,290,,,0:41,107.9,82.4,4100,145
def98765432,Deep Dive Architecture Walkthrough,"Nov 12, 2026",14:22,40000,810.3,120,420000,7.8,6:45,46.9,,1300,65
"""

TOTALS_CSV = """Date,Views,Watch time (hours),Subscribers
2026-11-17,12000,145.5,35
2026-11-18,48000,490.2,160
2026-11-19,65000,884.8,215
"""

CHART_CSV = """Date,Content,Video title,Views
2026-11-18,abc12345678,3-Second Hook Experiment #shorts,35000
2026-11-19,abc12345678,3-Second Hook Experiment #shorts,50000
2026-11-18,def98765432,Deep Dive Architecture Walkthrough,13000
"""


def test_import_zip_bundle_and_deduplicated_upsert(db: Database) -> None:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zf:
        zf.writestr("Table data.csv", TABLE_CSV)
        zf.writestr("Totals.csv", TOTALS_CSV)
        zf.writestr("Chart data.csv", CHART_CSV)
    zip_bytes = buf.getvalue()

    summary1 = import_studio_files(
        db, [("studio_export.zip", zip_bytes)], channel_name="Creator Lab"
    )
    assert summary1.warnings == []
    assert summary1.videos_upserted >= 2
    assert summary1.daily_rows_upserted == 6

    videos = get_enriched_videos(db, date_range="all")
    assert len(videos) == 2
    by_id = {v.video_id: v for v in videos}

    short_vid = by_id["abc12345678"]
    assert short_vid.content_type == "short"
    assert short_vid.views == 85000
    assert short_vid.viewed_pct == 82.4
    assert short_vid.swiped_away_pct == 17.6
    assert short_vid.avg_pct_viewed == 107.9
    assert short_vid.loop_pct == 7.9
    assert short_vid.avd_seconds == 41.0

    long_vid = by_id["def98765432"]
    assert long_vid.content_type == "long_form"
    assert long_vid.impressions == 420000
    assert long_vid.ctr_pct == 7.8
    assert long_vid.avd_seconds == 405.0

    # Re-importing the exact same ZIP should deduplicate cleanly (still 2 videos, 3 totals dates)
    import_studio_files(
        db,
        [("studio_export.zip", zip_bytes)],
        channel_id=summary1.channel_id,
    )
    videos_after = get_enriched_videos(db, date_range="all")
    assert len(videos_after) == 2

    overview = get_overview(db, date_range="all")
    assert len(overview.daily_trends) == 3
    assert overview.daily_trends[-1].views == 65000
