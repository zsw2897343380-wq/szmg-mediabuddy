"""Publication isolation, public projection and conversation-scoped instructions."""

from pathlib import Path
from types import SimpleNamespace
from typing import Any

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from langchain.agents.middleware import ModelRequest
from langchain_core.language_models.fake_chat_models import FakeListChatModel
from langchain_core.messages import HumanMessage, SystemMessage
from pydantic import ValidationError
from starlette.requests import Request

from octop.api.deps import current_user, get_server, is_jwt_exempt_request
from octop.api.routers.chat.models import UserTurnWsFrame
from octop.api.routers.chat_starters import router
from octop.infra.agents.middleware.chat_capsule import ChatCapsuleMiddleware
from octop.infra.chat_starters.models import StarterConfig
from octop.infra.chat_starters.service import KEY, defaults, read_state, resolve_capsule, save
from octop.infra.db.migrate import run_migrations
from octop.infra.db.pool import SqlitePool
from octop.infra.db.repos.settings import SettingsRepo
from octop.infra.errors import ErrorCode, OctopError
from octop.infra.users.identity import Role, User


@pytest.fixture
def repo(tmp_path: Path) -> SettingsRepo:
    db = SqlitePool(tmp_path / "octop.db")
    run_migrations(db)
    return SettingsRepo(db)


def test_defaults_match_reference_and_public_projection(repo: SettingsRepo) -> None:
    state = read_state(repo)
    assert [m.name for m in state.published.modes] == [
        "媒体助理",
        "新闻采编",
        "视听制作",
        "传播运营",
    ]
    assert sum(len(m.capsules) for m in state.published.modes) == 25
    assert sum(len(c.templates) for m in state.published.modes for c in m.capsules) == 91
    assert "system_prompt" not in state.published.public().model_dump_json()
    shenzhen = state.published.modes[0].capsules[0]
    assert shenzhen.templates[0].title == "深圳要闻速览"
    assert len(shenzhen.templates[0].prompt) > len(shenzhen.templates[0].title)
    assert repo.get(KEY) is None  # read does not mutate a fresh database


def test_draft_publish_and_stale_editor(repo: SettingsRepo) -> None:
    config = defaults()
    config.title = "Draft title"
    draft = save(repo, config, 0, publish=False)
    assert draft.revision == 1
    assert read_state(repo).published.title == "MediaBuddy"
    with pytest.raises(OctopError) as stale:
        save(repo, defaults(), 0, publish=True)
    assert stale.value.code == ErrorCode.CONFIG_CONFLICT
    published = save(repo, config, 1, publish=True)
    assert published.published_at
    assert read_state(repo).published.title == "Draft title"
    assert repo.compare_and_set(KEY, "stale", "bad") is False


def test_disabled_and_invalid_configuration(repo: SettingsRepo) -> None:
    config = defaults()
    selected = config.modes[0].capsules[0]
    selected.enabled = False
    save(repo, config, 0, publish=True)
    assert selected.id not in {c.id for c in read_state(repo).published.public().modes[0].capsules}
    with pytest.raises(OctopError) as unavailable:
        resolve_capsule(repo, selected.id)
    assert unavailable.value.code == ErrorCode.CAPSULE_UNAVAILABLE
    invalid = defaults().model_dump()
    invalid["modes"][0]["default_capsule_id"] = "not-in-mode"
    with pytest.raises(ValidationError):
        StarterConfig.model_validate(invalid)
    invalid = defaults().model_dump()
    invalid["modes"][1]["capsules"][0]["id"] = invalid["modes"][0]["capsules"][0]["id"]
    with pytest.raises(ValidationError):
        StarterConfig.model_validate(invalid)


def model_request(messages: list[Any]) -> ModelRequest[Any]:
    return ModelRequest(
        model=FakeListChatModel(responses=["ok"]),
        messages=messages,
        system_message=SystemMessage("base"),
        tools=[],
        state={"messages": []},
        runtime=None,
    )


async def test_prompt_is_conversation_local_published_and_not_duplicated(
    repo: SettingsRepo,
) -> None:
    config = defaults()
    capsule = config.modes[0].capsules[0]
    capsule.system_prompt = "Published scene instructions"
    save(repo, config, 0, publish=True)
    middleware = ChatCapsuleMiddleware(repo)
    first = HumanMessage("question", additional_kwargs={"octop_capsule_id": capsule.id})
    req = model_request([first, HumanMessage("follow-up")])
    result = middleware.configured(req)
    assert result.system_message and result.system_message.text.count(capsule.system_prompt) == 1
    assert req.system_message and req.system_message.text == "base"
    assert result.messages == req.messages
    assert capsule.system_prompt not in first.content
    other = model_request([HumanMessage("another conversation")])
    assert middleware.configured(other) is other
    cleared = model_request(
        [first, HumanMessage("clear", additional_kwargs={"octop_capsule_id": ""})]
    )
    assert middleware.configured(cleared) is cleared
    capsule.system_prompt = "Draft only"
    save(repo, config, 1, publish=False)

    async def handler(request: ModelRequest[Any]) -> Any:
        return request.system_message.text

    assert "Draft only" not in await middleware.awrap_model_call(req, handler)
    assert "Published scene instructions" in await middleware.awrap_model_call(req, handler)


def test_websocket_preserves_capsule_selection() -> None:
    body = UserTurnWsFrame.model_validate({"text": "hi", "capsule_id": "capsule-1"}).to_turn_body()
    assert body.capsule_id == "capsule-1"
    assert UserTurnWsFrame(text="clear", capsule_id="").to_turn_body().capsule_id == ""
    assert UserTurnWsFrame(text="follow-up").to_turn_body().capsule_id is None


async def test_real_checkpoint_retains_id_without_leaking_to_other_threads(
    repo: SettingsRepo,
) -> None:
    from langchain.agents import create_agent
    from langchain.agents.middleware import AgentMiddleware
    from langgraph.checkpoint.memory import InMemorySaver

    captured: list[str] = []

    class Capture(AgentMiddleware):
        async def awrap_model_call(self, request: Any, handler: Any) -> Any:
            captured.append(request.system_message.text)
            return await handler(request)

    config = defaults()
    capsule = config.modes[0].capsules[0]
    capsule.system_prompt = "only this conversation"
    save(repo, config, 0, publish=True)
    agent = create_agent(
        model=FakeListChatModel(responses=["ok"]),
        system_prompt="base",
        middleware=[ChatCapsuleMiddleware(repo), Capture()],
        checkpointer=InMemorySaver(),
    )
    first = HumanMessage("hello", additional_kwargs={"octop_capsule_id": capsule.id})
    await agent.ainvoke({"messages": [first]}, {"configurable": {"thread_id": "a"}})
    await agent.ainvoke(
        {"messages": [HumanMessage("continue")]}, {"configurable": {"thread_id": "a"}}
    )
    await agent.ainvoke(
        {"messages": [HumanMessage("unrelated")]}, {"configurable": {"thread_id": "b"}}
    )
    assert "only this conversation" in captured[0]
    assert "only this conversation" in captured[1]
    assert "only this conversation" not in captured[2]
    capsule.enabled = False
    save(repo, config, 1, publish=True)
    await agent.ainvoke(
        {"messages": [HumanMessage("continue after unpublish")]},
        {"configurable": {"thread_id": "a"}},
    )
    assert "only this conversation" not in captured[3]


def test_public_get_only_auth_exemption() -> None:
    for method, path, expected in [
        ("GET", "/api/chat-starters", True),
        ("GET", "/api/chat-starters/h5", False),
        ("POST", "/api/chat-starters", False),
        ("GET", "/api/admin/chat-starters", False),
    ]:
        assert (
            is_jwt_exempt_request(
                Request({"type": "http", "method": method, "path": path, "headers": []})
            )
            is expected
        )


def test_management_permission_and_anonymous_projection(repo: SettingsRepo) -> None:
    app = FastAPI()
    app.include_router(router, prefix="/api")
    app.dependency_overrides[get_server] = lambda: SimpleNamespace(
        services=SimpleNamespace(
            settings_repo=repo,
            repos=SimpleNamespace(
                capsule_list_repo=SimpleNamespace(mobile_access=lambda uid: ("", set()))
            ),
        )
    )
    user = User(id=1, username="test", role=Role.USER, display_name=None, permissions=[])
    app.dependency_overrides[current_user] = lambda: user
    with TestClient(app) as client:
        response = client.get("/api/chat-starters")
        assert response.status_code == 200
        assert "system_prompt" not in response.text
        with pytest.raises(OctopError) as denied:
            client.get("/api/admin/chat-starters")
        assert denied.value.code == ErrorCode.FORBIDDEN
        with pytest.raises(OctopError):
            client.post(
                "/api/admin/chat-starters/publish",
                json={"config": defaults().model_dump(), "revision": 0},
            )
        user.permissions = ["chat_starters_manage"]
        assert client.get("/api/admin/chat-starters").status_code == 200
        assert (
            client.put(
                "/api/admin/chat-starters/draft",
                json={"config": defaults().model_dump(), "revision": 0},
            ).status_code
            == 200
        )


@pytest.mark.parametrize("url", ["https://example.com/h5?a=1#form", "http://localhost:8080/page"])
def test_link_capsule_publication_without_templates(repo: SettingsRepo, url: str) -> None:
    config = defaults()
    mode = config.modes[0]
    capsule = mode.capsules[0]
    mode.default_capsule_id = ""
    capsule.h5_url = f"  {url}  "
    capsule.templates = []
    capsule.system_prompt = "Must never reach chat"
    state = save(repo, config, 0, publish=False)
    assert read_state(repo).published.modes[0].capsules[0].h5_url == ""
    state = save(repo, state.draft, 1, publish=True)
    public = state.published.public().modes[0].capsules[0]
    assert public.h5_url == url
    assert public.templates == []
    with pytest.raises(OctopError) as exc:
        resolve_capsule(repo, capsule.id)
    assert exc.value.code == ErrorCode.CAPSULE_UNAVAILABLE
    request = model_request(
        [HumanMessage("hi", additional_kwargs={"octop_capsule_id": capsule.id})]
    )
    assert ChatCapsuleMiddleware(repo).configured(request) is request


@pytest.mark.parametrize(
    "url",
    [
        "javascript:alert(1)",
        "data:text/html,hi",
        "//example.com",
        "/h5",
        "https://",
        "https://user:pass@example.com",
        "https://example.com/a b",
        "https://example.com/\\x",
        "https://example.com/\nx",
    ],
)
def test_link_capsule_rejects_invalid_urls(url: str) -> None:
    config = defaults().model_dump()
    config["modes"][0]["capsules"][0]["h5_url"] = url
    with pytest.raises(ValidationError):
        StarterConfig.model_validate(config)


def test_chat_templates_remain_required_and_links_cannot_be_chat_defaults() -> None:
    config = defaults().model_dump()
    mode = config["modes"][0]
    capsule = mode["capsules"][0]
    capsule["templates"] = []
    with pytest.raises(ValidationError):
        StarterConfig.model_validate(config)
    capsule["h5_url"] = "https://example.com/h5"
    mode["default_capsule_id"] = capsule["id"]
    with pytest.raises(ValidationError):
        StarterConfig.model_validate(config)
    mode["default_capsule_id"] = ""
    StarterConfig.model_validate(config)


def test_link_publication_ignores_dormant_expert_and_skill_bindings() -> None:
    from octop.infra.chat_starters.bindings import validate_publication

    config = defaults()
    config.modes[0].default_capsule_id = ""
    capsule = config.modes[0].capsules[0]
    capsule.h5_url = "https://example.com/h5"
    capsule.expert_id = "retired-expert"
    capsule.skill_slugs = ["retired-skill"]
    validate_publication(SimpleNamespace(), config)


def test_h5_allowlist_projects_only_published_entries_for_session(repo: SettingsRepo) -> None:
    config = defaults()
    assert config.public(h5_username="test").modes
    for mode in config.modes:
        for cap in mode.capsules:
            cap.h5_allowlist = ["nobody"]
    mode = config.modes[0]
    first, second, third = mode.capsules[:3]
    first.h5_allowlist = [" alice ", "alice"]
    second.h5_allowlist = ["bob"]
    second.h5_url = "https://example.org/b"
    third.h5_allowlist = ["bob"]
    third.enabled = False
    mode.default_capsule_id = first.id
    state = save(repo, config, 0, publish=False)
    assert state.draft.modes[0].capsules[0].h5_allowlist == ["alice"]
    assert read_state(repo).published.public(h5_username="alice").modes
    save(repo, config, state.revision, publish=True)
    app = FastAPI()
    app.include_router(router, prefix="/api")
    app.dependency_overrides[get_server] = lambda: SimpleNamespace(
        services=SimpleNamespace(
            settings_repo=repo,
            repos=SimpleNamespace(
                capsule_list_repo=SimpleNamespace(mobile_access=lambda uid: ("", set()))
            ),
        )
    )
    user = User(id=1, username="bob", role=Role.ADMIN, display_name="alice")
    app.dependency_overrides[current_user] = lambda: user
    with TestClient(app) as client:
        pc = client.get("/api/chat-starters")
        assert "h5_allowlist" not in pc.text
        assert len(pc.json()["modes"]) == len(config.modes)
        resp = client.get("/api/chat-starters/h5?username=alice")
        assert resp.headers["cache-control"] == "private, no-store"
        assert "h5_allowlist" not in resp.text and "system_prompt" not in resp.text
        modes = resp.json()["modes"]
        assert len(modes) == 1 and modes[0]["default_capsule_id"] == ""
        assert [c["id"] for c in modes[0]["capsules"]] == [second.id]
        user.username = "alice"
        modes = client.get("/api/chat-starters/h5").json()["modes"]
        assert [c["id"] for c in modes[0]["capsules"]] == [first.id]
        assert modes[0]["default_capsule_id"] == first.id
        user.username = "Alice"
        assert client.get("/api/chat-starters/h5").json()["modes"] == []
