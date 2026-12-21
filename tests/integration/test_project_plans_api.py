"""Durable project plans with shared read access, author editing and change history."""

from __future__ import annotations

import json

import pytest
from langgraph.config import var_child_runnable_config

from octop.api.app import build_app
from octop.infra.agents.octop_api import build_octop_api_tool
from octop.infra.auth.agent_access import OCTOP_API_USER_KEY
from tests.support.auth import create_user


@pytest.fixture
async def env(env_with_provider):
    yield env_with_provider


async def project(client, auth, **fields):
    response = await client.post(
        "/api/agents", headers=auth, json={"kind": "project", "name": "Release", **fields}
    )
    assert response.status_code == 201, response.text
    return response.json()["agent_id"]


async def test_plan_lifecycle_persistence_activity_and_stale_updates(env):
    client, server, auth = env
    pid = await project(client, auth)
    base = f"/api/projects/{pid}"
    assert (await client.post(f"/api/agents/{pid}/stop", headers=auth)).status_code == 204
    created = await client.post(
        f"{base}/plans",
        headers=auth,
        json={
            "title": "  Ship release  ",
            "description": "Run acceptance checks",
            "due_date": "2026-12-20",
        },
    )
    assert created.status_code == 201, created.text
    plan = created.json()
    assert plan["title"] == "Ship release"
    assert plan["version"] == 1 and plan["can_edit"] is True
    plan_path = f"{base}/plans/{plan['id']}"
    update = {"title": plan["title"], "status": "in_progress", "due_date": None, "version": 1}
    updated = await client.put(plan_path, headers=auth, json=update)
    assert updated.status_code == 200, updated.text
    assert updated.json()["version"] == 2
    assert updated.json()["due_date"] is None
    assert (await client.put(plan_path, headers=auth, json=update)).status_code == 409
    assert (await client.delete(f"{plan_path}?version=1", headers=auth)).status_code == 409
    # A new repository/service instance reads the same database, not process memory.
    from octop.infra.db.repos.projects import ProjectRepo

    stored = ProjectRepo(server.services.db).get(pid, plan["id"])
    assert stored is not None and stored.status == "in_progress"
    filtered = await client.get(f"{base}/plans?status=done", headers=auth)
    assert filtered.json() == {"items": [], "total": 0}
    assert (await client.delete(f"{plan_path}?version=2", headers=auth)).status_code == 204
    assert (await client.get(f"{base}/plans", headers=auth)).json()["total"] == 0
    events = (await client.get(f"{base}/activities", headers=auth)).json()
    assert events["total"] == 3
    assert [row["action"] for row in events["items"]] == ["deleted", "updated", "created"]
    assert events["items"][0]["title"] == "Ship release"
    assert (await client.get(f"{base}/activities?limit=1&offset=1", headers=auth)).json()[
        "items"
    ] == [events["items"][1]]


async def test_plan_permissions_revocation_and_cross_project_ids(env):
    client, _, admin = env
    owner = await create_user(client, admin, username="planner_owner")
    peer = await create_user(client, admin, username="planner_peer")
    outsider = await create_user(client, admin, username="planner_outsider")
    pid = await project(client, owner, visibility="all")
    base = f"/api/projects/{pid}"
    plan = (await client.post(f"{base}/plans", headers=peer, json={"title": "Peer plan"})).json()
    plan_path = f"{base}/plans/{plan['id']}"
    owner_list = (await client.get(f"{base}/plans", headers=owner)).json()
    assert owner_list["items"][0]["can_edit"] is True
    outsider_list = (await client.get(f"{base}/plans", headers=outsider)).json()
    assert outsider_list["items"][0]["can_edit"] is False
    assert (
        await client.put(plan_path, headers=outsider, json={"title": "Hijack", "version": 1})
    ).status_code == 403
    assert (await client.delete(f"{plan_path}?version=1", headers=outsider)).status_code == 403
    other_pid = await project(client, owner, name="Other release")
    assert (
        await client.put(
            f"/api/projects/{other_pid}/plans/{plan['id']}",
            headers=owner,
            json={"title": "Wrong project", "version": 1},
        )
    ).status_code == 404
    assert (
        await client.patch(f"/api/agents/{pid}", headers=owner, json={"visibility": "owner"})
    ).status_code == 200
    for suffix in ("plans", "activities"):
        assert (await client.get(f"{base}/{suffix}", headers=peer)).status_code == 403
    assert (
        await client.put(plan_path, headers=peer, json={"title": "Old author", "version": 1})
    ).status_code == 403
    assert (await client.delete(f"{plan_path}?version=1", headers=owner)).status_code == 204


async def test_plan_validation_and_private_conversations_do_not_create_activity(env):
    client, _, auth = env
    pid = await project(client, auth)
    base = f"/api/projects/{pid}"
    for body in (
        {"title": "   "},
        {"title": "x", "due_date": "2026-02-30"},
        {"title": "x", "status": "invented"},
        {"title": "x", "creator_user_id": 999},
    ):
        result = await client.post(f"{base}/plans", headers=auth, json=body)
        assert result.status_code == 422, result.text
    private_task = await client.post(f"/api/agents/{pid}/threads?rebind=false", headers=auth)
    assert private_task.status_code == 201
    assert (await client.get(f"{base}/activities", headers=auth)).json()["total"] == 0
    expert = await client.post("/api/agents", headers=auth, json={"name": "Expert"})
    assert (
        await client.get(f"/api/projects/{expert.json()['agent_id']}/plans", headers=auth)
    ).status_code == 404


async def test_plan_and_activity_write_rollback_and_project_delete(env, monkeypatch):
    client, server, auth = env
    pid = await project(client, auth)
    repo = server.services.repos.project_repo
    user = server.services.agent_repo.get(pid).user_id
    original = repo._activity

    def fail(*args):
        raise RuntimeError("activity failed")

    monkeypatch.setattr(repo, "_activity", fail)
    with pytest.raises(RuntimeError, match="activity failed"):
        repo.create(
            pid, user, "Owner", title="Atomic", description="", status="todo", due_date=None
        )
    assert repo.list_plans(pid, None, 30, 0) == ([], 0)
    monkeypatch.setattr(repo, "_activity", original)
    created = repo.create(
        pid, user, "Owner", title="Atomic", description="", status="todo", due_date=None
    )
    monkeypatch.setattr(repo, "_activity", fail)
    with pytest.raises(RuntimeError, match="activity failed"):
        repo.update(
            pid,
            created.id,
            1,
            "Owner",
            title="Changed",
            description="",
            status="done",
            due_date=None,
        )
    assert repo.get(pid, created.id).version == 1
    with pytest.raises(RuntimeError, match="activity failed"):
        repo.delete(pid, created.id, 1, "Owner")
    assert repo.get(pid, created.id) is not None
    assert (await client.delete(f"/api/agents/{pid}", headers=auth)).status_code == 204
    assert repo.list_plans(pid, None, 30, 0) == ([], 0)
    assert repo.activities(pid, 30, 0) == ([], 0)


async def test_plan_assignment_and_legacy_update(env):
    c, _, owner = env
    peer = await create_user(c, owner, username="plan_peer")
    base = "/api/projects/" + await project(c, owner)
    uid = (await c.get("/api/auth/me", headers=peer)).json()["id"]
    body = {"title": "Review", "assignee_id": uid}
    for role in (None, "viewer", "editor"):
        if role:
            assert (
                await c.put(
                    base + "/members", headers=owner, json={"username": "plan_peer", "role": role}
                )
            ).status_code == 204
        result = await c.post(base + "/plans", headers=owner, json=body)
        assert result.status_code == (201 if role == "editor" else 400), result.text
    path = base + "/plans/" + result.json()["id"]
    updated = await c.put(path, headers=owner, json={"title": "Proof", "version": 1})
    assert updated.json()["assignee_id"] == uid
    cleared = await c.put(
        path, headers=owner, json={"title": "Proof", "version": 2, "assignee_id": None}
    )
    assert cleared.json()["assignee_id"] is None


async def test_conversation_plan_change_approval(env):
    c, server, owner = env
    pid = await project(c, owner)
    base = "/api/projects/" + pid
    uid = server.services.agent_repo.get(pid).user_id
    app = build_app(server)
    assert len([p for p in app.openapi()["paths"] if "/plan-changes" in p]) == 3
    tool = build_octop_api_tool(server.services.repos)

    async def invoke(method, path, body=None):
        token = var_child_runnable_config.set(
            {"configurable": {OCTOP_API_USER_KEY: uid, "agent_id": pid}}
        )
        try:
            return json.loads(
                await tool.ainvoke(
                    {"method": method, "path": "/api/projects/current/" + path, "body": body}
                )
            )
        finally:
            var_child_runnable_config.reset(token)

    assert (await invoke("GET", "members"))["status"] == 200
    body = {
        "title": "Proof",
        "description": "Check sources",
        "assignee_id": uid,
        "due_date": "2027-01-11",
    }
    assert "error" in await invoke("POST", "plans", body)
    proposal = await invoke("POST", "plan-changes", body)
    assert proposal["status"] == 200, proposal
    cid = proposal["body"]["change_id"]
    path = base + "/plan-changes/" + cid
    assert "error" in await invoke("POST", "plan-changes/" + cid + "/confirm")
    assert (await invoke("GET", "plans"))["body"]["total"] == 0
    assert (await c.get(base + "/activities", headers=owner)).json()["total"] == 0
    preview = (await c.get(path, headers=owner)).json()
    assert preview["before"] is None and preview["after"]["title"] == "Proof"
    result = await c.post(path + "/confirm", headers=owner)
    assert result.status_code == 200, result.text
    plan = result.json()
    assert (await c.post(path + "/confirm", headers=owner)).status_code == 404
    patch = {"plan_id": plan["id"], "version": 1, "status": "done", "due_date": None}
    changes = [(await invoke("POST", "plan-changes", patch))["body"]["change_id"] for _ in range(2)]
    update = base + "/plan-changes/"
    new = (await c.post(update + changes[0] + "/confirm", headers=owner)).json()
    assert new["description"] == body["description"] and new["assignee_id"] == uid
    assert new["version"] == 2 and new["status"] == "done" and new["due_date"] is None
    assert (await c.post(update + changes[1] + "/confirm", headers=owner)).status_code == 409
    assert (await c.delete(update + changes[1], headers=owner)).status_code == 204
    assert (await c.get(base + "/activities", headers=owner)).json()["total"] == 2
    assert "error" in await invoke("DELETE", "plans/" + plan["id"] + "?version=2")


async def test_plan_change_is_private_rechecks_roles_and_rolls_back(env, monkeypatch):
    c, server, owner = env
    peer = await create_user(c, owner, username="plan_writer")
    base = "/api/projects/" + await project(c, owner)

    async def role(value):
        assert (
            await c.put(
                base + "/members", headers=owner, json={"username": "plan_writer", "role": value}
            )
        ).status_code == 204

    await role("editor")
    url = base + "/plan-changes"
    ref = (await c.post(url, headers=peer, json={"title": "Draft"})).json()
    path = url + "/" + ref["change_id"]
    assert (await c.get(path, headers=owner)).status_code == 404
    assert (await c.post(path + "/confirm", headers=owner)).status_code == 404
    await role("viewer")
    assert (await c.post(path + "/confirm", headers=peer)).status_code == 403
    await role("editor")

    def fail(*args):
        raise RuntimeError("rollback")

    with monkeypatch.context() as m:
        m.setattr(server.services.repos.project_repo, "_activity", fail)
        with pytest.raises(RuntimeError, match="rollback"):
            await c.post(path + "/confirm", headers=peer)
    assert (await c.get(base + "/plans", headers=owner)).json()["total"] == 0
    assert (await c.post(path + "/confirm", headers=peer)).status_code == 200
    assert (
        await c.post(url, headers=peer, json={"plan_id": "unknown", "version": 1, "status": "done"})
    ).status_code == 404
    assert (await c.post(url, headers=peer, json={"version": 1})).status_code == 422
