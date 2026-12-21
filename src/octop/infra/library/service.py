"""Owner-scoped file and folder operations."""

from __future__ import annotations

import hashlib
import logging
import mimetypes
import secrets
import time
from io import BytesIO
from typing import Any, Literal

from octop.infra.db.repos.library import DraftOrigin, LibraryItemRow
from octop.infra.db.services import SharedServices
from octop.infra.errors import ErrorCode, OctopError
from octop.infra.file_storage.service import FileStorageService
from octop.infra.library.blobs import LibraryBlobs
from octop.infra.users.identity import InviteCandidate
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
        self._users = services.user_repo

    def _get(self, owner_id: int, item_id: str) -> LibraryItemRow:
        row = self._repo.get(owner_id, item_id)
        if row is None:
            raise OctopError.localized(ErrorCode.LIBRARY_ITEM_NOT_FOUND)
        return row

    def _parent(self, owner_id: int, parent_id: str | None, *, write: bool = False) -> str | None:
        if not parent_id:
            return None
        row = self._repo.get(owner_id, parent_id)
        if row is None or row.kind != "folder":
            raise OctopError.localized(ErrorCode.LIBRARY_PARENT_INVALID)
        if write and not row.can_edit:
            raise OctopError.localized(ErrorCode.FORBIDDEN)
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
        view: str = "mine",
        file_type: str = "all",
        sort: str = "name",
    ) -> tuple[list[LibraryItemRow], int, list[LibraryItemRow]]:
        query = query.strip()
        breadcrumbs: list[LibraryItemRow] = []
        if parent_id and favorite is None:
            parent_id = self._parent(owner_id, parent_id)
            ancestor = parent_id
            while ancestor:
                row = self._repo.get(owner_id, ancestor)
                if row is None:
                    break  # A directly shared child must not reveal private ancestors.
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
            view=view,
            file_type=file_type,
            sort=sort,
        )
        return items, total, breadcrumbs

    def create_folder(self, owner_id: int, name: str, parent_id: str | None) -> LibraryItemRow:
        return self._create(
            owner_id,
            name=_name(name),
            parent_id=self._parent(owner_id, parent_id, write=True),
            kind="folder",
            item_id=new_ulid(),
        )

    def create_space(self, owner_id: int, name: str) -> LibraryItemRow:
        return self._create(
            owner_id,
            name=_name(name),
            parent_id=None,
            kind="folder",
            item_id=new_ulid(),
            is_space=True,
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
        is_space: bool = False,
        draft: DraftOrigin | None = None,
    ) -> LibraryItemRow:
        try:
            row = self._repo.create(
                owner_user_id=self._get(owner_id, parent_id).owner_user_id
                if parent_id
                else owner_id,
                actor_id=owner_id,
                item_id=item_id,
                parent_id=parent_id,
                name=name,
                kind=kind,
                mime_type=mime_type,
                size_bytes=size_bytes,
                is_space=is_space,
                draft=draft,
            )
        except LookupError as exc:
            raise OctopError.localized(ErrorCode.LIBRARY_PARENT_INVALID) from exc
        except PermissionError as exc:
            raise OctopError.localized(ErrorCode.FORBIDDEN) from exc
        if row is None:
            raise OctopError.localized(ErrorCode.LIBRARY_NAME_TAKEN)
        return row

    def create_document(
        self,
        owner_id: int,
        name: str,
        parent_id: str | None,
        extension: Literal["docx", "xlsx", "pptx"],
    ) -> LibraryItemRow:
        name = _name(name)
        self._parent(owner_id, parent_id, write=True)
        if not name.lower().endswith("." + extension):
            name += "." + extension
        output = BytesIO()
        if extension == "docx":
            from docx import Document

            Document().save(output)
        elif extension == "xlsx":
            from openpyxl import Workbook

            Workbook().save(output)
        else:
            from pptx import Presentation

            deck = Presentation()
            deck.slides.add_slide(deck.slide_layouts[0])
            deck.save(output)
        return self.upload(owner_id, name, parent_id, output.getvalue())

    def upload(
        self,
        owner_id: int,
        name: str,
        parent_id: str | None,
        content: bytes,
        *,
        draft: DraftOrigin | None = None,
    ) -> LibraryItemRow:
        name = _name(name)
        parent_id = self._parent(owner_id, parent_id, write=True)
        storage_owner = self._get(owner_id, parent_id).owner_user_id if parent_id else owner_id
        if len(content) > self._max_bytes:
            raise OctopError.localized(
                ErrorCode.ATTACHMENT_TOO_LARGE, max_mb=max(1, self._max_bytes // 1024 // 1024)
            )
        item_id = new_ulid()
        try:
            self._files.put(
                storage_owner,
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
                draft=draft,
            )
        except Exception:
            self._cleanup(storage_owner, item_id)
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
        except PermissionError as exc:
            raise OctopError.localized(ErrorCode.FORBIDDEN) from exc
        except LookupError as exc:
            raise OctopError.localized(ErrorCode.LIBRARY_ITEM_NOT_FOUND) from exc
        if row is None:
            raise OctopError.localized(ErrorCode.LIBRARY_ITEM_NOT_FOUND)
        return row

    def delete(self, owner_id: int, item_id: str) -> None:
        try:
            self._repo.trash(owner_id, item_id)
        except LookupError as exc:
            raise OctopError.localized(ErrorCode.LIBRARY_ITEM_NOT_FOUND) from exc
        except PermissionError as exc:
            raise OctopError.localized(ErrorCode.FORBIDDEN) from exc

    def restore(self, user_id: int, item_id: str) -> LibraryItemRow:
        try:
            return self._repo.restore(user_id, item_id)
        except LookupError as exc:
            raise OctopError.localized(ErrorCode.LIBRARY_ITEM_NOT_FOUND) from exc
        except FileExistsError as exc:
            raise OctopError.localized(ErrorCode.LIBRARY_NAME_TAKEN) from exc

    def purge(self, user_id: int, item_id: str) -> None:
        try:
            rows = self._repo.purge(user_id, item_id)
        except LookupError as exc:
            raise OctopError.localized(ErrorCode.LIBRARY_ITEM_NOT_FOUND) from exc
        for row in rows:
            if row.kind == "file":
                self._cleanup(row.owner_user_id, row.id)

    def can_write(self, user_id: int, parent_id: str | None) -> bool:
        return self._get(user_id, parent_id).can_edit if parent_id else True

    def visit(self, user_id: int, item_id: str) -> None:
        try:
            self._repo.visit(user_id, item_id)
        except LookupError as exc:
            raise OctopError.localized(ErrorCode.LIBRARY_ITEM_NOT_FOUND) from exc

    def usage(self, user_id: int) -> dict[str, int]:
        return self._repo.usage(user_id)

    def move(self, user_id: int, item_id: str, parent_id: str | None) -> LibraryItemRow:
        try:
            return self._repo.move(user_id, item_id, parent_id)
        except PermissionError as exc:
            raise OctopError.localized(ErrorCode.FORBIDDEN) from exc
        except LookupError as exc:
            raise OctopError.localized(ErrorCode.LIBRARY_ITEM_NOT_FOUND) from exc
        except FileExistsError as exc:
            raise OctopError.localized(ErrorCode.LIBRARY_NAME_TAKEN) from exc
        except ValueError as exc:
            raise OctopError.localized(ErrorCode.LIBRARY_PARENT_INVALID) from exc

    def invite_candidates(self, user_id: int, item_id: str) -> list[InviteCandidate]:
        self.shares(user_id, item_id)
        owner = self._get(user_id, item_id).owner_user_id
        account = self._users.get(owner)
        return [
            InviteCandidate(**row)
            for row in self._users.invite_candidates(user_id)
            if account and row["username"] != account.username
        ]

    def invitation_status(self, user_id: int, item_id: str) -> dict[str, Any] | None:
        try:
            return self._repo.invitation_status(user_id, item_id)
        except PermissionError as exc:
            raise OctopError.localized(ErrorCode.FORBIDDEN) from exc

    def replace_invitation(
        self, user_id: int, item_id: str, permission: str | None, days: int = 7
    ) -> dict[str, Any] | None:
        token = secrets.token_urlsafe(32) if permission else None
        expires = int(time.time()) + days * 86400
        try:
            self._repo.replace_invitation(
                user_id,
                item_id,
                hashlib.sha256(token.encode()).hexdigest() if token else None,
                permission or "viewer",
                expires,
            )
        except LookupError as exc:
            raise OctopError.localized(ErrorCode.LIBRARY_ITEM_NOT_FOUND) from exc
        except PermissionError as exc:
            raise OctopError.localized(ErrorCode.FORBIDDEN) from exc
        return {"token": token, "permission": permission, "expires_at": expires} if token else None

    def invitation(self, user_id: int, item_id: str, token: str, accept: bool) -> dict[str, Any]:
        result = self._repo.invitation(
            user_id, item_id, hashlib.sha256(token.encode()).hexdigest(), accept
        )
        if not result:
            raise OctopError.localized(ErrorCode.LIBRARY_ITEM_NOT_FOUND)
        if accept:
            result["item"] = self._get(user_id, item_id)
        return result

    def group_access(
        self, user_id: int, item_id: str, group_id: str | None = None, permission: str | None = None
    ) -> dict[str, Any]:
        try:
            if group_id is not None:
                self._repo.share_group(user_id, item_id, group_id, permission)
            return self._repo.group_access(user_id, item_id)
        except LookupError as exc:
            raise OctopError.localized(ErrorCode.LIBRARY_ITEM_NOT_FOUND) from exc
        except PermissionError as exc:
            raise OctopError.localized(ErrorCode.FORBIDDEN) from exc
        except ValueError as exc:
            raise OctopError.localized(ErrorCode.LIBRARY_MEMBER_INVALID) from exc

    def shares(self, user_id: int, item_id: str) -> list[dict[str, Any]]:
        try:
            return self._repo.shares(user_id, item_id)
        except LookupError as exc:
            raise OctopError.localized(ErrorCode.LIBRARY_ITEM_NOT_FOUND) from exc
        except PermissionError as exc:
            raise OctopError.localized(ErrorCode.FORBIDDEN) from exc

    def share(
        self, user_id: int, item_id: str, username: str, permission: str
    ) -> list[dict[str, Any]]:
        self.shares(user_id, item_id)  # Check ownership before looking up another account.
        target = self._users.get_by_username(username.strip())
        if target is None or target.disabled or target.id == user_id:
            raise OctopError.localized(ErrorCode.LIBRARY_MEMBER_INVALID)
        if permission not in {"viewer", "editor", "admin"}:
            raise OctopError.localized(ErrorCode.LIBRARY_MEMBER_INVALID)
        try:
            self._repo.share(user_id, item_id, target.id, permission)
        except LookupError as exc:
            raise OctopError.localized(ErrorCode.LIBRARY_ITEM_NOT_FOUND) from exc
        except PermissionError as exc:
            raise OctopError.localized(ErrorCode.FORBIDDEN) from exc
        return self.shares(user_id, item_id)

    def unshare(self, user_id: int, item_id: str, target_user_id: int) -> None:
        try:
            self._repo.share(user_id, item_id, target_user_id, None)
        except LookupError as exc:
            raise OctopError.localized(ErrorCode.LIBRARY_ITEM_NOT_FOUND) from exc
        except PermissionError as exc:
            raise OctopError.localized(ErrorCode.FORBIDDEN) from exc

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
        content = self.read_original(row)
        self.visit(owner_id, item_id)
        return row, content

    def read_original(self, row: LibraryItemRow, version_id: str | None = None) -> bytes:
        """Read an already authorized active file without recording an owner visit."""
        item_id = row.id
        if row.kind != "file" or row.deleted_at is not None:
            raise OctopError.localized(ErrorCode.LIBRARY_ITEM_NOT_FOUND)
        try:
            payload = self._repo.payload(item_id, version_id)
            if payload is not None:
                return payload
            if row.project_owned:
                raise FileNotFoundError
            if self._files.repo.get(item_id):
                content = self._files.read(item_id)[1]
            else:
                content = self._blobs.read(row.owner_user_id, item_id)
        except (FileNotFoundError, LookupError) as exc:
            raise OctopError.localized(ErrorCode.LIBRARY_ITEM_NOT_FOUND) from exc
        return content
