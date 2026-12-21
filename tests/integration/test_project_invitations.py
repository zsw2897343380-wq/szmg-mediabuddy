"""Project invite lifecycle with distinct authenticated non-admin accounts."""

import pytest

from tests.support.auth import create_user


@pytest.fixture
async def invitation_pair(env_with_provider):
    client, _, admin = env_with_provider
    owner = await create_user(client, admin, username="invite_owner")
    peer = await create_user(client, admin, username="invite_peer")
    p = await client.post(
        "/api/agents", headers=owner, json={"kind": "project", "name": "Invitation demo"}
    )
    assert p.status_code == 201
    pid = p.json()["agent_id"]
    return client, owner, peer, f"/api/projects/{pid}"


@pytest.mark.asyncio
async def test_direct_invitation(invitation_pair, monkeypatch):
    c, a, b, base = invitation_pair
    url = base + "/invitations"
    opts = {"role": "viewer", "mode": "direct"}
    assert (await c.post(url, headers=b, json=opts)).status_code == 403
    assert (await c.post(url, headers=a, json={**opts, "role": "admin"})).status_code == 422
    issued = await c.post(url, headers=a, json=opts)
    assert issued.headers["cache-control"] == "no-store"
    token = issued.json()
    assert (await c.post(url + "/preview", json=token)).status_code == 401
    assert (await c.post(url + "/preview", headers=b, json={"token": "x" * 43})).status_code == 404
    view = (await c.post(url + "/preview", headers=b, json=token)).json()
    assert view["state"] is None and view["role"] == "viewer" and view["member_count"] == 1
    assert (await c.get(base + "/members", headers=b)).status_code == 403
    for _ in range(2):
        assert (await c.post(url + "/join", headers=b, json=token)).json()["state"] == "joined"
    assert (await c.get(base + "/members", headers=b)).json()[1]["role"] == "viewer"
    assert (await c.delete(url, headers=b)).status_code == 403
    assert (await c.delete(base + "/members?username=invite_peer", headers=a)).status_code == 204
    assert (await c.post(url + "/join", headers=b, json=token)).status_code == 404
    fresh = (await c.post(url, headers=a, json=opts)).json()
    assert (await c.delete(url, headers=a)).status_code == 204
    assert (await c.post(url + "/join", headers=b, json=fresh)).status_code == 404
    fresh = (await c.post(url, headers=a, json=opts)).json()
    monkeypatch.setattr("octop.infra.db.repos.projects.now_ts", lambda: view["expires_at"] + 100)
    assert (await c.post(url + "/join", headers=b, json=fresh)).status_code == 404


@pytest.mark.asyncio
async def test_application_requires_approval(invitation_pair):
    c, a, b, base = invitation_pair
    url = base + "/invitations"
    token = (await c.post(url, headers=a, json={"role": "editor", "mode": "approval"})).json()
    for action in ("join", "join", "preview"):
        response = await c.post(
            url + "/" + action, headers=b, json={**token, "role": "admin", "mode": "direct"}
        )
        assert response.json()["state"] == "pending"
        log = (await c.get(base + "/events?view=audit", headers=a)).json()["items"]
        assert sum(row["action"] == "apply" for row in log) == 1
        assert response.json()["mode"] == "approval" and response.json()["role"] == "editor"
        assert (await c.get(base + "/members", headers=b)).status_code == 403
        assert (await c.get(base + "/plans", headers=b)).status_code == 403
    assert len((await c.get(base + "/members", headers=a)).json()) == 1
    assert (await c.delete(url, headers=a)).status_code == 204
    assert (await c.post(url + "/preview", headers=b, json=token)).status_code == 404


@pytest.mark.asyncio
async def test_review_decline_reinvite_and_approve(invitation_pair):
    c, a, b, base = invitation_pair
    url = base + "/invitations"
    queue = base + "/applications"
    assert (await c.get(queue, headers=b)).status_code == 403
    for decision in ("reject", "approve"):
        token = (await c.post(url, headers=a, json={"role": "editor", "mode": "approval"})).json()
        for _ in range(2):
            assert (await c.post(url + "/join", headers=b, json=token)).json()["state"] == "pending"
        alternate = (
            await c.post(url, headers=a, json={"role": "viewer", "mode": "approval"})
        ).json()
        existing = (await c.post(url + "/join", headers=b, json=alternate)).json()
        assert existing["state"] == "pending" and existing["role"] == "editor"
        rows = (await c.get(queue, headers=a)).json()
        assert len(rows) == 1 and rows[0]["username"] == "invite_peer"
        row = rows[0]
        path = queue + "/" + str(row["user_id"])
        body = {"invitation_id": row["invitation_id"], "decision": decision, "role": "admin"}
        assert (await c.post(path, headers=b, json=body)).status_code == 403
        assert (
            await c.post(path, headers=a, json={**body, "invitation_id": "a" * 64})
        ).status_code == 404
        assert (await c.post(path, headers=a, json=body)).status_code == 204
        assert (await c.post(path, headers=a, json=body)).status_code == 404
        assert (await c.get(queue, headers=a)).json() == []
        view = (await c.post(url + "/preview", headers=b, json=token)).json()
        if decision == "reject":
            assert view["state"] == "rejected"
            assert (await c.post(url + "/join", headers=b, json=token)).json()[
                "state"
            ] == "rejected"
            assert (await c.get(base + "/members", headers=b)).status_code == 403
        else:
            assert view["state"] == "joined"
            assert (await c.get(base + "/members", headers=b)).json()[1]["role"] == "editor"
            assert (await c.get(queue, headers=b)).status_code == 403
            assert (
                await c.post(base + "/plans", headers=b, json={"title": "Review"})
            ).status_code == 201
