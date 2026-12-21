"""Space privileges, group membership and invitation lifecycle."""

import time
from unittest.mock import patch

import pytest

from octop.api.app import build_app
from tests.support.auth import create_user, resolve_user_id


@pytest.fixture
async def space(env):
    client, server, admin = env
    owner = await create_user(client, admin, username="space_owner")
    manager = await create_user(client, admin, username="space_manager")
    peer = await create_user(client, admin, username="space_reader")
    uid = await resolve_user_id(client, admin, "space_reader")
    sid = (
        await client.post("/api/library/spaces", headers=owner, json={"name": "Reports"})
    ).json()["id"]
    node = (
        await client.post(
            "/api/library/folders", headers=owner, json={"name": "Drafts", "parent_id": sid}
        )
    ).json()["id"]
    base = "/api/library/items/"
    response = await client.put(
        base + sid + "/shares",
        headers=owner,
        json={"username": "space_manager", "permission": "admin"},
    )
    assert response.status_code == 200, response.text
    assert response.json()[0]["permission"] == "admin"
    return client, server.services, owner, manager, peer, uid, base + sid, base + node


async def test_space_admin_scope(space):
    c, _, owner, manager, peer, uid, root, node = space
    rows = (await c.get(node + "/shares", headers=manager)).json()
    assert rows[0]["source_name"] == "Reports"
    assert (await c.delete(root, headers=manager)).status_code == 403
    grant = {"username": "space_reader", "permission": "admin"}
    assert (await c.put(root + "/shares", headers=manager, json=grant)).status_code == 403
    assert (await c.put(node + "/shares", headers=owner, json=grant)).status_code == 403
    grant["permission"] = "editor"
    assert (await c.put(node + "/shares", headers=manager, json=grant)).status_code == 200
    assert (await c.get(node + "/shares", headers=peer)).status_code == 403
    assert (await c.delete(node + "/shares/" + str(uid), headers=manager)).status_code == 204
    assert (
        await c.put(root + "/shares", headers=manager, json={**grant, "username": "space_owner"})
    ).status_code == 403
    assert (
        await c.put(root + "/shares", headers=owner, json={**grant, "username": "space_manager"})
    ).status_code == 200
    assert (await c.get(node + "/shares", headers=manager)).status_code == 403


async def test_live_group_scope(space):
    c, services, owner, manager, peer, uid, root, node = space
    groups = services.repos.user_group_repo
    members = services.repos.user_group_member_repo
    gid = groups.create(name="Desk", description=None).user_group_id
    members.add(gid, uid)
    path = root + "/groups/" + gid
    assert (await c.put(path, headers=manager, json={"permission": "editor"})).status_code == 200
    assert (await c.get(node + "/groups", headers=manager)).json()["grants"][0][
        "source_name"
    ] == "Reports"
    assert (await c.put(path, headers=peer, json={"permission": "editor"})).status_code == 403

    async def shared():
        return (await c.get("/api/library/items?view=shared", headers=peer)).json()["items"]

    assert (await shared())[0]["can_delete"] is False
    assert (await c.patch(node, headers=peer, json={"name": "Edited"})).status_code == 200
    members.remove(gid, uid)
    assert not await shared()
    members.add(gid, uid)
    assert (
        await c.put(
            node + "/shares",
            headers=owner,
            json={"username": "space_reader", "permission": "viewer"},
        )
    ).status_code == 200
    groups.update(gid, enabled=False)
    assert (await shared())[0]["can_edit"] is False
    assert (await c.put(path, headers=owner, json={"permission": "editor"})).status_code == 400
    groups.update(gid, enabled=True)
    assert len(await shared()) == 2
    assert (await c.put(path, headers=manager, json={"permission": None})).status_code == 200
    assert len(await shared()) == 1


async def test_role_link_lifecycle(space):
    c, _, owner, manager, peer, uid, root, node = space
    path = node + "/invitation"

    async def issue(auth, role="editor"):
        result = await c.put(path, headers=auth, json={"permission": role, "days": 1})
        assert result.status_code == 200, result.text
        assert result.headers["cache-control"] == "no-store"
        return {"token": result.json()["token"]}

    async def submit(token, action="accept"):
        return await c.post(path + "/" + action, headers=peer, json=token)

    assert (await c.put(path, headers=manager, json={"permission": "admin"})).status_code == 422
    old = await issue(manager)
    preview = await submit(old, "preview")
    assert preview.json()["name"] == "Drafts" and "item" not in preview.json()
    assert not (await c.get("/api/library/items?view=shared", headers=peer)).json()["items"]
    assert (await c.get(path, headers=peer)).status_code == 403
    assert "token" not in (await c.get(path, headers=owner)).json()
    with patch("octop.infra.db.repos.library.now_ts", return_value=int(time.time()) + 86402):
        assert (await submit(old)).status_code == 404
    current = await issue(owner)
    assert (await submit(old)).status_code == 404
    assert (
        await c.post(root + "/invitation/accept", headers=peer, json=current)
    ).status_code == 404
    for _ in range(2):
        joined = await submit(current)
        assert joined.status_code == 200, joined.text
        assert joined.json()["item"]["can_edit"]
    assert (await c.delete(node + "/shares/" + str(uid), headers=manager)).status_code == 204
    assert (await submit(current)).status_code == 404
    next_link = await issue(manager, "viewer")
    assert not (await submit(next_link)).json()["item"]["can_edit"]
    assert (await c.delete(path, headers=owner)).status_code == 204
    assert (await submit(next_link)).status_code == 404
    assert len((await c.get("/api/library/items?view=shared", headers=peer)).json()["items"]) == 1
    final = await issue(manager)
    await c.put(
        root + "/shares", headers=owner, json={"username": "space_manager", "permission": "editor"}
    )
    assert (await submit(final)).status_code == 404


async def test_library_access_docs(env):
    _, server, _ = env
    paths = build_app(server).openapi()["paths"]
    for suffix, methods in {
        "groups": ["get"],
        "groups/{group_id}": ["put"],
        "invitation": ["get", "put", "delete"],
        "invitation/preview": ["post"],
        "invitation/accept": ["post"],
    }.items():
        for method in methods:
            op = paths["/api/library/items/{item_id}/" + suffix][method]
            assert op["summary"]
            if method in ("post", "put"):
                assert "$ref" in op["requestBody"]["content"]["application/json"]["schema"]
