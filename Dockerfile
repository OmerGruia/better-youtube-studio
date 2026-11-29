# Stage 1: Build React + TypeScript + Vite frontend
FROM node:22.14-alpine AS frontend-builder

WORKDIR /frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/ ./
RUN npm run build

# Stage 2: Single-container Python 3.12 (Debian Bookworm) + FastAPI + Playwright Chromium runtime
FROM python:3.12.9-slim-bookworm AS runtime

ARG USER_UID=1000
ARG USER_GID=1000

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    DATA_DIR=/app/data \
    STATIC_DIR=/app/static \
    PLAYWRIGHT_BROWSERS_PATH=/ms-playwright

WORKDIR /app

COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt \
    && playwright install --with-deps chromium \
    && chmod -R a+rX /ms-playwright \
    && rm -rf /var/lib/apt/lists/*

RUN groupadd --gid "${USER_GID}" appuser \
    && useradd --uid "${USER_UID}" --gid "${USER_GID}" --create-home --shell /usr/sbin/nologin appuser

COPY backend ./backend
COPY adapters ./adapters
COPY --from=frontend-builder /frontend/dist ./static

RUN mkdir -p /app/data/sessions /app/data/imports /app/data/queue \
    && chmod 700 /app/data/sessions \
    && chown -R appuser:appuser /app

USER appuser

EXPOSE 8420

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
    CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8420/api/health', timeout=4)" || exit 1

CMD ["uvicorn", "backend.main:app", "--host", "0.0.0.0", "--port", "8420"]
