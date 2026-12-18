"""Personal file isolation, lifecycle, search, and upload failure behavior."""

from __future__ import annotations

import json
from collections.abc import Iterator
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import Mock, patch

import pytest

from octop.config import DatabaseConfig, OctopConfig
from octop.infra.db.migrate import run_migrations
from octop.infra.db.pool import SqlitePool
from octop.infra.db.services import RepoBundle, SharedServices
from octop.infra.errors import ErrorCode, OctopError
from octop.infra.library.blobs import LibraryBlobs
from octop.infra.library.live_references import SINGLE_MARKER, refresh_references
from octop.infra.library.service import LibraryService
from octop.infra.users.identity import User
from octop.infra.utils.paths import PathLayout


@pytest.fixture
def library(tmp_path: Path) -> Iterator[tuple[LibraryService, SharedServices, int, int]]:
    db = SqlitePool(tmp_path / "octop.db")
    run_migrations(db)
    services = SharedServices(PathLayout(tmp_path), OctopConfig(), RepoBundle.from_pool(db))
    alice = services.user_repo.create(username="alice", password_hash="h", role="user")
    bob = services.user_repo.create(username="bob", password_hash="h", role="admin")
    yield LibraryService(services), services, alice, bob
    db.close()


def listing(service: LibraryService, owner: int, **kwargs: object):
    options = {"parent_id": None, "query": "", "favorite": None, "limit": 50, "offset": 0}
    options.update(kwargs)
    return service.list_items(owner, **options)


def test_nested_search_favorites_and_pagination(library) -> None:
    service, _, alice, _ = library
    folder = service.create_folder(alice, "folder", None)
    nested = service.create_folder(alice, "nested", folder.id)
    file = service.upload(alice, "Report_100%.txt", nested.id, b"hello")
    service.upload(alice, "reportX100x.txt", None, b"other")
    rows, total, crumbs = listing(service, alice, parent_id=nested.id)
    assert [r.id for r in rows] == [file.id]
    assert total == 1
    assert [r.id for r in crumbs] == [folder.id, nested.id]
    assert listing(service, alice, query="REPORT_100%")[0] == [file]
    service.update(alice, file.id, name=None, favorite=True)
    assert listing(service, alice, favorite=True)[0][0].id == file.id
    service.update(alice, file.id, name=None, favorite=False)
    assert listing(service, alice, favorite=True)[1] == 0
    rows, total, _ = listing(service, alice, limit=1, offset=1)
    assert total == 2 and len(rows) == 1 and rows[0].kind == "file"


def test_ownership_and_recursive_delete(library) -> None:
    service, services, alice, bob = library
    folder = service.create_folder(alice, "private", None)
    sub = service.create_folder(alice, "sub", folder.id)
    file = service.upload(alice, "private.txt", sub.id, b"secret")
    other = service.upload(bob, "private.txt", None, b"admin")
    assert listing(service, bob)[1] == 1
    for operation in (
        lambda: service.download(bob, file.id),
        lambda: service.update(bob, file.id, name="stolen.txt", favorite=True),
        lambda: service.delete(bob, folder.id),
    ):
        with pytest.raises(OctopError) as error:
            operation()
        assert error.value.code == ErrorCode.LIBRARY_ITEM_NOT_FOUND
    with pytest.raises(OctopError) as error:
        service.upload(bob, "stolen.txt", folder.id, b"x")
    assert error.value.code == ErrorCode.LIBRARY_PARENT_INVALID
    service.delete(alice, folder.id)
    assert listing(service, alice, query="private")[1] == 0
    assert service.download(bob, other.id)[1] == b"admin"
    assert service._files.repo.get(file.id) is not None
    service.purge(alice, folder.id)
    assert service._files.repo.get(file.id) is None


def test_trash_hides_direct_shares_and_restores_entire_tree(library) -> None:
    service, _, alice, bob = library
    space = service.create_space(alice, "Shared")
    child = service.create_folder(alice, "Child", space.id)
    file = service.upload(alice, "report.txt", child.id, b"report")
    service.share(alice, space.id, "bob", "editor")
    service.share(alice, file.id, "bob", "viewer")
    service.update(bob, file.id, name=None, favorite=True)
    service.visit(bob, file.id)
    service.delete(bob, child.id)
    for view in ("favorites", "recent", "shared", "trash"):
        assert listing(service, bob, view=view, query="report")[1] == 0
    assert listing(service, bob, view="trash")[1] == 0
    assert [i.id for i in listing(service, alice, view="trash")[0]] == [child.id]
    for operation in (
        lambda: service.download(bob, file.id),
        lambda: service.restore(bob, child.id),
        lambda: service.purge(bob, child.id),
        lambda: service.restore(alice, file.id),
        lambda: service.purge(alice, space.id),
    ):
        with pytest.raises(OctopError) as error:
            operation()
        assert error.value.code == ErrorCode.LIBRARY_ITEM_NOT_FOUND
    assert service.restore(alice, child.id).parent_id == space.id
    assert service.download(bob, file.id)[1] == b"report"
    assert listing(service, bob, view="favorites")[1] == 1


def test_trash_batches_are_independent_and_restore_never_overwrites(library) -> None:
    service, _, alice, _ = library
    folder = service.create_folder(alice, "folder", None)
    first = service.upload(alice, "one.txt", folder.id, b"first")
    service.delete(alice, first.id)
    second = service.upload(alice, "ONE.txt", folder.id, b"second")
    with pytest.raises(OctopError) as error:
        service.restore(alice, first.id)
    assert error.value.code == ErrorCode.LIBRARY_NAME_TAKEN
    assert service.download(alice, second.id)[1] == b"second"
    service.delete(alice, folder.id)
    service.purge(alice, folder.id)
    assert service.restore(alice, first.id).parent_id is None
    assert service.download(alice, first.id)[1] == b"first"


def test_replay_migrations_with_reused_trashed_name(library) -> None:
    service, services, alice, _ = library
    original = service.upload(alice, "name", None, b"first")
    service.delete(alice, original.id)
    replacement = service.upload(alice, "name", None, b"second")
    db = services.library_repo._db
    with db.transaction() as conn:
        conn.execute("UPDATE _schema_version SET version = 31")
    run_migrations(db)
    assert service.download(alice, replacement.id)[1] == b"second"
    assert listing(service, alice, view="trash")[0][0].id == original.id


def test_duplicate_upload_and_rename_preserve_original(library) -> None:
    service, services, alice, _ = library
    file = service.upload(alice, "A.txt", None, b"original")
    for operation in (
        lambda: service.upload(alice, "a.TXT", None, b"overwrite"),
        lambda: service.create_folder(alice, "A.txt", None),
    ):
        with pytest.raises(OctopError) as error:
            operation()
        assert error.value.code == ErrorCode.LIBRARY_NAME_TAKEN
    second = service.upload(alice, "B.txt", None, b"second")
    with pytest.raises(OctopError) as error:
        service.update(alice, second.id, name="A.TXT", favorite=None)
    assert error.value.code == ErrorCode.LIBRARY_NAME_TAKEN
    assert service.download(alice, file.id)[1] == b"original"
    assert services.file_storage_repo.list_files("", None, 50, 0)[1] == 2
    renamed = service.update(alice, file.id, name="A.html", favorite=None)
    assert renamed.mime_type == "text/html"
    folder = service.create_folder(alice, "folder", None)
    service.upload(alice, "A.html", folder.id, b"nested")


@pytest.mark.parametrize(
    "name", ["", " ", ".", "..", "../x", "a/b", "a\\b", "a\x00b", "a\nb", "x" * 256]
)
def test_invalid_names(library, name: str) -> None:
    service, _, alice, _ = library
    with pytest.raises(OctopError) as error:
        service.create_folder(alice, name, None)
    assert error.value.code == ErrorCode.LIBRARY_NAME_INVALID


def test_upload_failure_has_no_visible_metadata(library) -> None:
    service, _, alice, _ = library
    with (
        patch.object(service._files, "put", side_effect=OSError("disk full")),
        pytest.raises(OSError),
    ):
        service.upload(alice, "failed.txt", None, b"x")
    assert listing(service, alice)[1] == 0
    with (
        patch.object(service._repo, "create", side_effect=RuntimeError("db failed")),
        pytest.raises(RuntimeError),
    ):
        service.upload(alice, "failed.txt", None, b"x")
    assert listing(service, alice)[1] == 0
    assert not [path for path in service._blobs._root.rglob("*") if path.is_file()]
    assert service._files.list_files("", None, 50, 0)[1] == 0


def test_size_limit_and_file_parent(library) -> None:
    service, _, alice, _ = library
    service._max_bytes = 2
    with pytest.raises(OctopError) as error:
        service.upload(alice, "large.txt", None, b"xxx")
    assert error.value.code == ErrorCode.ATTACHMENT_TOO_LARGE
    file = service.upload(alice, "ok.txt", None, b"ok")
    with pytest.raises(OctopError) as error:
        service.create_folder(alice, "bad", file.id)
    assert error.value.code == ErrorCode.LIBRARY_PARENT_INVALID


def test_versions_upgrade_keeps_links_and_grants(library):
    service, services, alice, bob = library
    services.agent_repo.create(agent_id="proj", user_id=alice, name="P", kind="project")
    file = service.upload(alice, "old.txt", None, b"v1")
    service.share(alice, file.id, "bob", "viewer")
    service.update(alice, file.id, name=None, favorite=True)
    assert services.repos.project_repo.bind_library("proj", file.id, alice)
    with services.db.transaction() as conn:
        conn.execute("DROP TABLE library_versions")
        conn.execute("UPDATE _schema_version SET version=41")
    run_migrations(services.db)
    run_migrations(services.db)
    (v,) = services.library_repo.versions(file.id)
    assert v["revision"] == 1 and v["author"] == "alice"
    assert service.download(alice, file.id)[0].favorite
    assert not service.download(bob, file.id)[0].can_edit
    assert service.read_original(services.repos.project_repo.library_file("proj", file.id)) == b"v1"


def test_schema_31_upgrade_preserves_existing_items(library) -> None:
    service, services, alice, _ = library
    file = service.upload(alice, "saved.txt", None, b"saved")
    with services.db.transaction() as conn:
        conn.execute("UPDATE _schema_version SET version = 31")
    run_migrations(services.db)
    run_migrations(services.db)
    assert service.download(alice, file.id)[1] == b"saved"
    with services.db.connect() as conn:
        assert conn.execute("SELECT version FROM _schema_version").fetchone()[0] == 42


def test_schema_31_creates_personal_library(library) -> None:
    service, services, alice, _ = library
    with services.db.transaction() as conn:
        conn.execute("DROP TABLE library_items")
        conn.execute("UPDATE _schema_version SET version = 31")
    run_migrations(services.db)
    file = service.upload(alice, "new.txt", None, b"hello")
    assert service.download(alice, file.id)[1] == b"hello"


def test_postgres_bytes_use_remote_source_of_truth(tmp_path: Path) -> None:
    backend = Mock()
    backend.upload_files.return_value = [SimpleNamespace(error=None)]
    backend.download_files.return_value = [SimpleNamespace(error=None, content=b"remote")]
    with patch("octop.infra.library.blobs.open_postgres_files", return_value=backend) as factory:
        blobs = LibraryBlobs(PathLayout(tmp_path), DatabaseConfig(driver="postgresql"))
        blobs.write(12, "public-id", b"bytes")
        assert blobs.read(12, "public-id") == b"remote"
        blobs.delete(12, "public-id")
        factory.assert_called_once()
        backend.upload_files.assert_called_once_with([("/12/public-id", b"bytes")])
        backend.download_files.assert_called_once_with(["/12/public-id"])
        backend.delete_object.assert_called_once_with("/12/public-id")
        assert not (tmp_path / "library").exists()
        backend.upload_files.return_value = [SimpleNamespace(error="write failed")]
        with pytest.raises(OSError):
            blobs.write(12, "failed", b"bytes")
        backend.download_files.return_value = [SimpleNamespace(error="missing", content=None)]
        with pytest.raises(FileNotFoundError):
            blobs.read(12, "missing")


def test_library_reference_refresh_respects_renames_and_revocation(library) -> None:
    service, services, alice, bob = library
    user = User(bob, "bob", "admin", None, locale="en")
    file = service.upload(alice, "original.txt", None, b"live text")
    source = {
        "kind": "library",
        "sourceId": file.id,
        "title": file.name,
        "fields": {"Content": "stale"},
    }
    text = "Read" + SINGLE_MARKER + "scope\n" + json.dumps({"allowWeb": False, "snapshot": source})
    with pytest.raises(OctopError):
        refresh_references(services, user, text)
    service.share(alice, file.id, "bob", "viewer")
    service.update(alice, file.id, name="renamed.txt", favorite=None)
    resolved = refresh_references(services, user, text)
    snapshot = json.loads(resolved.splitlines()[-1])["snapshot"]
    assert snapshot["title"] == "renamed.txt"
    assert snapshot["sourceId"] == file.id
    assert snapshot["fields"]["Content"] == "live text"
    assert len(snapshot["version"]) == 64
    service.unshare(alice, file.id, bob)
    with pytest.raises(OctopError):
        refresh_references(services, user, resolved)


def test_pinned_and_live_positions(library):
    from octop.infra.library.versions import Change, Versions

    service, services, alice, _ = library
    user = User(alice, "alice", "admin", None, locale="en")
    file = service.upload(alice, "a.txt", None, b"first\nold")
    v = Versions(services, user, file.id, None)
    base = v.history().versions[0].version_id
    v.change(Change(base=base, text="first\nnew"))
    for pin in [base, None]:
        msg = (
            SINGLE_MARKER
            + "scope\n"
            + json.dumps(
                {
                    "snapshot": {
                        "kind": "library",
                        "sourceId": file.id,
                        "pinnedVersion": pin,
                        "offset": 6,
                    },
                    "allowWeb": False,
                }
            )
        )
        result = json.loads(refresh_references(services, user, msg).splitlines()[-1])["snapshot"]
        assert result["paragraph"] == 2 and result["offset"] == 6
        assert ("old" if pin else "new") in result["fields"].values()
        assert (result["revisionId"] == base) == bool(pin)
        service.delete(alice, file.id)
        with pytest.raises(OctopError):
            refresh_references(services, user, msg)
        service.restore(alice, file.id)
