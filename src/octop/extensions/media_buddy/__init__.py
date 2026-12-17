"""Serve the bundled MediaBuddy H5 app independently of the dashboard theme."""

from pathlib import Path

from fastapi import FastAPI
from fastapi.staticfiles import StaticFiles

from octop.extensions.media_buddy.gateway import media_gateway
from octop.extensions.media_buddy.references import mount_references
from octop.extensions.media_buddy.session import (
    local_demo_session,
    login_policy,
    mount_session_grants,
)


def mount_media_buddy(app: FastAPI) -> None:
    static_dir = Path(__file__).with_name("static")
    if (static_dir / "index.html").is_file():
        mount_references(app)
        mount_session_grants(app)
        app.add_api_route(
            "/extensions/media-buddy/login-policy",
            login_policy,
            methods=["GET"],
            include_in_schema=False,
        )
        app.add_api_route(
            "/extensions/media-buddy/session",
            local_demo_session,
            methods=["POST"],
            include_in_schema=False,
        )
        app.add_api_route(
            "/extensions/media-buddy/gateway/{path:path}",
            media_gateway,
            methods=["GET", "POST"],
            include_in_schema=False,
        )
        app.mount("/extensions/media-buddy", StaticFiles(directory=static_dir, html=True))
