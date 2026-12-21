"""Immutable library revisions. Every read rechecks the live container grant."""

from __future__ import annotations

from difflib import unified_diff
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, Field

from octop.infra.db.repos.library import LibraryItemRow
from octop.infra.db.services import SharedServices
from octop.infra.errors import ErrorCode, OctopError
from octop.infra.library.service import LibraryService
from octop.infra.projects import ProjectService
from octop.infra.references import document_text
from octop.infra.users.identity import User


class Revision(BaseModel):
    version_id: str
    revision: int
    base_version: str | None
    author: str | None
    created_at: int
    origin: str
    note: str
    size_bytes: int


class History(BaseModel):
    name: str
    editable: bool
    text: bool
    versions: list[Revision]


class Change(BaseModel):
    base: str = Field(min_length=1, max_length=128)
    text: str | None = None
    restore: str | None = None
    note: str = Field("", max_length=500)
    origin: Literal["edit", "ai"] = "edit"


class Compare(BaseModel):
    diff: str


class Versions:
    def __init__(self, services: SharedServices, user: User, item_id: str, project_id: str | None):
        self.services = services
        self.user = user
        self.repo = services.library_repo
        self.library = LibraryService(services)
        self.project = project_id
        row: LibraryItemRow | None
        if project_id:
            projects = ProjectService(services)
            role = projects.collaboration_role(project_id, user)
            row = services.repos.project_repo.library_file(project_id, item_id)
            self.editable = bool(
                row
                and row.project_owned
                and (
                    role in ("owner", "admin")
                    or (
                        role == "editor"
                        and services.repos.project_repo.returned_to(project_id, item_id, user.id)
                    )
                )
            )
        else:
            row = self.repo.get(user.id, item_id)
            self.editable = bool(row and row.can_edit)
        if not row or row.kind != "file":
            raise OctopError.localized(ErrorCode.LIBRARY_ITEM_NOT_FOUND)
        self.row = row
        self.text = Path(row.name).suffix.lower() in {".md", ".markdown", ".txt"}
        # Linking an original does not publish revisions that predate the grant.
        self.current_only = not row.project_owned and (
            bool(project_id) or row.owner_user_id != user.id
        )

    def history(self) -> History:
        records = self.repo.versions(self.row.id)
        if self.current_only:
            records = records[:1]
        return History(
            name=self.row.name,
            editable=self.editable,
            text=self.text,
            versions=[Revision.model_validate(v) for v in records],
        )

    def read(self, version: str) -> bytes:
        if self.current_only and self.history().versions[0].version_id != version:
            raise OctopError.localized(ErrorCode.FORBIDDEN)
        return self.library.read_original(self.row, version)

    def extracted(self, version: str) -> str:
        if self.current_only and self.history().versions[0].version_id != version:
            raise OctopError.localized(ErrorCode.FORBIDDEN)
        if not any(v["version_id"] == version for v in self.repo.versions(self.row.id)):
            raise OctopError.localized(ErrorCode.LIBRARY_ITEM_NOT_FOUND)
        cached = self.repo.cached_text(version, self.row.name)
        if cached is not None:
            return cached
        text = document_text(self.row.name, self.read(version))
        self.repo.cache_text(version, self.row.name, text)
        return text

    def body(self, version: str) -> str:
        if not self.text:
            raise OctopError.localized(ErrorCode.ATTACHMENT_UNSUPPORTED_TYPE)
        try:
            return self.read(version).decode("utf-8")
        except UnicodeError as exc:
            raise OctopError.localized(ErrorCode.ATTACHMENT_UNSUPPORTED_TYPE) from exc

    def compare(self, base: str, other: str) -> Compare:
        return Compare(diff=difference(self.body(base), self.body(other)))

    def change(self, change: Change) -> Revision:
        if change.restore and change.text is None:
            return self.commit(change.base, self.read(change.restore), "restore", change.restore)
        if self.text and change.text is not None and change.restore is None:
            return self.commit(change.base, change.text.encode(), change.origin, change.note)
        raise OctopError.localized(ErrorCode.LIBRARY_NAME_INVALID)

    def commit(self, base: str, data: bytes, origin: str, note: str) -> Revision:
        if not self.editable:
            raise OctopError.localized(ErrorCode.FORBIDDEN)
        if len(data) > self.services.config.max_upload_bytes:
            raise OctopError.localized(
                ErrorCode.ATTACHMENT_TOO_LARGE,
                max_mb=max(1, self.services.config.max_upload_bytes // 1048576),
            )
        try:
            version = self.repo.append_version(
                self.row.id, self.user.id, self.project, base, data, origin, note
            )
        except FileExistsError as exc:
            raise OctopError.localized(ErrorCode.LIBRARY_VERSION_CONFLICT) from exc
        except (PermissionError, LookupError) as exc:
            raise OctopError.localized(ErrorCode.FORBIDDEN) from exc
        return next(
            Revision.model_validate(v)
            for v in self.repo.versions(self.row.id)
            if v["version_id"] == version
        )


def difference(before: str, after: str) -> str:
    return "\n".join(
        unified_diff(before.split("\n"), after.split("\n"), fromfile="a", tofile="b", lineterm="")
    )


class Patch(BaseModel):
    base: str
    before: str = Field(min_length=1, max_length=5000)
    after: str = Field(max_length=5000)


class Proposal(Patch):
    kind: Literal["revision_proposal"] = "revision_proposal"
    id: str
    name: str
    project_id: str | None
    shared: bool
    line: int


def propose(v: Versions, patch: Patch) -> Proposal:
    if not v.editable:
        raise OctopError.localized(ErrorCode.FORBIDDEN)
    if v.history().versions[0].version_id != patch.base:
        raise OctopError.localized(ErrorCode.LIBRARY_VERSION_CONFLICT)
    text = v.body(patch.base)
    if text.count(patch.before) != 1 or patch.before == patch.after:
        raise OctopError.localized(ErrorCode.LIBRARY_PATCH_INVALID)
    return Proposal(
        **patch.model_dump(),
        id=v.row.id,
        name=v.row.name,
        project_id=v.project,
        shared=bool(v.project) or v.repo.folder_has_other_readers(v.row.id, None),
        line=text[: text.index(patch.before)].count("\n") + 1,
    )


def confirm(v: Versions, patch: Patch) -> Revision:
    propose(v, patch)
    text = v.body(patch.base).replace(patch.before, patch.after, 1)
    return v.commit(patch.base, text.encode(), "ai", "")
