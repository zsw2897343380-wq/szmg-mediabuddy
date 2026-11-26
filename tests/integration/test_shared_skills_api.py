"""Independent shared catalog: publication, isolation, categories and full-file installs."""

from __future__ import annotations

import base64
from typing import Any

import pytest

from tests.support.auth import create_agent, create_user


def payload(category: str = "新闻写作") -> dict[str, Any]:
    return {
        "slug": "news",
        "category": category,
        "files": [
            {
                "path": "SKILL.md",
                "content_base64": base64.b64encode(
                    b"---\nname: News\ndescription: Draft news\n---\n# Instructions"
                ).decode(),
            },
            {"path": "scripts/data.bin", "content_base64": "AP8="},
            {"path": "empty/", "content_base64": ""},
        ],
    }


async def test_published_skill_visible_to_all_without_package(env: Any) -> None:
    client, server, admin = env
    reader = await create_user(client, admin, username="catalog-reader", permissions=[])
    response = await client.post("/api/shared-skills", headers=admin, json=payload())
    assert response.status_code == 200, response.text
    rows = (await client.get("/api/shared-skills", headers=reader)).json()
    assert [(r["slug"], r["category"]) for r in rows] == [("news", "新闻写作")]
    detail = await client.get("/api/shared-skills/news", headers=reader)
    assert detail.status_code == 200
    assert detail.json()["body"].strip() == "# Instructions"
    assert server.services.skill_package_repo.list_all() == []
    assert dict(server.services.shared_skill_repo.files("news"))["scripts/data.bin"] == b"\x00\xff"
    assert (await client.get("/api/shared-skills")).status_code == 401


async def test_duplicate_and_foreign_overwrite_preserve_files(env: Any) -> None:
    client, server, admin = env
    other = await create_user(
        client, admin, username="catalog-other", permissions=["skill_packages"]
    )
    assert (
        await client.post("/api/shared-skills", headers=admin, json=payload())
    ).status_code == 200
    duplicate = await client.post("/api/shared-skills", headers=other, json=payload("Other"))
    assert duplicate.status_code == 409
    changed = {**payload("财经"), "overwrite": True}
    assert (await client.post("/api/shared-skills", headers=other, json=changed)).status_code == 403
    assert server.services.shared_skill_repo.get("news")["category"] == "新闻写作"
    assert (await client.post("/api/shared-skills", headers=admin, json=changed)).status_code == 200
    assert server.services.shared_skill_repo.get("news")["category"] == "财经"


@pytest.mark.parametrize("path", ["../escape", "/absolute", "C:/absolute"])
async def test_reject_unsafe_files_without_partial_publication(env: Any, path: str) -> None:
    client, server, auth = env
    body = payload()
    body["files"].append({"path": path, "content_base64": "YQ=="})
    response = await client.post("/api/shared-skills", headers=auth, json=body)
    assert response.status_code == 400, response.text
    assert server.services.shared_skill_repo.list_all() == []


async def test_install_full_tree_and_refuse_foreign_workspace(env_with_provider: Any) -> None:
    client, server, admin = env_with_provider
    alice = await create_user(client, admin, username="catalog-alice")
    bob = await create_user(client, admin, username="catalog-bob")
    agent = await create_agent(client, alice, name="skill-target")
    registry = server.app_runtime.agent_registry
    await registry.persist_skills_disabled(agent, {"news", "News", "keep-disabled"})
    assert (
        await client.post("/api/shared-skills", headers=admin, json=payload())
    ).status_code == 200
    url = f"/api/shared-skills/news/install/{agent}"
    assert (await client.post(url, headers=bob)).status_code == 403
    installed = await client.post(url, headers=alice)
    assert installed.status_code == 200, installed.text
    workspace = server.app_runtime.agent_registry.workspace_for_agent(agent)
    assert await workspace.adownload_bytes("skills/news/scripts/data.bin") == b"\x00\xff"
    assert await workspace.aexists("skills/news/empty")
    assert registry.get_config(agent)["skills_disabled"] == ["keep-disabled"]
    assert (await client.post(url, headers=alice)).status_code == 409


async def test_openapi_has_typed_catalog_routes(env: Any) -> None:
    from octop.api.app import build_app

    _, server, _ = env
    schema = build_app(server).openapi()
    assert (
        schema["paths"]["/api/shared-skills"]["get"]["responses"]["200"]["content"][
            "application/json"
        ]["schema"]["type"]
        == "array"
    )
