"""Library HTTP adapters with owner and inherited collaboration permissions."""

from __future__ import annotations

import asyncio
from functools import partial
from typing import Literal

from fastapi import APIRouter, Depends, File, Form, Query, UploadFile
from fastapi.responses import Response
from pydantic import BaseModel, ConfigDict, Field

from octop.api.common.content_disposition import content_disposition
from octop.api.common.upload_limit import read_upload_capped
from octop.api.common.workspace import require_running_workspace, workspace_api_path
from octop.api.deps import current_user, get_server
from octop.api.routers import workspace as workspace_routes
from octop.infra.library.artifacts import artifact_path
from octop.infra.library.drafts import (
    DraftDetails,
    DraftProject,
    DraftReceipt,
    DraftService,
    SaveDraft,
)
from octop.infra.library.organize import (
    Filing,
    ImportResult,
    Suggestion,
    apply_filing,
    import_entry,
    suggest,
)
from octop.infra.library.search import Hit, SearchQuery, search
from octop.infra.library.service import LibraryService
from octop.infra.library.versions import (
    Change,
    Compare,
    History,
    Patch,
    Proposal,
    Revision,
    Versions,
    confirm,
    propose,
)
from octop.infra.projects import ProjectLibraryItem
from octop.infra.references import DocumentReference, document_reference
from octop.infra.server import OctopServer
from octop.infra.users.identity import InviteCandidate, User

router = APIRouter(prefix="/library")


class LibraryItem(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    parent_id: str | None
    name: str
    kind: Literal["file", "folder"]
    mime_type: str
    size_bytes: int
    favorite: bool
    created_at: int = Field(description="Creation time as Unix seconds.")
    updated_at: int = Field(description="Last change as Unix seconds.")
    deleted_at: int | None = Field(
        description="Time moved to trash as Unix seconds, if applicable."
    )
    owner_name: str
    parent_name: str
    accessed_at: int | None = Field(description="This user's last visit as Unix seconds.")
    is_space: bool
    can_edit: bool
    can_manage: bool
    can_share: bool
    can_delete: bool


class LibraryBreadcrumb(BaseModel):
    id: str
    name: str


class LibraryList(BaseModel):
    items: list[LibraryItem]
    total: int
    current_folder: LibraryItem | None = None
    breadcrumbs: list[LibraryBreadcrumb]
    can_write: bool


class LibraryUsage(BaseModel):
    used_bytes: int
    file_count: int
    folder_count: int


class LibraryShare(BaseModel):
    source_id: str = Field(
        description="Item granting access. A different ID indicates inherited access."
    )
    source_name: str
    user_id: int
    username: str
    display_name: str
    permission: Literal["viewer", "editor", "admin"]


class ShareBody(BaseModel):
    username: str = Field(min_length=1, max_length=255, description="An existing local account.")
    permission: Literal["viewer", "editor", "admin"] = "viewer"


class LinkRole(BaseModel):
    permission: Literal["viewer", "editor"]


class LinkOptions(LinkRole):
    days: Literal[1, 7, 30] = 7


class LinkStatus(LinkRole):
    expires_at: int = Field(description="Expiry in Unix seconds.")


class CreatedLink(LinkStatus):
    token: str = Field(description="Returned once. Place in the invitation URL fragment.")


class LinkToken(BaseModel):
    token: str = Field(min_length=43, max_length=43)


class LinkPreview(LinkStatus):
    inviter: str
    name: str
    kind: Literal["folder", "file"]
    is_space: bool


class AcceptedLink(LinkPreview):
    item: LibraryItem


class GroupOption(BaseModel):
    group_id: str
    name: str


class GroupGrant(GroupOption):
    permission: Literal["viewer", "editor"]
    enabled: bool
    source_id: str
    source_name: str


class LibraryGroups(BaseModel):
    groups: list[GroupOption]
    grants: list[GroupGrant]


class GroupChange(BaseModel):
    permission: Literal["viewer", "editor"] | None = Field(
        description="Pass null to remove this direct grant."
    )


class MoveBody(BaseModel):
    parent_id: str | None = Field(
        default=None, description="Destination folder, or null for My files."
    )


class ArtifactItem(BaseModel):
    path: str
    name: str
    is_dir: bool
    size_bytes: int


class ArtifactList(BaseModel):
    path: str
    items: list[ArtifactItem]


class ImportBody(BaseModel):
    agent_id: str
    path: str
    parent_id: str | None = None


class FolderBody(BaseModel):
    name: str = Field(min_length=1, max_length=255)
    parent_id: str | None = None


class DocumentBody(FolderBody):
    extension: Literal["docx", "xlsx", "pptx"]


class UpdateBody(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=255)
    favorite: bool | None = None


def _service(server: OctopServer) -> LibraryService:
    assert server.services is not None
    return LibraryService(server.services)


@router.post(
    "/documents",
    response_model=LibraryItem,
    status_code=201,
    summary="Create an empty Office file in a writable library folder",
)
async def create_document(
    body: DocumentBody,
    user: User = Depends(current_user),
    server: OctopServer = Depends(get_server),
) -> LibraryItem:
    row = await asyncio.get_running_loop().run_in_executor(
        None, _service(server).create_document, user.id, body.name, body.parent_id, body.extension
    )
    return LibraryItem.model_validate(row)


@router.get(
    "/artifacts",
    response_model=ArtifactList,
    summary="Browse workspace artifacts for library import",
    description="Uses an explicit running agent or project and existing workspace owner permissions. Internal system files are excluded.",
)
async def artifacts(
    agent_id: str,
    path: str = ".",
    user: User = Depends(current_user),
    server: OctopServer = Depends(get_server),
) -> ArtifactList:
    relative = artifact_path(workspace_api_path(path))
    rows = await workspace_routes.list_tree(
        agent_id, path=relative, from_workspace=True, as_user=None, user=user, server=server
    )
    return ArtifactList(
        path=relative,
        items=[
            ArtifactItem(
                path=str(row["path"]),
                name=str(row["path"]).rsplit("/", 1)[-1],
                is_dir=bool(row.get("is_dir")),
                size_bytes=int(row.get("size") or 0),
            )
            for row in rows
            if artifact_path(str(row["path"]), strict=False) is not None
        ],
    )


@router.get(
    "/items/{item_id}/reference",
    summary="Extract a chat reference from an accessible library document",
    description="Checks current sharing permissions. Returns up to 20,000 characters of document text.",
)
async def library_reference(
    item_id: str,
    response: Response,
    user: User = Depends(current_user),
    server: OctopServer = Depends(get_server),
) -> DocumentReference:
    response.headers["Cache-Control"] = "no-store"
    loop = asyncio.get_running_loop()
    row, content = await loop.run_in_executor(None, _service(server).download, user.id, item_id)
    return await loop.run_in_executor(None, document_reference, row.name, content)


@router.get(
    "/artifacts/reference",
    summary="Extract a chat reference from a workspace document",
    description="Requires a running workspace and owner permissions and excludes internal files. Returns up to 20,000 characters per page. Pass version_id with next_offset as offset, or a one-based paragraph.",
)
async def artifact_reference(
    agent_id: str,
    path: str,
    response: Response,
    user: User = Depends(current_user),
    server: OctopServer = Depends(get_server),
) -> DocumentReference:
    response.headers["Cache-Control"] = "no-store"
    await require_running_workspace(
        agent_id, user=user, as_user=None, server=server, owner_only=True
    )
    name, content = await workspace_routes.read_workspace_original(
        agent_id,
        artifact_path(workspace_api_path(path)),
        from_workspace=True,
        as_user=None,
        user=user,
        server=server,
    )
    return await asyncio.get_running_loop().run_in_executor(None, document_reference, name, content)


@router.post(
    "/import",
    response_model=LibraryItem,
    status_code=201,
    summary="Copy a workspace artifact into the library",
    description="Copies original bytes through the existing workspace access checks and file storage. Does not delete the source or execute the file.",
)
async def import_artifact(
    body: ImportBody, user: User = Depends(current_user), server: OctopServer = Depends(get_server)
) -> LibraryItem:
    path = artifact_path(workspace_api_path(body.path))
    await require_running_workspace(
        body.agent_id, user=user, as_user=None, server=server, owner_only=True
    )
    name, content = await workspace_routes.read_workspace_original(
        body.agent_id, path, from_workspace=True, as_user=None, user=user, server=server
    )
    row = await asyncio.get_running_loop().run_in_executor(
        None, _service(server).upload, user.id, name, body.parent_id, content
    )
    return LibraryItem.model_validate(row)


@router.get(
    "/items",
    response_model=LibraryList,
    summary="Browse library files, spaces and personal views",
    description="Only owned or explicitly shared items are visible. Folder shares inherit to descendants. Recent visits and favorites are personal; administrators do not bypass sharing permissions.",
)
async def list_items(
    parent_id: str | None = None,
    q: str = Query(default="", max_length=255),
    favorite: bool | None = None,
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    view: Literal["mine", "recent", "shared", "favorites", "spaces", "trash"] = "mine",
    file_type: Literal["all", "folder", "document", "image", "audio", "video", "other"] = "all",
    sort: Literal["name", "updated", "accessed"] = "name",
    user: User = Depends(current_user),
    server: OctopServer = Depends(get_server),
) -> LibraryList:
    items, total, breadcrumbs = await asyncio.get_running_loop().run_in_executor(
        None,
        partial(
            _service(server).list_items,
            user.id,
            parent_id=parent_id,
            query=q,
            favorite=favorite,
            limit=limit,
            offset=offset,
            view=view,
            file_type=file_type,
            sort=sort,
        ),
    )
    return LibraryList(
        items=[LibraryItem.model_validate(row) for row in items],
        total=total,
        current_folder=LibraryItem.model_validate(breadcrumbs[-1])
        if breadcrumbs and breadcrumbs[-1].id == parent_id
        else None,
        breadcrumbs=[LibraryBreadcrumb(id=row.id, name=row.name) for row in breadcrumbs],
        can_write=view != "trash"
        and await asyncio.get_running_loop().run_in_executor(
            None, _service(server).can_write, user.id, parent_id
        ),
    )


@router.get("/usage", response_model=LibraryUsage, summary="Get owned library storage usage")
async def library_usage(
    user: User = Depends(current_user), server: OctopServer = Depends(get_server)
) -> LibraryUsage:
    result = await asyncio.get_running_loop().run_in_executor(None, _service(server).usage, user.id)
    return LibraryUsage.model_validate(result)


@router.post(
    "/spaces",
    response_model=LibraryItem,
    status_code=201,
    summary="Create a team library space",
    description="Creates an owner-managed root folder. Invite existing accounts using its shares endpoint.",
)
async def create_space(
    body: FolderBody, user: User = Depends(current_user), server: OctopServer = Depends(get_server)
) -> LibraryItem:
    row = await asyncio.get_running_loop().run_in_executor(
        None, _service(server).create_space, user.id, body.name
    )
    return LibraryItem.model_validate(row)


@router.post(
    "/items/{item_id}/move",
    response_model=LibraryItem,
    summary="Move an owned library item",
    description="The destination must belong to the same owner. Moving changes inherited access. Team space roots cannot move.",
)
async def move_item(
    item_id: str,
    body: MoveBody,
    user: User = Depends(current_user),
    server: OctopServer = Depends(get_server),
) -> LibraryItem:
    row = await asyncio.get_running_loop().run_in_executor(
        None, _service(server).move, user.id, item_id, body.parent_id
    )
    return LibraryItem.model_validate(row)


@router.post("/items/{item_id}/visit", status_code=204, summary="Record a personal library visit")
async def visit_item(
    item_id: str, user: User = Depends(current_user), server: OctopServer = Depends(get_server)
) -> Response:
    await asyncio.get_running_loop().run_in_executor(None, _service(server).visit, user.id, item_id)
    return Response(status_code=204)


_LINK = "/items/{item_id}/invitation"


@router.get(_LINK, summary="Inspect the current library invitation without revealing its token")
async def link_status(
    item_id: str,
    response: Response,
    user: User = Depends(current_user),
    server: OctopServer = Depends(get_server),
) -> LinkStatus | None:
    response.headers["Cache-Control"] = "no-store"
    data = await asyncio.to_thread(_service(server).invitation_status, user.id, item_id)
    return LinkStatus.model_validate(data) if data else None


@router.put(
    _LINK,
    summary="Create or reset a role-based library invitation",
    description="Replaces the previous link for this item. Existing members keep their grants.",
)
async def create_link(
    item_id: str,
    body: LinkOptions,
    response: Response,
    user: User = Depends(current_user),
    server: OctopServer = Depends(get_server),
) -> CreatedLink:
    response.headers["Cache-Control"] = "no-store"
    return CreatedLink.model_validate(
        await asyncio.to_thread(
            _service(server).replace_invitation, user.id, item_id, body.permission, body.days
        )
    )


@router.delete(
    _LINK,
    status_code=204,
    summary="Revoke the current library link without removing accepted members",
)
async def revoke_link(
    item_id: str, user: User = Depends(current_user), server: OctopServer = Depends(get_server)
) -> None:
    await asyncio.to_thread(_service(server).replace_invitation, user.id, item_id, None)


@router.post(_LINK + "/preview", summary="Preview an invitation without granting access")
async def preview_link(
    item_id: str,
    body: LinkToken,
    response: Response,
    user: User = Depends(current_user),
    server: OctopServer = Depends(get_server),
) -> LinkPreview:
    response.headers["Cache-Control"] = "no-store"
    return LinkPreview.model_validate(
        await asyncio.to_thread(_service(server).invitation, user.id, item_id, body.token, False)
    )


@router.post(
    _LINK + "/accept", summary="Accept a library invitation and return the accessible item"
)
async def accept_link(
    item_id: str,
    body: LinkToken,
    response: Response,
    user: User = Depends(current_user),
    server: OctopServer = Depends(get_server),
) -> AcceptedLink:
    response.headers["Cache-Control"] = "no-store"
    return AcceptedLink.model_validate(
        await asyncio.to_thread(_service(server).invitation, user.id, item_id, body.token, True)
    )


@router.get("/items/{item_id}/groups", summary="List enabled groups and inherited library grants")
async def library_groups(
    item_id: str, user: User = Depends(current_user), server: OctopServer = Depends(get_server)
) -> LibraryGroups:
    return LibraryGroups.model_validate(
        await asyncio.to_thread(_service(server).group_access, user.id, item_id)
    )


@router.put(
    "/items/{item_id}/groups/{group_id}", summary="Set or revoke a direct library group grant"
)
async def change_library_group(
    item_id: str,
    group_id: str,
    body: GroupChange,
    user: User = Depends(current_user),
    server: OctopServer = Depends(get_server),
) -> LibraryGroups:
    return LibraryGroups.model_validate(
        await asyncio.to_thread(
            _service(server).group_access, user.id, item_id, group_id, body.permission
        )
    )


@router.get(
    "/items/{item_id}/shares/candidates", summary="List active accounts for library invitations"
)
async def library_candidates(
    item_id: str, user: User = Depends(current_user), server: OctopServer = Depends(get_server)
) -> list[InviteCandidate]:
    return await asyncio.to_thread(_service(server).invite_candidates, user.id, item_id)


@router.get(
    "/items/{item_id}/shares",
    response_model=list[LibraryShare],
    summary="List directly invited library members",
)
async def list_shares(
    item_id: str, user: User = Depends(current_user), server: OctopServer = Depends(get_server)
) -> list[LibraryShare]:
    rows = await asyncio.get_running_loop().run_in_executor(
        None, _service(server).shares, user.id, item_id
    )
    return [LibraryShare.model_validate(row) for row in rows]


@router.put(
    "/items/{item_id}/shares",
    response_model=list[LibraryShare],
    summary="Invite or change a library member",
    description="Space owners appoint admins. Owners and inherited space admins grant viewer or editor access.",
)
async def share_item(
    item_id: str,
    body: ShareBody,
    user: User = Depends(current_user),
    server: OctopServer = Depends(get_server),
) -> list[LibraryShare]:
    rows = await asyncio.get_running_loop().run_in_executor(
        None, _service(server).share, user.id, item_id, body.username, body.permission
    )
    return [LibraryShare.model_validate(row) for row in rows]


@router.delete(
    "/items/{item_id}/shares/{member_id}",
    status_code=204,
    summary="Revoke a direct library invitation",
    description="Owners and space admins can revoke direct access. Access inherited from another shared ancestor remains effective.",
)
async def unshare_item(
    item_id: str,
    member_id: int,
    user: User = Depends(current_user),
    server: OctopServer = Depends(get_server),
) -> Response:
    await asyncio.get_running_loop().run_in_executor(
        None, _service(server).unshare, user.id, item_id, member_id
    )
    return Response(status_code=204)


@router.post(
    "/folders", response_model=LibraryItem, status_code=201, summary="Create a personal folder"
)
async def create_folder(
    body: FolderBody,
    user: User = Depends(current_user),
    server: OctopServer = Depends(get_server),
) -> LibraryItem:
    row = await asyncio.get_running_loop().run_in_executor(
        None, _service(server).create_folder, user.id, body.name, body.parent_id
    )
    return LibraryItem.model_validate(row)


@router.post(
    "/files",
    response_model=LibraryItem,
    status_code=201,
    summary="Upload a personal file",
    description="Store an original file without indexing or requiring a running agent. Duplicate sibling names return 409.",
)
async def upload_file(
    file: UploadFile = File(...),
    parent_id: str | None = Form(default=None),
    user: User = Depends(current_user),
    server: OctopServer = Depends(get_server),
) -> LibraryItem:
    assert server.services is not None
    content = await read_upload_capped(file, max_bytes=server.services.config.max_upload_bytes)
    row = await asyncio.get_running_loop().run_in_executor(
        None, _service(server).upload, user.id, file.filename or "", parent_id, content
    )
    return LibraryItem.model_validate(row)


@router.patch(
    "/items/{item_id}", response_model=LibraryItem, summary="Rename or favorite a personal item"
)
async def update_item(
    item_id: str,
    body: UpdateBody,
    user: User = Depends(current_user),
    server: OctopServer = Depends(get_server),
) -> LibraryItem:
    row = await asyncio.get_running_loop().run_in_executor(
        None,
        partial(_service(server).update, user.id, item_id, name=body.name, favorite=body.favorite),
    )
    return LibraryItem.model_validate(row)


@router.delete(
    "/items/{item_id}",
    status_code=204,
    summary="Move a file or folder to the owner’s trash",
    description="Moving a folder to trash hides its descendants and suspends sharing until restored. Editors may delete descendants; the shared root requires its owner.",
)
async def delete_item(
    item_id: str,
    user: User = Depends(current_user),
    server: OctopServer = Depends(get_server),
) -> Response:
    await asyncio.get_running_loop().run_in_executor(
        None, _service(server).delete, user.id, item_id
    )
    return Response(status_code=204)


@router.post(
    "/items/{item_id}/restore",
    response_model=LibraryItem,
    summary="Restore an item from your trash",
    description="Restores the tree and sharing at its original location or at the root if the parent is unavailable. Existing files are never overwritten.",
)
async def restore_item(
    item_id: str,
    user: User = Depends(current_user),
    server: OctopServer = Depends(get_server),
) -> LibraryItem:
    row = await asyncio.get_running_loop().run_in_executor(
        None, _service(server).restore, user.id, item_id
    )
    return LibraryItem.model_validate(row)


@router.delete(
    "/trash/{item_id}",
    status_code=204,
    summary="Permanently delete an item from your trash",
    description="Owner only. Removes the selected tree and its originals. Cannot be undone.",
)
async def purge_item(
    item_id: str,
    user: User = Depends(current_user),
    server: OctopServer = Depends(get_server),
) -> Response:
    await asyncio.get_running_loop().run_in_executor(None, _service(server).purge, user.id, item_id)
    return Response(status_code=204)


_INLINE_TYPES = {
    "application/pdf",
    "text/plain",
    "image/jpeg",
    "image/png",
    "image/gif",
    "image/webp",
    "image/avif",
    "image/bmp",
    "audio/mpeg",
    "audio/wav",
    "audio/ogg",
    "audio/mp4",
    "video/mp4",
    "video/webm",
    "video/ogg",
}


@router.get(
    "/items/{item_id}/file",
    response_class=Response,
    summary="Read a personal file's original bytes",
    description="Requires ownership or inherited sharing access; records a personal visit. Inline is allowed for inert media only; active formats are forced to download.",
    responses={
        200: {
            "content": {
                "application/octet-stream": {"schema": {"type": "string", "format": "binary"}}
            }
        }
    },
)
async def download_file(
    item_id: str,
    disposition: Literal["attachment", "inline"] = "attachment",
    user: User = Depends(current_user),
    server: OctopServer = Depends(get_server),
) -> Response:
    row, content = await asyncio.get_running_loop().run_in_executor(
        None, _service(server).download, user.id, item_id
    )
    media_type = row.mime_type
    if media_type not in _INLINE_TYPES:
        disposition = "attachment"
        if media_type in {"text/html", "image/svg+xml", "application/xhtml+xml"}:
            media_type = "application/octet-stream"
    return Response(
        content,
        media_type=media_type,
        headers={
            "Content-Disposition": content_disposition(row.name, disposition=disposition),
            "X-Content-Type-Options": "nosniff",
            "Content-Security-Policy": "sandbox; default-src 'none'",
            "Cache-Control": "private, no-store",
        },
    )


@router.get(
    "/drafts/projects",
    summary="List accessible projects and draft permissions",
    response_model=list[DraftProject],
)
async def draft_projects(
    user: User = Depends(current_user), server: OctopServer = Depends(get_server)
) -> list[DraftProject]:
    assert server.services is not None
    return await asyncio.to_thread(DraftService(server.services, user).destinations)


@router.get(
    "/drafts",
    summary="Find documents by filename across folders",
    response_model=list[ProjectLibraryItem],
    description="Search accessible personal and shared library files or supply project_id to search only current project bindings. Newest first.",
)
async def search_drafts(
    project_id: str | None = Query(None, min_length=1),
    q: str = Query("", max_length=255),
    offset: int = Query(0, ge=0),
    limit: int = Query(20, ge=1, le=50),
    user: User = Depends(current_user),
    server: OctopServer = Depends(get_server),
) -> list[ProjectLibraryItem]:
    assert server.services is not None
    return await asyncio.to_thread(
        DraftService(server.services, user).search, project_id, q, offset, limit
    )


@router.get(
    "/drafts/{item_id}",
    summary="Read a draft and its private source references",
    response_model=DraftDetails,
    description="Returns up to 20,000 characters per page. Pass version_id with next_offset as offset, or a one-based paragraph. Only the owner with current access to the original thread receives provenance.",
)
async def read_draft(
    item_id: str,
    response: Response,
    project_id: str | None = Query(None, min_length=1),
    offset: int = Query(0, ge=0),
    version_id: str | None = Query(None, min_length=1),
    paragraph: int | None = Query(None, ge=1),
    limit: int = Query(20000, ge=1, le=20000),
    user: User = Depends(current_user),
    server: OctopServer = Depends(get_server),
) -> DraftDetails:
    assert server.services is not None
    response.headers["Cache-Control"] = "private, no-store"
    return await asyncio.to_thread(
        DraftService(server.services, user).read,
        item_id,
        project_id,
        offset,
        limit,
        version_id,
        paragraph,
    )


@router.post(
    "/drafts",
    summary="Save a reply to My files or a project",
    status_code=201,
    response_model=DraftReceipt,
    description="Creates a document and any missing folders. A project destination grants project-wide read access. Only managers may publish and existing files are never overwritten.",
)
async def save_draft(
    body: SaveDraft, user: User = Depends(current_user), server: OctopServer = Depends(get_server)
) -> DraftReceipt:
    assert server.services is not None and server.app_runtime is not None
    return await DraftService(server.services, user).save(body, server.app_runtime.agent_registry)


async def _versions(
    item_id: str,
    project_id: str | None = None,
    user: User = Depends(current_user),
    server: OctopServer = Depends(get_server),
) -> Versions:
    assert server.services is not None
    return await asyncio.to_thread(Versions, server.services, user, item_id, project_id)


@router.get(
    "/versions/{item_id}", summary="List accessible revisions, newest first", response_model=History
)
async def history(v: Versions = Depends(_versions)) -> History:
    return await asyncio.to_thread(v.history)


@router.get(
    "/versions/{item_id}/compare", summary="Compare two text revisions", response_model=Compare
)
async def compare(base: str, other: str, v: Versions = Depends(_versions)) -> Compare:
    return await asyncio.to_thread(v.compare, base, other)


@router.get(
    "/versions/{item_id}/file", summary="Download an authorized revision", response_class=Response
)
async def revision_file(version: str, v: Versions = Depends(_versions)) -> Response:
    data = await asyncio.to_thread(v.read, version)
    return Response(
        data,
        media_type="application/octet-stream",
        headers={
            "Cache-Control": "private, no-store",
            "X-Content-Type-Options": "nosniff",
            "Content-Disposition": content_disposition(v.row.name, disposition="attachment"),
        },
    )


@router.post(
    "/versions/{item_id}",
    summary="Save edited text or restore a revision as a new head",
    response_model=Revision,
    status_code=201,
)
async def change_revision(body: Change, v: Versions = Depends(_versions)) -> Revision:
    return await asyncio.to_thread(v.change, body)


@router.post(
    "/versions/{item_id}/upload",
    summary="Upload a replacement without overwriting history",
    response_model=Revision,
    status_code=201,
)
async def upload_revision(
    file: UploadFile = File(...), base: str = Form(...), v: Versions = Depends(_versions)
) -> Revision:
    data = await read_upload_capped(file, max_bytes=v.services.config.max_upload_bytes)
    return await asyncio.to_thread(v.commit, base, data, "upload", "")


@router.post(
    "/drafts/{item_id}/propose",
    summary="Preview a unique replacement without changing the document",
    response_model=Proposal,
)
async def preview_patch(body: Patch, v: Versions = Depends(_versions)) -> Proposal:
    return await asyncio.to_thread(propose, v, body)


@router.post(
    "/versions/{item_id}/confirm",
    summary="Confirm a reviewed patch in the dashboard",
    response_model=Revision,
    status_code=201,
)
async def confirm_patch(body: Patch, v: Versions = Depends(_versions)) -> Revision:
    return await asyncio.to_thread(confirm, v, body)


@router.get(
    "/search",
    summary="Find current authorized passages by content or filename",
    response_model=list[Hit],
)
async def search_library(
    response: Response,
    query: SearchQuery = Query(),
    user: User = Depends(current_user),
    server: OctopServer = Depends(get_server),
) -> list[Hit]:
    assert server.services is not None
    response.headers["Cache-Control"] = "private, no-store"
    return await asyncio.to_thread(search, server.services, user, query)


@router.get(
    "/organize/{item_id}",
    response_model=Suggestion,
    summary="Preview personal tags, filing and duplicates",
)
async def filing_preview(response: Response, v: Versions = Depends(_versions)) -> Suggestion:
    response.headers["Cache-Control"] = "private, no-store"
    return await asyncio.to_thread(suggest, v)


@router.post(
    "/organize/{item_id}",
    status_code=204,
    summary="Save reviewed metadata and destination for one current version",
)
async def file_document(body: Filing, v: Versions = Depends(_versions)) -> Response:
    await asyncio.to_thread(apply_filing, v, body)
    return Response(status_code=204)


@router.post(
    "/organize/import/tree",
    response_model=ImportResult,
    summary="Preview or import a file under its relative directory in private storage",
)
async def import_tree(
    path: str = Form(..., max_length=4096),
    file: UploadFile = File(...),
    parent: str | None = Form(None),
    commit: bool = Form(False),
    user: User = Depends(current_user),
    server: OctopServer = Depends(get_server),
) -> ImportResult:
    assert server.services is not None
    content = await read_upload_capped(file, max_bytes=server.services.config.max_upload_bytes)
    return await asyncio.to_thread(
        import_entry, server.services, user.id, path, parent, content, commit
    )
