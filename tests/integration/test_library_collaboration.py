"""HTTP behavior for shared spaces, recent files, and safe file moves."""

from __future__ import annotations

import pytest

from tests.support.auth import create_user, resolve_user_id


@pytest.mark.asyncio
async def test_team_space_viewer_editor_and_revocation(env) -> None:
    client, _, admin = env
    alice = await create_user(client, admin, username="library-owner")
    bob = await create_user(client, admin, username="library-member")
    created = await client.post("/api/library/spaces", headers=alice, json={"name": "Team"})
    assert created.status_code == 201, created.text
    space = created.json()
    assert space["is_space"] and space["can_manage"] and space["can_edit"]
    space_id = space["id"]
    shares_url = f"/api/library/items/{space_id}/shares"
    candidates = shares_url + "/candidates"
    rows = (await client.get(candidates, headers=alice)).json()
    names = {row["username"] for row in rows}
    assert "library-member" in names and "library-owner" not in names
    shared = await client.put(
        shares_url, headers=alice, json={"username": "library-member", "permission": "viewer"}
    )
    assert shared.status_code == 200, shared.text
    assert shared.json()[0]["permission"] == "viewer"
    assert shared.json()[0]["username"] == "library-member"
    assert (await client.get(candidates, headers=bob)).status_code == 403
    assert (await client.get(shares_url, headers=bob)).status_code == 403
    assert (await client.get(shares_url, headers=admin)).status_code == 404

    spaces = (await client.get("/api/library/items", headers=bob, params={"view": "spaces"})).json()
    assert [item["id"] for item in spaces["items"]] == [space_id]
    listing = await client.get("/api/library/items", headers=bob, params={"parent_id": space_id})
    assert listing.status_code == 200
    assert listing.json()["can_write"] is False
    denied = await client.post(
        "/api/library/files",
        headers=bob,
        data={"parent_id": space_id},
        files={"file": ("draft.txt", b"draft")},
    )
    assert denied.status_code == 403
    upgraded = await client.put(
        shares_url, headers=alice, json={"username": "library-member", "permission": "editor"}
    )
    assert upgraded.status_code == 200
    assert len(upgraded.json()) == 1
    uploaded = await client.post(
        "/api/library/files",
        headers=bob,
        data={"parent_id": space_id},
        files={"file": ("draft.txt", b"draft")},
    )
    assert uploaded.status_code == 201, uploaded.text
    file = uploaded.json()
    assert file["owner_name"] == "library-owner"
    assert file["can_edit"] and not file["can_manage"]
    file_url = f"/api/library/items/{file['id']}/file"
    ref_url = f"/api/library/items/{file['id']}/reference"
    snapshot = await client.get(ref_url, headers=bob)
    assert snapshot.headers["cache-control"] == "no-store"
    assert snapshot.json() == {"title": "draft.txt", "content": "draft", "truncated": False}
    assert (await client.get(ref_url, headers=admin)).status_code == 404
    assert (await client.get(file_url, headers=alice)).content == b"draft"
    assert (await client.delete(f"/api/library/items/{space_id}", headers=bob)).status_code == 403
    member_id = await resolve_user_id(client, admin, "library-member")
    item = f"/api/library/items/{file['id']}"
    direct = item + "/shares"
    grant = {"username": "library-member", "permission": "viewer"}
    sources = (await client.put(direct, headers=alice, json=grant)).json()
    assert {(r["source_id"], r["permission"]) for r in sources} == {
        (space_id, "editor"),
        (file["id"], "viewer"),
    }
    assert (await client.patch(item, headers=bob, json={"name": "edit.txt"})).status_code == 200
    assert (await client.delete(f"{direct}/{member_id}", headers=alice)).status_code == 204
    assert (await client.get(direct, headers=alice)).json()[0]["source_name"] == "Team"
    assert (await client.put(shares_url, headers=alice, json=grant)).status_code == 200
    assert (await client.patch(item, headers=bob, json={"name": "blocked.txt"})).status_code == 403
    assert (await client.delete(item, headers=bob)).status_code == 403
    assert (await client.get(ref_url, headers=bob)).json()["title"] == "edit.txt"
    assert (await client.delete(f"{shares_url}/{member_id}", headers=alice)).status_code == 204
    assert (await client.get(ref_url, headers=bob)).status_code == 404
    assert (await client.get(file_url, headers=bob)).status_code == 404
    assert (await client.get("/api/library/items", headers=bob, params={"view": "spaces"})).json()[
        "total"
    ] == 0


@pytest.mark.asyncio
async def test_recent_favorites_location_and_usage_are_actor_scoped(env) -> None:
    client, _, admin = env
    alice = await create_user(client, admin, username="library-owner")
    bob = await create_user(client, admin, username="library-reader")
    private = (
        await client.post("/api/library/folders", headers=alice, json={"name": "Private strategy"})
    ).json()
    file = (
        await client.post(
            "/api/library/files",
            headers=alice,
            data={"parent_id": private["id"]},
            files={"file": ("shared.txt", b"shared")},
        )
    ).json()
    item_url = f"/api/library/items/{file['id']}"
    assert (
        await client.put(
            f"{item_url}/shares",
            headers=alice,
            json={"username": "library-reader", "permission": "viewer"},
        )
    ).status_code == 200
    visible = (
        await client.get("/api/library/items", headers=bob, params={"view": "shared"})
    ).json()
    assert visible["items"][0]["parent_name"] == ""
    assert "Private strategy" not in str(visible)
    assert (await client.get("/api/library/items", headers=bob, params={"view": "recent"})).json()[
        "total"
    ] == 0
    assert (await client.post(f"{item_url}/visit", headers=bob)).status_code == 204
    assert (await client.patch(item_url, headers=bob, json={"favorite": True})).status_code == 200
    for view in ("recent", "favorites"):
        rows = (await client.get("/api/library/items", headers=bob, params={"view": view})).json()
        assert rows["total"] == 1 and rows["items"][0]["id"] == file["id"]
        assert (
            await client.get("/api/library/items", headers=alice, params={"view": view})
        ).json()["total"] == 0
    own_usage = (await client.get("/api/library/usage", headers=alice)).json()
    assert own_usage == {"used_bytes": 6, "file_count": 1, "folder_count": 1}
    assert (await client.get("/api/library/usage", headers=bob)).json()["used_bytes"] == 0
    assert (await client.post(f"{item_url}/visit", headers=admin)).status_code == 404
    assert (await client.get("/api/library/usage")).status_code == 401


@pytest.mark.asyncio
async def test_move_and_type_filters_keep_file_identity(env) -> None:
    client, _, auth = env
    folder = (
        await client.post("/api/library/folders", headers=auth, json={"name": "Reports"})
    ).json()
    file = (
        await client.post(
            "/api/library/files", headers=auth, files={"file": ("report.txt", b"report")}
        )
    ).json()
    await client.post("/api/library/files", headers=auth, files={"file": ("picture.png", b"png")})
    documents = (
        await client.get("/api/library/items", headers=auth, params={"file_type": "document"})
    ).json()
    assert [item["id"] for item in documents["items"]] == [file["id"]]
    moved = await client.post(
        f"/api/library/items/{file['id']}/move", headers=auth, json={"parent_id": folder["id"]}
    )
    assert moved.status_code == 200, moved.text
    assert moved.json()["id"] == file["id"] and moved.json()["parent_id"] == folder["id"]
    assert (
        await client.get(f"/api/library/items/{file['id']}/file", headers=auth)
    ).content == b"report"
    cycle = await client.post(
        f"/api/library/items/{folder['id']}/move", headers=auth, json={"parent_id": folder["id"]}
    )
    assert cycle.status_code == 400
    root = await client.post(
        f"/api/library/items/{file['id']}/move", headers=auth, json={"parent_id": None}
    )
    assert root.status_code == 200 and root.json()["parent_id"] is None


@pytest.mark.asyncio
async def test_invalid_share_inputs_do_not_create_access(env) -> None:
    client, _, auth = env
    folder = (
        await client.post("/api/library/folders", headers=auth, json={"name": "Protected"})
    ).json()
    url = f"/api/library/items/{folder['id']}/shares"
    invalid = await client.put(url, headers=auth, json={"username": "admin", "permission": "owner"})
    assert invalid.status_code == 422
    missing = await client.put(
        url, headers=auth, json={"username": "missing-account", "permission": "viewer"}
    )
    assert 400 <= missing.status_code < 500
    assert (await client.get(url, headers=auth)).json() == []
    assert (
        await client.put(url, json={"username": "admin", "permission": "viewer"})
    ).status_code == 401
