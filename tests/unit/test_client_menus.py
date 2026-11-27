"""Publication isolation, structural validation and authorization boundaries."""

from pathlib import Path
from types import SimpleNamespace

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from pydantic import ValidationError
from starlette.requests import Request

from octop.api.deps import current_user, get_server, is_jwt_exempt_request
from octop.api.routers.client_menus import router
from octop.infra.client_menus.models import MenuConfig
from octop.infra.client_menus.service import KEY, defaults, read_state, save
from octop.infra.db.migrate import run_migrations
from octop.infra.db.pool import SqlitePool
from octop.infra.db.repos.settings import SettingsRepo
from octop.infra.errors import ErrorCode, OctopError
from octop.infra.users.identity import Role, User


@pytest.fixture
def repo(tmp_path: Path) -> SettingsRepo:
    db = SqlitePool(tmp_path / "menus.db")
    run_migrations(db)
    return SettingsRepo(db)


def test_defaults_preserve_h5_and_draft_does_not_publish(repo: SettingsRepo) -> None:
    assert not read_state(repo).published.h5.menu_visible
    assert repo.get(KEY) is None
    config = defaults()
    config.pc.items.reverse()
    config.pc.items[0].name = "自定义"
    config.pc.items[0].name_en = "Custom"
    config.h5.menu_visible = True
    draft = save(repo, config, 0, publish=False)
    assert draft.revision == 1
    assert read_state(repo).published == defaults()
    with pytest.raises(OctopError) as stale:
        save(repo, defaults(), 0, publish=True)
    assert stale.value.code == ErrorCode.CONFIG_CONFLICT
    published = save(repo, config, 1, publish=True)
    assert published.published_at
    assert read_state(repo).published == config
    config.h5.menu_visible = False
    assert published.published.h5.menu_visible


def test_default_capability_children_share_one_parent() -> None:
    config = defaults()
    for surface in (config.pc, config.h5):
        children = [item for item in surface.items if item.group == "c_capabilities"]
        assert {item.key for item in children} == {"experts", "skills", "connectors"}
        assert all(item.enabled for item in children)


def test_root_order_survives_draft_and_publication(repo: SettingsRepo) -> None:
    config = defaults()
    original_h5 = config.h5.model_copy(deep=True)
    config.pc.root_order = [
        "settings",
        "chat",
        "tasks",
        "c_capabilities",
        "control",
        "knowledge-bases",
    ]
    save(repo, config, 0, publish=False)
    assert read_state(repo).draft.pc.root_order == config.pc.root_order
    assert read_state(repo).published == defaults()
    save(repo, read_state(repo).draft, 1, publish=True)
    assert read_state(repo).published.pc.root_order == config.pc.root_order
    assert read_state(repo).published.h5 == original_h5


@pytest.mark.parametrize("order", [["chat", "chat"], ["missing"], ["experts"]])
def test_invalid_root_order(order: list[str]) -> None:
    data = defaults().model_dump()
    data["pc"]["root_order"] = order
    with pytest.raises(ValidationError):
        MenuConfig.model_validate(data)


def test_legacy_configuration_without_root_order() -> None:
    data = defaults().model_dump()
    for surface in ("pc", "h5"):
        del data[surface]["root_order"]
    config = MenuConfig.model_validate(data)
    assert config.pc.root_order == []


@pytest.mark.parametrize(
    "invalid", ["missing", "duplicate", "unknown", "group", "chat", "nested", "icon", "name", "pc"]
)
def test_reject_invalid_menu_structure(invalid: str) -> None:
    data = defaults().model_dump()
    pc = data["pc"]
    if invalid == "missing":
        pc["items"].pop()
    elif invalid == "duplicate":
        pc["items"][1]["key"] = "chat"
    elif invalid == "unknown":
        pc["items"][1]["key"] = "admin-users"
    elif invalid == "group":
        pc["items"][1]["group"] = "c_unknown1"
    elif invalid == "chat":
        pc["items"][0]["enabled"] = False
    elif invalid == "nested":
        pc["groups"][0]["parent"] = "control"
    elif invalid == "icon":
        pc["items"][0]["icon"] = "<svg onload=alert(1)>"
    elif invalid == "name":
        pc["items"][1]["name"] = "Only one language"
    else:
        pc["menu_visible"] = False
    with pytest.raises(ValidationError):
        MenuConfig.model_validate(data)


def test_compare_and_set_conflict(repo: SettingsRepo, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(repo, "compare_and_set", lambda *_: False)
    with pytest.raises(OctopError) as conflict:
        save(repo, defaults(), 0, publish=True)
    assert conflict.value.code == ErrorCode.CONFIG_CONFLICT
    assert repo.get(KEY) is None


def test_api_permission_and_public_exemption(repo: SettingsRepo) -> None:
    app = FastAPI()
    app.include_router(router, prefix="/api")
    app.dependency_overrides[get_server] = lambda: SimpleNamespace(
        services=SimpleNamespace(settings_repo=repo)
    )
    user = User(id=1, username="editor", role=Role.USER, display_name=None, permissions=[])
    app.dependency_overrides[current_user] = lambda: user
    with TestClient(app) as client:
        assert client.get("/api/client-menus").json() == defaults().model_dump()
        for path, method in [
            ("/api/admin/client-menus", "GET"),
            ("/api/admin/client-menus/draft", "PUT"),
            ("/api/admin/client-menus/publish", "POST"),
        ]:
            with pytest.raises(OctopError) as denied:
                client.request(
                    method, path, json={"config": defaults().model_dump(), "revision": 0}
                )
            assert denied.value.code == ErrorCode.FORBIDDEN
        user.permissions = ["client_menus_manage"]
        assert client.get("/api/admin/client-menus").status_code == 200
        assert (
            client.post(
                "/api/admin/client-menus/publish",
                json={"config": defaults().model_dump(), "revision": 0},
            ).status_code
            == 200
        )
        assert client.get("/api/admin/client-menus/defaults").json() == defaults().model_dump()
    for method, path, expected in [
        ("GET", "/api/client-menus", True),
        ("POST", "/api/client-menus", False),
        ("GET", "/api/admin/client-menus", False),
    ]:
        assert (
            is_jwt_exempt_request(
                Request({"type": "http", "method": method, "path": path, "headers": []})
            )
            is expected
        )
