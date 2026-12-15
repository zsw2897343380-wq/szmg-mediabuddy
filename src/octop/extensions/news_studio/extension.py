"""Octop server extension wiring for the news-studio project."""

from __future__ import annotations

from pathlib import Path
from typing import Any

from octop.extensions.news_studio.client import NewsStudioClient
from octop.extensions.news_studio.router import create_api_router, create_static_router

STATIC_DIR = Path(__file__).parent / "static"


class NewsStudioExtension:
    def configure_app(self, app: Any, server: Any) -> None:
        client = NewsStudioClient()
        app.state.news_studio_client = client
        app.include_router(create_api_router(client))
        app.include_router(create_static_router(STATIC_DIR))


extension = NewsStudioExtension()
