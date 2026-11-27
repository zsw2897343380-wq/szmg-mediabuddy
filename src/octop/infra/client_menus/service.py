"""Atomic draft/publication using the existing SQLite/PostgreSQL settings repository."""

from __future__ import annotations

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
        root_order=["chat", "c_capabilities", "tasks", "knowledge-bases", "settings", "control"],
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


def read_state(repo: SettingsRepo) -> MenuState:
    raw = repo.get(KEY)
    return (
        MenuState.model_validate_json(raw)
        if raw
        else MenuState(draft=defaults(), published=defaults())
    )


def save(repo: SettingsRepo, config: MenuConfig, revision: int, *, publish: bool) -> MenuState:
    config = MenuConfig.model_validate(config.model_dump())
    raw = repo.get(KEY)
    state = (
        MenuState.model_validate_json(raw)
        if raw
        else MenuState(draft=defaults(), published=defaults())
    )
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
