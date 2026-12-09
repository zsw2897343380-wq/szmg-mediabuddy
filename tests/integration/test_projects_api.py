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
