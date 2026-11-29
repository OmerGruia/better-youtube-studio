# Better YouTube Studio

[![License: MIT](https://img.shields.io/badge/License-MIT-5E6AD2.svg)](LICENSE)
[![Docker](https://img.shields.io/badge/Docker-Single%20Container-2496ED?logo=docker&logoColor=white)](Dockerfile)
[![FastAPI](https://img.shields.io/badge/Backend-FastAPI%20%2B%20SQLite-009688?logo=fastapi&logoColor=white)](backend/main.py)
[![React 19](https://img.shields.io/badge/Frontend-React%2019%20%2B%20Astryx-18181B?logo=react&logoColor=61DAFB)](frontend/package.json)

An open-source, self-hosted, single-container analytics dashboard for YouTube creators (**Shorts + Long-form**) with a calm, minimalist interface built on [Meta Astryx](https://github.com/meta/astryx).

<p align="center">
  <img src="docs/screenshots/overview.png" alt="Better YouTube Studio Overview Dashboard (mock data)" width="100%" />
  <br />
  <sub><em>Minimalist Overview dashboard with KPI strip, chronological Upload Pulse, Subscriber &amp; YPP trackers, and Light / Dark / System theme support (shown with mock data).</em></sub>
</p>

- **100% local data ownership:** SQLite database, time-series velocity snapshots, Playwright sessions, and CSV imports live in your gitignored `./data/` directory. No cloud backend, no telemetry.
- **Safe by design:** Never edits video titles, descriptions, thumbnails, visibility, or channel settings. All analytics syncs are read-only (the only optional interactive action is toggling Creator Hearts on comments).
- **Zero bundled demo data:** First launch opens cleanly to a Connect Channel onboarding screen.

---

## Feature Highlights

### Minimalist Overview & Monetization Tracking
- **Curated Overview with section toggles:** Clean visual hierarchy across KPIs, Upload Pulse, Subscribers, YPP & Monetization, Daily Trends, Live Watchlist, Top Outliers, Queued Videos, and Recent Comments — toggle any section on/off (persisted in SQLite).
- **YPP & Monetization Tracker:** Live progress toward **1,000 subscribers**, **4,000 long-form watch hours (365d)**, and **10M Shorts views (90d)** with pace-based ETAs and estimated post-YPP AdSense run-rate.
- **Upload Pulse & `<24h` Live Velocity Watchlist:** Spot breakout uploads (`Green`) and flatlined uploads or throttle cliffs (`Red`) chronologically at a glance, and monitor newly published videos by views/hr.
- **Multi-channel workspace, Light/Dark/System theme & `⌘K` Command Palette:** Switch seamlessly between channels or `All Channels`, set a **Default Channel on Load** in Settings, filter by `All / Shorts / Long-form`, and toggle `7d / 28d / 90d / All`.

### Videos & Shorts Table + Deep-Dive Velocity Curves
<p align="center">
  <img src="docs/screenshots/videos-grid.png" alt="Videos and Shorts Table with 24h velocity sparklines and outlier scores (mock data)" width="100%" />
</p>

- **Inline 24h velocity sparklines** built automatically from background point-in-time metric snapshots.
- **Outlier Score (`3.4x` Breakout / Flatlined)** benchmarked against your channel's rolling 30-day median (thresholds configurable in Settings).
- **Context-aware metrics:** **Shorts** highlight VVSA (Viewed vs. Swiped Away), Retention, Loop %, and Likes/View; **Long-form** highlights Impressions, CTR, and AVD.

<p align="center">
  <img src="docs/screenshots/video-drawer.png" alt="Video Deep-Dive Drawer with 1h/6h/24h/48h velocity curve (mock data)" width="100%" />
  <br />
  <sub><em>Slide-over Video Deep-Dive drawer with 1h / 6h / 24h / 48h velocity milestones, full metric breakdown, local creator notes, comments, and custom tag editor.</em></sub>
</p>

### A/B Experiments & Custom Tags
<p align="center">
  <img src="docs/screenshots/experiments.png" alt="A/B Experiments and Custom Tags variant comparison (mock data)" width="100%" />
</p>

- Tag videos across any creative or scheduling dimension (`hook_style`, `format`, `pacing`, `framing`, `publish_hour`, etc.) directly in the drawer, via bulk JSON import, or programmatically via `POST /api/metadata`.
- Compare variants side-by-side on **Avg/Median Views**, **VVSA**, **Retention**, **CTR**, **Outlier Score**, and **Likes/View**.

### Comments, Queue Feed & Optional Cross-Platform View
- **Comments Hub:** Browse and filter recent comments across videos and channels, with optional one-click Creator Hearting.
- **Queue Feed:** Track upcoming scheduled YouTube Studio uploads or connect an external read-only JSON queue feed to monitor upload runway.
- **Optional Cross-Platform View:** Connect a TikTok Studio session to compare cross-posted clips alongside your YouTube performance.

---

## Quick Start (Single-Container Docker)

```bash
git clone https://github.com/OmerGruia/better-youtube-studio.git
cd better-youtube-studio

# Optional: copy env template to customize port or API key
cp .env.example .env

# Build and start in the background
docker compose up -d --build
```

Open **[http://localhost:8420](http://localhost:8420)**.

Stop cleanly at any time:

```bash
docker compose down
```

All user data persists locally in `./data/`:

```text
./data/
├── studio.db          # SQLite database + time-series metric_snapshots
├── sessions/          # Playwright Studio storage_state.json files
├── imports/           # Archived uploaded YouTube Studio CSV / ZIP exports
└── queue/             # Optional mounted read-only queue JSON feed
```

---

## Connecting Data Sources

Better YouTube Studio supports pluggable data sources — use any one or combine them:

### 1. YouTube Studio CSV / ZIP Import (Zero Auth)

1. In YouTube Studio, open **Analytics → Advanced Mode → Export current view → Comma-separated values (.csv)**.
2. Drag-and-drop the exported `.zip` (or individual `Table data.csv`, `Totals.csv`, and `Chart data.csv` files) into the onboarding screen or **Settings → Add Channel / CSV**.
3. Re-imports perform deduplicated upserts and append a fresh metric snapshot.

Or import from the CLI:

```bash
python -m backend.cli import-csv --channel "Main Channel" ~/Downloads/studio-export.zip
```

### 2. YouTube Studio Session Provider (Studio-Only Metrics)

Unlocks metrics unavailable in the public API: **Viewed vs. Swiped Away (VVSA)**, **Impressions**, **CTR**, **AVD**, **Retention**, **Loop %**, **Subs gained**, **Scheduled uploads**, and **Realtime 48h / 60m counts**.

**Option A — Local Login Helper CLI (Recommended):**

```bash
python3.12 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
playwright install chromium

python -m backend.cli login --account main-channel --name "Main Channel"
```

Sign in inside the opened Chromium window, then press `Enter` in the terminal. This saves `storage_state.json` to `./data/sessions/main-channel.json` (mounted automatically into Docker at `/app/data/sessions/`).

**Option B — Direct Cookie JSON Import in the UI:**

Export your YouTube Studio cookies as JSON (Playwright `storage_state.json` or a cookie-array export containing `SAPISID` / `__Secure-3PAPISID` / `SID`) and paste or upload them in **Onboarding** or **Settings**.

> **Session health & refresh:** Settings displays each connected Studio session's cookie expiration countdown and includes a one-click **Refresh Session** action to rotate cookies headlessly when possible. If Google requires interactive re-auth, a warning banner appears in the top bar and Settings.

### 3. Optional YouTube Data API v3 (1-Minute Live Pulse)

Add a Google Cloud **YouTube Data API v3** key in **Settings** (or `YOUTUBE_API_KEY` in `.env`) for ultra-fast, low-quota polling:

- Uses batched `videos.list` calls (**50 videos per request = 1 quota unit**).
- Automatically switches the `<24h` **Live Pulse** tier to **every 60 seconds**.

### 4. Optional TikTok Studio Session (Cross-Platform)

To compare cross-posted Shorts/TikToks in the **Cross-Platform** tab:

```bash
python -m backend.cli tiktok-login --account my-tiktok --name "My TikTok"
```

Or import TikTok Studio cookie JSON under **Settings**.

---

## Smart Tiered Sync Schedule

| Tier | Video Age Window | Default Interval | What It Syncs |
| --- | --- | --- | --- |
| **Live Pulse (API)** | `≤ 24h` old | `60s` | Batched `videos.list` views, likes, comments (1 unit / 50 videos) |
| **Live Pulse (Studio)** | `≤ 24h` old | `150s` (+jitter) | Fast Studio snapshot polling (configurable down to `60s`) |
| **Deep Studio Metrics** | `≤ 48h` old | `30 min` (+jitter) | VVSA, CTR, Impressions, AVD, Retention, Loop %, Subs gained |
| **Historical Refresh** | `> 48h` old | `6 hours` (+jitter) | Catalog totals & long-tail performance |

Every sync appends point-in-time rows to `metric_snapshots`, powering inline 24h sparklines and 1h / 6h / 24h / 48h velocity curves. You can also trigger an immediate sync anytime via **Sync** or `python -m backend.cli sync`.

---

## Bulk Custom Tags & A/B Metadata API

Push experiment tags or creator notes from scripts or content pipelines via `POST /api/metadata`:

```bash
curl -X POST http://localhost:8420/api/metadata \
  -H "Content-Type: application/json" \
  -d '{
    "items": [
      {
        "video_id": "abc12345678",
        "tags": {
          "hook_style": "visual_demo",
          "format": "hardware_build",
          "pacing": "fast_cuts",
          "publish_hour": "18:00"
        },
        "notes": "Opened directly on the finished demo in frame 1"
      }
    ]
  }'
```

---

## Optional External Queue Feed (Read-Only)

Point **External Queue Feed Source** in **Settings** to either:
- A local JSON path relative to `./data/` (e.g., `queue/feed.json`)
- An HTTP(S) JSON endpoint (e.g., `http://host.docker.internal:9000/queue.json`)

An optional adapter script is included at [`adapters/shorts_queue_adapter.py`](adapters/shorts_queue_adapter.py) to convert external `queue.json` / `schedule_state.json` files into Better YouTube Studio's queue format and push tags to `/api/metadata`:

```bash
python adapters/shorts_queue_adapter.py \
  --queue-json /path/to/queue.json \
  --schedule-state /path/to/schedule_state.json \
  --output ./data/queue/feed.json \
  --api-url http://localhost:8420
```

---

## Tech Stack & Local Development

| Layer | Stack |
| --- | --- |
| **Backend** | Python 3.12, FastAPI, SQLite (WAL mode), APScheduler, Playwright |
| **Frontend** | React 19, TypeScript, Vite, [Meta Astryx](https://github.com/meta/astryx) (`@astryxdesign/core` + `theme-neutral`), Recharts, TanStack Query |
| **Deployment** | Single-container multi-stage Docker image serving API + built SPA on `:8420` |

### Backend

```bash
python3.12 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
pytest -v
uvicorn backend.main:app --reload --port 8420
```

### Frontend

```bash
cd frontend
npm install
npm run dev      # Vite dev server on http://localhost:5173 (proxies /api -> :8420)
npm run build    # TypeScript check + production build to frontend/dist
```

---

## License

MIT — see [LICENSE](LICENSE).
