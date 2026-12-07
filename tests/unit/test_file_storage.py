"""Storage selection, original identity, failure rollback and S3 wire options."""

from __future__ import annotations

import io
import json
from contextlib import closing
from unittest.mock import patch

import pytest
from pydantic import ValidationError

from octop.config import OctopConfig
from octop.infra.db.migrate import run_migrations
from octop.infra.db.pool import SqlitePool
from octop.infra.db.services import RepoBundle, SharedServices
from octop.infra.errors import ErrorCode, OctopError
from octop.infra.file_storage.models import StorageProfile, environment_profile
from octop.infra.file_storage.objects import ObjectStore, s3_client
from octop.infra.file_storage.service import FileStorageService
from octop.infra.library.service import LibraryService
from octop.infra.utils.paths import PathLayout


@pytest.fixture
def storage(tmp_path, monkeypatch):
    monkeypatch.setenv("OCTOP_FILES_MODE", "local")
    db = SqlitePool(tmp_path / "db.sqlite")
    run_migrations(db)
    svc = SharedServices(PathLayout(tmp_path), OctopConfig(), RepoBundle.from_pool(db))
    user = svc.user_repo.create(username="owner", password_hash="hash", role="admin")
    yield FileStorageService(svc), user
    db.close()


def remote(**kwargs):
    return StorageProfile(
        name="MinIO",
        mode="minio",
        endpoint="http://127.0.0.1:9000",
        bucket="uploads",
        access_key="example-access",
        secret_key="example-secret",
        path_style=True,
        **kwargs,
    )


def test_local_then_remote_then_local_preserves_original_destinations(storage):
    service, owner = storage
    first = service.put(owner, "local.txt", b"local", "text/plain", "test")
    config = service.create_config(remote())
    objects = {}

    class FakeS3:
        def close(self):
            pass

        def put_object(self, **values):
            objects[(values["Bucket"], values["Key"])] = values["Body"]

        def get_object(self, **values):
            return {"Body": io.BytesIO(objects[(values["Bucket"], values["Key"])])}

        def delete_object(self, **values):
            objects.pop((values["Bucket"], values["Key"]), None)

    with patch("octop.infra.file_storage.objects.s3_client", return_value=FakeS3()):
        service.activate(config)
        second = service.put(owner, "remote.txt", b"remote", "text/plain", "test")
        assert second.config_id == config
        assert not (service.services.paths.root / "files" / second.object_key).exists()
        service.activate(first.config_id)
        third = service.put(owner, "new-local.txt", b"third", "text/plain", "test")
        assert third.config_id == first.config_id
        assert service.read(second.id)[1] == b"remote"
        assert service.read(first.id)[1] == b"local"
        service.delete(second.id)
        assert not objects


def test_environment_defaults_do_not_override_live_selection(storage, monkeypatch):
    service, owner = storage
    local = service.active_id()
    monkeypatch.setenv("OCTOP_FILES_MODE", "minio")
    monkeypatch.setenv("OCTOP_FILES_ENDPOINT", "http://localhost:9000")
    monkeypatch.setenv("OCTOP_FILES_BUCKET", "files")
    monkeypatch.setenv("OCTOP_FILES_ACCESS_KEY", "access")
    monkeypatch.setenv("OCTOP_FILES_SECRET_KEY", "secret")
    assert environment_profile().path_style
    service.activate(local)
    assert service.active_id() == local
    service.use_environment()
    assert service.profile(service.active_id()).mode == "minio"


def test_credentials_encrypted_and_used_config_cannot_be_removed(storage):
    service, owner = storage
    key = service.create_config(remote())
    raw = service.repo.config(key)
    assert "example-secret" not in raw and "example-access" not in raw
    assert json.loads(raw)["bucket"] == "uploads"
    assert service.profile(key).secret_key == "example-secret"
    row = service.put(owner, "kept.txt", b"x", "text/plain", "test")
    service.activate(key)
    with pytest.raises(OctopError) as error:
        service.remove_config(row.config_id)
    assert error.value.code == ErrorCode.FILE_STORAGE_IN_USE


def test_failed_upload_removes_original_and_metadata(storage):
    service, owner = storage
    with (
        patch.object(service.repo, "add", side_effect=OSError("database unavailable")),
        pytest.raises(OctopError),
    ):
        service.put(owner, "failed.txt", b"x", "text/plain", "test")
    assert service.list_files("", None, 50, 0)[1] == 0
    assert not [p for p in (service.services.paths.root / "files").rglob("*") if p.is_file()]


def test_old_library_originals_remain_readable(storage):
    service, owner = storage
    library = LibraryService(service.services)
    old = library._repo.create(
        item_id="legacy",
        owner_user_id=owner,
        parent_id=None,
        name="old.txt",
        kind="file",
        mime_type="text/plain",
        size_bytes=3,
    )
    assert old is not None
    library._blobs.write(owner, old.id, b"old")
    assert library.download(owner, old.id)[1] == b"old"
    new = library.upload(owner, "new.txt", None, b"new")
    assert service.read(new.id)[1] == b"new"


@pytest.mark.parametrize(
    "mode,path_style", [("s3", False), ("minio", True), ("cos", False), ("oss", False)]
)
def test_s3_client_uses_explicit_endpoint_and_compatible_checksums(mode, path_style):
    profile = StorageProfile(
        name=mode,
        mode=mode,
        endpoint="https://objects.example.com",
        bucket="files",
        region="test-region",
        access_key="key",
        secret_key="secret",
        path_style=path_style,
    )
    with closing(s3_client(profile)) as client:
        assert client.meta.endpoint_url == "https://objects.example.com"
        assert client.meta.config.signature_version == ("s3" if mode == "oss" else "s3v4")
        assert client.meta.config.s3["addressing_style"] == ("path" if path_style else "virtual")
        assert client.meta.config.request_checksum_calculation == "when_required"


@pytest.mark.parametrize(
    "endpoint",
    ["file:///tmp/store", "https://user:pass@host", "https://host/bucket", "https://host?x=1"],
)
def test_bad_endpoints_are_rejected(endpoint):
    with pytest.raises(ValidationError):
        StorageProfile(
            name="bad", mode="s3", endpoint=endpoint, bucket="x", access_key="x", secret_key="x"
        )


def test_invalid_environment_can_be_repaired_in_management(storage, monkeypatch):
    service, _ = storage
    monkeypatch.setenv("OCTOP_FILES_MODE", "unknown")
    active, profiles = service.configs()
    assert not active and any(key == "local" for key, _ in profiles)
    service.activate("local")
    assert service.active_id() == "local"


def test_local_object_paths_cannot_escape_root(tmp_path):
    store = ObjectStore(tmp_path, StorageProfile(name="local"))
    with pytest.raises(ValueError):
        store.put("../outside", b"x", "text/plain")


def test_credential_rotation_is_immediate_and_keeps_location(storage):
    service, _ = storage
    key = service.create_config(remote())
    service.activate(key)
    service.update_credentials(key, "rotated-access", "rotated-secret", "temporary")
    refreshed = FileStorageService(service.services)
    assert refreshed.active_id() == key
    profile = refreshed.profile(key)
    assert profile.bucket == "uploads"
    assert profile.access_key == "rotated-access"
    assert profile.secret_key == "rotated-secret"
    assert profile.session_token == "temporary"
    assert "rotated-secret" not in service.repo.config(key)


def test_oversized_original_is_rejected_before_storage(storage):
    service, owner = storage
    with (
        patch.object(
            type(service.services.config),
            "max_upload_bytes",
            new_callable=property,
            fget=lambda _: 2,
        ),
        pytest.raises(OctopError) as error,
    ):
        service.put(owner, "big.txt", b"big", "text/plain", "test")
    assert error.value.code == ErrorCode.ATTACHMENT_TOO_LARGE
    assert service.list_files("", None, 50, 0)[1] == 0


def test_imports_can_keep_their_existing_larger_limit(storage):
    service, owner = storage
    with patch.object(
        type(service.services.config), "max_upload_bytes", new_callable=property, fget=lambda _: 2
    ):
        row = service.put(owner, "archive.zip", b"zip", "application/zip", "test", max_bytes=4)
    assert service.read(row.id)[1] == b"zip"
