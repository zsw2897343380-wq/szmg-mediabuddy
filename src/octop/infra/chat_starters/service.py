"""Atomic draft/publish state in the control-plane settings table."""

from __future__ import annotations

from datetime import UTC, datetime
from importlib.resources import files
from typing import TYPE_CHECKING

from octop.infra.chat_starters.models import Capsule, StarterConfig, StarterState
from octop.infra.errors import ErrorCode, OctopError

if TYPE_CHECKING:
    from octop.infra.db.repos.settings import SettingsRepo

KEY = "chat_starters.v1"


def defaults() -> StarterConfig:
    return StarterConfig.model_validate_json(
        files("octop.infra.chat_starters").joinpath("defaults.json").read_text(encoding="utf-8")
    )


def read_state(repo: SettingsRepo) -> StarterState:
    raw = repo.get(KEY)
    return (
        StarterState.model_validate_json(raw)
        if raw
        else StarterState(draft=defaults(), published=defaults())
    )


def save(
    repo: SettingsRepo,
    config: StarterConfig,
    revision: int,
    *,
    publish: bool,
    actor: str | None = None,
) -> StarterState:
    config = StarterConfig.model_validate(config.model_dump())
    raw = repo.get(KEY)
    state = (
        StarterState.model_validate_json(raw)
        if raw
        else StarterState(draft=defaults(), published=defaults())
    )
    if state.revision != revision:
        raise OctopError.localized(ErrorCode.CONFIG_CONFLICT, status=409)
    state.draft = config
    state.revision += 1
    if publish:
        state.published = config.model_copy(deep=True)
        state.published_at = datetime.now(UTC).isoformat()
    links = [
        (stage, c.id, wid)
        for stage, cfg in (("draft", state.draft), ("published", state.published))
        for m in cfg.modes
        for c in m.capsules
        for wid in c.h5_list_ids
    ]
    try:
        saved = repo.compare_and_set(
            KEY,
            raw,
            state.model_dump_json(),
            capsule_bindings=links,
            audit=(actor, "capsule_list.publish" if publish else "capsule_list.draft")
            if actor
            else None,
        )
    except LookupError as exc:
        raise OctopError.localized(ErrorCode.CONFIG_CONFLICT) from exc
    if not saved:
        raise OctopError.localized(ErrorCode.CONFIG_CONFLICT, status=409)
    return state


def resolve_capsule(repo: SettingsRepo, capsule_id: str) -> Capsule:
    for mode in read_state(repo).published.modes:
        if mode.enabled:
            for capsule in mode.capsules:
                if capsule.id == capsule_id and capsule.enabled and not capsule.h5_url:
                    return capsule
    raise OctopError.localized(ErrorCode.CAPSULE_UNAVAILABLE, status=409)
