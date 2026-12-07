"""Capsule installation, invocation, isolation and SVG validation regressions."""

from __future__ import annotations

import asyncio
import json
from types import SimpleNamespace as NS
from typing import Any
from unittest.mock import AsyncMock, Mock

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from langchain_core.messages import HumanMessage, message_to_dict
from pydantic import ValidationError

from octop.api.deps import current_user, get_server
from octop.api.routers.chat.models import ChatTurnBody
from octop.api.routers.chat.turn import build_dashboard_inbound, prepare_dashboard_turn
from octop.api.routers.chat_starters import router
from octop.infra.chat_starters import bindings
from octop.infra.chat_starters.icons import validate_svg
from octop.infra.chat_starters.models import StarterConfig
from octop.infra.chat_starters.service import defaults
from octop.infra.errors import ErrorCode, OctopError
from octop.infra.users.identity import Role, User

SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><defs><linearGradient id="g"><stop offset="0" stop-color="red"/></linearGradient></defs><path d="M0 0L24 24" style="stroke:url(#g);stroke-width:2"/></svg>'


def test_static_svg_roundtrip_and_public_projection() -> None:
    cleaned = validate_svg(SVG)
    assert validate_svg(cleaned) == cleaned
    config = defaults()
    capsule = config.modes[0].capsules[0]
    capsule.icon_svg = SVG
    capsule.expert_id = "private-id"
    capsule.skill_slugs = ["writing"]
    validated = StarterConfig.model_validate_json(config.model_dump_json())
    public = validated.public().model_dump_json()
    assert "linearGradient" in public
    assert "expert_id" not in public and "skill_slugs" not in public
    assert "system_prompt" not in public


@pytest.mark.parametrize(
    "svg",
    [
        '<!DOCTYPE svg [<!ENTITY x SYSTEM "file:///secret">]><svg>&x;</svg>',
        "<svg><script>alert(1)</script></svg>",
        '<svg onload="alert(1)"/>',
        "<svg><foreignObject/></svg>",
        '<svg><image href="https://example.test/pixel"/></svg>',
        '<svg><use href="#self"/></svg>',
        '<svg><animate attributeName="fill"/></svg>',
        '<svg><path fill="url(https://example.test/pixel)"/></svg>',
        '<svg><path style="fill:u\\72l(https://example.test)"/></svg>',
        '<svg><path style="fill:url(&#104;ttps://example.test)"/></svg>',
        '<svg xmlns:x="https://example.test"><x:path/></svg>',
        "<svg>" + "<g>" * 34 + "</g>" * 34 + "</svg>",
        "<svg>" + "<path/>" * 2001 + "</svg>",
        "<svg><desc>" + "a" * 65536 + "</desc></svg>",
    ],
    ids=[
        "xxe",
        "script",
        "event",
        "foreign",
        "external",
        "use",
        "animation",
        "url",
        "escape",
        "entity",
        "namespace",
        "depth",
        "nodes",
        "size",
    ],
)
def test_unsafe_svg_rejected_even_when_bypassing_upload(svg: str) -> None:
    data = defaults().model_dump()
    data["modes"][0]["capsules"][0]["icon_svg"] = svg
    with pytest.raises(ValidationError):
        StarterConfig.model_validate(data)


def history_message(value: str | None) -> NS:
    message = HumanMessage(
        "question", additional_kwargs={} if value is None else {"octop_capsule_id": value}
    )
    return NS(role="human", message_json=json.dumps(message_to_dict(message)))


def test_history_uses_latest_selection_and_explicit_clear() -> None:
    repo = Mock()
    repo.page.return_value = (
        [history_message("first"), history_message(""), history_message(None)],
        False,
    )
    assert bindings.inherited_capsule(NS(thread_message_repo=repo), "thread") == ""
    repo.page.side_effect = [([history_message(None)], True), ([history_message("older")], False)]
    assert bindings.inherited_capsule(NS(thread_message_repo=repo), "thread") == "older"


@pytest.fixture
def environment(monkeypatch: pytest.MonkeyPatch) -> Any:
    config = defaults()
    capsule = config.modes[0].capsules[0]
    capsule.expert_id = "published-1"
    capsule.skill_slugs = ["writing"]
    owner = NS(
        agent_id="main",
        user_id=1,
        name="Main",
        default_model=None,
        published_expert_id=None,
        is_shared=False,
        kind="expert",
    )
    expert = NS(
        agent_id="peer",
        user_id=1,
        name="Editor",
        published_expert_id="published-1",
        last_state="running",
    )
    rows = {"main": owner, "peer": expert}
    registry = NS(
        get_row=lambda i: rows.get(i),
        list_agents=lambda uid: [r for r in rows.values() if r.user_id == uid],
        workspace_for_agent=Mock(return_value=object()),
        list_skill_summaries=AsyncMock(
            return_value=[{"slug": "writing", "name": "writing", "enabled": True}]
        ),
        start=AsyncMock(),
    )
    published_repo = Mock()
    published_repo.get.return_value = NS(id="published-1", name="Editor", published=True)
    skills_repo = Mock()
    skills_repo.get.return_value = {"published": True}
    history = Mock()
    history.page.return_value = ([history_message(capsule.id)], False)
    services = NS(
        settings_repo=object(),
        published_expert_repo=published_repo,
        shared_skill_repo=skills_repo,
        shared_skill_category_repo=object(),
        thread_message_repo=history,
    )
    threads = NS(
        get_thread=lambda tid: NS(agent_id="main", user_id=1),
        rebind=AsyncMock(),
        update_composer=Mock(),
    )
    server = NS(
        services=services,
        app_runtime=NS(agent_registry=registry, gateway=NS(thread_registry=threads)),
    )
    store = NS(install=AsyncMock())
    monkeypatch.setattr(bindings, "resolve_capsule", lambda _repo, cid: capsule)
    monkeypatch.setattr(bindings, "catalog", lambda _services: store)
    installer = AsyncMock()
    monkeypatch.setattr(bindings, "install_published_expert", installer)
    return NS(
        server=server,
        registry=registry,
        user=NS(id=1, is_admin=False),
        capsule=capsule,
        rows=rows,
        store=store,
        installer=installer,
    )


async def prepare(env: Any, selected: str | None = None) -> bindings.PreparedBindings:
    return await bindings.prepare_bindings(
        env.server, agent_id="main", user=env.user, thread_id="thread", selected=selected
    )


async def test_reuse_personal_copy_and_real_invocation_tokens(environment: Any) -> None:
    env = environment
    result = await prepare(env)
    assert result.target_ids == ["peer"] and result.skills == ["writing"]
    assert result.prefix("question") == "@Editor /writing question"
    assert result.prefix("@Editor /writing question") == "@Editor /writing question"
    env.installer.assert_not_awaited()
    env.store.install.assert_not_awaited()
    assert (await prepare(env, "")).tokens == []


async def test_explicit_exit_skips_inherited_expert_and_skill_bindings(environment: Any) -> None:
    env = environment
    result = await prepare(env, "")
    assert result.capsule_id == ""
    assert result.target_ids == result.skills == result.tokens == []
    assert result.prefix("unrelated question") == "unrelated question"
    env.server.services.thread_message_repo.page.assert_not_called()
    env.registry.start.assert_not_awaited()
    env.registry.list_skill_summaries.assert_not_awaited()
    env.installer.assert_not_awaited()
    env.store.install.assert_not_awaited()


async def test_missing_resources_install_once_under_concurrent_turns(
    environment: Any, monkeypatch: pytest.MonkeyPatch
) -> None:
    env = environment
    env.rows.pop("peer")
    skills: list[dict[str, Any]] = []
    env.registry.list_skill_summaries.side_effect = lambda _: list(skills)

    async def install_skill(*args: Any, **kwargs: Any) -> None:
        skills.append({"slug": "writing", "name": "writing", "enabled": True})

    env.store.install.side_effect = install_skill
    monkeypatch.setattr(bindings, "user_policy_workspace_root", lambda *_: None)

    async def install_expert(**kwargs: Any) -> dict[str, str]:
        await asyncio.sleep(0)
        opts = kwargs["options"]
        assert kwargs["defer_bootstrap"] is False
        env.rows[opts.agent_id] = NS(
            agent_id=opts.agent_id,
            user_id=1,
            name=opts.name,
            published_expert_id="published-1",
            last_state="running",
        )
        return {"agent_id": opts.agent_id}

    env.installer.side_effect = install_expert
    results = await asyncio.gather(prepare(env), prepare(env))
    assert results[0].target_ids == results[1].target_ids
    env.installer.assert_awaited_once()
    env.store.install.assert_awaited_once()


@pytest.mark.parametrize(
    "failure", ["unpublished", "disabled", "foreign-owner", "duplicate-name", "starting"]
)
async def test_reject_unavailable_or_foreign_resources(environment: Any, failure: str) -> None:
    env = environment
    if failure == "unpublished":
        env.server.services.published_expert_repo.get.return_value.published = False
    elif failure == "disabled":
        env.registry.list_skill_summaries.return_value[0]["enabled"] = False
    elif failure == "foreign-owner":
        env.rows["main"].user_id = 2
    elif failure == "starting":
        env.rows["peer"].last_state = "starting"
    else:
        env.rows["main"].name = "Editor"
    with pytest.raises(OctopError) as caught:
        await prepare(env)
    assert caught.value.code == (
        ErrorCode.FORBIDDEN
        if failure == "foreign-owner"
        else ErrorCode.CAPSULE_RESOURCE_UNAVAILABLE
    )
    env.store.install.assert_not_awaited()
    env.installer.assert_not_awaited()


async def test_actual_turn_merges_skills_and_targets_without_switching_agent(
    environment: Any, monkeypatch: pytest.MonkeyPatch
) -> None:
    env = environment
    monkeypatch.setattr(
        "octop.api.routers.chat.turn.validate_chat_mcp_servers", AsyncMock(return_value=[])
    )
    turn = ChatTurnBody(text="question", thread_id="thread", skills=[], target_agent_ids=["manual"])
    prepared = await prepare_dashboard_turn(env.server, agent_id="main", user=env.user, turn=turn)
    inbound = build_dashboard_inbound(
        agent_id="main", user_id=1, prepared=prepared, turn=turn, ws_connection_id="connection"
    )
    assert inbound.tenant_id == "main"
    assert inbound.content[0].text == "@Editor /writing question"
    assert inbound.metadata["target_agent_ids"] == ["manual", "peer"]
    assert inbound.metadata["skills"] == ["writing"]
    assert inbound.metadata["capsule_id"] == env.capsule.id
    assert turn.text == "question" and turn.target_agent_ids == ["manual"]


def test_upload_permission_and_openapi_schema() -> None:
    app = FastAPI()
    app.include_router(router, prefix="/api")
    user = User(id=1, username="tester", role=Role.USER, display_name=None)
    app.dependency_overrides[current_user] = lambda: user
    app.dependency_overrides[get_server] = lambda: NS(services=NS(settings_repo=None))
    with TestClient(app) as client:
        with pytest.raises(OctopError):
            client.post("/api/admin/chat-starters/icon", json={"svg": SVG})
        user.permissions = ["chat_starters_manage"]
        uploaded = client.post("/api/admin/chat-starters/icon", json={"svg": SVG})
        assert uploaded.status_code == 200 and "linearGradient" in uploaded.json()["svg"]
        assert (
            client.post(
                "/api/admin/chat-starters/icon", json={"svg": "<svg><script/></svg>"}
            ).status_code
            == 422
        )
    operation = app.openapi()["paths"]["/api/admin/chat-starters/icon"]["post"]
    assert operation["summary"] and operation["requestBody"]
