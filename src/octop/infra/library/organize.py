"""Owner-only filing suggestions. No external processing or implicit sharing."""

from __future__ import annotations

import hashlib
import re
from collections import Counter
from pathlib import Path

from pydantic import BaseModel, Field

from octop.infra.db.services import SharedServices
from octop.infra.errors import ErrorCode, OctopError
from octop.infra.library.service import LibraryService, _name
from octop.infra.library.versions import Versions


class Filing(BaseModel):
    version_id: str
    parent: str | None
    target: str | None
    summary: str = Field(max_length=1200)
    tags: str = Field(max_length=512)
    topic: str = Field(max_length=128)
    acknowledge: bool = False


class Destination(BaseModel):
    id: str
    name: str
    shared: bool
    conflict: bool


class Suggestion(Filing):
    folders: list[Destination]
    matched: str
    shared: bool
    duplicates: list[str]


def require_owner(v: Versions) -> None:
    if v.row.owner_user_id != v.user.id or v.project:
        raise OctopError.localized(ErrorCode.FORBIDDEN)


def suggest(v: Versions) -> Suggestion:
    require_owner(v)
    owner = v.user.id
    row = v.row
    head = v.history().versions[0].version_id
    try:
        body = v.extracted(head)
    except OctopError as exc:
        if exc.code not in (ErrorCode.ATTACHMENT_UNSUPPORTED_TYPE, ErrorCode.ATTACHMENT_TOO_LARGE):
            raise
        body = ""
    title = Path(row.name).stem
    sample = title + "\n" + body[:16000]
    folders = v.repo.personal_items(owner, "folder")
    paths = {f.id: f for f in folders}
    choices = []
    target = row.parent_id
    matched = ""
    for folder in folders:
        name = folder.name
        parent = folder.parent_id
        while parent and parent in paths:
            name = paths[parent].name + "/" + name
            parent = paths[parent].parent_id
        conflict = v.repo.owned_child(owner, folder.id, row.name)
        shared = v.repo.folder_has_other_readers(folder.id, None)
        choices.append(
            Destination(
                id=folder.id,
                name=name,
                shared=shared,
                conflict=bool(conflict and conflict.id != row.id),
            )
        )
        if (
            not shared
            and not conflict
            and len(folder.name) > max(1, len(matched))
            and folder.name.casefold() in sample.casefold()
        ):
            target = folder.id
            matched = folder.name
    shared = v.repo.folder_has_other_readers(row.id, None)
    if shared:
        target = row.parent_id
    phrases = re.findall(r"[A-Za-z][\w-]{2,24}|[\u3400-\u9fff]{2,8}", sample)
    keywords = [w for w, _ in Counter(phrases).most_common(5)]
    info = v.repo.annotation(head)
    duplicates = []
    content = v.read(head)
    for other in v.repo.personal_items(owner, "file", row.size_bytes):
        if other.id != row.id and v.library.read_original(other) == content:
            duplicates.append(other.name)
    return Suggestion(
        version_id=head,
        parent=row.parent_id,
        target=target if not info else row.parent_id,
        summary=info.get("summary", re.sub(r"\s+", " ", body).strip()[:240]),
        tags=info.get("tags", ", ".join(keywords)),
        topic=info.get("topic", matched or (keywords or [title[:128]])[0]),
        folders=choices,
        matched=matched,
        shared=shared,
        duplicates=duplicates,
    )


def apply_filing(v: Versions, body: Filing) -> None:
    require_owner(v)
    if (
        body.target != body.parent
        and not body.acknowledge
        and (
            v.repo.folder_has_other_readers(v.row.id, None)
            or (body.target and v.repo.folder_has_other_readers(body.target, None))
        )
    ):
        raise OctopError.localized(ErrorCode.FORBIDDEN)
    try:
        v.repo.move(
            v.user.id,
            v.row.id,
            body.target,
            annotation=(body.version_id, body.summary, body.tags, body.topic),
            expected_parent=body.parent,
        )
    except RuntimeError as exc:
        raise OctopError.localized(ErrorCode.LIBRARY_VERSION_CONFLICT) from exc
    except FileExistsError as exc:
        raise OctopError.localized(ErrorCode.LIBRARY_NAME_TAKEN) from exc
    except (ValueError, LookupError, PermissionError) as exc:
        raise OctopError.localized(ErrorCode.LIBRARY_PARENT_INVALID) from exc


class ImportResult(BaseModel):
    conflict: bool
    digest: str
    duplicates: list[str]
    item_id: str | None = None


def import_entry(
    services: SharedServices,
    owner: int,
    path: str,
    parent: str | None,
    content: bytes,
    commit: bool,
) -> ImportResult:
    repo = services.library_repo
    library = LibraryService(services)
    parts = [_name(p) for p in path.split("/")]
    if len(parts) < 2 or len(parts) > 64:
        raise OctopError.localized(ErrorCode.LIBRARY_NAME_INVALID)
    if parent:
        root = repo.get(owner, parent)
        if (
            not root
            or root.kind != "folder"
            or root.owner_user_id != owner
            or repo.folder_has_other_readers(parent, None)
        ):
            raise OctopError.localized(ErrorCode.FORBIDDEN)
    missing = False
    for part in parts[:-1]:
        child = repo.owned_child(owner, parent, part)
        if not child:
            if not commit:
                missing = True
                break
            child = library.create_folder(owner, part, parent)
        if child.kind != "folder":
            raise OctopError.localized(ErrorCode.LIBRARY_PARENT_INVALID)
        if repo.folder_has_other_readers(child.id, None):
            raise OctopError.localized(ErrorCode.FORBIDDEN)
        parent = child.id
    conflict = not missing and repo.owned_child(owner, parent, parts[-1]) is not None
    result = ImportResult(
        conflict=conflict, digest=hashlib.sha256(content).hexdigest(), duplicates=[]
    )
    if commit:
        if conflict:
            raise OctopError.localized(ErrorCode.LIBRARY_NAME_TAKEN)
        result.item_id = library.upload(owner, parts[-1], parent, content).id
    else:
        result.duplicates = [
            f.name
            for f in repo.personal_items(owner, "file", len(content))
            if library.read_original(f) == content
        ]
    return result
