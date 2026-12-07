"""One original per ZIP, delayed installation, replacement, and storage switching."""

import io
import zipfile
from unittest.mock import patch

import pytest

from octop.api.routers.shared_skills import catalog
from octop.api.routers.skill_packages import _store
from octop.infra.errors import ErrorCode, OctopError
from octop.infra.file_storage.service import FileStorageService
from octop.infra.skills.skill_archive import build_skill_zip, build_skills_zip
from tests.support.auth import create_agent, create_user

FILES = [("SKILL.md", b"# Archive"), ("scripts/data.bin", b"\x00\xff"), ("empty/", b"")]


async def publish(client, auth, data, **options):
    return await client.post(
        "/api/shared-skills/import-zip",
        headers=auth,
        files={"file": ("original.zip", data, "application/zip")},
        data=options,
    )


@pytest.mark.parametrize("mode", ["local", "cos"])
async def test_original_only_then_install_after_storage_switch(env_with_provider, mode):
    client, server, admin = env_with_provider
    owner = await create_user(client, admin, username="zip-owner")
    agent = await create_agent(client, owner, name="zip-install")
    if mode == "cos":
        response = await client.post(
            "/api/file-storage/configs",
            headers=admin,
            json={
                "name": "Archive COS",
                "mode": "cos",
                "bucket": "test-123",
                "endpoint": "https://cos.ap-guangzhou.myqcloud.com",
                "access_key": "test",
                "secret_key": "test",
            },
        )
        assert response.status_code == 201, response.text
        await client.post(
            f"/api/file-storage/configs/{response.json()['id']}/activate", headers=admin
        )
    active = (await client.get("/api/file-storage/configs", headers=admin)).json()["active_id"]
    objects = {}

    class FakeS3:
        def close(self):
            pass

        def put_object(self, **kwargs):
            objects[kwargs["Key"]] = kwargs["Body"]

        def get_object(self, **kwargs):
            return {"Body": io.BytesIO(objects[kwargs["Key"]])}

    data = build_skill_zip("news", FILES)
    with patch("octop.infra.file_storage.objects.s3_client", return_value=FakeS3()):
        with patch.object(
            zipfile.ZipFile, "open", autospec=True, side_effect=zipfile.ZipFile.open
        ) as opened:
            response = await publish(client, admin, data)
            assert response.status_code == 200, response.text
            assert [call.args[1].filename for call in opened.call_args_list] == ["news/SKILL.md"]
        assert response.json() == {"imported": 1, "skipped": 0, "failed": 0}
        repo = server.services.shared_skill_repo
        row = repo.get("news")
        assert repo.files("news") == []
        listing = (await client.get("/api/file-storage/files", headers=admin)).json()
        assert listing["total"] == 1
        stored = listing["items"][0]
        assert stored["id"] == row["archive_file_id"]
        assert stored["name"] == "original.zip" and stored["config_id"] == active
        assert (
            await client.get(f"/api/file-storage/files/{stored['id']}/download", headers=admin)
        ).content == data
        with pytest.raises(OctopError) as referenced:
            FileStorageService(server.services).delete(stored["id"])
        assert referenced.value.code == ErrorCode.FILE_STORAGE_IN_USE
        workspace = server.app_runtime.agent_registry.workspace_for_agent(agent)
        assert not await workspace.aexists("skills/news/SKILL.md")
        other = await client.post(
            "/api/file-storage/configs", headers=admin, json={"name": "Next local", "mode": "local"}
        )
        await client.post(f"/api/file-storage/configs/{other.json()['id']}/activate", headers=admin)
        installed = await client.post(f"/api/shared-skills/news/install/{agent}", headers=owner)
        assert installed.status_code == 200, installed.text
        assert await workspace.adownload_bytes("skills/news/scripts/data.bin") == b"\x00\xff"
        assert await workspace.aexists("skills/news/empty")
        # Replacement keeps the public identity and existing installation.
        replacement = build_skill_zip("new-folder", [("SKILL.md", b"# Replacement")])
        replaced = await client.post(
            "/api/shared-skills/management/skills/news/archive",
            headers=admin,
            files={"file": ("update.zip", replacement)},
            data={"published": "false"},
        )
        assert replaced.status_code == 200, replaced.text
        updated = repo.get("news")
        assert updated["skill_id"] == row["skill_id"]
        assert updated["archive_root"] == "new-folder/"
        assert dict(catalog(server).installation_files("news", published_only=False)) == {
            "SKILL.md": b"# Replacement"
        }
        assert await workspace.adownload_bytes("skills/news/SKILL.md") == b"# Archive"
        assert (
            await client.post(f"/api/shared-skills/news/install/{agent}", headers=owner)
        ).status_code == 404
        assert (
            await client.put(
                "/api/shared-skills/management/skills/news",
                headers=admin,
                json={"primary_category": "媒体技能", "raw": "# Drift", "published": False},
            )
        ).status_code == 400


async def test_multiple_skills_share_original_and_conflicts_do_not_create_orphans(env):
    client, server, admin = env
    data = build_skills_zip([("one", FILES), ("two", FILES)])
    assert (await publish(client, admin, data)).json()["imported"] == 2
    rows = server.services.shared_skill_repo.list_all()
    assert len({r["archive_file_id"] for r in rows}) == 1
    assert all(server.services.shared_skill_repo.files(r["slug"]) == [] for r in rows)
    assert (await publish(client, admin, data)).json() == {"imported": 0, "skipped": 2, "failed": 0}
    assert (await client.get("/api/file-storage/files", headers=admin)).json()["total"] == 1
    partial = build_skills_zip([("one", FILES), ("three", FILES)])
    assert (await publish(client, admin, partial)).json() == {
        "imported": 1,
        "skipped": 1,
        "failed": 0,
    }
    assert (await client.get("/api/file-storage/files", headers=admin)).json()["total"] == 2
    rejected = await client.post(
        "/api/shared-skills/management/skills/one/archive",
        headers=admin,
        files={"file": ("many.zip", data)},
    )
    assert rejected.status_code == 400
    assert (await client.get("/api/file-storage/files", headers=admin)).json()["total"] == 2


async def test_invalid_or_unauthorized_archive_never_reaches_storage(env):
    client, server, admin = env
    reader = await create_user(client, admin, username="zip-reader", permissions=[])
    with patch.object(FileStorageService, "put", side_effect=AssertionError("must not store")):
        assert (await publish(client, reader, build_skill_zip("news", FILES))).status_code == 403
        assert (await publish(client, admin, b"invalid")).status_code == 400
    assert server.services.shared_skill_repo.list_all() == []


@pytest.mark.parametrize("destination", ["agent", "package"])
async def test_personal_and_package_import_archive_once_and_install_full_tree(
    env_with_provider, destination
):
    client, server, admin = env_with_provider
    owner = await create_user(client, admin, username="zip-owner")
    other = await create_user(client, admin, username="zip-other")
    if destination == "agent":
        identity = await create_agent(client, owner, name="zip-personal")
        path = f"/api/agents/{identity}/skills/import-zip"
    else:
        response = await client.post(
            "/api/skill-packages", headers=owner, json={"name": "ZIP", "shared": False}
        )
        assert response.status_code == 200, response.text
        identity = response.json()["id"]
        path = f"/api/skill-packages/{identity}/skills/import-zip"
    data = build_skill_zip("news", FILES)
    assert (
        await client.post(path, headers=other, files={"file": ("personal.zip", data)})
    ).status_code in (403, 404)
    response = await client.post(path, headers=owner, files={"file": ("personal.zip", data)})
    assert response.status_code == 200, response.text
    assert response.json() == {"imported": 1, "skipped": 0, "failed": 0}
    assert (await client.get("/api/file-storage/files", headers=admin)).json()["total"] == 1
    repeated = await client.post(path, headers=owner, files={"file": ("personal.zip", data)})
    assert repeated.json() == {"imported": 0, "skipped": 1, "failed": 0}
    assert (await client.get("/api/file-storage/files", headers=admin)).json()["total"] == 1
    if destination == "agent":
        workspace = server.app_runtime.agent_registry.workspace_for_agent(identity)
        assert await workspace.adownload_bytes("skills/news/scripts/data.bin") == b"\x00\xff"
        assert await workspace.aexists("skills/news/empty")
    else:
        exported = await client.get(f"/api/skill-packages/{identity}/export", headers=owner)
        assert exported.status_code == 200, exported.text
        with zipfile.ZipFile(io.BytesIO(exported.content)) as archive:
            assert archive.read("news/scripts/data.bin") == b"\x00\xff"
        assert (_store(server).package_skills_dir(identity) / "news" / "empty").is_dir()
