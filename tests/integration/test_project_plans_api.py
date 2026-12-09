"""Durable project plans with shared read access, author editing and change history."""

from __future__ import annotations

import pytest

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
