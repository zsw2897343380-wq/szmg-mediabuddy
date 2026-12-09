"""Projects share the agent runtime while retaining per-author task visibility."""

from __future__ import annotations

import pytest

from tests.support.auth import create_user, resolve_user_id


@pytest.fixture
async def env(env_with_provider):
    yield env_with_provider


async def test_project_settings_and_lifecycle(env):
    client, server, auth = env
    created = await client.post(
        "/api/agents",
        headers=auth,
        json={
            "kind": "project",
            "name": "Release",
            "system_prompt": "Write a release brief.",
            "knowledge_base_ids": [],
            "mcp_servers": [],
            "skill_package_ids": [],
        },
    )
    assert created.status_code == 201, created.text
    project = created.json()
    project_id = project["agent_id"]
    path = f"/api/agents/{project_id}"
    assert project["kind"] == "project"
    assert project["visibility"] == "owner"
    assert project["system_prompt"] == "Write a release brief."
    assert project["skill_package_ids"] == []
    assert server.services.agent_repo.get(project_id).kind == "project"
    listed = await client.get("/api/agents", headers=auth)
    assert next(row for row in listed.json() if row["agent_id"] == project_id)["kind"] == "project"

    updated = await client.patch(
        path, headers=auth, json={"system_prompt": "Include test results.", "kind": "team"}
    )
    assert updated.status_code == 200, updated.text
    assert updated.json()["kind"] == "project"
    assert updated.json()["system_prompt"] == "Include test results."
    for action in ("stop", "start"):
        result = await client.post(f"{path}/{action}", headers=auth)
        assert result.status_code == 204, result.text
        assert (await client.get(path, headers=auth)).json()["kind"] == "project"
    deleted = await client.delete(path, headers=auth)
    assert deleted.status_code == 204, deleted.text
    assert (await client.get(path, headers=auth)).status_code == 404


@pytest.mark.parametrize("kind", ["team", "managed", "unknown"])
async def test_generic_create_cannot_bypass_dedicated_agent_kinds(env, kind):
    client, _, auth = env
    response = await client.post(
        "/api/agents", headers=auth, json={"name": "Invalid", "kind": kind}
    )
    assert response.status_code == 422, response.text


async def test_project_tasks_are_private_until_the_author_shares(env):
    client, _, admin = env
    owner = await create_user(client, admin, username="project_owner")
    peer = await create_user(client, admin, username="project_peer")
    outsider = await create_user(client, admin, username="project_outsider")
    created = await client.post(
        "/api/agents", headers=owner, json={"name": "Private release", "kind": "project"}
    )
    assert created.status_code == 201, created.text
    project_id = created.json()["agent_id"]
    path = f"/api/agents/{project_id}"
    assert (await client.get(path, headers=peer)).status_code == 403

    peer_id = await resolve_user_id(client, admin, "project_peer")
    group = await client.post("/api/user-groups", headers=admin, json={"name": "Release crew"})
    assert group.status_code == 201, group.text
    group_id = group.json()["user_group_id"]
    members = await client.put(
        f"/api/user-groups/{group_id}/members", headers=admin, json={"user_ids": [peer_id]}
    )
    assert members.status_code == 200, members.text
    shared_project = await client.patch(
        path, headers=owner, json={"visibility": "groups", "group_ids": [group_id]}
    )
    assert shared_project.status_code == 200, shared_project.text
    assert (await client.get(path, headers=peer)).status_code == 200
    assert (
        await client.patch(path, headers=peer, json={"system_prompt": "Hijack"})
    ).status_code == 403

    tasks_path = f"{path}/threads"
    task = await client.post(f"{tasks_path}?rebind=false", headers=owner)
    assert task.status_code == 201, task.text
    thread_id = task.json()["thread_id"]
    task_path = f"{tasks_path}/{thread_id}"
    owner_tasks = (await client.get(tasks_path, headers=owner)).json()
    assert owner_tasks[0]["contributed"] is False
    assert (await client.get(tasks_path, headers=peer)).json() == []
    assert (await client.get(f"{task_path}/history", headers=peer)).status_code == 403

    shared_task = await client.patch(task_path, headers=owner, json={"contributed": True})
    assert shared_task.status_code == 200, shared_task.text
    peer_tasks = (await client.get(tasks_path, headers=peer)).json()
    assert [(row["thread_id"], row["owned"], row["contributed"]) for row in peer_tasks] == [
        (thread_id, False, True)
    ]
    assert (await client.get(f"{task_path}/history", headers=peer)).status_code == 200
    assert (
        await client.patch(task_path, headers=peer, json={"contributed": False})
    ).status_code == 403
    assert (await client.delete(f"{task_path}?compact=false", headers=peer)).status_code == 403
    assert (await client.get(tasks_path, headers=outsider)).status_code == 403
    assert (await client.get(f"{task_path}/history", headers=outsider)).status_code == 403

    peer_task = await client.post(f"{tasks_path}?rebind=false", headers=peer)
    assert peer_task.status_code == 201, peer_task.text
    assert peer_task.json()["thread_id"] not in {
        row["thread_id"] for row in (await client.get(tasks_path, headers=owner)).json()
    }
    unshared = await client.patch(task_path, headers=owner, json={"contributed": False})
    assert unshared.status_code == 200, unshared.text
    assert thread_id not in {
        row["thread_id"] for row in (await client.get(tasks_path, headers=peer)).json()
    }
    assert (await client.get(f"{task_path}/history", headers=peer)).status_code == 403


async def test_private_project_cannot_share_tasks_but_can_revoke_existing_shares(env):
    client, _, auth = env
    created = await client.post(
        "/api/agents", headers=auth, json={"name": "Private project", "kind": "project"}
    )
    assert created.status_code == 201, created.text
    path = f"/api/agents/{created.json()['agent_id']}"
    task = await client.post(f"{path}/threads?rebind=false", headers=auth)
    assert task.status_code == 201, task.text
    task_path = f"{path}/threads/{task.json()['thread_id']}"
    denied = await client.patch(task_path, headers=auth, json={"contributed": True})
    assert denied.status_code == 400, denied.text
    assert denied.json()["error"]["code"] == "THREAD_CONTRIBUTE_REQUIRES_SHARE"
    assert (await client.patch(path, headers=auth, json={"visibility": "all"})).status_code == 200
    assert (
        await client.patch(task_path, headers=auth, json={"contributed": True})
    ).status_code == 200
    assert (await client.patch(path, headers=auth, json={"visibility": "owner"})).status_code == 200
    assert (
        await client.patch(task_path, headers=auth, json={"contributed": False})
    ).status_code == 200


@pytest.mark.parametrize("locale", ["zh", "en"])
async def test_project_starter_catalog_and_workspace_files(env, locale):
    client, server, auth = env
    headers = {**auth, "Accept-Language": locale}
    response = await client.get("/api/agents/project-templates", headers=headers)
    assert response.status_code == 200, response.text
    templates = response.json()
    assert {row["id"] for row in templates} == {
        "getting-started",
        "product",
        "research",
        "knowledge",
        "delivery",
        "testing",
    }
    for template in templates:
        assert template["locale"] == locale
        assert len(template["files"]) == 5
        created = await client.post(
            "/api/agents",
            headers=headers,
            json={
                "kind": "project",
                "name": template["name"],
                "project_template_id": template["id"],
            },
        )
        assert created.status_code == 201, created.text
        project = created.json()
        assert project["visibility"] == "owner"
        assert project["system_prompt"] == template["instructions"]
        assert project["config"]["project_template_id"] == template["id"]
        workspace = server.app_runtime.agent_registry._backend_workspace_for_row(
            server.services.agent_repo.get(project["agent_id"])
        )
        for file in template["files"]:
            assert await workspace.aread_text(file["path"]) == file["content"]


async def test_project_template_restart_preserves_edits_and_deletions(env):
    client, server, auth = env
    created = await client.post(
        "/api/agents",
        headers=auth,
        json={
            "kind": "project",
            "name": "Starter",
            "project_template_id": "testing",
            "system_prompt": "Custom instructions",
        },
    )
    assert created.status_code == 201, created.text
    assert created.json()["system_prompt"] == "Custom instructions"
    agent_id = created.json()["agent_id"]
    registry = server.app_runtime.agent_registry
    workspace = registry._backend_workspace_for_row(server.services.agent_repo.get(agent_id))
    await workspace.awrite_text("project/brief.md", "My updated brief")
    deleted = await client.delete(
        f"/api/agents/{agent_id}/workspace/file",
        params={"path": "project/examples/sample.md"},
        headers=auth,
    )
    assert deleted.status_code == 204, deleted.text
    for action in ("stop", "start"):
        assert (
            await client.post(f"/api/agents/{agent_id}/{action}", headers=auth)
        ).status_code == 204
    assert await workspace.aread_text("project/brief.md") == "My updated brief"
    assert await workspace.aread_text("project/examples/sample.md") is None


@pytest.mark.parametrize(
    "body,status",
    [
        ({"kind": "project", "project_template_id": "../../outside"}, 404),
        ({"kind": "expert", "project_template_id": "product"}, 409),
    ],
)
async def test_project_template_rejects_invalid_creation_without_new_agent(env, body, status):
    client, _, auth = env
    before = (await client.get("/api/agents", headers=auth)).json()
    result = await client.post("/api/agents", headers=auth, json={"name": "Invalid kit", **body})
    assert result.status_code == status, result.text
    after = (await client.get("/api/agents", headers=auth)).json()
    assert {row["agent_id"] for row in after} == {row["agent_id"] for row in before}


async def test_project_template_seed_failure_rolls_back_creation(env, monkeypatch):
    from octop.infra.agents import project_templates

    client, _, auth = env
    before = (await client.get("/api/agents", headers=auth)).json()

    async def fail_seed(*args):
        raise OSError("sample storage unavailable")

    monkeypatch.setattr(project_templates, "seed_project_template", fail_seed)
    with pytest.raises(OSError, match="sample storage unavailable"):
        await client.post(
            "/api/agents",
            headers=auth,
            json={
                "name": "Failed kit",
                "kind": "project",
                "project_template_id": "product",
            },
        )
    after = (await client.get("/api/agents", headers=auth)).json()
    assert {row["agent_id"] for row in after} == {row["agent_id"] for row in before}


async def test_project_sample_files_respect_workspace_access(env):
    client, _, admin = env
    owner = await create_user(client, admin, username="kit_owner")
    peer = await create_user(client, admin, username="kit_peer")
    created = await client.post(
        "/api/agents",
        headers=owner,
        json={
            "name": "Shared starter",
            "kind": "project",
            "project_template_id": "product",
        },
    )
    assert created.status_code == 201, created.text
    base = f"/api/agents/{created.json()['agent_id']}"
    params = {"path": "project/brief.md", "from_workspace": "true"}
    assert (
        await client.get(f"{base}/workspace/file", params=params, headers=peer)
    ).status_code == 403
    assert (await client.patch(base, headers=owner, json={"visibility": "all"})).status_code == 200
    assert (
        await client.get(f"{base}/workspace/file", params=params, headers=peer)
    ).status_code == 200
    assert (
        await client.put(
            f"{base}/workspace/file", params=params, headers=peer, json={"content": "Overwrite"}
        )
    ).status_code == 403
    saved = await client.put(
        f"{base}/workspace/file", params=params, headers=owner, json={"content": "Owner changes"}
    )
    assert saved.status_code == 200, saved.text
    current = await client.get(f"{base}/workspace/file", params=params, headers=owner)
    assert current.json()["content"] == "Owner changes"
