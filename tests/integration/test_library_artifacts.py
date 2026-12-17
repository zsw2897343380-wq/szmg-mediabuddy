"""Import original workspace files without bypassing workspace or library access."""

from __future__ import annotations

import os

import pytest

from octop.config import OctopConfig
from tests.support.auth import create_user


async def test_artifact_listing_import_and_duplicate_keep_source_bytes(env_with_agent) -> None:
    client, server, auth, agent_id = env_with_agent
    workspace = server.app_runtime.agent_registry.get_agent(agent_id).workspace
    content = b"\x89PNG\r\n\x1a\n\x00\xffbinary-original"
    await workspace.aupload_bytes("results/图表.png", content)
    await workspace.aupload_bytes(".env", b"do not import")
    await workspace.aupload_bytes(".octop/library-artifact-secret.txt", b"private")
    await workspace.aupload_bytes("results/.hidden.txt", b"private")

    root = await client.get("/api/library/artifacts", headers=auth, params={"agent_id": agent_id})
    assert root.status_code == 200, root.text
    assert root.json()["path"] == "."
    assert all(not item["name"].startswith(".") for item in root.json()["items"])
    results_dir = next(item for item in root.json()["items"] if item["name"] == "results")
    assert results_dir["is_dir"] is True
    nested = await client.get(
        "/api/library/artifacts", headers=auth, params={"agent_id": agent_id, "path": "results"}
    )
    assert nested.status_code == 200, nested.text
    assert nested.json()["items"] == [
        {
            "path": "results/图表.png",
            "name": "图表.png",
            "is_dir": False,
            "size_bytes": len(content),
        }
    ]
    await workspace.aupload_bytes("results/report.md", b"x" * 20001)
    url = "/api/library/artifacts/reference"
    params = {"agent_id": agent_id, "path": "results/report.md"}
    ref = await client.get(url, headers=auth, params=params)
    assert ref.json() == {"title": "report.md", "content": "x" * 20000, "truncated": True}
    params["path"] = ".octop/library-artifact-secret.txt"
    assert (await client.get(url, headers=auth, params=params)).status_code == 403
    folder = (
        await client.post("/api/library/folders", headers=auth, json={"name": "Saved artifacts"})
    ).json()
    body = {"agent_id": agent_id, "path": "results/图表.png", "parent_id": folder["id"]}
    imported = await client.post("/api/library/import", headers=auth, json=body)
    assert imported.status_code == 201, imported.text
    item = imported.json()
    assert item["name"] == "图表.png" and item["parent_id"] == folder["id"]
    assert item["size_bytes"] == len(content)
    downloaded = await client.get(f"/api/library/items/{item['id']}/file", headers=auth)
    assert downloaded.content == content
    assert await workspace.adownload_bytes("results/图表.png") == content
    duplicate = await client.post("/api/library/import", headers=auth, json=body)
    assert duplicate.status_code == 409
    assert (
        await client.get(f"/api/library/items/{item['id']}/file", headers=auth)
    ).content == content
    assert await workspace.adownload_bytes("results/图表.png") == content
    assert (await client.get("/api/library/usage", headers=auth)).json()["file_count"] == 1


async def test_artifact_import_rejects_hidden_traversal_and_missing_files(env_with_agent) -> None:
    client, server, auth, agent_id = env_with_agent
    workspace = server.app_runtime.agent_registry.get_agent(agent_id).workspace
    await workspace.aupload_bytes(".env", b"private")
    await workspace.aupload_bytes(".octop/private.txt", b"private")
    for path in (
        "../octop.db",
        "nested/../../octop.db",
        ".env",
        ".octop/private.txt",
        "nested/.env",
        "C:/private.txt",
    ):
        for response in (
            await client.get(
                "/api/library/artifacts", headers=auth, params={"agent_id": agent_id, "path": path}
            ),
            await client.post(
                "/api/library/import", headers=auth, json={"agent_id": agent_id, "path": path}
            ),
        ):
            assert response.status_code == 403, (path, response.text)
    missing = await client.post(
        "/api/library/import", headers=auth, json={"agent_id": agent_id, "path": "missing.txt"}
    )
    assert missing.status_code == 404
    assert (await client.get("/api/library/usage", headers=auth)).json()["file_count"] == 0


async def test_artifacts_require_authentication_owner_and_running_agent(env_with_provider) -> None:
    client, server, admin = env_with_provider
    owner = await create_user(client, admin, username="artifact-owner")
    peer = await create_user(client, admin, username="artifact-peer")
    created = await client.post(
        "/api/agents",
        headers=owner,
        json={"kind": "project", "name": "Artifact project", "visibility": "all"},
    )
    assert created.status_code == 201, created.text
    agent_id = created.json()["agent_id"]
    workspace = server.app_runtime.agent_registry.get_agent(agent_id).workspace
    await workspace.aupload_bytes("result.txt", b"owner result")
    body = {"agent_id": agent_id, "path": "result.txt"}
    assert (
        await client.get("/api/library/artifacts", params={"agent_id": agent_id})
    ).status_code == 401
    assert (await client.post("/api/library/import", json=body)).status_code == 401
    assert (
        await client.get("/api/library/artifacts", headers=peer, params={"agent_id": agent_id})
    ).status_code == 403
    ref = "/api/library/artifacts/reference"
    assert (await client.get(ref, params=body)).status_code == 401
    assert (await client.get(ref, headers=peer, params=body)).status_code == 403
    assert (await client.get(ref, headers=owner, params=body)).json()["content"] == "owner result"
    assert (await client.post("/api/library/import", headers=peer, json=body)).status_code == 403
    assert (await client.post(f"/api/agents/{agent_id}/stop", headers=owner)).status_code == 204
    for response in (
        await client.get("/api/library/artifacts", headers=owner, params={"agent_id": agent_id}),
        await client.post("/api/library/import", headers=owner, json=body),
    ):
        assert response.status_code == 409, response.text
        assert response.json()["error"]["code"] == "AGENT_NOT_RUNNING"


async def test_artifact_import_checks_destination_access_and_size_limit(
    env_with_agent, monkeypatch
) -> None:
    client, server, auth, agent_id = env_with_agent
    workspace = server.app_runtime.agent_registry.get_agent(agent_id).workspace
    await workspace.aupload_bytes("result.txt", b"large")
    other = await create_user(client, auth, username="artifact-destination")
    folder = (
        await client.post("/api/library/folders", headers=other, json={"name": "Other files"})
    ).json()
    body = {"agent_id": agent_id, "path": "result.txt", "parent_id": folder["id"]}
    denied = await client.post("/api/library/import", headers=auth, json=body)
    assert denied.status_code == 400, denied.text
    assert (await client.get("/api/library/usage", headers=other)).json()["file_count"] == 0
    monkeypatch.setattr(OctopConfig, "max_upload_bytes", property(lambda self: 2))
    too_large = await client.post(
        "/api/library/import", headers=auth, json={"agent_id": agent_id, "path": "result.txt"}
    )
    assert too_large.status_code == 413, too_large.text
    assert too_large.json()["error"]["code"] == "ATTACHMENT_TOO_LARGE"
    assert (await client.get("/api/library/usage", headers=auth)).json()["file_count"] == 0
    assert await workspace.adownload_bytes("result.txt") == b"large"


@pytest.mark.skipif(os.name != "posix", reason="POSIX symlink semantics")
async def test_artifact_import_keeps_control_plane_symlink_guard(env_with_agent) -> None:
    client, server, auth, agent_id = env_with_agent
    paths = server.services.paths
    workspace_dir = paths.agent_workspace(agent_id)
    (workspace_dir / "database.txt").symlink_to(paths.db)
    response = await client.post(
        "/api/library/import", headers=auth, json={"agent_id": agent_id, "path": "database.txt"}
    )
    assert response.status_code == 403, response.text
    assert (await client.get("/api/library/usage", headers=auth)).json()["file_count"] == 0
