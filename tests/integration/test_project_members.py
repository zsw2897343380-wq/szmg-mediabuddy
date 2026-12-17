"""Two independent non-admin sessions exercising project invitations and revocation."""

import pytest

from tests.support.auth import create_user


@pytest.mark.asyncio
async def test_project_membership_roles(env_with_provider):
    client, _, admin = env_with_provider
    owner = await create_user(client, admin, username="brief_owner")
    peer = await create_user(client, admin, username="brief_peer")
    assert owner != peer
    response = await client.post(
        "/api/agents", headers=owner, json={"name": "Editorial workspace", "kind": "project"}
    )
    assert response.status_code == 201, response.text
    pid = response.json()["agent_id"]
    agent = f"/api/agents/{pid}"
    base = f"/api/projects/{pid}"
    members = base + "/members"
    plans = base + "/plans"
    threads = agent + "/threads"
    assert (await client.get(members, headers=peer)).status_code == 403
    assert (await client.get(agent, headers=peer)).status_code == 403

    async def grant(role):
        change = await client.put(
            members, headers=owner, json={"username": "brief_peer", "role": role}
        )
        assert change.status_code == 204, change.text
        info = (await client.get(agent, headers=peer)).json()
        assert info["project_role"] == role and info["is_shared"] and not info["is_owner"]
        assert (await client.get(agent, headers=owner)).json()["visibility"] == "owner"
        assert pid in [
            r["agent_id"] for r in (await client.get("/api/agents", headers=peer)).json()
        ]

    await grant("viewer")
    assert (await client.get(plans, headers=peer)).status_code == 200
    assert (await client.post(plans, headers=peer, json={"title": "blocked"})).status_code == 403
    assert (await client.post(threads, headers=peer)).status_code == 403
    assert (
        await client.put(members, headers=peer, json={"username": "brief_peer", "role": "admin"})
    ).status_code == 403
    assert (await client.patch(agent, headers=peer, json={"name": "blocked"})).status_code == 403
    assert (
        await client.post(agent + "/upload", headers=peer, files={"file": ("note.txt", b"demo")})
    ).status_code == 403
    await grant("editor")
    plan = await client.post(plans, headers=peer, json={"title": "Check report"})
    assert plan.status_code == 201, plan.text
    assert (await client.post(threads + "?rebind=false", headers=peer)).status_code == 201
    assert (
        await client.delete(members, params={"username": "brief_owner"}, headers=peer)
    ).status_code == 403
    await grant("admin")
    assert (await client.patch(agent, headers=peer, json={"name": "blocked"})).status_code == 403
    assert (
        await client.delete(members, params={"username": "brief_owner"}, headers=peer)
    ).status_code == 400
    await grant("viewer")
    assert not (await client.get(plans, headers=peer)).json()["items"][0]["can_edit"]
    rows = (await client.get(members, headers=owner)).json()
    assert [r["role"] for r in rows] == ["owner", "viewer"]
    assert (
        await client.delete(members, params={"username": "brief_peer"}, headers=owner)
    ).status_code == 204
    for path in (agent, plans, threads, members):
        assert (await client.get(path, headers=peer)).status_code == 403
    assert pid not in [
        r["agent_id"] for r in (await client.get("/api/agents", headers=peer)).json()
    ]
    await grant("editor")
    assert (
        await client.delete(members, params={"username": "brief_peer"}, headers=peer)
    ).status_code == 204
    assert (await client.get(agent, headers=peer)).status_code == 403
