"""Prepare capsule resources using the existing personal installation workflows."""

from __future__ import annotations

import asyncio
import hashlib
import json
import re
import weakref
from dataclasses import dataclass, field
from typing import Any

from octop.infra.agents.experts.default_agent import (
    default_home_local_backend,
    user_policy_workspace_root,
)
from octop.infra.agents.experts.published_creation import (
    PublishedExpertInstallOptions,
    install_published_expert,
)
from octop.infra.chat_starters.models import Capsule, StarterConfig, StrictModel
from octop.infra.chat_starters.service import resolve_capsule
from octop.infra.errors import ErrorCode, OctopError
from octop.infra.file_storage.service import FileStorageService
from octop.infra.skills.shared_catalog import SharedSkillCatalog
from octop.infra.users.identity import InviteCandidate

_locks: weakref.WeakValueDictionary[tuple[int, int], asyncio.Lock] = weakref.WeakValueDictionary()


class ResourceOption(StrictModel):
    id: str
    name: str
    category: str


class BindingOptions(StrictModel):
    users: list[InviteCandidate]
    experts: list[ResourceOption]
    skills: list[ResourceOption]


def catalog(services: Any) -> SharedSkillCatalog:
    return SharedSkillCatalog(
        services.shared_skill_repo,
        services.shared_skill_category_repo,
        services.profile_avatar_repo,
        FileStorageService(services),
    )


def options(services: Any) -> BindingOptions:
    return BindingOptions(
        users=[InviteCandidate(r.username, r.display_name) for r in services.user_repo.list()],
        experts=[
            ResourceOption(id=r.id, name=r.name, category=f"{r.primary_category} / {r.category}")
            for r in services.published_expert_repo.list_all()
            if r.published
        ],
        skills=[
            ResourceOption(
                id=r["slug"],
                name=r["name"],
                category=f"{r['primary_category']} / {r['category']}",
            )
            for r in catalog(services).list_all("zh")
        ],
    )


def unavailable(resource: str) -> OctopError:
    return OctopError.localized(
        ErrorCode.CAPSULE_RESOURCE_UNAVAILABLE, resource=resource, details={"resource": resource}
    )


def validate_resources(services: Any, capsule: Capsule) -> None:
    if capsule.expert_id:
        row = services.published_expert_repo.get(capsule.expert_id)
        if row is None or not row.published:
            raise unavailable(capsule.expert_id)
    for slug in capsule.skill_slugs:
        row = services.shared_skill_repo.get(slug)
        if row is None or not row["published"]:
            raise unavailable(slug)


def validate_publication(services: Any, config: StarterConfig) -> None:
    for mode in config.modes:
        if mode.enabled:
            for capsule in mode.capsules:
                if capsule.enabled and not capsule.h5_url:
                    validate_resources(services, capsule)


def inherited_capsule(services: Any, thread_id: str) -> str | None:
    offset = 0
    while True:
        rows, more = services.thread_message_repo.page(thread_id, limit=100, offset=offset)
        for row in reversed(rows):
            if row.role not in ("human", "user"):
                continue
            data = json.loads(row.message_json).get("data", {})
            value = data.get("additional_kwargs", {}).get("octop_capsule_id")
            if isinstance(value, str):
                return value
        if not more:
            return ""
        offset += len(rows)


@dataclass
class PreparedBindings:
    capsule_id: str | None = None
    skills: list[str] = field(default_factory=list)
    target_ids: list[str] = field(default_factory=list)
    tokens: list[str] = field(default_factory=list)

    def prefix(self, text: str) -> str:
        missing = [
            t for t in self.tokens if not re.search(r"(?<!\S)" + re.escape(t) + r"(?=\s|$)", text)
        ]
        return " ".join([*missing, text]).strip()


async def prepare_bindings(
    server: Any,
    *,
    agent_id: str,
    user: Any,
    thread_id: str,
    selected: str | None,
) -> PreparedBindings:
    services = server.services
    explicit = selected is not None
    if selected is None and getattr(services, "thread_message_repo", None) is not None:
        selected = await asyncio.to_thread(inherited_capsule, services, thread_id)
    result = PreparedBindings(capsule_id=selected)
    if not selected:
        return result
    try:
        capsule = await asyncio.to_thread(resolve_capsule, services.settings_repo, selected)
    except OctopError as exc:
        if not explicit and exc.code == ErrorCode.CAPSULE_UNAVAILABLE:
            return PreparedBindings(capsule_id="")
        raise
    if not capsule.expert_id and not capsule.skill_slugs:
        return result
    registry = server.app_runtime.agent_registry
    row = await asyncio.to_thread(registry.get_row, agent_id)
    if row is None or row.user_id != user.id:
        raise OctopError.localized(ErrorCode.FORBIDDEN)
    # Serialize installations for this user's agents. Stable IDs also prevent
    # duplicate expert copies when different server replicas race.
    key = (id(registry), user.id)
    lock = _locks.setdefault(key, asyncio.Lock())
    async with lock:
        await asyncio.to_thread(validate_resources, services, capsule)
        if capsule.expert_id:
            peers = await asyncio.to_thread(registry.list_agents, user.id)
            expert = next((p for p in peers if p.published_expert_id == capsule.expert_id), None)
            if expert is None:
                published = await asyncio.to_thread(
                    services.published_expert_repo.get, capsule.expert_id
                )
                suffix = hashlib.sha256(capsule.expert_id.encode()).hexdigest()[:12]
                name = re.sub(r"[^\w-]", "-", published.name).strip("-")[:48]
                if not re.fullmatch(r"[^\W\d_][\w-]*", name):
                    name = f"Expert-{name}"
                if any("-".join(p.name.split()) == name for p in peers):
                    name = f"{name}-{suffix}"
                root_dir = await asyncio.to_thread(user_policy_workspace_root, server, user.id)
                created = await install_published_expert(
                    services=services,
                    registry=registry,
                    user=user,
                    expert_id=capsule.expert_id,
                    defer_bootstrap=False,
                    options=PublishedExpertInstallOptions(
                        name=name,
                        agent_id=f"capsule-u{user.id}-{suffix}",
                        default_model=row.default_model,
                        backend=default_home_local_backend(root_dir=root_dir),
                    ),
                )
                expert = await asyncio.to_thread(registry.get_row, created["agent_id"])
            if expert is None:
                raise unavailable(capsule.expert_id)
            if expert.agent_id != agent_id:
                if expert.last_state == "starting":
                    raise unavailable(expert.name)
                if expert.last_state != "running":
                    await registry.start(expert.agent_id)
                    expert = await asyncio.to_thread(registry.get_row, expert.agent_id)
                    if expert is None or expert.last_state != "running":
                        raise unavailable(capsule.expert_id)
                token = "-".join(expert.name.split())
                if not re.fullmatch(r"[^\W\d_][\w-]*", token) or any(
                    p.agent_id != expert.agent_id and "-".join(p.name.split()) == token
                    for p in peers
                ):
                    raise unavailable(expert.name)
                result.target_ids.append(expert.agent_id)
                result.tokens.append(f"@{token}")
        if capsule.skill_slugs:
            workspace = await asyncio.to_thread(registry.workspace_for_agent, agent_id)
            if workspace is None:
                raise unavailable(agent_id)
            installed = await registry.list_skill_summaries(agent_id)
            store = catalog(services)
            for slug in dict.fromkeys(capsule.skill_slugs):
                existing = next(
                    (s for s in installed if s.get("slug", s.get("name")) == slug), None
                )
                if existing is not None and not existing.get("enabled"):
                    raise unavailable(slug)
                if existing is None:
                    await store.install(slug, workspace, registry=registry, agent_id=agent_id)
                result.skills.append(slug)
                result.tokens.append(f"/{slug}")
    return result
