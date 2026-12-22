"""End-to-end import volumes for First Scene."""

from io import BytesIO
from time import perf_counter

from openpyxl import Workbook

from tests.support.auth import create_user, resolve_user_id


async def test_capsule_scale(env_with_provider):
    client, server, auth = env_with_provider
    await create_user(client, auth, username="reader")
    uid = await resolve_user_id(client, auth, "reader")
    repo = server.services.repos.capsule_list_repo
    root = "/api/admin/chat-starters/lists"
    wid = (await client.post(root, headers=auth, json={"name": "Large"})).json()
    base = f"{root}/{wid}/imports"
    for n in (50000, 100000):
        book = Workbook(write_only=True)
        sheet = book.create_sheet()
        sheet.append(["手机号"])
        for i in range(n):
            sheet.append([13900000000 + i])
        buf = BytesIO()
        book.save(buf)
        data = buf.getvalue()
        start = perf_counter()
        res = await client.post(
            base + "?operation=replace", headers=auth, files={"file": ("test.xlsx", data)}
        )
        assert res.status_code == 202, res.text
        info = (await client.get(base, headers=auth)).json()[0]
        assert info["status"] == "preview", info
        mid = perf_counter()
        assert (
            await client.post(base + "/" + res.json() + "/confirm", headers=auth)
        ).status_code == 202
        assert (await client.get(root, headers=auth)).json()[0]["total"] == n
        end = perf_counter()
        repo.verify_mobile(uid, str(13900000000 + n - 1))
        hit = perf_counter()
        for _ in range(100):
            assert wid in repo.mobile_access(uid)[1]
        print(
            f"rows={n} preview={mid - start:.2f}s write={end - mid:.2f}s lookup={(perf_counter() - hit) * 10:.3f}ms"
        )
