"""Project lifecycle and account-specific catalog behavior."""

from octop.api.app import build_app
from tests.support.auth import create_user


async def test_archive_permissions_and_events(env_with_provider):
    client, server, admin = env_with_provider
    paths = build_app(server).openapi()["paths"]
    for action in ("archive", "pin"):
        operation = paths["/api/projects/{project_id}/" + action]["put"]
        assert operation["summary"] and "204" in operation["responses"]
        assert "$ref" in operation["requestBody"]["content"]["application/json"]["schema"]
    owner = await create_user(client, admin, username="archive_owner")
    peer = await create_user(client, admin, username="archive_peer")
    result = await client.post(
        "/api/agents", headers=owner, json={"name": "Archive", "kind": "project"}
    )
    pid = result.json()["agent_id"]
    agent = f"/api/agents/{pid}"
    base = f"/api/projects/{pid}"

    async def archive(auth, value):
        return (
            await client.put(base + "/archive", headers=auth, json={"archived": value})
        ).status_code

    async def grant(role):
        result = await client.put(
            base + "/members", headers=owner, json={"username": "archive_peer", "role": role}
        )
        assert result.status_code == 204

    assert (
        await client.post(base + "/plans", headers=owner, json={"title": "Keep me"})
    ).status_code == 201
    assert (
        await client.post(
            base + "/assets/upload", headers=owner, files={"file": ("draft.md", b"before")}
        )
    ).status_code == 204
    asset = (await client.get(base + "/library", headers=owner)).json()["items"][0]["id"]
    versions = f"/api/library/versions/{asset}?project_id={pid}"
    first = (await client.get(versions, headers=owner)).json()["versions"][0]["version_id"]
    cron = server.services.cron_repo
    cron.create(
        cron_id="scheduled",
        agent_id=pid,
        user_id=server.services.agent_repo.get(pid).user_id,
        trigger="daily",
        prompt="daily",
        session_key="schedule",
    )
    await grant("admin")
    assert (await client.put(base + "/pin", headers=peer, json={"pinned": True})).status_code == 204
    assert (await client.get(agent, headers=peer)).json()["project_pin"]
    assert not (await client.get(agent, headers=owner)).json()["project_pin"]
    assert await archive(peer, True) == 204
    assert await archive(peer, True) == 204
    assert (await client.get(agent, headers=owner)).json()["archived"]
    assert (await client.post(agent + "/read", headers=owner)).status_code == 204
    assert (await client.get(versions, headers=owner)).json()["editable"] is False
    assert (
        await client.post(versions, headers=owner, json={"base": first, "text": "blocked"})
    ).status_code == 403
    assert (
        await client.get(base + "/library/" + asset + "/download", headers=peer)
    ).content == b"before"
    assert (await client.delete(base + "/assets/" + asset, headers=owner)).status_code == 403
    plans = (await client.get(base + "/plans", headers=owner)).json()["items"]
    assert plans[0]["title"] == "Keep me" and not plans[0]["can_edit"]
    assert (await client.get(base + "/discussions/project/" + pid, headers=owner)).json()[
        "writable"
    ] is False
    assert (await client.get(agent + "/threads", headers=owner)).status_code == 200
    for path, body in [
        (base + "/plans", {"title": "blocked"}),
        (agent + "/threads", {}),
        (agent + "/cron", {}),
        (agent + "/stop", {}),
    ]:
        assert (await client.post(path, headers=owner, json=body)).status_code == 403
    assert (await client.patch(agent, headers=owner, json={"name": "blocked"})).status_code == 403
    assert (await client.delete(agent, headers=owner)).status_code == 403
    assert (
        await client.post(
            base + "/discussions/project/" + pid, headers=owner, data={"body": "blocked"}
        )
    ).status_code == 403
    assert (
        await client.delete(base + "/members?username=archive_peer", headers=owner)
    ).status_code == 403
    assert cron.claim_run("scheduled", owner="test", lease_seconds=60, force=True) is None
    assert await archive(owner, False) == 204
    assert (
        await client.post(versions, headers=owner, json={"base": first, "text": "after"})
    ).is_success
    assert cron.claim_run("scheduled", owner="test", lease_seconds=60)
    assert (
        await client.post(base + "/plans", headers=owner, json={"title": "Restored"})
    ).status_code == 201
    await grant("editor")
    assert await archive(peer, True) == 403
    assert await archive(owner, True) == 204
    assert await archive(peer, False) == 403
    assert await archive(admin, False) == 204
    assert not server.services.agent_repo.get(pid).archived
    assert (
        await client.delete(base + "/members?username=archive_peer", headers=peer)
    ).status_code == 204
    assert (await client.get(agent, headers=peer)).status_code == 403
    assert (await client.put(base + "/pin", headers=peer, json={"pinned": True})).status_code == 403
    await grant("viewer")
    assert not (await client.get(agent, headers=peer)).json()["project_pin"]
    feed = (await client.get(base + "/events?view=audit&category=config", headers=owner)).json()
    assert [x["action"] for x in feed["items"]] == ["restore", "archive", "restore", "archive"]
