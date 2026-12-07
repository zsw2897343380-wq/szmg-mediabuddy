"""Personal library HTTP adapters. Every operation uses the authenticated owner."""

from __future__ import annotations

import asyncio
from functools import partial
from typing import Literal

from fastapi import APIRouter, Depends, File, Form, Query, UploadFile
from fastapi.responses import Response
from pydantic import BaseModel, ConfigDict, Field

from octop.api.common.content_disposition import content_disposition
from octop.api.common.upload_limit import read_upload_capped
from octop.api.deps import current_user, get_server
from octop.infra.library.service import LibraryService
from octop.infra.server import OctopServer
from octop.infra.users.identity import User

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


class LibraryBreadcrumb(BaseModel):
    id: str
    name: str


class LibraryList(BaseModel):
    items: list[LibraryItem]
    total: int
    breadcrumbs: list[LibraryBreadcrumb]


class FolderBody(BaseModel):
    name: str = Field(min_length=1, max_length=255)
    parent_id: str | None = None


class UpdateBody(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=255)
    favorite: bool | None = None


def _service(server: OctopServer) -> LibraryService:
    assert server.services is not None
    return LibraryService(server.services)


@router.get(
    "/items",
    response_model=LibraryList,
    summary="List or search personal library items",
    description="Without q or favorite, list one folder. Search and favorite filters cover the owner's entire library. Administrators have no access to another owner's items.",
)
async def list_items(
    parent_id: str | None = None,
    q: str = Query(default="", max_length=255),
    favorite: bool | None = None,
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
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
        ),
    )
    return LibraryList(
        items=[LibraryItem.model_validate(row) for row in items],
        total=total,
        breadcrumbs=[LibraryBreadcrumb(id=row.id, name=row.name) for row in breadcrumbs],
    )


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
    summary="Delete a personal file or folder",
    description="Deleting a folder also deletes its descendants. Only the owner may delete it.",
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
    description="Requires owner authentication. Inline is allowed for inert media only; active formats are forced to download.",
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
