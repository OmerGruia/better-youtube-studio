"""Local CLI helper for Better YouTube Studio.

Examples:
    python -m backend.cli login --account main-channel
    python -m backend.cli import-csv --channel "Main Channel" ./export.zip
    python -m backend.cli sync --tier manual
"""

from __future__ import annotations

import argparse
import asyncio
import json
import re
import sys
from pathlib import Path

from backend.config import load_config
from backend.database import Database
from backend.providers.csv_importer import import_studio_files
from backend.providers.instagram_session import (
    InstagramSessionProvider,
    interactive_instagram_login,
)
from backend.providers.studio_session import (
    StudioSessionProvider,
    interactive_studio_login,
)
from backend.providers.tiktok_session import (
    TikTokStudioProvider,
    interactive_tiktok_login,
)
from backend.services.sync_service import SyncService


def _slugify(value: str) -> str:
    slug = re.sub(r"[^a-zA-Z0-9_-]+", "-", value.strip().lower()).strip("-")
    return slug[:48] or "channel"


def cmd_login(args: argparse.Namespace) -> int:
    cfg = load_config()
    db = Database(cfg.db_path)

    print(f"Launching interactive YouTube Studio login for account '{args.account}'...")
    saved_path, detected_uc_id = interactive_studio_login(args.account, cfg.sessions_dir)
    yt_channel_id = args.youtube_channel_id or detected_uc_id
    channel_id = args.channel_id or yt_channel_id or f"studio-{_slugify(args.account)}"
    portable_session_path = f"sessions/{saved_path.name}"

    db.upsert_channel(
        channel_id,
        args.name or args.account,
        add_source_type="studio_session",
        studio_session_path=portable_session_path,
        session_status="active",
        session_message="Authenticated via local login CLI.",
        youtube_channel_id=yt_channel_id,
    )
    print(f"\nSaved Playwright storage_state to: {saved_path}")
    if yt_channel_id:
        print(f"Detected YouTube Channel ID: {yt_channel_id}")
    print(f"Registered channel '{args.name or args.account}' (id={channel_id}) in {cfg.db_path}")
    return 0


def cmd_import_csv(args: argparse.Namespace) -> int:
    cfg = load_config()
    db = Database(cfg.db_path)
    file_tuples: list[tuple[str, bytes]] = []
    for raw_path in args.files:
        p = Path(raw_path).expanduser().resolve()
        if not p.exists():
            print(f"Error: File not found: {p}", file=sys.stderr)
            return 1
        file_tuples.append((p.name, p.read_bytes()))

    summary = import_studio_files(
        db,
        file_tuples,
        channel_id=args.channel_id,
        channel_name=args.channel,
    )
    print(json.dumps(summary.__dict__, indent=2))
    return 0


def cmd_tiktok_login(args: argparse.Namespace) -> int:
    cfg = load_config()
    db = Database(cfg.db_path)

    print(f"Launching interactive TikTok Studio login for account '{args.account}'...")
    saved_path, detected_handle = interactive_tiktok_login(args.account, cfg.sessions_dir)
    channel_id = args.channel_id or f"tiktok-{_slugify(args.account)}"
    portable_session_path = f"sessions/{saved_path.name}"

    db.upsert_channel(
        channel_id,
        args.name or detected_handle or args.account,
        platform="tiktok",
        handle=detected_handle,
        add_source_type="tiktok_session",
        studio_session_path=portable_session_path,
        session_status="active",
        session_message="Authenticated via local tiktok-login CLI.",
    )
    print(f"\nSaved TikTok Playwright storage_state to: {saved_path}")
    if detected_handle:
        print(f"Detected TikTok Handle: {detected_handle}")
    print(f"Registered TikTok account '{args.name or args.account}' (id={channel_id}) in {cfg.db_path}")
    return 0


def cmd_instagram_login(args: argparse.Namespace) -> int:
    cfg = load_config()
    db = Database(cfg.db_path)

    print(f"Launching interactive Instagram login for account '{args.account}'...")
    saved_path, detected_handle = interactive_instagram_login(args.account, cfg.sessions_dir)
    channel_id = args.channel_id or f"instagram-{_slugify(args.account)}"
    portable_session_path = f"sessions/{saved_path.name}"
    final_handle = (
        f"@{args.handle.strip().lstrip('@')}"
        if args.handle and args.handle.strip()
        else detected_handle
    )

    db.upsert_channel(
        channel_id,
        args.name or final_handle or args.account,
        platform="instagram",
        handle=final_handle,
        add_source_type="instagram_session",
        studio_session_path=portable_session_path,
        session_status="active",
        session_message="Authenticated via local instagram-login CLI.",
    )
    print(f"\nSaved Instagram Playwright storage_state to: {saved_path}")
    if final_handle:
        print(f"Instagram Handle: {final_handle}")
    print(f"Registered Instagram account '{args.name or args.account}' (id={channel_id}) in {cfg.db_path}")
    return 0


def cmd_sync(args: argparse.Namespace) -> int:
    cfg = load_config()
    db = Database(cfg.db_path)
    service = SyncService(
        db,
        studio_provider=StudioSessionProvider(data_dir=cfg.data_dir),
        tiktok_provider=TikTokStudioProvider(data_dir=cfg.data_dir),
        instagram_provider=InstagramSessionProvider(data_dir=cfg.data_dir),
    )
    results = asyncio.run(service.sync_all(channel_id=args.channel_id, tier=args.tier))
    print(json.dumps(results, indent=2))
    return 0


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="python -m backend.cli",
        description="Better YouTube Studio local CLI helper",
    )
    sub = parser.add_subparsers(dest="command", required=True)

    p_login = sub.add_parser(
        "login",
        help="Open Chromium to sign into YouTube Studio and save Playwright storage_state.json",
    )
    p_login.add_argument("--account", required=True, help="Account slug/label (e.g. main-channel)")
    p_login.add_argument("--name", default=None, help="Display channel name")
    p_login.add_argument("--channel-id", default=None, help="Existing local channel ID to attach session to")
    p_login.add_argument("--youtube-channel-id", default=None, help="Optional UC... YouTube channel ID")
    p_login.set_defaults(func=cmd_login)

    p_tt = sub.add_parser(
        "tiktok-login",
        help="Open Chrome to sign into TikTok Studio and save Playwright storage_state.json",
    )
    p_tt.add_argument("--account", required=True, help="Account slug/label (e.g. my-tiktok)")
    p_tt.add_argument("--name", default=None, help="Display account name")
    p_tt.add_argument("--channel-id", default=None, help="Existing local channel ID to attach session to")
    p_tt.set_defaults(func=cmd_tiktok_login)

    p_ig = sub.add_parser(
        "instagram-login",
        help="Open Chrome to sign into Instagram and save Playwright storage_state.json",
    )
    p_ig.add_argument("--account", required=True, help="Account slug/label (e.g. my-instagram)")
    p_ig.add_argument("--name", default=None, help="Display account name")
    p_ig.add_argument("--handle", default=None, help="Optional Instagram @handle")
    p_ig.add_argument("--channel-id", default=None, help="Existing local channel ID to attach session to")
    p_ig.set_defaults(func=cmd_instagram_login)

    p_csv = sub.add_parser(
        "import-csv",
        help="Import YouTube Studio CSV or ZIP exports into SQLite",
    )
    p_csv.add_argument("--channel", default="Studio Import", help="Channel display name")
    p_csv.add_argument("--channel-id", default=None, help="Existing channel ID")
    p_csv.add_argument("files", nargs="+", help="Path(s) to CSV or ZIP export files")
    p_csv.set_defaults(func=cmd_import_csv)

    p_sync = sub.add_parser("sync", help="Trigger an immediate sync")
    p_sync.add_argument("--channel-id", default=None, help="Specific channel ID (omit for all)")
    p_sync.add_argument(
        "--tier",
        default="manual",
        choices=["manual", "live_pulse", "deep_studio", "historical"],
    )
    p_sync.set_defaults(func=cmd_sync)

    return parser


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    return int(args.func(args))


if __name__ == "__main__":
    raise SystemExit(main())
