"""Shared catalog publication is explicit, permission protected and reversible."""

import asyncio
import io
import zipfile
from typing import Any

import pytest

from octop.infra.users.permissions import BASELINE_PERMISSIONS
from tests.support.auth import create_user


@pytest.fixture(autouse=True)
def configured_categories(env: Any) -> None:
    _, server, _ = env
    with server.services.db.transaction() as conn:
        for root, child in (("行业专家", "新闻"), ("编辑部", "选题")):
            conn.execute(
                "INSERT INTO shared_expert_categories(category_id, category_key, name, sort_order) "
                "VALUES (?, ?, ?, 10)",
                (root, root, root),
            )
            conn.execute(
                "INSERT INTO shared_expert_categories(category_id, category_key, parent_id, name, sort_order) "
                "VALUES (?, ?, ?, ?, 10)",
                (f"{root}:{child}", child, root, child),
            )


def _package(files: dict[str, str]) -> bytes:
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        for path, content in files.items():
            archive.writestr(path, content)
    return buffer.getvalue()


async def test_standalone_expert_draft_and_install(env_with_provider: Any) -> None:
    client, server, admin = env_with_provider
    user = await create_user(client, admin, username="reader")
    path = "/api/experts/management/listings"
    compose = "/api/experts/management/compose"
    data = {
        "name": "Reporter",
        "primary_category": "行业专家",
        "category": "新闻",
        "file_overrides": [
            {"name": "SOUL.md", "content": "Write news"},
            {
                "name": "skills/report/SKILL.md",
                "content": "---\nname: report\ndescription: Report\n---\nReport",
            },
        ],
        "welcome_message": "Hello",
        "quick_prompts": [{"title": {"zh": "标题"}, "description": {}, "prompt": {"zh": "选题"}}],
    }
    assert (await client.post(compose, headers=user, json=data)).status_code == 403
    response = await client.post(compose, headers=admin, json=data)
    assert response.status_code == 201, response.text
    row = response.json()
    assert not row["published"] and row["source_agent_id"] is None
    assert row["skill_count"] == 1
    assert (await client.get("/api/experts/published", headers=user)).json() == []
    files = server.services.control_file_repo
    assert files.get(files.PUBLISHED_EXPERT, row["id"], "SOUL.md") == b"Write news"
    saved = await client.put(
        f"{path}/{row['id']}",
        headers=admin,
        json={
            "primary_category": "行业专家",
            "category": "新闻",
            "published": True,
        },
    )
    assert saved.status_code == 200, saved.text
    template = await client.get(f"/api/experts/published/{row['id']}", headers=user)
    assert template.json()["welcome_message"]["zh"] == "Hello"
    assert template.json()["quick_prompts"][0]["prompt"]["zh"] == "选题"
    installed = await client.post(
        f"/api/experts/published/{row['id']}/install", headers=admin, json={"name": "My reporter"}
    )
    assert installed.status_code == 201, installed.text
    base = f"/api/agents/{installed.json()['agent_id']}"
    async with asyncio.timeout(15):
        while True:
            detail = await client.get(base, headers=admin)
            assert detail.status_code == 200, detail.text
            if detail.json()["state"] != "starting":
                break
            await asyncio.sleep(0.05)
    assert detail.json()["state"] == "running", detail.text
    soul = await client.get(f"{base}/workspace/file", headers=admin, params={"path": "SOUL.md"})
    assert soul.status_code == 200, soul.text
    assert soul.json()["content"] == "Write news"
    # Exercise copying a skill even when the source expert is offline.
    stopped = await client.post(f"{base}/stop", headers=admin)
    assert stopped.status_code in {200, 204}
    copied = await client.post(
        compose,
        headers=admin,
        json={
            **data,
            "name": "Another reporter",
            "file_overrides": [{"name": "SOUL.md", "content": "Edit"}],
            "copy_skills": [{"agent_id": installed.json()["agent_id"], "slug": "report"}],
        },
    )
    assert copied.status_code == 201, copied.text
    assert copied.json()["skill_count"] == 1


@pytest.mark.parametrize("plugin", [False, True])
async def test_import_expert_with_skills(env: Any, plugin: bool) -> None:
    client, server, admin = env
    files = {"reporter/skills/write/SKILL.md": "# Write", "reporter/skills/write/.env": "private"}
    if plugin:
        files.update(
            {
                "reporter/.codebuddy-plugin/plugin.json": "{}",
                "reporter/agents/writer.md": "---\nname: writer\n---\nWrite news",
                "reporter/runtime/assets/terms.txt": "terms",
            }
        )
    else:
        files["reporter/SOUL.md"] = "Write news"
    response = await client.post(
        "/api/experts/management/listings",
        headers=admin,
        data={
            "name": "Reporter",
            "primary_category": "行业专家",
            "category": "新闻",
            "published": "true",
        },
        files={"file": ("reporter.zip", _package(files), "application/zip")},
    )
    assert response.status_code == 201, response.text
    row = response.json()
    assert row["skill_count"] == 1 and row["published"] and row["source_agent_id"] is None
    repo = server.services.control_file_repo
    stored = dict(repo.list_files(repo.PUBLISHED_EXPERT, row["id"]))
    assert stored["SOUL.md"] == b"Write news"
    assert stored["skills/write/SKILL.md"] == b"# Write"
    assert "skills/write/.env" not in stored
    if plugin:
        assert stored["skills/write/runtime/assets/terms.txt"] == b"terms"
    installed = await client.post(
        f"/api/experts/published/{row['id']}/install", headers=admin, json={"name": "Reporter copy"}
    )
    assert installed.status_code == 201, installed.text


@pytest.mark.parametrize(
    "archive", [b"bad", _package({"../SOUL.md": "bad"}), _package({"README.md": "only"})]
)
async def test_invalid_expert_package_creates_no_listing(env: Any, archive: bytes) -> None:
    client, server, admin = env
    result = await client.post(
        "/api/experts/management/listings",
        headers=admin,
        data={"name": "Invalid", "primary_category": "行业专家"},
        files={"file": ("expert.zip", archive, "application/zip")},
    )
    assert result.status_code == 400, result.text
    assert not server.services.published_expert_repo.list_all()


async def test_private_creation_is_not_shared_and_cannot_publish(env: Any) -> None:
    client, _server, admin = env
    user = await create_user(client, admin, username="personal")
    created = await client.post(
        "/api/agents/from-expert/default", headers=user, json={"name": "Private expert"}
    )
    assert created.status_code == 201
    assert (await client.get("/api/experts/published", headers=admin)).json() == []
    assert (
        await client.post(
            f"/api/agents/{created.json()['agent_id']}/publish-expert",
            headers=user,
            json={"name": "Must stay private"},
        )
    ).status_code == 403
    for method, path, body in [
        ("GET", "/api/experts/management/listings", None),
        ("GET", "/api/experts/management/builtins", None),
        ("POST", "/api/experts/management/builtins/general-assistant", {}),
        ("PUT", "/api/experts/management/listings/unknown", {}),
        ("POST", "/api/experts/published/unknown/refresh", {}),
        ("DELETE", "/api/experts/published/unknown", None),
    ]:
        response = await client.request(method, path, headers=user, json=body)
        assert response.status_code == 403, (path, response.text)


async def test_edit_shared_snapshot_preserves_other_files_and_identity(env: Any) -> None:
    client, server, admin = env
    peer = await create_user(client, admin, username="edit-viewer")
    repo = server.services.published_expert_repo
    files = server.services.control_file_repo
    original = repo.create(
        id="editable", slug="editable", name="Original", created_by="1", published=False
    )
    files.replace_tree(
        files.PUBLISHED_EXPERT,
        original.id,
        [
            ("SOUL.md", b"Original prompt"),
            ("manifest.json", b"{}"),
            ("avatar.png", b"\x00\xff"),
        ],
    )
    path = f"/api/experts/management/listings/{original.id}"
    assert (await client.get(f"{path}/files", headers=peer)).status_code == 403
    assert (await client.get(f"{path}/files", headers=admin)).json() == [
        {"name": "SOUL.md", "content": "Original prompt"}
    ]
    body = {
        "primary_category": "media",
        "category": "",
        "published": False,
        "name": "Updated",
        "description": "New description",
        "file_contents": [{"name": "SOUL.md", "content": "New prompt"}],
    }
    assert (await client.put(path, headers=peer, json=body)).status_code == 403
    response = await client.put(path, headers=admin, json=body)
    assert response.status_code == 200, response.text
    assert response.json()["name"] == "Updated"
    assert response.json()["id"] == original.id
    assert dict(files.list_files(files.PUBLISHED_EXPERT, original.id)) == {
        "SOUL.md": b"New prompt",
        "manifest.json": b"{}",
        "avatar.png": b"\x00\xff",
    }
    for invalid in ("../SOUL.md", "manifest.json", "missing.md"):
        rejected = await client.put(
            path,
            headers=admin,
            json={
                **body,
                "name": "Must not save",
                "file_contents": [{"name": invalid, "content": "bad"}],
            },
        )
        assert rejected.status_code == 400, rejected.text
    assert repo.get(original.id).name == "Updated"
    assert repo.get(original.id).pk == original.pk
    assert repo.get(original.id).published is False


async def test_delegated_manager_publishes_builtin_and_relists_snapshot(env: Any) -> None:
    client, server, admin = env
    manager = await create_user(
        client, admin, username="curator", permissions=["shared_experts_manage"]
    )
    peer = await create_user(client, admin, username="viewer")
    candidates = await client.get("/api/experts/management/builtins", headers=manager)
    assert candidates.status_code == 200, candidates.text
    assert "default" not in [row["template_id"] for row in candidates.json()]
    template = candidates.json()[0]["template_id"]
    listing = {"primary_category": "行业专家", "category": "新闻", "published": False}
    published = await client.post(
        f"/api/experts/management/builtins/{template}", headers=manager, json=listing
    )
    assert published.status_code == 200, published.text
    expert_id = published.json()["id"]
    assert published.json()["builtin_template_id"] == template
    assert (await client.get("/api/experts/published", headers=peer)).json() == []
    assert (await client.get("/api/experts/management/listings", headers=manager)).json()[0][
        "id"
    ] == expert_id
    for path in [
        f"/api/experts/published/{expert_id}",
        f"/api/experts/published/{expert_id}/avatar",
    ]:
        assert (await client.get(path, headers=peer)).status_code == 404
    denied = await client.post(
        f"/api/experts/published/{expert_id}/install", headers=peer, json={"name": "Hidden"}
    )
    assert denied.status_code == 404
    listed = await client.put(
        f"/api/experts/management/listings/{expert_id}",
        headers=manager,
        json={**listing, "published": True},
    )
    assert listed.status_code == 200, listed.text
    detail = await client.get(f"/api/experts/published/{expert_id}", headers=peer)
    assert detail.status_code == 200
    assert "SOUL.md" in detail.json()["files"]
    assert detail.json()["category"] == "新闻"
    installed = await client.post(
        f"/api/experts/published/{expert_id}/install", headers=peer, json={"name": "Personal copy"}
    )
    assert installed.status_code == 201, installed.text
    assert (
        await client.delete(f"/api/experts/published/{expert_id}", headers=manager)
    ).status_code == 204
    assert server.services.published_expert_repo.get(expert_id) is not None
    copy = await client.get(f"/api/agents/{installed.json()['agent_id']}", headers=peer)
    assert copy.status_code == 200
    assert (await client.get("/api/experts/published", headers=peer)).json() == []
    relisted = await client.post(
        f"/api/experts/management/builtins/{template}",
        headers=manager,
        json={**listing, "published": True},
    )
    assert relisted.json()["id"] == expert_id
    assert len((await client.get("/api/experts/published", headers=peer)).json()) == 1
    # The private default bootstrap remains usable regardless of catalog state.
    assert (await client.post("/api/agents/default", headers=peer)).status_code == 200


async def test_personal_publication_categories_and_validation(env: Any) -> None:
    client, _server, admin = env
    manager = await create_user(
        client,
        admin,
        username="publisher",
        permissions=sorted(BASELINE_PERMISSIONS | {"shared_experts_manage"}),
    )
    created = await client.post(
        "/api/agents/from-expert/default", headers=manager, json={"name": "Own expert"}
    )
    path = f"/api/agents/{created.json()['agent_id']}/publish-expert"
    invalid = await client.post(
        path, headers=manager, json={"name": "Bad", "primary_category": "  "}
    )
    assert invalid.status_code == 400
    draft = await client.post(
        path,
        headers=manager,
        json={
            "name": "Draft",
            "primary_category": "编辑部",
            "category": "选题",
            "published": False,
        },
    )
    assert draft.status_code == 201, draft.text
    expert_id = draft.json()["id"]
    assert draft.json()["primary_category"] == "编辑部"
    assert (await client.get("/api/experts/published", headers=admin)).json() == []
    refreshed = await client.post(f"/api/experts/published/{expert_id}/refresh", headers=manager)
    assert refreshed.status_code == 200, refreshed.text
    assert refreshed.json()["published"] is False
    assert refreshed.json()["category"] == "选题"
    denied = await client.post(path, headers=admin, json={"name": "Another user's private source"})
    assert denied.status_code == 403
