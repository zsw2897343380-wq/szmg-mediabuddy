"""Shared-library permissions, per-user state, and structural changes."""

from __future__ import annotations

from collections.abc import Iterator
from pathlib import Path
from unittest.mock import patch

import pytest

from octop.config import OctopConfig
from octop.infra.db import migrate
from octop.infra.db.pool import SqlitePool
from octop.infra.db.services import RepoBundle, SharedServices
from octop.infra.errors import ErrorCode, OctopError
from octop.infra.file_storage.service import FileStorageService
from octop.infra.library.service import LibraryService
from octop.infra.utils.paths import PathLayout


@pytest.fixture
def library(tmp_path: Path) -> Iterator[tuple[LibraryService, SharedServices, int, int, int]]:
    db = SqlitePool(tmp_path / "octop.db")
    migrate.run_migrations(db)
    services = SharedServices(PathLayout(tmp_path), OctopConfig(), RepoBundle.from_pool(db))
    alice = services.user_repo.create(username="alice", password_hash="h", role="user")
    bob = services.user_repo.create(username="bob", password_hash="h", role="user")
    admin = services.user_repo.create(username="admin", password_hash="h", role="admin")
    yield LibraryService(services), services, alice, bob, admin
    db.close()


def listing(service: LibraryService, user: int, **kwargs: object):
    options = {"parent_id": None, "query": "", "favorite": None, "limit": 50, "offset": 0}
    options.update(kwargs)
    return service.list_items(user, **options)


def ids(service: LibraryService, user: int, **kwargs: object) -> set[str]:
    return {item.id for item in listing(service, user, **kwargs)[0]}


def test_shared_subtree_permissions_are_inherited_and_revocation_is_immediate(library) -> None:
    service, services, alice, bob, admin = library
    space = service.create_space(alice, "Team")
    nested = service.create_folder(alice, "Reports", space.id)
    file = service.upload(alice, "report.txt", nested.id, b"private report")
    peer = LibraryService(services)

    assert ids(service, bob, view="spaces") == set()
    service.share(alice, space.id, "bob", "viewer")
    assert ids(peer, bob, view="spaces") == {space.id}
    assert peer.download(bob, file.id)[1] == b"private report"
    rows, total, crumbs = listing(peer, bob, parent_id=nested.id)
    assert total == 1 and rows[0].id == file.id
    assert rows[0].owner_name == "alice"
    assert not rows[0].can_edit and not rows[0].can_manage
    assert [item.id for item in crumbs] == [space.id, nested.id]
    assert ids(service, admin, view="spaces") == set()

    service.unshare(alice, space.id, bob)
    assert ids(peer, bob, view="spaces") == set()
    assert ids(peer, bob, view="recent") == set()
    with pytest.raises(OctopError) as error:
        peer.download(bob, file.id)
    assert error.value.code == ErrorCode.LIBRARY_ITEM_NOT_FOUND
    with pytest.raises(OctopError):
        listing(peer, bob, parent_id=nested.id)


def test_viewer_cannot_write_or_manage_but_can_keep_personal_favorites(library) -> None:
    service, _, alice, bob, _ = library
    folder = service.create_folder(alice, "Shared", None)
    file = service.upload(alice, "notes.txt", folder.id, b"notes")
    service.share(alice, folder.id, "bob", "viewer")

    for operation in (
        lambda: service.upload(bob, "new.txt", folder.id, b"new"),
        lambda: service.create_folder(bob, "new", folder.id),
        lambda: service.update(bob, file.id, name="renamed.txt", favorite=None),
        lambda: service.delete(bob, file.id),
        lambda: service.share(bob, folder.id, "admin", "editor"),
        lambda: service.shares(bob, folder.id),
        lambda: service.unshare(bob, folder.id, alice),
        lambda: service.move(bob, file.id, None),
    ):
        with pytest.raises(OctopError):
            operation()
    service.update(bob, file.id, name=None, favorite=True)
    assert ids(service, bob, view="favorites") == {file.id}
    assert ids(service, alice, view="favorites") == set()
    assert service.download(alice, file.id)[1] == b"notes"


def test_editor_can_change_children_without_taking_over_shared_root(library) -> None:
    service, _, alice, bob, _ = library
    folder = service.create_space(alice, "Shared")
    service.share(alice, folder.id, "bob", "editor")
    child = service.create_folder(bob, "Editorial", folder.id)
    file = service.upload(bob, "draft.txt", child.id, b"draft")
    assert file.can_edit and not file.can_manage
    assert file.owner_user_id == alice
    assert service.download(alice, file.id)[1] == b"draft"
    renamed = service.update(bob, file.id, name="published.txt", favorite=None)
    assert renamed.name == "published.txt"
    service.delete(bob, child.id)
    assert listing(service, alice, parent_id=folder.id)[1] == 0
    with pytest.raises(OctopError):
        service.delete(bob, folder.id)
    with pytest.raises(OctopError):
        service.share(bob, folder.id, "admin", "editor")
    assert ids(service, alice, view="spaces") == {folder.id}


def test_direct_file_share_does_not_disclose_private_ancestors(library) -> None:
    service, _, alice, bob, _ = library
    private = service.create_folder(alice, "Confidential acquisition", None)
    file = service.upload(alice, "public.txt", private.id, b"shared bytes")
    sibling = service.upload(alice, "secret.txt", private.id, b"secret")
    service.share(alice, file.id, "bob", "viewer")
    shared, _, _ = listing(service, bob, view="shared")
    assert [item.id for item in shared] == [file.id]
    assert shared[0].parent_name == ""
    assert service.download(bob, file.id)[1] == b"shared bytes"
    with pytest.raises(OctopError):
        service.download(bob, sibling.id)
    with pytest.raises(OctopError):
        listing(service, bob, parent_id=private.id)


def test_favorites_and_recents_are_per_user_and_survive_new_service(library) -> None:
    service, services, alice, bob, _ = library
    file = service.upload(alice, "readme.txt", None, b"readme")
    service.share(alice, file.id, "bob", "viewer")
    assert ids(service, alice, view="recent") == set()
    service.download(bob, file.id)
    service.update(bob, file.id, name=None, favorite=True)
    assert ids(service, alice, view="recent") == set()
    assert ids(service, alice, view="favorites") == set()
    peer = LibraryService(services)
    assert ids(peer, bob, view="recent") == {file.id}
    assert ids(peer, bob, view="favorites") == {file.id}
    service.visit(alice, file.id)
    rows = listing(peer, alice, view="recent")[0]
    assert rows[0].id == file.id and rows[0].accessed_at is not None
    peer.update(bob, file.id, name=None, favorite=False)
    assert ids(service, bob, view="favorites") == set()
    assert ids(service, bob, view="recent") == {file.id}


def test_direct_grant_remains_after_inherited_grant_is_revoked(library) -> None:
    service, _, alice, bob, _ = library
    folder = service.create_folder(alice, "Shared", None)
    file = service.upload(alice, "notes.txt", folder.id, b"notes")
    service.share(alice, folder.id, "bob", "editor")
    service.share(alice, file.id, "bob", "viewer")
    service.unshare(alice, folder.id, bob)
    assert service.download(bob, file.id)[1] == b"notes"
    with pytest.raises(OctopError):
        service.update(bob, file.id, name="new.txt", favorite=None)
    assert [item.id for item in listing(service, bob, view="shared")[0]] == [file.id]


def test_revoked_upload_cleans_original_without_creating_visible_metadata(library) -> None:
    service, _, alice, bob, _ = library
    folder = service.create_folder(alice, "Shared", None)
    service.share(alice, folder.id, "bob", "editor")
    original_put = service._files.put

    def revoke_after_store(*args, **kwargs):
        result = original_put(*args, **kwargs)
        service.unshare(alice, folder.id, bob)
        return result

    with (
        patch.object(service._files, "put", side_effect=revoke_after_store),
        pytest.raises(OctopError),
    ):
        service.upload(bob, "revoked.txt", folder.id, b"not committed")
    assert listing(service, alice, parent_id=folder.id)[1] == 0
    assert service._files.list_files("", None, 50, 0)[1] == 0


def test_forbidden_rename_cannot_commit_favorite_as_partial_update(library) -> None:
    service, _, alice, bob, _ = library
    file = service.upload(alice, "original.txt", None, b"original")
    service.share(alice, file.id, "bob", "viewer")
    with pytest.raises(OctopError):
        service.update(bob, file.id, name="forbidden.txt", favorite=True)
    assert ids(service, bob, view="favorites") == set()
    assert service.download(alice, file.id)[0].name == "original.txt"


def test_move_preserves_original_and_rejects_cycles_conflicts_and_foreign_owner(library) -> None:
    service, _, alice, bob, _ = library
    first = service.create_folder(alice, "First", None)
    second = service.create_folder(alice, "Second", None)
    nested = service.create_folder(alice, "Nested", first.id)
    file = service.upload(alice, "report.txt", first.id, b"original")
    service.upload(alice, "report.txt", second.id, b"other")
    with pytest.raises(OctopError) as error:
        service.move(alice, file.id, second.id)
    assert error.value.code == ErrorCode.LIBRARY_NAME_TAKEN
    assert ids(service, alice, parent_id=first.id) == {nested.id, file.id}
    for destination in (first.id, nested.id):
        with pytest.raises(OctopError):
            service.move(alice, first.id, destination)
    foreign = service.create_folder(bob, "Foreign", None)
    service.share(bob, foreign.id, "alice", "editor")
    with pytest.raises(OctopError):
        service.move(alice, file.id, foreign.id)
    moved = service.move(alice, file.id, nested.id)
    assert moved.parent_id == nested.id
    assert service.download(alice, file.id)[1] == b"original"
    assert ids(service, alice, parent_id=first.id) == {nested.id}
    service.move(alice, file.id, None)
    assert file.id in ids(service, alice)


def test_space_root_cannot_be_nested(library) -> None:
    service, _, alice, _, _ = library
    space = service.create_space(alice, "Team")
    folder = service.create_folder(alice, "Personal", None)
    assert space.is_space
    assert ids(service, alice, view="spaces") == {space.id}
    assert space.id not in ids(service, alice, view="mine")
    with pytest.raises(OctopError):
        service.move(alice, space.id, folder.id)


def test_type_filters_pagination_and_usage_respect_ownership(library) -> None:
    service, _, alice, bob, _ = library
    folder = service.create_folder(alice, "Folder", None)
    names = ["a.txt", "b.pdf", "c.png", "d.mp3", "e.mp4", "f.bin"]
    files = [service.upload(alice, name, None, b"123") for name in names]
    foreign = service.upload(bob, "foreign.txt", None, b"foreign")
    service.share(bob, foreign.id, "alice", "viewer")
    assert ids(service, alice, file_type="folder") == {folder.id}
    assert ids(service, alice, file_type="document") == {files[0].id, files[1].id}
    for kind, index in (("image", 2), ("audio", 3), ("video", 4), ("other", 5)):
        assert ids(service, alice, file_type=kind) == {files[index].id}
    rows, total, _ = listing(service, alice, file_type="document", limit=1, offset=1)
    assert total == 2 and rows[0].id == files[1].id
    assert service.usage(alice) == {"used_bytes": 18, "file_count": 6, "folder_count": 1}
    service.delete(alice, files[0].id)
    assert service.usage(alice)["used_bytes"] == 18  # Trash retains the original.
    service.purge(alice, files[0].id)
    assert service.usage(alice)["used_bytes"] == 15


def test_move_out_of_shared_folder_revokes_inherited_access(library) -> None:
    service, _, alice, bob, _ = library
    folder = service.create_folder(alice, "Shared", None)
    file = service.upload(alice, "notes.txt", folder.id, b"notes")
    service.share(alice, folder.id, "bob", "viewer")
    service.update(bob, file.id, name=None, favorite=True)
    service.visit(bob, file.id)
    service.move(alice, file.id, None)
    assert ids(service, bob, view="favorites") == set()
    assert ids(service, bob, view="recent") == set()
    with pytest.raises(OctopError):
        service.download(bob, file.id)


def test_schema_35_upgrade_keeps_legacy_files_and_favorites(tmp_path: Path) -> None:
    db = SqlitePool(tmp_path / "legacy.db")
    try:
        old_migrations = [(version, path) for version, path in migrate._discover() if version <= 35]
        with patch.object(migrate, "_discover", return_value=old_migrations):
            migrate.run_migrations(db)
        services = SharedServices(PathLayout(tmp_path), OctopConfig(), RepoBundle.from_pool(db))
        alice = services.user_repo.create(username="alice", password_hash="h", role="user")
        FileStorageService(services).put(
            alice, "legacy.txt", b"legacy", "text/plain", "library", file_id="legacy-file"
        )
        with db.transaction() as conn:
            conn.execute(
                "INSERT INTO library_items(library_item_id, owner_user_id, name, name_key, "
                "kind, mime_type, size_bytes, favorite, created_at, updated_at) "
                "VALUES (?, ?, ?, ?, 'file', 'text/plain', 6, 1, 100, 100)",
                ("legacy-file", alice, "legacy.txt", "legacy.txt"),
            )
        migrate.run_migrations(db)
        migrate.run_migrations(db)
        service = LibraryService(services)
        assert service.download(alice, "legacy-file")[1] == b"legacy"
        assert ids(service, alice, view="favorites") == {"legacy-file"}
        service.update(alice, "legacy-file", name=None, favorite=False)
        migrate.run_migrations(db)
        assert ids(service, alice, view="favorites") == set()
    finally:
        db.close()
