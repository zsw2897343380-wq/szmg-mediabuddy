"""HTTP adapters for the independent shared skill catalog."""

from __future__ import annotations

import asyncio

from fastapi import APIRouter, Depends, File, Form, Request, Response, UploadFile
from pydantic import BaseModel, Field

from octop.api.common.managed_upload import (
    ManagedUploadRoute,
    domain_managed_upload,
    original_upload_limit,
)
from octop.api.common.skill_zip import ZipImportSummary
from octop.api.common.upload_limit import read_upload_capped
from octop.api.common.workspace import require_running_workspace
from octop.api.deps import current_user, get_server, require_permission
from octop.infra.agents.experts.avatar import MAX_AVATAR_BYTES
from octop.infra.file_storage.service import FileStorageService
from octop.infra.server import OctopServer
from octop.infra.skills.shared_catalog import SharedSkillCatalog
from octop.infra.skills.skill_packages import MAX_SKILL_BYTES
from octop.infra.skills.zip_import import SkillImportResult
from octop.infra.users.identity import User
from octop.infra.utils.locale import resolve_request_locale

router = APIRouter(prefix="/shared-skills", route_class=ManagedUploadRoute)


class SharedSkillSummary(BaseModel):
    slug: str
    name: str
    description: str
    category: str
    primary_category: str
    published: bool
    source: str
    archive_backed: bool = False
    icon_url: str = ""
    created_by: str
    updated_at: int


class SharedSkillDetail(SharedSkillSummary):
    raw: str
    body: str


class SkillFile(BaseModel):
    content_base64: str
    path: str = Field(description="Path relative to the skill directory, including SKILL.md")


class PublishSkillBody(BaseModel):
    slug: str
    files: list[SkillFile] = Field(min_length=1, max_length=2048)
    overwrite: bool = False
    published: bool = True
    category: str = Field(
        default="",
        max_length=80,
        description="Secondary category within the chosen primary category",
    )
    primary_category: str = Field(
        default="媒体技能",
        min_length=1,
        max_length=80,
        description="Top-level shared category chosen by the publisher",
    )


class ImportSkillBody(BaseModel):
    bundle_url: str
    overwrite: bool = False
    published: bool = True
    category: str = Field(
        default="",
        max_length=80,
        description="Secondary category within the chosen primary category",
    )
    primary_category: str = Field(
        default="媒体技能",
        min_length=1,
        max_length=80,
        description="Top-level shared category chosen by the publisher",
    )


class CategoryBody(BaseModel):
    primary_category: str = Field(default="媒体技能", min_length=1, max_length=80)
    category: str = Field(default="", max_length=80)


class ListingBody(CategoryBody):
    published: bool = True
    raw: str | None = Field(
        default=None,
        max_length=2_000_000,
        description="Legacy tree only: update SKILL.md. ZIP-backed skills require archive replacement",
    )
    files: list[SkillFile] | None = Field(
        default=None,
        min_length=1,
        max_length=2048,
        description="Optional complete replacement skill tree; takes precedence over raw",
    )


class BuiltinSkillSummary(SharedSkillSummary):
    conflict: bool = False


class SkillResult(BaseModel):
    slug: str


def catalog(server: OctopServer = Depends(get_server)) -> SharedSkillCatalog:
    assert server.services is not None
    return SharedSkillCatalog(
        server.services.shared_skill_repo,
        server.services.shared_skill_category_repo,
        server.services.profile_avatar_repo,
        FileStorageService(server.services),
    )


@router.post(
    "/management/skills/{slug}/avatar",
    response_model=SharedSkillSummary,
    summary="Upload a shared skill icon",
    description="Requires shared_skills_manage. Archives the original using the active file storage configuration.",
)
@original_upload_limit(MAX_AVATAR_BYTES)
async def upload_skill_avatar(
    slug: str,
    request: Request,
    file: UploadFile = File(...),  # noqa: B008
    store: SharedSkillCatalog = Depends(catalog),
    user: User = Depends(require_permission("shared_skills_manage")),
    server: OctopServer = Depends(get_server),
) -> SharedSkillSummary:
    data = await read_upload_capped(file, max_bytes=MAX_AVATAR_BYTES)
    await asyncio.to_thread(store.write_avatar, slug, user, data)
    return SharedSkillSummary.model_validate(
        await asyncio.to_thread(
            store.management_detail, slug, user, resolve_request_locale(request)
        )
    )


@router.get("/{slug}/avatar", summary="Read a shared skill icon")
async def get_skill_avatar(
    slug: str,
    store: SharedSkillCatalog = Depends(catalog),
    user: User = Depends(current_user),
) -> Response:
    data, media_type = await asyncio.to_thread(store.read_avatar, slug, user)
    return Response(
        data,
        media_type=media_type,
        headers={"Cache-Control": "private, no-cache", "X-Content-Type-Options": "nosniff"},
    )


@router.get("", response_model=list[SharedSkillSummary], summary="List shared skills")
async def list_skills(
    request: Request,
    store: SharedSkillCatalog = Depends(catalog),
    user: User = Depends(current_user),
) -> list[SharedSkillSummary]:
    rows = await asyncio.to_thread(store.list_all, resolve_request_locale(request))
    return [SharedSkillSummary.model_validate(row) for row in rows]


@router.post(
    "",
    response_model=SkillResult,
    summary="Publish a skill for all users",
    description="Requires shared_skills_manage permission. Stores the complete skill as a ZIP in managed file storage and indexes its manifest under a primary and secondary category.",
)
async def publish_skill(
    body: PublishSkillBody,
    store: SharedSkillCatalog = Depends(catalog),
    user: User = Depends(require_permission("shared_skills_manage")),
    server: OctopServer = Depends(get_server),
) -> SkillResult:
    slug = await asyncio.to_thread(
        store.publish_encoded,
        body.slug,
        [(part.path, part.content_base64) for part in body.files],
        user,
        overwrite=body.overwrite,
        category=body.category,
        primary_category=body.primary_category,
        published=body.published,
    )
    return SkillResult(slug=slug)


@router.post(
    "/import",
    response_model=SkillResult,
    summary="Publish a skill from a supported URL",
    description="Requires shared_skills_manage permission. Downloads and publishes a shared skill in the selected categories.",
)
async def import_skill(
    body: ImportSkillBody,
    store: SharedSkillCatalog = Depends(catalog),
    user: User = Depends(require_permission("shared_skills_manage")),
) -> SkillResult:
    return SkillResult(
        slug=await store.import_url(
            body.bundle_url,
            user,
            overwrite=body.overwrite,
            category=body.category,
            primary_category=body.primary_category,
            published=body.published,
        )
    )


@router.get(
    "/management/skills",
    response_model=list[SharedSkillSummary],
    summary="Manage all shared skills, including unpublished entries",
)
async def management_skills(
    request: Request,
    store: SharedSkillCatalog = Depends(catalog),
    user: User = Depends(require_permission("shared_skills_manage")),
) -> list[SharedSkillSummary]:
    rows = await asyncio.to_thread(store.management_list, user, resolve_request_locale(request))
    return [SharedSkillSummary.model_validate(row) for row in rows]


@router.get(
    "/management/builtins",
    response_model=list[BuiltinSkillSummary],
    summary="List packaged built-in skills available for publication",
)
async def builtin_skills(
    request: Request,
    store: SharedSkillCatalog = Depends(catalog),
    user: User = Depends(require_permission("shared_skills_manage")),
) -> list[BuiltinSkillSummary]:
    rows = await asyncio.to_thread(store.builtin_list, user, resolve_request_locale(request))
    return [BuiltinSkillSummary.model_validate(row) for row in rows]


@router.put(
    "/management/skills/{slug}",
    response_model=SkillResult,
    summary="Update shared skill content, categories and publication status",
    description="Requires shared_skills_manage. Unpublished skills cannot be browsed or newly installed; existing personal copies remain.",
)
async def update_listing(
    slug: str,
    body: ListingBody,
    store: SharedSkillCatalog = Depends(catalog),
    user: User = Depends(require_permission("shared_skills_manage")),
    server: OctopServer = Depends(get_server),
) -> SkillResult:
    await asyncio.to_thread(store.update_listing, slug, user, **body.model_dump())
    return SkillResult(slug=slug)


@router.get(
    "/management/skills/{slug}",
    response_model=SharedSkillDetail,
    summary="Read shared skill content for editing, including unpublished skills",
)
async def management_skill_detail(
    slug: str,
    request: Request,
    store: SharedSkillCatalog = Depends(catalog),
    user: User = Depends(require_permission("shared_skills_manage")),
) -> SharedSkillDetail:
    return SharedSkillDetail.model_validate(
        await asyncio.to_thread(
            store.management_detail, slug, user, resolve_request_locale(request)
        )
    )


@router.post(
    "/management/builtins/{slug}",
    response_model=SkillResult,
    summary="Publish a packaged built-in skill",
    description="Requires shared_skills_manage. Copies complete shipped assets into the shared catalog; does not change runtime defaults.",
)
async def publish_builtin(
    slug: str,
    body: CategoryBody,
    request: Request,
    store: SharedSkillCatalog = Depends(catalog),
    user: User = Depends(require_permission("shared_skills_manage")),
) -> SkillResult:
    result = await asyncio.to_thread(
        store.publish_builtin,
        slug,
        user,
        resolve_request_locale(request),
        primary_category=body.primary_category,
        category=body.category,
    )
    return SkillResult(slug=result)


@router.get("/{slug}", response_model=SharedSkillDetail, summary="Preview a shared skill")
async def skill_detail(
    slug: str,
    request: Request,
    store: SharedSkillCatalog = Depends(catalog),
    user: User = Depends(current_user),
) -> SharedSkillDetail:
    return SharedSkillDetail.model_validate(
        await asyncio.to_thread(store.detail, slug, resolve_request_locale(request))
    )


@router.post(
    "/{slug}/install/{agent_id}",
    response_model=SkillResult,
    summary="Install a shared skill into an owned expert",
    description="Copies the complete skill into the expert workspace. Existing personal skills are never overwritten.",
)
async def install_skill(
    slug: str,
    agent_id: str,
    store: SharedSkillCatalog = Depends(catalog),
    server: OctopServer = Depends(get_server),
    user: User = Depends(current_user),
) -> SkillResult:
    workspace = await require_running_workspace(
        agent_id, user=user, as_user=None, server=server, owner_only=True
    )
    assert server.app_runtime is not None
    await store.install(
        slug, workspace, registry=server.app_runtime.agent_registry, agent_id=agent_id
    )
    return SkillResult(slug=slug)


@router.post(
    "/import-zip",
    response_model=ZipImportSummary,
    summary="Publish shared skills from a ZIP",
    description="Requires shared_skills_manage. Stores one original ZIP and indexes manifests only; resource files are expanded when installed.",
)
@domain_managed_upload
async def publish_zip(
    file: UploadFile = File(...),
    overwrite: bool = Form(False),
    published: bool = Form(True),
    primary_category: str = Form("媒体技能", min_length=1, max_length=80),
    category: str = Form("", max_length=80),
    store: SharedSkillCatalog = Depends(catalog),
    user: User = Depends(require_permission("shared_skills_manage")),
    server: OctopServer = Depends(get_server),
) -> SkillImportResult:
    data = await read_upload_capped(file, max_bytes=MAX_SKILL_BYTES)
    return await asyncio.to_thread(
        store.publish_zip,
        data,
        file.filename or "skill.zip",
        user,
        overwrite=overwrite,
        published=published,
        primary_category=primary_category,
        category=category,
    )


@router.post(
    "/management/skills/{slug}/archive",
    response_model=SkillResult,
    summary="Replace a shared skill ZIP",
    description="Requires shared_skills_manage. Accepts exactly one skill and preserves its listing identity. Existing installations are unchanged.",
)
@domain_managed_upload
async def replace_skill_archive(
    slug: str,
    file: UploadFile = File(...),
    published: bool = Form(True),
    primary_category: str = Form("媒体技能", min_length=1, max_length=80),
    category: str = Form("", max_length=80),
    store: SharedSkillCatalog = Depends(catalog),
    user: User = Depends(require_permission("shared_skills_manage")),
    server: OctopServer = Depends(get_server),
) -> SkillResult:
    data = await read_upload_capped(file, max_bytes=MAX_SKILL_BYTES)
    await asyncio.to_thread(
        store.publish_zip,
        data,
        file.filename or "skill.zip",
        user,
        replace_slug=slug,
        published=published,
        primary_category=primary_category,
        category=category,
    )
    return SkillResult(slug=slug)
