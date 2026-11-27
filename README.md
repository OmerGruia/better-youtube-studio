# Better YouTube Studio

An open-source, self-hosted, single-container Docker analytics dashboard for YouTube creators (**Shorts + Long-form**) that is faster, denser, and more actionable than YouTube Studio.

- **Strictly read-only on YouTube (v1):** Never modifies titles, videos, or channel settings.
- **100% local data ownership:** SQLite database, velocity snapshots, Playwright Studio sessions, and CSV imports live in your gitignored `./data/` folder.
- **Zero demo data:** First launch opens directly to a clean Connect Channel screen.

---

## Core Features

- **Unified Multi-Channel Workspace + `⌘K` Command Palette:** Switch seamlessly between `All Channels` or individual channels, filter by `All / Shorts / Long-form`, and toggle `7d / 28d / 90d / All`.
- **Actionable Overview & `<24h` Live Velocity Watchlist:** KPI strip (Views, Watch Hours, Subs Gained, Avg VVSA, Avg % Viewed / CTR, Breakouts), daily trend charts, and a live velocity watchlist tracking newly published uploads by views/hr.
- **Dense Videos & Shorts Data Grid (MUI X):**
  - Inline **24h velocity sparklines**
  - **Outlier Score** (`2.8x` vs. channel 30-day median) with **Breakout** and **Flatlined** badges
  - Context-aware columns (**Shorts:** VVSA, Avg % Viewed, Loop %, Likes/View; **Long-form:** Impressions, CTR, AVD)
  - Slide-over detail drawer with **1h / 6h / 24h / 48h velocity curve**, full metric breakdown, local creator notes, and custom key-value tag editor
- **A/B Experiments & Custom Tags:** Tag videos by any dimension (`framing`, `cold_open`, `music`, `publish_hour`, etc.) in the UI or via `POST /api/metadata` and compare variants side-by-side with charts and tables.
- **Smart Tiered Sync + Manual Refresh:** Automated background sync tiers with jitter + one-click **Sync Now** and clear session-expiry warnings.
- **Optional External Queue Feed (Read-Only):** Point Settings to a local JSON file (under `./data/`) or HTTP endpoint to monitor scheduled uploads and queue runway alongside live performance.

---

## Quick Start (Single-Container Docker)

```bash
git clone https://github.com/your-org/better-youtube-studio.git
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

All user data persists in `./data/`:

```text
./data/
├── studio.db          # SQLite database + time-series metric_snapshots
├── sessions/          # Playwright YouTube Studio storage_state.json files
├── imports/           # Archived uploaded YouTube Studio CSV / ZIP exports
└── queue/             # Optional mounted read-only queue JSON feed
```

---

## Connecting Data Sources (Strictly Read-Only)

Better YouTube Studio supports three pluggable read-only data sources — use any one or combine them:

### 1. YouTube Studio CSV / ZIP Import (Zero Auth)

1. In YouTube Studio, open **Analytics → Advanced Mode → Export current view → Comma-separated values (.csv)**.
2. Drag-and-drop the exported `.zip` (or individual `Table data.csv`, `Totals.csv`, and `Chart data.csv` files) directly into the onboarding screen or **Settings → Add Channel / Import CSV**.
3. Re-imports perform deduplicated upserts and record a fresh metric snapshot.

You can also import via CLI:

```bash
python -m backend.cli import-csv --channel "Main Channel" ~/Downloads/studio-export.zip
```

### 2. YouTube Studio Session Provider (Studio-Only Metrics)

Unlocks Studio-only metrics including **Viewed vs. Swiped Away (VVSA)**, **Impressions**, **CTR**, **AVD**, **Avg % Viewed**, **Loop %**, **Subs gained**, and **Realtime 48h / 60m counts**.

**Option A — Local Login Helper CLI (Recommended):**

```bash
python3.12 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
playwright install chromium

python -m backend.cli login --account main-channel --name "Main Channel"
```

Sign in inside the opened browser window, then press `Enter` in the terminal. This saves `storage_state.json` into `./data/sessions/main-channel.json` (which Docker mounts automatically at `/app/data/sessions/`).

**Option B — Direct Cookie JSON Import in the UI:**

Export your YouTube Studio cookies as JSON (Playwright `storage_state.json` or a cookie-array export containing `SAPISID` / `__Secure-3PAPISID` / `SID`) and paste or upload them in the Onboarding / Settings UI.

> **Session health:** If YouTube redirects a background pull to Google Sign-In, Better YouTube Studio flags the channel as `Session Expired` with a clear warning banner in the top bar and Settings.

### 3. Optional YouTube Data API v3 (1-Minute Live Pulse)

Add a Google Cloud **YouTube Data API v3** key in **Settings** (or `YOUTUBE_API_KEY` in `.env`) to enable zero-risk, ultra-fast live polling:

- Uses batched `videos.list` calls (**50 videos per request = 1 quota unit**).
- Automatically switches the `<24h` **Live Pulse** tier to **every 1 minute**.

---

## Smart Tiered Sync Schedule

| Tier | Video Age Window | Default Interval | Notes |
| --- | --- | --- | --- |
| **Live Pulse (API)** | `≤ 24h` old | `60s` | Batched `videos.list` (1 unit / 50 videos) |
| **Live Pulse (Studio only)** | `≤ 24h` old | `150s` (+jitter) | Configurable down to `60s` in Settings |
| **Deep Studio Metrics** | `≤ 48h` old | `30 min` (+jitter) | VVSA, CTR, Impressions, AVD, Avg % Viewed, Subs |
| **Historical Refresh** | `> 48h` old | `6 hours` (+jitter) | Keeps catalog totals & long-tail metrics current |

Every sync appends point-in-time rows to `metric_snapshots`, powering inline 24h sparklines and 1h / 6h / 24h / 48h velocity curves.

---

## Bulk Custom Tags & A/B Metadata API

Push experiment tags or notes from scripts or automation tools via `POST /api/metadata`:

```bash
curl -X POST http://localhost:8420/api/metadata \
  -H "Content-Type: application/json" \
  -d '{
    "items": [
      {
        "video_id": "abc12345678",
        "tags": {
          "framing": "tight_closeup",
          "cold_open": "visual_hook",
          "music": "dark_synth",
          "publish_hour": "18:00"
        },
        "notes": "Tested 2-second pattern interrupt"
      }
    ]
  }'
```

---

## Optional External Queue Feed (Read-Only)

Configure **External Queue Feed Source** in Settings to either:
- A local JSON path relative to `./data/` (e.g., `queue/feed.json`)
- An HTTP(S) JSON endpoint (e.g., `http://host.docker.internal:9000/queue.json`)

An optional, decoupled adapter example is included at [`adapters/shorts_queue_adapter.py`](adapters/shorts_queue_adapter.py) to convert external `queue.json` / `schedule_state.json` files into Better YouTube Studio's queue feed format and push tags to `/api/metadata`:

```bash
python adapters/shorts_queue_adapter.py \
  --queue-json /path/to/queue.json \
  --schedule-state /path/to/schedule_state.json \
  --output ./data/queue/feed.json \
  --api-url http://localhost:8420
```

---

## Local Development & Verification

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
