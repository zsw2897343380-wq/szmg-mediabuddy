"""Publication isolation, structural validation and authorization boundaries."""

import json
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


@pytest.mark.parametrize("key", ["library", "projects"])
def test_legacy_menus_gain_new_entries_without_resetting_customizations(
    repo: SettingsRepo, key: str
) -> None:
    config = defaults().model_dump()
    for surface in config.values():
        surface["items"] = [item for item in surface["items"] if item["key"] != key]
        surface["root_order"].remove(key)
        surface["items"][0].update(name="我的助手", name_en="My assistants")
    raw = json.dumps({"revision": 7, "draft": config, "published": config})
    repo.set(KEY, raw)
    state = read_state(repo)
    assert state.revision == 7
    assert repo.get(KEY) == raw
    for current in (state.draft, state.published):
        for surface in (current.pc, current.h5):
            assert surface.items[0].name == "我的助手"
            assert surface.items[-1].key == key
            assert surface.items[-1].enabled
            assert surface.root_order[:-1] == config["pc"]["root_order"]
    assert state.published.h5.menu_visible is False
    saved = save(repo, state.draft, 7, publish=True)
    assert saved.revision == 8
    assert len([item for item in read_state(repo).published.pc.items if item.key == key]) == 1


def test_projects_can_be_customized_independently_on_pc_and_h5(repo: SettingsRepo) -> None:
    config = defaults()
    pc = next(item for item in config.pc.items if item.key == "projects")
    h5 = next(item for item in config.h5.items if item.key == "projects")
    pc.name, pc.name_en = "我的项目", "My projects"
    pc.group = "settings"
    config.pc.root_order.remove("projects")
    h5.enabled = False
    save(repo, config, 0, publish=False)
    assert read_state(repo).draft == config
    assert read_state(repo).published == defaults()
    save(repo, config, 1, publish=True)
    assert read_state(repo).published == config


def test_legacy_menus_gain_both_entries_through_api(repo: SettingsRepo) -> None:
    config = defaults().model_dump()
    for surface in config.values():
        surface["items"] = [
            item for item in surface["items"] if item["key"] not in {"library", "projects"}
        ]
        del surface["root_order"]
    raw = json.dumps({"revision": 7, "draft": config, "published": config})
    repo.set(KEY, raw)
    app = FastAPI()
    app.include_router(router, prefix="/api")
    app.dependency_overrides[get_server] = lambda: SimpleNamespace(
        services=SimpleNamespace(settings_repo=repo)
    )
    with TestClient(app) as client:
        response = client.get("/api/client-menus")
    assert response.status_code == 200
    published = MenuConfig.model_validate(response.json())
    for surface in (published.pc, published.h5):
        assert surface.root_order == []
        assert [item.key for item in surface.items][-2:] == ["library", "projects"]
    assert repo.get(KEY) == raw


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


def web_menu(**changes: object) -> dict[str, object]:
    return {
        "key": "web_12345678",
        "type": "web",
        "name": "新闻工具",
        "name_en": "News tools",
        "url": "https://tools.example.com/app?view=mobile#/home",
        "open_mode": "embed",
        **changes,
    }


def test_web_menu_draft_publication_and_independent_surfaces(repo: SettingsRepo) -> None:
    data = defaults().model_dump()
    data["pc"]["items"].append(web_menu(group="settings"))
    data["h5"]["items"].append(web_menu(url="https://mobile.example.com/", open_mode="new_tab"))
    data["h5"]["menu_visible"] = True
    data["h5"]["root_order"].insert(0, "web_12345678")
    config = MenuConfig.model_validate(data)
    save(repo, config, 0, publish=False)
    assert read_state(repo).published == defaults()
    save(repo, config, 1, publish=True)
    published = read_state(repo).published
    assert published.pc.items[-1].group == "settings"
    assert published.h5.items[-1].url == "https://mobile.example.com/"
    assert published.h5.items[-1].open_mode == "new_tab"
    assert published.h5.root_order[0] == "web_12345678"
    config.pc.items.pop()
    save(repo, config, 2, publish=True)
    assert all(item.type == "builtin" for item in read_state(repo).published.pc.items)
    assert read_state(repo).published.h5.items[-1].type == "web"


@pytest.mark.parametrize(
    "url",
    [
        "javascript:alert(1)",
        "data:text/html,test",
        "//example.com/app",
        "/admin/users",
        "https:example.com",
        "ftp://example.com/file",
        "https://user:secret@example.com/",
        "https://",
        "https://example.com/\napp",
        "https://example.com\\@other.test",
    ],
)
def test_reject_invalid_web_menu_urls(url: str) -> None:
    data = defaults().model_dump()
    data["pc"]["items"].append(web_menu(url=url))
    with pytest.raises(ValidationError):
        MenuConfig.model_validate(data)


@pytest.mark.parametrize(
    "changes",
    [
        {"key": "admin-users"},
        {"key": "web_short"},
        {"name": "", "name_en": ""},
        {"type": "builtin"},
        {"open_mode": "popup"},
        {"group": "c_missing1"},
    ],
)
def test_reject_invalid_web_menus(changes: dict[str, object]) -> None:
    data = defaults().model_dump()
    data["pc"]["items"].append(web_menu(**changes))
    with pytest.raises(ValidationError):
        MenuConfig.model_validate(data)


def test_web_menus_cannot_override_builtin_routes_or_duplicate_ids() -> None:
    data = defaults().model_dump()
    data["pc"]["items"][0]["url"] = "https://example.com"
    with pytest.raises(ValidationError):
        MenuConfig.model_validate(data)
    data = defaults().model_dump()
    data["pc"]["items"].extend([web_menu(), web_menu()])
    with pytest.raises(ValidationError):
        MenuConfig.model_validate(data)


def test_web_menu_limit_and_legacy_builtin_fields() -> None:
    data = defaults().model_dump()
    for surface in ("pc", "h5"):
        for item in data[surface]["items"]:
            for field in ("type", "url", "open_mode"):
                del item[field]
    assert MenuConfig.model_validate(data) == defaults()
    data["pc"]["items"].extend(web_menu(key=f"web_{index:08d}") for index in range(24))
    assert len(MenuConfig.model_validate(data).pc.items) == len(defaults().pc.items) + 24
    data["pc"]["items"].append(web_menu(key="web_99999999"))
    with pytest.raises(ValidationError):
        MenuConfig.model_validate(data)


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


def test_plugin_menu_preserves_visibility_and_rejects_custom_destinations(
    repo: SettingsRepo,
) -> None:
    data = defaults().model_dump()
    data["pc"]["groups"].append({"id": "apps", "name": "应用", "name_en": "Apps"})
    app = {
        "key": "app:expert-workbench-app:workbench",
        "type": "plugin",
        "group": "apps",
        "enabled": False,
    }
    data["pc"]["items"].append(app)
    save(repo, MenuConfig.model_validate(data), 0, publish=True)
    published = read_state(repo).published
    assert not published.pc.items[-1].enabled
    assert published.h5 == defaults().h5
    for invalid in ({"key": "chat"}, {"key": "app:bad"}, {"url": "https://example.com"}):
        data["pc"]["items"][-1] = {**app, **invalid}
        with pytest.raises(ValidationError):
            MenuConfig.model_validate(data)
