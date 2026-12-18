from tests.support.auth import create_user


async def test_revisions(env_with_provider):
    client, server, admin = env_with_provider
    owner = await create_user(client, admin, username="revision_owner")
    file = (
        await client.post(
            "/api/library/files",
            headers=owner,
            files={"file": ("draft.md", b"before", "text/markdown")},
        )
    ).json()["id"]
    root = "/api/library/versions/" + file

    async def history():
        return (await client.get(root, headers=owner)).json()["versions"]

    first = (await history())[0]["version_id"]
    assert (await client.get(root, headers=admin)).status_code == 404
    data = {"base": first, "text": "after"}
    saved = await client.post(root, headers=owner, json=data)
    assert saved.status_code == 201, saved.text
    second = saved.json()["version_id"]
    assert (await client.post(root, headers=owner, json=data)).status_code == 409
    assert (
        await client.get("/api/library/items/" + file + "/file", headers=owner)
    ).content == b"after"
    diff = await client.get(
        root + "/compare", headers=owner, params={"base": first, "other": second}
    )
    assert "+after" in diff.json()["diff"]
    assert (
        await client.post(root, headers=owner, json={"base": second, "restore": first})
    ).status_code == 201
    assert (
        await client.get("/api/library/items/" + file + "/file", headers=owner)
    ).content == b"before"
    assert (
        await client.get(root + "/file", headers=owner, params={"version": second})
    ).content == b"after"
    versions = await history()
    assert [v["revision"] for v in versions] == [3, 2, 1]
    assert (
        await client.post(
            root + "/upload",
            headers=owner,
            data={"base": versions[0]["version_id"]},
            files={"file": ("draft.md", b"third", "text/markdown")},
        )
    ).status_code == 201

    latest = (await history())[0]["version_id"]
    patch = {"base": latest, "before": "third", "after": "revised"}
    preview = await client.post(
        "/api/library/drafts/" + file + "/propose", headers=owner, json=patch
    )
    assert preview.json()["line"] == 1
    assert (await history())[0]["version_id"] == latest
    assert (await client.post(root + "/confirm", headers=owner, json=patch)).status_code == 201
    assert (await client.post(root + "/confirm", headers=owner, json=patch)).status_code == 409
    from octop.infra.auth.agent_access import agent_request_allowed

    assert not agent_request_allowed("POST", root + "/confirm")

    long_text = "前言" * 12000 + "\n远处的帆船驶入了蓝湾。"
    response = await client.post(
        "/api/library/drafts", headers=owner, json={"title": "log", "content": long_text}
    )
    key = response.json()["id"]
    url = "/api/library/drafts/" + key
    start = (await client.get(url, headers=owner)).json()
    assert start["next_offset"] == 20000
    end = (
        await client.get(
            url, headers=owner, params={"version_id": start["version_id"], "offset": 20000}
        )
    ).json()
    assert start["content"] + end["content"] == long_text
    assert (await client.get(url, headers=owner, params={"paragraph": 2})).json()[
        "content"
    ] == "远处的帆船驶入了蓝湾。"

    query = "/api/library/search?q=帆船"
    (hit,) = (await client.get(query, headers=owner)).json()
    assert hit["paragraph"] == 2 and hit["offset"] > 20000 and "蓝湾" in hit["snippet"]
    assert (await client.get(query, headers=admin)).json() == []
    assert (await client.get(query + "&scope=shared", headers=owner)).json() == []
    assert (await client.get(query + "&extension=docx", headers=owner)).json() == []
    assert (await client.get(query + "&author=other", headers=owner)).json() == []
    assert (await client.get(query + "&since=9999999999", headers=owner)).json() == []
    assert (await client.delete("/api/library/items/" + key, headers=owner)).status_code == 204
    assert (await client.get(query, headers=owner)).json() == []
    await client.post("/api/library/items/" + key + "/restore", headers=owner)
    assert (await client.get(query, headers=owner)).json()[0]["id"] == key

    params = {"q": "哪些船只抵达港口", "terms": "帆船|靠岸", "semantic": "true"}
    assert (await client.get("/api/library/search", headers=owner, params=params)).json()[0][
        "id"
    ] == key
    assert (await client.get("/api/library/search", headers=admin, params=params)).json() == []


def test_related_position(monkeypatch):
    from octop.infra.library.search import related

    monkeypatch.setattr(
        "octop.infra.library.search.embed_texts",
        lambda model, texts: [[1.0, 0.0] if "帆船" in texts[0] else [0.0, 1.0]],
    )
    assert related("x" * 480 + "帆船", "船只", "", "local", [1.0, 0.0]) == (0.94, 300, "embedding")
    assert related("天气", "船只", "", "local", [1.0, 0.0])[0] == 0


async def test_filing(env_with_provider):
    client, _, admin = env_with_provider
    user = await create_user(client, admin, username="organizer")
    folder = (
        await client.post("/api/library/folders", headers=user, json={"name": "蓝湾"})
    ).json()["id"]
    for name in ("a", "b"):
        key = (
            await client.post(
                "/api/library/drafts",
                headers=user,
                json={"title": name, "content": "蓝湾采访计划。"},
            )
        ).json()["id"]
    url = "/api/library/organize/" + key
    assert (await client.get(url, headers=admin)).status_code == 404
    preview = (await client.get(url, headers=user)).json()
    assert (
        preview["summary"] == "蓝湾采访计划。"
        and preview["target"] == folder
        and preview["duplicates"]
    )
    preview["tags"] = "沿海新闻"
    query = "/api/library/search?q=沿海新闻"
    assert (await client.get(query, headers=user)).json() == []
    assert (await client.post(url, headers=user, json=preview)).status_code == 204
    assert (await client.get(query, headers=user)).json()[0]["id"] == key
    assert (await client.get(url, headers=user)).json()["parent"] == folder
    assert (await client.post(url, headers=user, json=preview)).status_code == 409


async def test_tree_import(env_with_provider):
    client, _, admin = env_with_provider
    user = await create_user(client, admin, username="tree_importer")

    async def post(path, commit=False):
        return await client.post(
            "/api/library/organize/import/tree",
            headers=user,
            data={"path": path, "commit": str(commit)},
            files={"file": ("draft.txt", b"imported-tree")},
        )

    path = "weekly/notes/draft.txt"
    assert (await post("../escape/file", True)).status_code == 400
    assert not (await post(path)).json()["conflict"]
    query = "/api/library/search?q=imported-tree"
    assert not (await client.get(query, headers=user)).json()
    key = (await post(path, True)).json()["item_id"]
    assert (await post(path)).json()["conflict"]
    assert (await post(path, True)).status_code == 409
    assert (await post("elsewhere/a.txt")).json()["duplicates"] == ["draft.txt"]
    result = (await client.get("/api/library/organize/" + key, headers=user)).json()
    assert any(
        f["name"] == "weekly/notes" and f["id"] == result["parent"] for f in result["folders"]
    )
