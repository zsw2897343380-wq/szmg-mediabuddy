"""Management authorization, runtime selection and transparent upload coverage."""

from __future__ import annotations

import pytest
from fastapi.params import File
from fastapi.routing import APIRoute

from octop.api.common.managed_upload import ManagedUploadRoute
from tests.support.auth import create_user


@pytest.mark.asyncio
async def test_all_upload_routes_preserve_originals(env):
    client, _, _ = env
    # Downloads are browser save/share adapters, not new originals. Library
    # and inventory uploads persist in their domain service directly.
    direct = {
        "octop.api.routers.library",
        "octop.api.routers.file_storage",
        "octop.api.routers.settings",
    }

    def routes(router):
        for route in router.routes:
            if hasattr(route, "original_router"):
                yield from routes(route.original_router)
            else:
                yield route

    checked = 0
    for route in routes(client._octop_app):
        if not isinstance(route, APIRoute):
            continue
        if not any(isinstance(field.field_info, File) for field in route.dependant.body_params):
            continue
        checked += 1
        assert route.endpoint.__module__ in direct or isinstance(route, ManagedUploadRoute), (
            route.path
        )
        if isinstance(route, ManagedUploadRoute):
            dependencies = {d.name for d in route.dependant.dependencies}
            assert "server" in dependencies, route.path
            assert dependencies & {"user", "_user", "_"}, route.path
    assert checked >= 15


@pytest.mark.asyncio
async def test_admin_profiles_runtime_switch_and_original_inventory(env):
    client, _, auth = env
    user = await create_user(client, auth, username="storage-user")
    for path in ("/configs", "/files"):
        assert (await client.get("/api/file-storage" + path, headers=user)).status_code == 403
    profiles = (await client.get("/api/file-storage/configs", headers=auth)).json()
    first_config = profiles["active_id"]
    first = await client.post(
        "/api/file-storage/files",
        headers=auth,
        files={"file": ("first.txt", b"first", "text/plain")},
    )
    assert first.status_code == 201, first.text
    config = await client.post(
        "/api/file-storage/configs",
        headers=auth,
        json={"name": "Second local", "mode": "local", "prefix": "second"},
    )
    assert config.status_code == 201, config.text
    key = config.json()["id"]
    assert (
        await client.post(f"/api/file-storage/configs/{key}/probe", headers=auth)
    ).status_code == 204
    assert (
        await client.post(f"/api/file-storage/configs/{key}/activate", headers=auth)
    ).status_code == 204
    # The library participates in the same selection, and has no duplicate original.
    uploaded = await client.post(
        "/api/library/files",
        headers=user,
        files={"file": ("library.txt", b"library", "text/plain")},
    )
    assert uploaded.status_code == 201, uploaded.text
    listing = (await client.get("/api/file-storage/files", headers=auth)).json()
    assert listing["total"] == 2
    assert any(row["config_id"] == key and row["source"] == "library" for row in listing["items"])
    old = await client.get(f"/api/file-storage/files/{first.json()['id']}/download", headers=auth)
    assert old.content == b"first"
    assert (
        await client.delete(f"/api/file-storage/configs/{first_config}", headers=auth)
    ).status_code == 409
    assert (
        await client.get(f"/api/file-storage/files/{first.json()['id']}/download", headers=user)
    ).status_code == 403


@pytest.mark.asyncio
async def test_profiles_never_return_credentials(env):
    client, _, auth = env
    response = await client.post(
        "/api/file-storage/configs",
        headers=auth,
        json={
            "name": "Remote",
            "mode": "minio",
            "endpoint": "http://localhost:9000",
            "bucket": "test",
            "access_key": "not-public-access",
            "secret_key": "not-public-secret",
            "path_style": True,
        },
    )
    assert response.status_code == 201
    listing = await client.get("/api/file-storage/configs", headers=auth)
    assert "not-public" not in listing.text
    assert any(row["has_credentials"] for row in listing.json()["items"])


@pytest.mark.asyncio
async def test_rejected_avatar_does_not_leave_a_managed_original(env):
    client, _, auth = env
    before = (await client.get("/api/file-storage/files", headers=auth)).json()["total"]
    response = await client.post(
        "/api/auth/me/avatar",
        headers=auth,
        files={"file": ("bad.txt", b"not an image", "text/plain")},
    )
    assert response.status_code == 400, response.text
    after = (await client.get("/api/file-storage/files", headers=auth)).json()["total"]
    assert before == after
