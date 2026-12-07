"""Shared icons preserve original uploads and enforce catalog visibility."""

import base64
import io
from unittest.mock import patch

import pytest

from tests.support.auth import create_user

PNG = base64.b64decode(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII="
)


@pytest.mark.parametrize("kind", ["skill", "expert"])
async def test_shared_icon_upload_uses_active_cos_and_preserves_snapshot(env, kind):
    client, server, admin = env
    reader = await create_user(client, admin, username=f"{kind}-icon-reader", permissions=[])
    if kind == "skill":
        response = await client.post(
            "/api/shared-skills",
            headers=admin,
            json={
                "slug": "icon-test",
                "files": [{"path": "SKILL.md", "content_base64": "IyBUZXN0"}],
            },
        )
        assert response.status_code == 200, response.text
        path = "/api/shared-skills/management/skills/icon-test/avatar"
        listing_path = "/api/shared-skills/management/skills"
    else:
        server.services.published_expert_repo.create(
            id="icon-test",
            slug="icon-test",
            name="Test",
            created_by="1",
            published=True,
        )
        server.services.control_file_repo.replace_tree(
            "published_expert",
            "icon-test",
            [
                ("SOUL.md", b"Keep prompt"),
                ("manifest.json", b"{}"),
                ("avatar.jpg", b"old"),
            ],
        )
        path = "/api/experts/management/listings/icon-test/avatar"
        listing_path = "/api/experts/management/listings"
    original_count = (await client.get("/api/file-storage/files", headers=admin)).json()["total"]
    config = await client.post(
        "/api/file-storage/configs",
        headers=admin,
        json={
            "name": "Test COS",
            "mode": "cos",
            "endpoint": "https://cos.ap-guangzhou.myqcloud.com",
            "bucket": "test-123",
            "access_key": "test",
            "secret_key": "test",
        },
    )
    assert config.status_code == 201, config.text
    config_id = config.json()["id"]
    await client.post(f"/api/file-storage/configs/{config_id}/activate", headers=admin)
    objects = {}

    class FakeS3:
        def close(self):
            pass

        def put_object(self, **values):
            objects[values["Key"]] = values["Body"]

        def get_object(self, **values):
            return {"Body": io.BytesIO(objects[values["Key"]])}

        def delete_object(self, **values):
            objects.pop(values["Key"], None)

    with patch("octop.infra.file_storage.objects.s3_client", return_value=FakeS3()):
        assert (
            await client.post(path, headers=reader, files={"file": ("icon.png", PNG)})
        ).status_code == 403
        upload = await client.post(
            path, headers=admin, files={"file": ("icon.png", PNG, "image/png")}
        )
        assert upload.status_code == 200, upload.text
        url = upload.json()["icon_url"]
        assert (await client.get(url, headers=reader)).content == PNG
        assert (await client.get(url)).status_code == 401
        rows = (await client.get(listing_path, headers=admin)).json()
        assert rows[0]["icon_url"] == url
        # A forged MIME/extension must not replace a valid icon or leave an original behind.
        rejected = await client.post(
            path, headers=admin, files={"file": ("bad.png", b"<svg></svg>", "image/png")}
        )
        assert rejected.status_code == 400, rejected.text
        assert (await client.get(url, headers=reader)).content == PNG
        originals = (await client.get("/api/file-storage/files", headers=admin)).json()
        assert originals["total"] == original_count + 1
        stored = next(row for row in originals["items"] if row["name"] == "icon.png")
        assert stored["config_id"] == config_id
        assert (
            await client.get(f"/api/file-storage/files/{stored['id']}/download", headers=admin)
        ).content == PNG
        assert list(objects.values()) == [PNG]
        second = await client.post(
            path, headers=admin, files={"file": ("updated.png", PNG + b"new", "image/png")}
        )
        assert second.status_code == 200
        assert second.json()["icon_url"] != url
    if kind == "skill":
        assert dict(server.services.shared_skill_repo.files("icon-test"))["SKILL.md"] == b"# Test"
        await client.put(
            "/api/shared-skills/management/skills/icon-test",
            headers=admin,
            json={
                "primary_category": "媒体技能",
                "category": "",
                "published": False,
            },
        )
    else:
        files = dict(server.services.control_file_repo.list_files("published_expert", "icon-test"))
        assert files["SOUL.md"] == b"Keep prompt"
        assert files["manifest.json"] == b"{}"
        assert "avatar.jpg" not in files
        await client.put(
            "/api/experts/management/listings/icon-test",
            headers=admin,
            json={
                "primary_category": "media",
                "category": "",
                "published": False,
            },
        )
    assert (await client.get(url, headers=reader)).status_code == 404
    assert (await client.get(url, headers=admin)).status_code == 200
