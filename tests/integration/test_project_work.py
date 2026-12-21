import pytest

from tests.support.auth import create_user


@pytest.fixture
async def work(env_with_provider):
    c, _, admin = env_with_provider
    owner, editor, viewer, other = [
        await create_user(c, admin, username=n) for n in ("chief", "writer", "reader", "other")
    ]
    pid = (
        await c.post("/api/agents", headers=owner, json={"name": "News", "kind": "project"})
    ).json()["agent_id"]
    root = "/api/projects/" + pid
    for name, role in [("writer", "editor"), ("reader", "viewer")]:
        assert (
            await c.put(root + "/members", headers=owner, json={"username": name, "role": role})
        ).status_code == 204
    return c, owner, editor, viewer, other, pid, root


async def test_invite_candidates(work):
    c, owner, editor, viewer, other, _, root = work
    url = root + "/members/candidates"
    rows = (await c.get(url, headers=owner)).json()
    assert "other" in {row["username"] for row in rows}
    assert all(
        set(row) == {"username", "display_name"} and row["username"] != "chief" for row in rows
    )
    for actor in (editor, viewer, other):
        assert (await c.get(url, headers=actor)).status_code == 403


async def test_asset_tree(work):
    c, owner, editor, viewer, other, pid, root = work
    path = root + "/assets"
    folder = path + "/folders"
    for h in (editor, viewer, other):
        assert (await c.post(folder, headers=h, json={"name": "day"})).status_code == 403
    assert (await c.post(folder, headers=owner, json={"name": "day"})).status_code == 204
    parent = (await c.get(folder, headers=owner)).json()[0]["id"]
    assert (
        await c.patch(path + "/" + parent, headers=owner, json={"name": "day", "parent_id": parent})
    ).status_code == 400
    for status in [204, 409]:
        response = await c.post(
            path + "/upload",
            headers=owner,
            data={"parent_id": parent},
            files={"file": ("note.md", b"news")},
        )
        assert response.status_code == status, response.text
    (doc,) = (await c.get(root + "/library", headers=editor, params={"parent_id": parent})).json()[
        "items"
    ]
    key = doc["id"]
    assert doc["project_owned"]
    assert (await c.get(root + "/library/" + key + "/reference", headers=editor)).json()[
        "content"
    ] == "news"
    assert (await c.get(root + "/library/" + key + "/reference", headers=viewer)).status_code == 403
    assert (await c.delete(path + "/" + parent, headers=owner)).status_code == 400
    assert (
        await c.patch(path + "/" + key, headers=owner, json={"name": "final.md"})
    ).status_code == 204
    assert (
        await c.get("/api/library/versions/" + key, headers=owner, params={"project_id": pid})
    ).json()["name"] == "final.md"
    assert (await c.delete(path + "/" + parent, headers=owner)).status_code == 204
    assert (await c.delete(path + "/" + key, headers=editor)).status_code == 403
    assert (await c.delete(path + "/" + key, headers=owner)).status_code == 204
    assert (await c.get(root + "/library/" + key + "/download", headers=owner)).status_code == 404


async def test_task_assignment(work):
    c, owner, editor, viewer, other, pid, root = work
    tasks = f"/api/agents/{pid}/threads"
    tid = (await c.post(tasks + "?rebind=false", headers=owner)).json()["thread_id"]
    path = root + "/tasks/" + tid + "/work"
    assert (await c.get(path, headers=editor)).status_code == 403
    state = (await c.get(path, headers=owner)).json()
    ids = {m["username"]: m["user_id"] for m in state["members"]}

    async def change(h, rev, action="assign", **kw):
        return (
            await c.post(path, headers=h, json={"action": action, "revision": rev, **kw})
        ).status_code

    assert await change(owner, 0, lead=ids["reader"]) == 400
    assert await change(owner, 0, lead=ids["writer"]) == 204
    assert await change(owner, 0, lead=ids["chief"]) == 409
    assert (await c.get(tasks, headers=editor)).json()[0]["task_editor"]
    assert (await c.get(path, headers=other)).status_code == 403
    assert (
        await change(editor, 1, lead=ids["chief"], collaborators=[ids["writer"]], note="handover")
        == 204
    )
    assert await change(editor, 2, lead=ids["writer"]) == 403
    assert await change(editor, 2, "brief", note="interview") == 204
    state = (await c.get(path, headers=editor)).json()
    assert state["brief"] == "interview" and state["events"][1]["action"] == "transfer"
    feed = root + "/events?category=task"
    assert not (await c.get(feed, headers=viewer)).json()["items"]
    actions = (await c.get(feed, headers=editor)).json()["items"]
    assert [x["action"] for x in actions] == ["brief", "transfer", "assign"]
    assert "interview" not in str(actions) and "handover" not in str(actions)
    assert await change(editor, 3, "leave") == 204
    assert not (await c.get(feed, headers=editor)).json()["items"]
    assert (await c.get(path, headers=editor)).status_code == 403
    assert (
        await c.put(
            root + "/tasks/" + tid + "/members", headers=owner, json={"user_ids": [ids["writer"]]}
        )
    ).status_code == 204
    assert not (await c.get(path, headers=editor)).json()["can_edit"]
    assert await change(editor, 4, "brief", note="no") == 403
    assert await change(owner, 4, lead=ids["writer"]) == 204
    assert (
        await c.delete(root + "/members", headers=owner, params={"username": "writer"})
    ).status_code == 204
    assert (await c.get(path, headers=owner)).json()["lead"] is None


async def test_version_review(work):
    c, owner, writer, viewer, other, pid, root = work
    tasks = f"/api/agents/{pid}/threads"
    tid = (await c.post(tasks + "?rebind=false", headers=owner)).json()["thread_id"]
    path = root + "/tasks/" + tid + "/work"
    state = (await c.get(path, headers=owner)).json()
    ids = {m["username"]: m["user_id"] for m in state["members"]}
    assert (
        await c.post(
            path, headers=owner, json={"revision": 0, "action": "assign", "lead": ids["writer"]}
        )
    ).status_code == 204
    assert (
        await c.post(root + "/assets/upload", headers=owner, files={"file": ("brief.md", b"v1")})
    ).status_code == 204
    data = (await c.get(path, headers=writer)).json()
    key = data["files"][0]["id"]
    versions = "/api/library/versions/" + key + "?project_id=" + pid
    first = (await c.get(versions, headers=writer)).json()["versions"][0]["version_id"]

    async def review(h, action, revision, version=first, note=""):
        return (
            await c.post(
                path + "/review",
                headers=h,
                json={
                    "action": action,
                    "revision": revision,
                    "version_id": version,
                    "asset_id": key,
                    "reviewer": ids["chief"],
                    "note": note,
                },
            )
        ).status_code

    assert await review(writer, "submit", 1) == 204
    alerts = (await c.get(root + "/events?view=mine&category=review", headers=owner)).json()
    assert alerts["items"][0]["action"] == "submit"
    assert alerts["items"][0]["label"] == "brief.md · V1"
    assert not (await c.get(root + "/events?category=review", headers=viewer)).json()["items"]
    assert await review(writer, "final", 2) == 403
    assert await review(other, "final", 2) == 403
    assert await review(owner, "return", 2) == 400
    assert await review(owner, "return", 2, note="check source") == 204
    assert await review(writer, "submit", 3) == 400
    assert (await c.get(versions, headers=writer)).json()["editable"]
    second = (await c.post(versions, headers=writer, json={"base": first, "text": "v2"})).json()[
        "version_id"
    ]
    assert await review(writer, "submit", 3, second) == 204
    assert not (await c.get(versions, headers=writer)).json()["editable"]
    assert await review(owner, "final", 4, first) == 400
    assert await review(owner, "final", 4, second) == 204
    assert await review(owner, "return", 4, second, "stale") == 409
    assert await review(writer, "submit", 5, second) == 400
    assert (await c.delete(root + "/assets/" + key, headers=owner)).status_code == 409
    state = (await c.get(path, headers=writer)).json()
    assert [(e["action"], e["number"]) for e in state["reviews"]] == [
        ("final", 2),
        ("submit", 2),
        ("return", 1),
        ("submit", 1),
    ]
    assert state["reviews"][0]["actor"] == "chief"
    listing = (await c.get(tasks, headers=writer)).json()[0]
    assert listing["lead_name"] == "writer" and listing["review_status"] == "final"


async def test_project_discussion(work):
    c, owner, writer, viewer, other, pid, root = work
    path = root + "/discussions/project/" + pid
    members = (await c.get(path, headers=writer)).json()["members"]
    uid = next(m["user_id"] for m in members if m["username"] == "chief")
    assert (await c.get(path, headers=other)).status_code == 403
    assert (await c.post(path, headers=viewer, data={"body": "no"})).status_code == 403
    assert (
        await c.post(path, headers=writer, data={"body": "hi", "mentions": 999999})
    ).status_code == 400
    response = await c.post(
        path,
        headers=writer,
        data={"body": "hi", "mentions": uid},
        files={"file": ("brief.txt", b"brief")},
    )
    assert response.status_code == 204, response.text
    post = (await c.get(path, headers=viewer)).json()["comments"][0]
    assert post["mentions"] == ["chief"] and not post["can_resolve"]
    cid = post["comment_id"]
    url = path + "/" + cid
    assert (await c.get(url + "/attachment", headers=viewer)).content == b"brief"
    reply = {"parent": cid, "body": "ok"}
    assert (await c.post(path, headers=owner, data=reply)).status_code == 204
    assert (await c.patch(url, headers=writer, json={"resolved": True})).status_code == 204
    assert (await c.post(path, headers=owner, data=reply)).status_code == 400
    assert (await c.patch(url, headers=owner, json={"resolved": False})).status_code == 204
    assert (await c.delete(root + "/members?username=writer", headers=owner)).status_code == 204
    assert (await c.get(url + "/attachment", headers=writer)).status_code == 403
    assert (await c.get(path, headers=writer)).status_code == 403
    assert (await c.get(root + "/discussions", headers=writer)).status_code == 403
    (preview,) = (await c.get(root + "/discussions", headers=viewer)).json()
    assert preview["total"] == 2 and preview["preview"] == "ok" and preview["comment_id"] == cid
    assert "payload" not in preview


async def test_plan_discussion_scope(work):
    c, owner, writer, viewer, _, pid, root = work
    plan = (await c.post(root + "/plans", headers=owner, json={"title": "Draft"})).json()
    path = root + "/discussions/plan/" + plan["id"]
    assert (
        await c.post(
            path, headers=writer, data={"body": "update"}, files={"file": ("draft.md", b"v1")}
        )
    ).status_code == 204
    comment = (await c.get(path, headers=viewer)).json()["comments"][0]
    cid = comment["comment_id"]
    project = root + "/discussions/project/" + pid
    assert (await c.get(project, headers=owner)).json()["comments"] == []
    assert (await c.get(project + "/" + cid + "/attachment", headers=owner)).status_code == 404
    assert (
        await c.post(project, headers=owner, data={"parent": cid, "body": "no"})
    ).status_code == 400
    assert (
        await c.delete(root + "/plans/" + plan["id"] + "?version=1", headers=owner)
    ).status_code == 204
    assert (await c.get(path, headers=owner)).status_code == 404


async def test_version_comments(work):
    c, owner, writer, viewer, _, pid, root = work
    assert (
        await c.post(
            root + "/assets/upload",
            headers=owner,
            files={"file": ("news.md", b"headline\n\nsecond paragraph")},
        )
    ).status_code == 204
    asset = (await c.get(root + "/library", headers=owner)).json()["items"][0]["id"]
    versions = "/api/library/versions/" + asset + "?project_id=" + pid
    first = (await c.get(versions, headers=owner)).json()["versions"][0]["version_id"]
    base = root + "/discussions/version/"
    path = base + first
    assert (
        await c.post(path, headers=writer, data={"body": "wrong", "paragraph": 3})
    ).status_code == 400
    assert (
        await c.post(path, headers=writer, data={"body": "quote", "paragraph": 2})
    ).status_code == 204
    second = (await c.post(versions, headers=owner, json={"base": first, "text": "new"})).json()[
        "version_id"
    ]
    assert (await c.get(base + second, headers=viewer)).json()["comments"] == []
    old = (await c.get(path, headers=viewer)).json()
    assert old["text"] == "headline\n\nsecond paragraph"
    assert old["paragraphs"] == ["headline", "second paragraph"]
    comment = old["comments"][0]
    assert comment["excerpt"] == "second paragraph"
    (preview,) = (await c.get(root + "/discussions", headers=viewer)).json()
    assert (preview["asset_id"], preview["revision"], preview["paragraph"]) == (asset, 1, 2)
    assert (
        await c.post(
            base + second, headers=writer, data={"parent": comment["comment_id"], "body": "no"}
        )
    ).status_code == 400
    assert (await c.post(base + second, headers=writer, data={"body": "whole"})).status_code == 204
    assert (await c.get(base + second, headers=owner)).json()["comments"][0]["paragraph"] is None
    pid2 = (
        await c.post("/api/agents", headers=owner, json={"name": "Other", "kind": "project"})
    ).json()["agent_id"]
    assert (
        await c.get("/api/projects/" + pid2 + "/discussions/version/" + first, headers=owner)
    ).status_code == 404


async def test_version_anchor(work):
    import json

    c, owner, writer, viewer, _, pid, root = work
    text = "甲😀第一段\n第二段尾"
    await c.post(root + "/assets/upload", headers=owner, files={"file": ("a.md", text.encode())})
    asset = (await c.get(root + "/library", headers=owner)).json()["items"][0]["id"]
    versions = "/api/library/versions/" + asset + "?project_id=" + pid
    first = (await c.get(versions, headers=owner)).json()["versions"][0]["version_id"]
    path = root + "/discussions/version/" + first
    anchor = {
        "start": 3,
        "end": 10,
        "exact": "第一段\n第二段",
        "style": "underline",
        "color": "red",
    }
    data = {"anchor": json.dumps(anchor)}
    assert (await c.post(path, headers=viewer, data=data)).status_code == 403
    for delta in [{"start": 2}, {"end": 99}, {"color": "orange"}, {"exact": "错误"}]:
        assert (
            await c.post(path, headers=writer, data={"anchor": json.dumps(anchor | delta)})
        ).status_code == 400
    assert (await c.post(path, headers=writer, data=data)).status_code == 204
    members = (await c.get(path, headers=writer)).json()["members"]
    uid = next(m["user_id"] for m in members if m["username"] == "chief")
    response = await c.post(
        path,
        headers=writer,
        data=data | {"mentions": uid, "body": "review"},
        files={"file": ("note.txt", b"example")},
    )
    assert response.status_code == 204
    annotated = (await c.get(path, headers=viewer)).json()["comments"][1]
    assert annotated["mentions"] == ["chief"]
    download = path + "/" + annotated["comment_id"] + "/attachment"
    assert (await c.get(download, headers=viewer)).content == b"example"
    row = (await c.get(path, headers=viewer)).json()["comments"][0]
    assert row["anchor"] == anchor | {"prefix": "甲😀", "suffix": "尾"}
    cid = row["comment_id"]
    assert (await c.post(path, headers=writer, data=data | {"parent": cid})).status_code == 400
    assert (
        await c.post(path, headers=owner, data={"body": "reply", "parent": cid})
    ).status_code == 204
    assert (
        await c.patch(path + "/" + cid, headers=writer, json={"resolved": True})
    ).status_code == 204
    assert (
        await c.patch(path + "/" + cid, headers=viewer, json={"resolved": False})
    ).status_code == 403
    assert (
        await c.patch(path + "/" + cid, headers=owner, json={"resolved": False})
    ).status_code == 204
    second = (await c.post(versions, headers=owner, json={"base": first, "text": "new"})).json()[
        "version_id"
    ]
    assert (await c.get(root + "/discussions/version/" + second, headers=owner)).json()[
        "comments"
    ] == []
    assert (await c.get(path, headers=viewer)).json()["comments"][0]["anchor"] == row["anchor"]


async def test_project_feed(work):
    c, owner, writer, viewer, other, pid, root = work
    url = root + "/events"
    assert (await c.get(url, headers=other)).status_code == 403
    assert (await c.get(url + "?view=audit", headers=writer)).status_code == 403
    assert (
        await c.patch("/api/agents/" + pid, headers=owner, json={"name": "New title"})
    ).status_code == 200
    assert (
        await c.post(root + "/assets/upload", headers=owner, files={"file": ("news.md", b"secret")})
    ).status_code == 204
    assert (
        await c.post(
            root + "/plans", headers=writer, json={"title": "Plan", "description": "secret"}
        )
    ).is_success
    audit = (await c.get(url + "?view=audit", headers=owner)).json()
    assert "secret" not in str(audit)
    assert [x["category"] for x in audit["items"]] == ["plan", "file", "config", "member", "member"]
    assert audit["items"][2]["label"] == "name"
    plan_id = audit["items"][0]["target"]
    assert (await c.get(root + "/plans/" + plan_id, headers=viewer)).json()["title"] == "Plan"
    assert (await c.get(root + "/plans/" + plan_id, headers=other)).status_code == 403
    feed = (await c.get(url + "?limit=1&offset=1", headers=viewer)).json()
    assert feed["total"] == 5 and feed["items"][0]["filename"] == "news.md" and feed["unread"] == 4
    assert (await c.get(url + "?category=config", headers=writer)).json()["items"][0]["label"] == ""
    discussion = root + "/discussions/project/" + pid
    uid = next(
        m["user_id"]
        for m in (await c.get(discussion, headers=writer)).json()["members"]
        if m["username"] == "reader"
    )
    assert (
        await c.post(discussion, headers=writer, data={"body": "secret", "mentions": uid})
    ).status_code == 204
    mine = (await c.get(url + "?view=mine", headers=viewer)).json()
    assert mine["unread"] == 5 and "secret" not in str(mine)
    event = mine["items"][0]
    assert event["comment_id"] and event["direct"]
    assert (await c.post(url + "/read", headers=other, json={})).status_code == 403
    for _ in range(2):
        assert (
            await c.post(url + "/read", headers=viewer, json={"event_id": event["event_id"]})
        ).status_code == 204
    assert (await c.get(url + "?view=unread", headers=viewer)).json()["total"] == 4
    assert (await c.post(url + "/read", headers=viewer, json={})).status_code == 204
    assert (await c.get(url, headers=viewer)).json()["unread"] == 0
    assert (await c.get(url, headers=owner)).json()["unread"] == 2
    await c.delete(root + "/members", headers=owner, params={"username": "reader"})
    assert (await c.get(url, headers=viewer)).status_code == 403


async def test_project_events_openapi(env):
    from octop.api.app import build_app

    _, server, _ = env
    paths = build_app(server).openapi()["paths"]
    for suffix, method in [("events", "get"), ("events/read", "post"), ("plans/{plan_id}", "get")]:
        op = paths["/api/projects/{project_id}/" + suffix][method]
        assert op["summary"] and op["tags"]
        if method == "get":
            assert op["responses"]["200"]["content"]["application/json"]["schema"]["$ref"]
        else:
            assert op["requestBody"]["content"]["application/json"]["schema"]["$ref"]
