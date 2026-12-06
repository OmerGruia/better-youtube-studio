# Better YouTube Studio — Agent Instructions

## UI Design System
- Before UI work, read the canvas in taste/studio-v2: its :root values, header rules and the pieces of the kinds the work needs.

## Deployment & Running Instance
- **Production runs in Docker on `gruia-home-server`**, NOT on this local machine.
  - **URL:** `http://gruia-home-server:8420` (health check: `http://gruia-home-server:8420/api/health`)
  - **Remote app directory:** `/home/omergru/apps/better-youtube-studio`
  - **SSH:** Passwordless (`ssh -o BatchMode=yes gruia-home-server`)
- **Do NOT start local server runs** (`uvicorn`, local `docker compose`, etc.) unless explicitly requested.
- When asked to deploy, rebuild, or restart the running app, update it on `gruia-home-server`:
  1. `/home/omergru/apps/better-youtube-studio` is not a git repo — sync committed changes without overwriting server-local `data/`, `.env`, or `docker-compose.yml` (for example, `git archive HEAD <changed-paths> | ssh -o BatchMode=yes gruia-home-server 'tar -xf - -C /home/omergru/apps/better-youtube-studio'`).
  2. Rebuild and restart the container:
     ```bash
     ssh -o BatchMode=yes gruia-home-server 'cd /home/omergru/apps/better-youtube-studio && docker compose up -d --build'
     ```
  3. Verify `curl -sf --max-time 8 http://gruia-home-server:8420/api/health`.
