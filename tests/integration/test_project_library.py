"""Bound files remain subject to both live membership and folder scope."""

import json

import pytest

from octop.api.app import build_app
from octop.api.routers.chat.models import ChatTurnBody
from octop.api.routers.chat.turn import prepare_dashboard_turn
from octop.infra.errors import OctopError
from octop.infra.library.live_references import BATCH_MARKER, refresh_references
from octop.infra.users.identity import User
from tests.support.auth import create_user, resolve_user_id


async def test_project_library_permissions_and_live_references(env_with_provider):
    client, server, admin = env_with_provider
    owner = await create_user(client, admin, username="bound_owner")
    member = await create_user(client, admin, username="bound_member")
    uid = await resolve_user_id(client, admin, "bound_member")
    from octop.infra.auth.agent_access import agent_request_allowed

    assert not agent_request_allowed("POST", "/api/projects/p/library/f/submit")
    actor = User(uid, "bound_member", "user", None)
    project = (
        await client.post(
            "/api/agents", headers=owner, json={"kind": "project", "name": "Shared docs"}
        )
    ).json()["agent_id"]
    base = f"/api/projects/{project}"
    root = base + "/library"

    async def role(value):
        result = await client.put(
            base + "/members", headers=owner, json={"username": "bound_member", "role": value}
        )
        assert result.status_code == 204, result.text

    async def upload(headers, name, parent=None):
        result = await client.post(
            "/api/library/files",
            headers=headers,
            data={"parent_id": parent} if parent else {},
            files={"file": (name, b"current", "text/plain")},
        )
        assert result.status_code == 201, result.text
        return result.json()["id"]

    folder = (
        await client.post("/api/library/folders", headers=owner, json={"name": "Shared"})
    ).json()["id"]
    private = await upload(owner, "private.txt")
    binding = root + "/" + folder
    for _ in range(2):
        assert (await client.put(binding, headers=owner)).status_code == 204
    file = await upload(owner, "notes.txt", folder)
    url = root + "/" + file
    assert (await client.get(root, headers=member)).status_code == 403
    await role("admin")
    own = await upload(member, "contribution.txt")
    assert (await client.post(root + "/" + private + "/submit", headers=member)).status_code == 404
    assert (await client.post(root + "/" + own + "/submit", headers=member)).status_code == 204
    asset = next(
        i for i in (await client.get(root, headers=member)).json()["items"] if i["project_owned"]
    )
    assert asset["id"] != own
    assert (await client.delete("/api/library/items/" + own, headers=member)).status_code == 204
    assert (await client.delete("/api/library/trash/" + own, headers=member)).status_code == 204
    await role("viewer")
    assert (
        await client.get(root + "/" + asset["id"] + "/download", headers=owner)
    ).content == b"current"
    assert (
        await client.get("/api/library/items/" + asset["id"] + "/file", headers=member)
    ).status_code == 404
    assert (await client.get(root, headers=member)).json()["can_manage"] is False
    assert [
        item["id"]
        for item in (await client.get(root, params={"parent_id": folder}, headers=member)).json()[
            "items"
        ]
    ] == [file]
    assert (await client.get(url + "/download", headers=member)).content == b"current"
    assert (await client.get(url + "/reference", headers=member)).status_code == 403
    assert (await client.get(root + "/" + private + "/download", headers=member)).status_code == 404
    assert (await client.get(f"/api/library/items/{file}/file", headers=member)).status_code == 404
    assert (await client.delete(binding, headers=member)).status_code == 403
    await role("editor")
    assert (await client.put(url, headers=member)).status_code == 403
    assert (await client.get(url + "/reference", headers=member)).json()["content"] == "current"
    prompt = (
        "Review"
        + BATCH_MARKER
        + "scope\n"
        + json.dumps(
            {
                "allowWeb": False,
                "snapshots": [
                    {
                        "kind": "project",
                        "sourceId": f"project-library:{project}:{file}",
                        "title": "old",
                        "fields": {"Content": "stale"},
                    }
                ],
            }
        )
    )

    def refresh():
        return refresh_references(server.services, actor, prompt)

    refreshed = refresh()
    assert "stale" not in refreshed and "current" in refreshed and "notes.txt" in refreshed
    assert refresh_references(server.services, actor, refreshed) == refreshed
    turn = ChatTurnBody.from_ws_payload({"text": prompt, "reference_only": True})
    prepared = await prepare_dashboard_turn(server, agent_id=project, user=actor, turn=turn)
    assert prepared.inbound_content[0].text == turn.text == refreshed
    move = f"/api/library/items/{file}/move"
    assert (await client.post(move, headers=owner, json={"parent_id": None})).is_success
    with pytest.raises(OctopError):
        refresh()
    assert (await client.post(move, headers=owner, json={"parent_id": folder})).is_success
    original = f"/api/library/items/{folder}"
    assert (await client.delete(original, headers=owner)).status_code == 204
    assert (await client.get(root, headers=member)).json()["items"] == [asset]
    with pytest.raises(OctopError):
        refresh()
    assert (await client.post(original + "/restore", headers=owner)).status_code == 200
    assert refresh() == refreshed
    assert (await client.delete(binding, headers=owner)).status_code == 204
    with pytest.raises(OctopError):
        refresh()
    assert (
        await client.get(f"/api/library/items/{file}/file", headers=owner)
    ).content == b"current"

    await role("admin")
    assert (await client.put(url, headers=member)).status_code == 404
    other = await upload(member, "admin.txt")
    assert (await client.put(root + "/" + other, headers=member)).status_code == 204
    assert (await client.put(url, headers=owner)).status_code == 204
    assert (
        await client.delete(base + "/members", headers=owner, params={"username": "bound_member"})
    ).status_code == 204
    assert (await client.get(url + "/download", headers=member)).status_code == 403
    assert [item["id"] for item in (await client.get(root, headers=owner)).json()["items"]] == [
        asset["id"],
        file,
    ]
    with pytest.raises(OctopError):
        refresh()
    assert (await client.delete(original, headers=owner)).status_code == 204
    assert (await client.delete("/api/library/trash/" + folder, headers=owner)).status_code == 204
    assert (await client.get(root, headers=owner)).json()["items"] == [asset]


async def test_project_library_docs(env):
    _, server, _ = env
    paths = build_app(server).openapi()["paths"]
    base = "/api/projects/{project_id}/library"
    for path, method in [
        (base, "get"),
        (base + "/{item_id}", "put"),
        (base + "/{item_id}", "delete"),
        (base + "/{item_id}/reference", "get"),
        (base + "/{item_id}/download", "get"),
        ("/api/library/trash/{item_id}", "delete"),
        ("/api/library/items/{item_id}/restore", "post"),
    ]:
        operation = paths[path][method]
        assert operation["summary"] and operation["tags"]
        if method == "get":
            assert operation["responses"]["200"]["content"]
