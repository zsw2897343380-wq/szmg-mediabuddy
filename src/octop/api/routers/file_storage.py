"""Administrator file-storage configuration and original-file inventory."""

from __future__ import annotations

import asyncio
from functools import partial

from fastapi import APIRouter, Depends, File, Query, UploadFile
from fastapi.responses import Response
from pydantic import BaseModel, ConfigDict, Field

from octop.api.common.content_disposition import content_disposition
from octop.api.common.upload_limit import read_upload_capped
from octop.api.deps import get_server, require_admin
from octop.infra.file_storage.models import StorageProfile
from octop.infra.file_storage.service import FileStorageService
from octop.infra.server import OctopServer
from octop.infra.users.identity import User

router = APIRouter(prefix="/file-storage", dependencies=[Depends(require_admin())])


class ProfileView(BaseModel):
    id: str
    name: str
    mode: str
    endpoint: str
    bucket: str
    region: str
    prefix: str
    path_style: bool
    has_credentials: bool


class Profiles(BaseModel):
    active_id: str
    items: list[ProfileView]


class FileView(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    owner_user_id: int
    config_id: str
    object_key: str
    name: str
    mime_type: str
    size_bytes: int
    sha256: str
    source: str
    created_at: int = Field(description="Upload time in Unix seconds.")


class Files(BaseModel):
    items: list[FileView]
    total: int


class Created(BaseModel):
    id: str


class Credentials(BaseModel):
    access_key: str = Field(min_length=1)
    secret_key: str = Field(min_length=1)
    session_token: str = ""


@router.put(
    "/configs/{config_id}/credentials",
    status_code=204,
    summary="Rotate credentials without changing existing file locations",
)
async def update_credentials(
    config_id: str, body: Credentials, server: OctopServer = Depends(get_server)
) -> Response:
    await asyncio.get_running_loop().run_in_executor(
        None,
        _service(server).update_credentials,
        config_id,
        body.access_key,
        body.secret_key,
        body.session_token,
    )
    return Response(status_code=204)


def _service(server: OctopServer) -> FileStorageService:
    assert server.services is not None
    return FileStorageService(server.services)


@router.get(
    "/configs",
    response_model=Profiles,
    summary="List storage profiles and active upload destination",
)
async def configs(server: OctopServer = Depends(get_server)) -> Profiles:
    active, profiles = await asyncio.get_running_loop().run_in_executor(
        None, _service(server).configs
    )
    return Profiles(
        active_id=active,
        items=[
            ProfileView(
                id=key,
                **profile.model_dump(exclude={"access_key", "secret_key", "session_token"}),
                has_credentials=bool(profile.secret_key),
            )
            for key, profile in profiles
        ],
    )


@router.post(
    "/configs",
    response_model=Created,
    status_code=201,
    summary="Create an immutable storage profile",
    description="Secrets are encrypted at rest and never returned. Create another profile when changing an endpoint or bucket; credentials can be rotated separately. Existing files retain their original profile.",
)
async def create_config(body: StorageProfile, server: OctopServer = Depends(get_server)) -> Created:
    key = await asyncio.get_running_loop().run_in_executor(
        None, _service(server).create_config, body
    )
    return Created(id=key)


@router.post(
    "/configs/{config_id}/activate",
    status_code=204,
    summary="Immediately switch future uploads to this profile",
)
async def activate(config_id: str, server: OctopServer = Depends(get_server)) -> Response:
    await asyncio.get_running_loop().run_in_executor(None, _service(server).activate, config_id)
    return Response(status_code=204)


@router.post(
    "/environment", status_code=204, summary="Return upload selection to environment defaults"
)
async def use_environment(server: OctopServer = Depends(get_server)) -> Response:
    await asyncio.get_running_loop().run_in_executor(None, _service(server).use_environment)
    return Response(status_code=204)


@router.post(
    "/configs/{config_id}/probe",
    status_code=204,
    summary="Test storage write, read and delete access",
)
async def probe(config_id: str, server: OctopServer = Depends(get_server)) -> Response:
    await asyncio.get_running_loop().run_in_executor(None, _service(server).probe, config_id)
    return Response(status_code=204)


@router.delete(
    "/configs/{config_id}", status_code=204, summary="Remove an inactive, unused profile"
)
async def remove_config(config_id: str, server: OctopServer = Depends(get_server)) -> Response:
    await asyncio.get_running_loop().run_in_executor(
        None, _service(server).remove_config, config_id
    )
    return Response(status_code=204)


@router.get("/files", response_model=Files, summary="Search managed upload originals")
async def files(
    q: str = Query(default="", max_length=255),
    config_id: str | None = None,
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    server: OctopServer = Depends(get_server),
) -> Files:
    rows, total = await asyncio.get_running_loop().run_in_executor(
        None, _service(server).list_files, q, config_id, limit, offset
    )
    return Files(items=[FileView.model_validate(row) for row in rows], total=total)


@router.post(
    "/files",
    response_model=FileView,
    status_code=201,
    summary="Upload a managed file using the current profile",
)
async def upload(
    file: UploadFile = File(...),
    user: User = Depends(require_admin()),
    server: OctopServer = Depends(get_server),
) -> FileView:
    assert server.services is not None
    data = await read_upload_capped(file, max_bytes=server.services.config.max_upload_bytes)
    row = await asyncio.get_running_loop().run_in_executor(
        None,
        partial(
            _service(server).put,
            user.id,
            file.filename or "upload.bin",
            data,
            file.content_type or "application/octet-stream",
            "file-storage",
        ),
    )
    return FileView.model_validate(row)


@router.get(
    "/files/{file_id}/download",
    summary="Download an original from its recorded storage profile",
    response_class=Response,
)
async def download(file_id: str, server: OctopServer = Depends(get_server)) -> Response:
    row, data = await asyncio.get_running_loop().run_in_executor(
        None, _service(server).read, file_id
    )
    return Response(
        data,
        media_type="application/octet-stream",
        headers={
            "Content-Disposition": content_disposition(row.name),
            "X-Content-Type-Options": "nosniff",
            "Content-Security-Policy": "sandbox; default-src 'none'",
            "Cache-Control": "private, no-store",
        },
    )
