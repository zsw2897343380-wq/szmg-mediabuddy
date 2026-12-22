"""First Scene audiences with independent publication and bulk membership."""

from __future__ import annotations

from tests.support.auth import create_user

ROOT = "/api/admin/chat-starters/lists"


async def test_crud_and_access(env_with_provider):
    c, server, admin = env_with_provider
    other = await create_user(c, admin, username="ordinary")
    assert (await c.get(ROOT, headers=other)).status_code == 403
    res = await c.post(ROOT, headers=admin, json={"name": "News"})
    assert res.status_code == 201, res.text
    wid = res.json()
    url = ROOT + "/" + wid
    members = url + "/members"
    assert (
        await c.post(
            members + "?revision=1", headers=admin, json={"mobile": "13800138000", "name": "Editor"}
        )
    ).status_code == 204
    page = (await c.post(members + "/search", json={"q": "8000"}, headers=admin)).json()
    assert page["total"] == 1 and page["items"][0]["mobile"] == "138****8000"
    path = members + "/" + page["items"][0]["member_id"]
    assert (
        await c.put(path + "?revision=1", headers=admin, json={"name": "New"})
    ).status_code == 409
    assert (
        await c.put(path + "?revision=2", headers=admin, json={"name": "New"})
    ).status_code == 204
    assert (await c.delete(path + "?revision=3", headers=admin)).status_code == 204
    assert (
        await c.put(url, headers=admin, json={"name": "News 2", "enabled": False, "revision": 4})
    ).status_code == 204
    assert (await c.get(ROOT, headers=admin)).json()[0]["enabled"] is False
    assert (await c.delete(url + "?revision=5", headers=admin)).status_code == 204


async def test_import_modes_with_confirmation_and_version_guard(env_with_provider):
    from tests.unit.test_capsule_excel import workbook

    c, _, auth = env_with_provider
    assert (await c.get(ROOT + "/template", headers=auth)).content.startswith(b"PK")
    wid = (await c.post(ROOT, headers=auth, json={"name": "Staff"})).json()
    base = ROOT + "/" + wid + "/imports"

    async def first():
        return (await c.get(base, headers=auth)).json()[0]

    async def upload(mode, *numbers):
        data = workbook(["手机号"], *[[x] for x in numbers])
        res = await c.post(
            base + "?operation=" + mode, headers=auth, files={"file": ("staff.xlsx", data)}
        )
        assert res.status_code == 202, res.text
        return base + "/" + res.json()

    async def count():
        return (await c.get(ROOT, headers=auth)).json()[0]["total"]

    a, b = "13800138000", "13800138001"
    pending = await upload("add", a, b, a, "bad")
    assert await count() == 0
    assert (await first())["summary"]["duplicate"] == 1
    assert (await c.get(pending + "/errors", headers=auth)).content.startswith(b"PK")
    assert (await c.post(pending + "/confirm", headers=auth)).status_code == 202
    assert await count() == 2
    assert (await c.post(pending + "/confirm", headers=auth)).status_code == 409
    bad = await upload("replace", a, "invalid")
    assert (await first())["status"] == "invalid"
    assert (await c.post(bad + "/confirm", headers=auth)).status_code == 409
    stale = await upload("remove", a)
    ok = await upload("replace", b)
    assert (await c.post(ok + "/confirm", headers=auth)).status_code == 202
    assert await count() == 1
    assert (await c.post(stale + "/confirm", headers=auth)).status_code == 202
    assert (await c.get(base, headers=auth)).json()[1]["status"] == "stale"
    assert await count() == 1
    discard = await upload("remove", b)
    assert (await c.delete(discard, headers=auth)).status_code == 204
    assert await count() == 1
    remove = await upload("remove", b)
    assert (await c.post(remove + "/confirm", headers=auth)).status_code == 202
    assert await count() == 0


async def test_links(env_with_provider):
    from octop.infra.chat_starters.service import defaults, save

    c, server, admin = env_with_provider
    wid = (await c.post(ROOT, headers=admin, json={"name": "Test"})).json()
    repo = server.services.settings_repo
    cfg = defaults()
    first = cfg.modes[0].capsules[0]
    first.h5_list_ids = [wid]
    save(repo, cfg, 0, publish=False)
    row = (await c.get(ROOT, headers=admin)).json()[0]
    assert row["draft"] and not row["published"]
    save(repo, cfg, 1, publish=True, actor="user:1")
    assert server.services.audit_repo.query(action="capsule_list.publish")[0].actor == "user:1"
    first.h5_list_ids = []
    save(repo, cfg, 2, publish=False)
    row = (await c.get(ROOT, headers=admin)).json()[0]
    assert row["published"] and not row["draft"]
    url = ROOT + "/" + wid + "?revision=1"
    assert (await c.delete(url, headers=admin)).status_code == 409
    save(repo, cfg, 3, publish=True)
    assert (await c.delete(url, headers=admin)).status_code == 204


async def test_visibility(env_with_provider):
    from octop.infra.chat_starters.service import defaults, save
    from tests.support.auth import resolve_user_id

    c, s, admin = env_with_provider
    headers = await create_user(c, admin, username="author")
    uid = await resolve_user_id(c, admin, "author")
    wid = (await c.post(ROOT, headers=admin, json={"name": "News"})).json()
    cfg = defaults()
    cap = cfg.modes[0].capsules[0]
    cap.h5_list_ids = [wid]
    save(s.services.settings_repo, cfg, 0, publish=True)

    async def visible(url="/api/chat-starters/h5"):
        res = await c.get(url, headers=headers)
        assert res.status_code == 200 and wid not in res.text
        return {item["id"] for mode in res.json()["modes"] for item in mode["capsules"]}

    guest = await visible("/api/chat-starters?surface=h5")
    assert guest and cap.id not in guest and cap.id in await visible("/api/chat-starters")
    assert cap.id not in await visible()
    repo = s.services.repos.capsule_list_repo
    repo.verify_mobile(uid, "13800138000")
    assert cap.id not in await visible()
    await c.post(
        ROOT + "/" + wid + "/members?revision=1", headers=admin, json={"mobile": "13800138000"}
    )
    assert cap.id in await visible()
    from octop.infra.auth.agent_access import agent_request_allowed

    assert not agent_request_allowed("GET", ROOT)
    logs = [
        item for item in s.services.audit_repo.query() if item.action.startswith("capsule_list.")
    ]
    assert len(logs) >= 2 and "13800138000" not in str(logs)
    repo.change(wid, 2, "admin", "News", False)
    assert cap.id not in await visible()
