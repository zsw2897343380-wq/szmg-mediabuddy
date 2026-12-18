"""Personal library HTTP contract without a provider or embedding model."""

from __future__ import annotations

import pytest

from octop.api.app import build_app
from octop.config import OctopConfig
from tests.support.auth import create_user


@pytest.mark.asyncio
async def test_library_http_lifecycle_and_owner_isolation(env) -> None:
    client, _, admin = env
    alice = await create_user(client, admin, username="library-alice")
    folder_response = await client.post(
        "/api/library/folders", headers=alice, json={"name": "资料"}
    )
    assert folder_response.status_code == 201
    folder = folder_response.json()
    response = await client.post(
        "/api/library/files",
        headers=alice,
        data={"parent_id": folder["id"]},
        files={"file": ("笔记.txt", b"hello", "text/html")},
    )
    assert response.status_code == 201, response.text
    file = response.json()
    assert file["mime_type"] == "text/plain"
    assert file["size_bytes"] == 5 and isinstance(file["created_at"], int)
    assert "owner_user_id" not in file
    file_url = f"/api/library/items/{file['id']}/file"
    downloaded = await client.get(file_url, headers=alice, params={"disposition": "inline"})
    assert downloaded.content == b"hello"
    assert downloaded.headers["content-disposition"].startswith("inline;")
    assert downloaded.headers["x-content-type-options"] == "nosniff"
    assert "filename*=UTF-8''" in downloaded.headers["content-disposition"]
    assert (await client.get(file_url, headers=admin)).status_code == 404
    assert (await client.get(file_url)).status_code == 401
    assert (
        await client.patch(
            f"/api/library/items/{file['id']}", headers=admin, json={"favorite": True}
        )
    ).status_code == 404
    assert (
        await client.delete(f"/api/library/items/{folder['id']}", headers=admin)
    ).status_code == 404
    assert (
        await client.post(
            "/api/library/folders", headers=admin, json={"name": "bad", "parent_id": folder["id"]}
        )
    ).status_code == 400
    listing = (
        await client.get("/api/library/items", headers=alice, params={"parent_id": folder["id"]})
    ).json()
    assert listing["total"] == 1 and listing["breadcrumbs"] == [
        {"id": folder["id"], "name": "资料"}
    ]
    updated = await client.patch(
        f"/api/library/items/{file['id']}",
        headers=alice,
        json={"favorite": True, "name": "新名字.txt"},
    )
    assert updated.status_code == 200 and updated.json()["favorite"] is True
    assert (
        await client.get("/api/library/items", headers=alice, params={"favorite": True})
    ).json()["total"] == 1
    assert (await client.get("/api/library/items", headers=admin, params={"q": "新名字"})).json()[
        "total"
    ] == 0
    assert (
        await client.delete(f"/api/library/items/{folder['id']}", headers=alice)
    ).status_code == 204
    assert (await client.get(file_url, headers=alice)).status_code == 404
    trash = (await client.get("/api/library/items?view=trash", headers=alice)).json()
    assert not trash["can_write"] and trash["total"] == 1
    assert trash["items"][0]["deleted_at"]
    restore = f"/api/library/items/{folder['id']}/restore"
    purge = f"/api/library/trash/{folder['id']}"
    assert (await client.post(restore, headers=admin)).status_code == 404
    assert (await client.delete(purge, headers=admin)).status_code == 404
    assert (await client.post(restore, headers=alice)).status_code == 200
    assert (await client.get(file_url, headers=alice)).content == b"hello"
    assert (await client.delete(purge, headers=alice)).status_code == 404
    assert (
        await client.delete(f"/api/library/items/{folder['id']}", headers=alice)
    ).status_code == 204
    assert (await client.delete(purge, headers=alice)).status_code == 204
    assert (await client.post(restore, headers=alice)).status_code == 404


@pytest.mark.asyncio
@pytest.mark.parametrize("name", ["danger.html", "danger.svg", "danger.xhtml"])
async def test_active_content_is_download_only(env, name: str) -> None:
    client, _, auth = env
    response = await client.post(
        "/api/library/files",
        headers=auth,
        files={"file": (name, b"<script>alert(1)</script>", "image/png")},
    )
    assert response.status_code == 201
    downloaded = await client.get(
        f"/api/library/items/{response.json()['id']}/file",
        headers=auth,
        params={"disposition": "inline"},
    )
    assert downloaded.headers["content-type"] == "application/octet-stream"
    assert downloaded.headers["content-disposition"].startswith("attachment;")
    assert downloaded.headers["content-security-policy"] == "sandbox; default-src 'none'"


@pytest.mark.asyncio
async def test_duplicates_and_openapi(env) -> None:
    client, server, auth = env
    for expected in [201, 409]:
        response = await client.post(
            "/api/library/files", headers=auth, files={"file": ("test.txt", b"original")}
        )
        assert response.status_code == expected
    schema = build_app(server).openapi()
    assert schema["paths"]["/api/library/files"]["post"]["tags"] == ["library"]
    for route in ("items/{item_id}/reference", "artifacts/reference"):
        operation = schema["paths"]["/api/library/" + route]["get"]
        assert operation["summary"] and operation["tags"] == ["library"]
        response = operation["responses"]["200"]["content"]["application/json"]
        assert response["schema"]["$ref"].endswith("/DocumentReference")


@pytest.mark.asyncio
async def test_upload_limit_rejects_before_metadata(env, monkeypatch) -> None:
    client, _, auth = env
    monkeypatch.setattr(OctopConfig, "max_upload_bytes", property(lambda self: 2))
    response = await client.post(
        "/api/library/files", headers=auth, files={"file": ("large.txt", b"123")}
    )
    assert response.status_code == 413
    assert response.json()["error"]["code"] == "ATTACHMENT_TOO_LARGE"
    assert (await client.get("/api/library/items", headers=auth)).json()["total"] == 0


@pytest.mark.asyncio
async def test_library_office_files(env) -> None:
    from io import BytesIO

    from docx import Document
    from openpyxl import load_workbook
    from pptx import Presentation

    client, _, admin = env
    alice = await create_user(client, admin, username="office-alice")
    folder = (
        await client.post("/api/library/folders", headers=alice, json={"name": "Office"})
    ).json()
    for ext in ("docx", "xlsx", "pptx"):
        body = {"name": "周报." + ext, "extension": ext, "parent_id": folder["id"]}
        path = "/api/library/documents"
        assert (await client.post(path, headers=admin, json=body)).status_code == 400
        response = await client.post(path, headers=alice, json=body)
        assert response.status_code == 201, response.text
        item = response.json()
        assert item["name"] == body["name"] and item["parent_id"] == folder["id"]
        data = await client.get(f"/api/library/items/{item['id']}/file", headers=alice)
        stream = BytesIO(data.content)
        if ext == "docx":
            assert Document(stream).sections
        elif ext == "xlsx":
            assert load_workbook(stream).sheetnames
        else:
            assert len(Presentation(stream).slides) == 1
