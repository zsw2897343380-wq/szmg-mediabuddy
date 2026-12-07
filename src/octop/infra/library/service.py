"""Owner-scoped file and folder operations."""

from __future__ import annotations

import logging
import mimetypes

from octop.infra.db.repos.library import LibraryItemRow
from octop.infra.db.services import SharedServices
from octop.infra.errors import ErrorCode, OctopError
from octop.infra.file_storage.service import FileStorageService
from octop.infra.library.blobs import LibraryBlobs
from octop.infra.utils.ulid import new_ulid

logger = logging.getLogger(__name__)


def _name(value: str) -> str:
    value = value.strip()
    if (
        not value
        or len(value) > 255
        or value in {".", ".."}
        or any(c in "/\\\x00" or ord(c) < 32 or ord(c) == 127 for c in value)
    ):
        raise OctopError.localized(ErrorCode.LIBRARY_NAME_INVALID)
    return value


class LibraryService:
    def __init__(self, services: SharedServices) -> None:
        self._repo = services.library_repo
        self._blobs = LibraryBlobs(services.paths, services.config.database)
        self._files = FileStorageService(services)
        self._max_bytes = services.config.max_upload_bytes

    def _get(self, owner_id: int, item_id: str) -> LibraryItemRow:
        row = self._repo.get(owner_id, item_id)
        if row is None:
            raise OctopError.localized(ErrorCode.LIBRARY_ITEM_NOT_FOUND)
        return row

    def _parent(self, owner_id: int, parent_id: str | None) -> str | None:
        if not parent_id:
            return None
        row = self._repo.get(owner_id, parent_id)
        if row is None or row.kind != "folder":
            raise OctopError.localized(ErrorCode.LIBRARY_PARENT_INVALID)
        return row.id

    def list_items(
        self,
        owner_id: int,
        *,
        parent_id: str | None,
        query: str,
        favorite: bool | None,
        limit: int,
        offset: int,
    ) -> tuple[list[LibraryItemRow], int, list[LibraryItemRow]]:
        query = query.strip()
        breadcrumbs: list[LibraryItemRow] = []
        if not query and favorite is None:
            parent_id = self._parent(owner_id, parent_id)
            ancestor = parent_id
            while ancestor:
                row = self._get(owner_id, ancestor)
                breadcrumbs.append(row)
                ancestor = row.parent_id
            breadcrumbs.reverse()
        items, total = self._repo.list_items(
            owner_id,
            parent_id=parent_id,
            query=query,
            favorite=favorite,
            limit=limit,
            offset=offset,
        )
        return items, total, breadcrumbs

    def create_folder(self, owner_id: int, name: str, parent_id: str | None) -> LibraryItemRow:
        return self._create(
            owner_id,
            name=_name(name),
            parent_id=self._parent(owner_id, parent_id),
            kind="folder",
            item_id=new_ulid(),
        )

    def _create(
        self,
        owner_id: int,
        *,
        name: str,
        parent_id: str | None,
        kind: str,
        item_id: str,
        mime_type: str = "",
        size_bytes: int = 0,
    ) -> LibraryItemRow:
        try:
            row = self._repo.create(
                owner_user_id=owner_id,
                item_id=item_id,
                parent_id=parent_id,
                name=name,
                kind=kind,
                mime_type=mime_type,
                size_bytes=size_bytes,
            )
        except LookupError as exc:
            raise OctopError.localized(ErrorCode.LIBRARY_PARENT_INVALID) from exc
        if row is None:
            raise OctopError.localized(ErrorCode.LIBRARY_NAME_TAKEN)
        return row

    def upload(
        self, owner_id: int, name: str, parent_id: str | None, content: bytes
    ) -> LibraryItemRow:
        name = _name(name)
        parent_id = self._parent(owner_id, parent_id)
        if len(content) > self._max_bytes:
            raise OctopError.localized(
                ErrorCode.ATTACHMENT_TOO_LARGE, max_mb=max(1, self._max_bytes // 1024 // 1024)
            )
        item_id = new_ulid()
        try:
            self._files.put(
                owner_id,
                name,
                content,
                mimetypes.guess_type(name)[0] or "application/octet-stream",
                "library",
                file_id=item_id,
            )
            return self._create(
                owner_id,
                name=name,
                parent_id=parent_id,
                kind="file",
                item_id=item_id,
                mime_type=mimetypes.guess_type(name)[0] or "application/octet-stream",
                size_bytes=len(content),
            )
        except Exception:
            self._cleanup(owner_id, item_id)
            raise

    def update(
        self, owner_id: int, item_id: str, *, name: str | None, favorite: bool | None
    ) -> LibraryItemRow:
        current = self._get(owner_id, item_id)
        name = _name(name) if name is not None else None
        try:
            row = self._repo.update(
                owner_id,
                item_id,
                name=name,
                favorite=favorite,
                mime_type=(mimetypes.guess_type(name)[0] or "application/octet-stream")
                if name is not None and current.kind == "file"
                else None,
            )
        except FileExistsError as exc:
            raise OctopError.localized(ErrorCode.LIBRARY_NAME_TAKEN) from exc
        if row is None:
            raise OctopError.localized(ErrorCode.LIBRARY_ITEM_NOT_FOUND)
        return row

    def delete(self, owner_id: int, item_id: str) -> None:
        rows = self._repo.delete_tree(owner_id, item_id)
        if not rows:
            raise OctopError.localized(ErrorCode.LIBRARY_ITEM_NOT_FOUND)
        for row in rows:
            if row.kind == "file":
                self._cleanup(owner_id, row.id)

    def _cleanup(self, owner_id: int, item_id: str) -> None:
        try:
            if self._files.repo.get(item_id):
                self._files.delete(item_id)
            else:
                self._blobs.delete(owner_id, item_id)
        except Exception:
            logger.exception("Could not remove library original %s for user %s", item_id, owner_id)

    def download(self, owner_id: int, item_id: str) -> tuple[LibraryItemRow, bytes]:
        row = self._get(owner_id, item_id)
        if row.kind != "file":
            raise OctopError.localized(ErrorCode.LIBRARY_ITEM_NOT_FOUND)
        try:
            if self._files.repo.get(item_id):
                return row, self._files.read(item_id)[1]
            return row, self._blobs.read(owner_id, item_id)
        except FileNotFoundError as exc:
            raise OctopError.localized(ErrorCode.LIBRARY_ITEM_NOT_FOUND) from exc
