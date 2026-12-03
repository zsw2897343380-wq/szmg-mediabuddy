"""Shared catalog publication is explicit, permission protected and reversible."""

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
