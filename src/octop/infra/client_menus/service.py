"""Atomic draft/publication using the existing SQLite/PostgreSQL settings repository."""

from __future__ import annotations

import json
from datetime import UTC, datetime
from typing import TYPE_CHECKING

from octop.infra.client_menus.models import (
    MENU_KEYS,
    MenuConfig,
    MenuGroup,
    MenuItem,
    MenuState,
    MenuSurface,
)
from octop.infra.errors import ErrorCode, OctopError

if TYPE_CHECKING:
    from octop.infra.db.repos.settings import SettingsRepo

KEY = "client_menus.v1"


def defaults() -> MenuConfig:
    settings = {"personalization", "channels", "token-usage", "bridge"}
    control = {"workbench", "remote-desktop"}
    pc = MenuSurface(
        root_order=[
            "chat",
            "c_capabilities",
            "projects",
            "tasks",
            "knowledge-bases",
            "library",
            "settings",
            "control",
        ],
        groups=[
            MenuGroup(
                id="c_capabilities",
                name="专家·技能·连接器",
                name_en="Experts · Skills · Connectors",
            ),
            MenuGroup(id="settings", name="设置", name_en="Settings"),
            MenuGroup(id="control", name="控制", name_en="Control"),
        ],
        items=[
            MenuItem(
                key=key,
                group=(
                    "c_capabilities"
                    if key in {"experts", "skills", "connectors"}
                    else "settings"
                    if key in settings
                    else "control"
                    if key in control
                    else None
                ),
            )
            for key in MENU_KEYS
        ],
    )
    h5 = pc.model_copy(deep=True)
    h5.menu_visible = False
    return MenuConfig(pc=pc, h5=h5)


def _load_state(raw: str | None) -> MenuState:
    if not raw:
        return MenuState(draft=defaults(), published=defaults())
    data = json.loads(raw)
    # Upgrade stored menus without discarding their names, order or visibility.
    for state_key in ("draft", "published"):
        for surface_key in ("pc", "h5"):
            surface = data[state_key][surface_key]
            for key in ("library", "projects"):
                if not any(item["key"] == key for item in surface["items"]):
                    surface["items"].append(MenuItem(key=key).model_dump())
                    if surface.get("root_order"):
                        surface["root_order"].append(key)
    return MenuState.model_validate(data)


def read_state(repo: SettingsRepo) -> MenuState:
    return _load_state(repo.get(KEY))


def save(repo: SettingsRepo, config: MenuConfig, revision: int, *, publish: bool) -> MenuState:
    config = MenuConfig.model_validate(config.model_dump())
    raw = repo.get(KEY)
    state = _load_state(raw)
    if state.revision != revision:
        raise OctopError.localized(ErrorCode.CONFIG_CONFLICT, status=409)
    state.draft = config
    state.revision += 1
    if publish:
        state.published = config.model_copy(deep=True)
        state.published_at = datetime.now(UTC).isoformat()
    if not repo.compare_and_set(KEY, raw, state.model_dump_json()):
        raise OctopError.localized(ErrorCode.CONFIG_CONFLICT, status=409)
    return state
