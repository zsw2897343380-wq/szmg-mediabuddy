"""Task audience is independent of permission to access the project."""

import pytest

from tests.support.auth import create_user


@pytest.mark.asyncio
async def test_task_audience(env_with_provider):
    client, _, admin = env_with_provider
    owner, peer, other = [
        await create_user(client, admin, username=name)
        for name in ("task_owner", "task_peer", "task_other")
    ]
    project = await client.post(
        "/api/agents", headers=owner, json={"name": "Brief", "kind": "project"}
    )
    pid = project.json()["agent_id"]
    members = f"/api/projects/{pid}/members"
    tasks = f"/api/agents/{pid}/threads"
    task = await client.post(tasks + "?rebind=false", headers=owner)
    tid = task.json()["thread_id"]
    share = f"/api/projects/{pid}/tasks/{tid}/members"
    path = tasks + "/" + tid

    async def invite(name):
        assert (
            await client.put(members, headers=owner, json={"username": name, "role": "editor"})
        ).status_code == 204

    async def access(user, allowed):
        listed = (await client.get(tasks, headers=user)).json()
        assert (tid in [r["thread_id"] for r in listed]) == allowed
        assert (await client.get(path + "/history", headers=user)).status_code == (
            200 if allowed else 403
        )

    await invite("task_peer")
    await invite("task_other")
    ids = {r["username"]: r["user_id"] for r in (await client.get(members, headers=owner)).json()}
    selected = {"user_ids": [ids["task_peer"]]}
    await access(peer, False)
    assert (await client.put(share, headers=owner, json=selected)).status_code == 204
    await access(peer, True)
    await access(other, False)
    assert (await client.get(tasks, headers=owner)).json()[0]["recipient_ids"] == selected[
        "user_ids"
    ]
    assert (
        await client.put(share, headers=peer, json={"user_ids": [ids["task_other"]]})
    ).status_code == 403
    assert (await client.patch(path, headers=peer, json={"contributed": True})).status_code == 403
    assert (
        await client.delete(members, headers=owner, params={"username": "task_peer"})
    ).status_code == 204
    assert (await client.put(share, headers=owner, json=selected)).status_code == 400
    await invite("task_peer")
    await access(peer, False)
    await access(other, False)
    assert (await client.put(share, headers=owner, json=selected)).status_code == 204
    assert (await client.patch(path, headers=owner, json={"contributed": True})).is_success
    await access(other, True)
    assert (await client.put(share, headers=owner, json=selected)).status_code == 204
    await access(other, False)
    assert (await client.patch(path, headers=owner, json={"contributed": False})).is_success
    await access(peer, False)
