"""Conversation tool to real library, including project grants and private attribution."""

import json

from langgraph.config import var_child_runnable_config

from octop.api.app import build_app
from octop.infra.agents.octop_api import build_octop_api_tool
from octop.infra.auth.agent_access import OCTOP_API_USER_KEY
from octop.infra.db.repos.thread_messages import ThreadMessageInput
from octop.infra.library.live_references import BATCH_MARKER, refresh_references
from octop.infra.users.identity import User
from tests.support.auth import create_user, resolve_user_id

ROOT = "/api/library/drafts"


async def test_conversation_drafts(env_with_provider):
    client, server, admin = env_with_provider
    owner = await create_user(client, admin, username="writer")
    uid = await resolve_user_id(client, admin, "writer")
    reader = await create_user(client, admin, username="reader")
    agent = (await client.post("/api/agents", headers=owner, json={"name": "Writer"})).json()[
        "agent_id"
    ]
    schema = build_app(server).openapi()
    assert schema["paths"][ROOT]["post"]["responses"]["201"]["content"]["application/json"][
        "schema"
    ]["$ref"].endswith("/DraftReceipt")
    services = server.services
    services.thread_repo.insert(
        thread_id="article",
        agent_id=agent,
        user_id=uid,
        channel_type="dashboard",
        session_key="article",
    )
    prompt = (
        "write"
        + BATCH_MARKER
        + "scope\n"
        + json.dumps(
            {
                "snapshots": [
                    {
                        "title": "Source",
                        "kind": "library",
                        "sourceId": "source",
                        "revisionId": "rev-old",
                        "paragraph": 3,
                        "offset": 155,
                        "fields": {"secret": "raw"},
                    }
                ]
            }
        )
    )

    def msg(role, content):
        return ThreadMessageInput(role, role, json.dumps({"data": {"content": content}}), 1)

    services.thread_message_repo.append_if_ready(
        "article",
        [
            msg("human", prompt),
            msg(
                "ai",
                [
                    {"type": "reasoning", "text": "private"},
                    {"type": "text", "text": "<think>hidden</think># Article\nBody"},
                ],
            ),
        ],
    )
    tool = build_octop_api_tool(services.repos)

    async def invoke(path, body=None, thread="article"):
        token = var_child_runnable_config.set(
            {"configurable": {OCTOP_API_USER_KEY: uid, "agent_id": agent, "thread_id": thread}}
        )
        try:
            out = json.loads(
                await tool.ainvoke(
                    {"path": path, "method": "POST" if body else "GET", "body": body}
                )
            )
            assert out["status"] == (201 if body else 200), out
            return out["body"]
        finally:
            var_child_runnable_config.reset(token)

    data = {"title": "Report", "folder": "News/2026"}
    receipt = await invoke(ROOT, data)
    assert receipt["source_count"] == 1
    services.thread_repo.insert(
        thread_id="followup",
        agent_id=agent,
        user_id=uid,
        channel_type="dashboard",
        session_key="followup",
    )
    assert (await invoke(ROOT + "?q=report", thread="followup"))[0]["id"] == receipt["id"]
    url = ROOT + "/" + receipt["id"]
    doc = await invoke(url, thread="followup")
    assert doc["thread_id"] == "article"
    first = await invoke(url + "?limit=10", thread="followup")
    second = await invoke(url + "?offset=10", thread="followup")
    assert first["truncated"] and not second["truncated"]
    assert first["content"] + second["content"] == doc["content"]
    citation = {
        "kind": "library",
        "title": doc["title"],
        "sourceId": doc["source_id"],
        "fields": {},
    }
    followup = (
        "Review"
        + BATCH_MARKER
        + "scope\n"
        + json.dumps({"allowWeb": False, "snapshots": [citation]})
    )
    refreshed = refresh_references(services, User(uid, "writer", "user", None), followup)
    snapshot = json.loads(refreshed.split("scope\n")[1])["snapshots"][0]
    assert doc["content"] in snapshot["fields"].values()
    assert doc["content"] == "# Article\nBody"
    assert doc["sources"] == [
        {
            "kind": "library",
            "title": "Source",
            "source_id": "source",
            "version_id": "rev-old",
            "offset": 155,
            "paragraph": 3,
        }
    ]
    assert doc["message_id"] == "ai"
    services.thread_message_repo.append_if_ready(
        "article",
        [
            ThreadMessageInput(f"later-{i}", "tool", '{"data":{"content":"later"}}', 2)
            for i in range(105)
        ],
    )
    temporary = await client.post(
        ROOT,
        headers=owner,
        json={
            "title": "Stream",
            "thread_id": "article",
            "message_id": "ui-generated",
            "content": doc["content"],
        },
    )
    recovered = await invoke(ROOT + "/" + temporary.json()["id"])
    assert recovered["message_id"] == "ai" and recovered["sources"] == doc["sources"]
    echoed = await invoke(ROOT, {"title": "Echo", "content": "# Article\n\nBody"})
    restored = await invoke(ROOT + "/" + echoed["id"])
    assert restored["content"] == doc["content"]
    assert restored["message_id"] == "ai"
    assert restored["sources"] == doc["sources"]
    revised = await invoke(ROOT, {"title": "Revision", "content": "# Article\nNew body"})
    changed = await invoke(ROOT + "/" + revised["id"])
    assert changed["content"] == "# Article\nNew body"
    assert not changed["sources"] and changed["message_id"] is None
    assert (
        await client.post(ROOT, headers=reader, json={**data, "thread_id": "article"})
    ).status_code == 403
    assert (
        await client.post(ROOT, headers=owner, json={**data, "content": "other"})
    ).status_code == 409
    copy = await invoke(ROOT, {**data, "copy_on_conflict": True})
    assert copy["name"] == "Report (2).md"
    saved = await invoke(ROOT, {"title": "Column", "new_project": "Monthly", "format": "docx"})
    project = saved["project_id"]
    assert {"id": project, "name": "Monthly", "can_save": True} in await invoke(ROOT + "/projects")
    body = {"title": "Issue", "project_id": project, "folder": "Editions/July", "format": "txt"}
    issue = await invoke(ROOT, body)
    private = await client.post(
        ROOT, headers=owner, json={"title": "Private", "folder": "Editions", "content": "secret"}
    )
    assert private.status_code == 403
    assert (await invoke(ROOT + "?project_id=" + project + "&q=Issue"))[0]["id"] == issue["id"]
    members = f"/api/projects/{project}/members"

    async def grant(role):
        resp = await client.put(members, headers=owner, json={"username": "reader", "role": role})
        assert resp.status_code == 204, resp.text

    await grant("editor")
    params = {"project_id": project}
    url = ROOT + "/" + saved["id"]
    assert (await client.get(url, headers=reader)).status_code == 404
    shared = (await client.get(url, headers=reader, params=params)).json()
    assert "Body" in shared["content"]
    assert not shared["thread_id"] and not shared["sources"]
    assert shared["source_id"] == f"project-library:{project}:{saved['id']}"
    assert (
        await client.post(ROOT, headers=reader, json={**body, "content": "denied"})
    ).status_code == 403
    await grant("viewer")
    assert (await client.get(url, headers=reader, params=params)).status_code == 403
    assert (
        await client.delete("/api/library/items/" + saved["id"], headers=owner)
    ).status_code == 204
    assert (await client.get(url, headers=owner, params=params)).status_code == 404
    assert not await invoke(ROOT + "?project_id=" + project + "&q=Column")
    for invalid, status in [
        ({}, 400),
        ({"content": "<think>x</think>"}, 400),
        ({"content": "x", "folder": "../path"}, 400),
        ({"project_id": project, "new_project": "bad"}, 422),
    ]:
        resp = await client.post(ROOT, headers=owner, json={"title": "Bad", **invalid})
        assert resp.status_code == status, resp.text
