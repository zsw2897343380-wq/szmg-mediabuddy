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
    assert await change(editor, 3, "leave") == 204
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
