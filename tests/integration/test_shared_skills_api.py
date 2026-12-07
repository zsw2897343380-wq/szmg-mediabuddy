"""Independent shared catalog: publication, isolation, categories and full-file installs."""

from __future__ import annotations

import base64
from typing import Any

import pytest

from octop.api.routers.shared_skills import catalog
from tests.support.auth import create_agent, create_user


@pytest.fixture(autouse=True)
def configured_categories(env: Any) -> None:
    _, server, _ = env
    with server.services.db.transaction() as conn:
        conn.execute(
            "INSERT INTO shared_skill_categories(category_id, category_key, name, sort_order) "
            "VALUES ('媒体工具', '媒体工具', '媒体工具', 10)"
        )
        for root in ("媒体技能", "媒体工具"):
            for child in ("新闻写作", "财经", "系统工具"):
                conn.execute(
                    "INSERT INTO shared_skill_categories(category_id, category_key, parent_id, name, sort_order) "
                    "VALUES (?, ?, ?, ?, 10)",
                    (f"{root}:{child}", child, root, child),
                )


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


async def test_edit_and_replace_unpublished_skill_preserves_identity(env: Any) -> None:
    client, server, admin = env
    reader = await create_user(client, admin, username="edit-reader", permissions=[])
    repo = server.services.shared_skill_repo
    # Seed a legacy tree to retain compatibility with pre-archive publications.
    repo.publish(
        "news",
        "1",
        [(f["path"], base64.b64decode(f["content_base64"])) for f in payload()["files"]],
        published=False,
    )
    original = repo.get("news")
    path = "/api/shared-skills/management/skills/news"
    assert (await client.get(path, headers=reader)).status_code == 403
    assert (await client.get(path, headers=admin)).json()["raw"].endswith("# Instructions")
    body = {
        "primary_category": "媒体技能",
        "category": "新闻写作",
        "published": False,
        "raw": "# Updated",
    }
    assert (await client.put(path, headers=reader, json=body)).status_code == 403
    response = await client.put(path, headers=admin, json=body)
    assert response.status_code == 200, response.text
    assert dict(repo.files("news"))["SKILL.md"] == b"# Updated"
    assert dict(repo.files("news"))["scripts/data.bin"] == b"\x00\xff"
    invalid = {**body, "files": [{"path": "../bad", "content_base64": "YQ=="}]}
    assert (await client.put(path, headers=admin, json=invalid)).status_code == 400
    assert dict(repo.files("news"))["SKILL.md"] == b"# Updated"
    replacement = [
        {"path": "SKILL.md", "content_base64": base64.b64encode(b"# New version").decode()}
    ]
    assert (
        await client.put(path, headers=admin, json={**body, "files": replacement})
    ).status_code == 200
    assert repo.files("news") == []
    assert dict(catalog(server).installation_files("news", published_only=False)) == {
        "SKILL.md": b"# New version"
    }
    updated = repo.get("news")
    assert updated["skill_id"] == original["skill_id"]
    assert updated["created_by"] == original["created_by"]
    assert updated["published"] == 0
    assert updated["manifest"] == "# New version"


async def test_published_skill_visible_to_all_without_package(env: Any) -> None:
    client, server, admin = env
    reader = await create_user(client, admin, username="catalog-reader", permissions=[])
    response = await client.post("/api/shared-skills", headers=admin, json=payload())
    assert response.status_code == 200, response.text
    originals = (await client.get("/api/file-storage/files", headers=admin)).json()
    assert originals["total"] == 1
    assert {item["name"] for item in originals["items"]} == {"news.zip"}
    # Rejected duplicate publication must not retain staged originals.
    rejected = await client.post("/api/shared-skills", headers=admin, json=payload())
    assert rejected.status_code >= 400
    assert (await client.get("/api/file-storage/files", headers=admin)).json()["total"] == 1
    rows = (await client.get("/api/shared-skills", headers=reader)).json()
    assert [(r["slug"], r["category"]) for r in rows] == [("news", "新闻写作")]
    assert rows[0]["primary_category"] == "媒体技能"
    detail = await client.get("/api/shared-skills/news", headers=reader)
    assert detail.status_code == 200
    assert detail.json()["body"].strip() == "# Instructions"
    assert server.services.skill_package_repo.list_all() == []
    assert server.services.shared_skill_repo.files("news") == []
    assert dict(catalog(server).installation_files("news"))["scripts/data.bin"] == b"\x00\xff"
    assert (await client.get("/api/shared-skills")).status_code == 401


async def test_shared_skill_uses_matching_cos_icon_filename(env: Any) -> None:
    client, _, admin = env
    body = payload()
    body["slug"] = "36kr-hot-list"
    body["files"][0]["content_base64"] = base64.b64encode(
        "---\nname: 36kr-hot-list\ndisplay_name: 36氪24小时热榜\n---\n# Instructions".encode()
    ).decode()
    assert (await client.post("/api/shared-skills", headers=admin, json=body)).status_code == 200
    rows = (await client.get("/api/shared-skills", headers=admin)).json()
    assert rows[0]["icon_url"] == (
        "https://gh5tc-1253925857.cos.ap-guangzhou.myqcloud.com/media-buddy/"
        "icons-3d-all/36%E6%B0%AA24%E5%B0%8F%E6%97%B6%E7%83%AD%E6%A6%9C.png"
    )


async def test_duplicate_and_foreign_overwrite_preserve_files(env: Any) -> None:
    client, server, admin = env
    other = await create_user(
        client, admin, username="catalog-other", permissions=["skill_packages"]
    )
    assert (
        await client.post("/api/shared-skills", headers=admin, json=payload())
    ).status_code == 200
    duplicate = await client.post("/api/shared-skills", headers=other, json=payload("Other"))
    assert duplicate.status_code == 403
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


async def test_management_permission_is_independent_and_delegable(env: Any) -> None:
    client, _, admin = env
    reader = await create_user(client, admin, username="ordinary", permissions=["skill_packages"])
    manager = await create_user(
        client, admin, username="curator", permissions=["shared_skills_manage"]
    )
    for headers, expected in [(reader, 403), (manager, 200)]:
        assert (
            await client.get("/api/shared-skills/management/skills", headers=headers)
        ).status_code == expected
        assert (
            await client.get("/api/shared-skills/management/builtins", headers=headers)
        ).status_code == expected
        assert (
            await client.post("/api/shared-skills", headers=headers, json=payload())
        ).status_code == expected
    assert (
        await client.post(
            "/api/shared-skills/import",
            headers=reader,
            json={"bundle_url": "https://github.com/example/skill"},
        )
    ).status_code == 403
    assert (
        await client.put(
            "/api/shared-skills/management/skills/news", headers=reader, json={"published": False}
        )
    ).status_code == 403
    assert (
        await client.post(
            "/api/shared-skills/management/builtins/anything", headers=reader, json={}
        )
    ).status_code == 403


async def test_listing_lifecycle_and_primary_categories(env_with_provider: Any) -> None:
    client, server, admin = env_with_provider
    reader = await create_user(client, admin, username="lifecycle-reader")
    agent = await create_agent(client, reader, name="personal")
    body = {**payload(), "primary_category": "媒体工具", "published": False}
    assert (await client.post("/api/shared-skills", headers=admin, json=body)).status_code == 200
    assert (await client.get("/api/shared-skills", headers=reader)).json() == []
    assert (await client.get("/api/shared-skills/news", headers=admin)).status_code == 404
    install_url = f"/api/shared-skills/news/install/{agent}"
    assert (await client.post(install_url, headers=reader)).status_code == 404
    listing = {"primary_category": "媒体工具", "category": "新闻写作", "published": True}
    update_url = "/api/shared-skills/management/skills/news"
    assert (await client.put(update_url, headers=admin, json=listing)).status_code == 200
    rows = (await client.get("/api/shared-skills", headers=reader)).json()
    assert rows[0]["primary_category"] == "媒体工具"
    assert rows[0]["category"] == "新闻写作"
    assert (await client.post(install_url, headers=reader)).status_code == 200
    listing["published"] = False
    assert (await client.put(update_url, headers=admin, json=listing)).status_code == 200
    assert (await client.get("/api/shared-skills", headers=reader)).json() == []
    assert (await client.get("/api/shared-skills/news", headers=reader)).status_code == 404
    assert (await client.post(install_url, headers=reader)).status_code == 404
    managed = (await client.get("/api/shared-skills/management/skills", headers=admin)).json()
    assert managed[0]["published"] is False
    workspace = server.app_runtime.agent_registry.workspace_for_agent(agent)
    assert await workspace.adownload_bytes("skills/news/scripts/data.bin") == b"\x00\xff"
    assert (
        await client.put(update_url, headers=admin, json={**listing, "primary_category": "  "})
    ).status_code == 400
    assert server.services.shared_skill_repo.get("news")["primary_category"] == "媒体工具"


async def test_builtins_publish_complete_assets_and_prevent_source_collision(env: Any) -> None:
    from octop.infra.skills.shared_builtins import packaged_builtin_skills

    client, server, admin = env
    headers = {**admin, "Accept-Language": "en"}
    candidates = (
        await client.get("/api/shared-skills/management/builtins", headers=headers)
    ).json()
    assert candidates
    slug = candidates[0]["slug"]
    url = f"/api/shared-skills/management/builtins/{slug}"
    assert (
        await client.post(url, headers=headers, json={"category": "系统工具"})
    ).status_code == 200
    assert server.services.shared_skill_repo.files(slug) == []
    assert dict(catalog(server).installation_files(slug)) == dict(
        packaged_builtin_skills("en")[slug]
    )
    assert server.services.shared_skill_repo.get(slug)["source"] == "builtin"
    overwrite = {**payload(), "slug": slug, "overwrite": True}
    assert (
        await client.post("/api/shared-skills", headers=headers, json=overwrite)
    ).status_code == 409
    other_slug = candidates[1]["slug"]
    assert (
        await client.post(
            "/api/shared-skills", headers=headers, json={**payload(), "slug": other_slug}
        )
    ).status_code == 200
    assert (
        await client.post(
            f"/api/shared-skills/management/builtins/{other_slug}", headers=headers, json={}
        )
    ).status_code == 409
    rows = (await client.get("/api/shared-skills/management/builtins", headers=headers)).json()
    assert next(row for row in rows if row["slug"] == other_slug)["conflict"] is True
    assert (
        await client.post(
            "/api/shared-skills/management/builtins/missing-skill", headers=headers, json={}
        )
    ).status_code == 404
