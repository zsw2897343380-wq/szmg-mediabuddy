"""HTTP management of ordered shared skill and expert categories."""

from __future__ import annotations

import asyncio
from typing import Literal

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field

from octop.api.deps import current_user, get_server
from octop.infra import catalog_categories
from octop.infra.server import OctopServer
from octop.infra.users.identity import User

router = APIRouter(prefix="/shared-categories")
CategoryKind = Literal["skills", "experts"]


class CategoryRow(BaseModel):
    category_id: str
    category_key: str
    parent_id: str | None
    name: str
    sort_order: int


class CategoryBody(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    parent_id: str | None = None


class RenameBody(BaseModel):
    name: str = Field(min_length=1, max_length=80)


class MoveBody(BaseModel):
    direction: Literal["up", "down"]


class ReorderBody(BaseModel):
    parent_id: str | None = Field(
        default=None, description="Parent category ID, or null for primary categories"
    )
    category_ids: list[str] = Field(
        description="Every sibling category ID in the new display order"
    )


@router.get(
    "/{kind}", response_model=list[CategoryRow], summary="List configured shared categories"
)
async def list_categories(
    kind: CategoryKind,
    user: User = Depends(current_user),
    server: OctopServer = Depends(get_server),
) -> list[CategoryRow]:
    rows = await asyncio.to_thread(catalog_categories.category_repo(server.services, kind).list_all)
    return [CategoryRow.model_validate(row) for row in rows]


@router.post("/{kind}", response_model=CategoryRow, summary="Create a shared category")
async def create_category(
    kind: CategoryKind,
    body: CategoryBody,
    user: User = Depends(current_user),
    server: OctopServer = Depends(get_server),
) -> CategoryRow:
    row = await asyncio.to_thread(
        catalog_categories.create_category,
        catalog_categories.category_repo(server.services, kind),
        user,
        kind,
        body.name,
        body.parent_id,
    )
    return CategoryRow.model_validate(row)


@router.put(
    "/{kind}/order",
    response_model=list[CategoryRow],
    summary="Reorder shared categories within one level",
    description="Submit every category ID under the selected parent. The complete order is validated and saved atomically.",
)
async def reorder_categories(
    kind: CategoryKind,
    body: ReorderBody,
    user: User = Depends(current_user),
    server: OctopServer = Depends(get_server),
) -> list[CategoryRow]:
    repo = catalog_categories.category_repo(server.services, kind)
    await asyncio.to_thread(
        catalog_categories.reorder_categories,
        repo,
        user,
        kind,
        body.parent_id,
        body.category_ids,
    )
    return [CategoryRow.model_validate(row) for row in await asyncio.to_thread(repo.list_all)]


@router.put(
    "/{kind}/{category_id}", response_model=list[CategoryRow], summary="Rename a shared category"
)
async def rename_category(
    kind: CategoryKind,
    category_id: str,
    body: RenameBody,
    user: User = Depends(current_user),
    server: OctopServer = Depends(get_server),
) -> list[CategoryRow]:
    repo = catalog_categories.category_repo(server.services, kind)
    await asyncio.to_thread(
        catalog_categories.rename_category, repo, user, kind, category_id, body.name
    )
    return [CategoryRow.model_validate(row) for row in await asyncio.to_thread(repo.list_all)]


@router.post(
    "/{kind}/{category_id}/move", response_model=list[CategoryRow], summary="Move a shared category"
)
async def move_category(
    kind: CategoryKind,
    category_id: str,
    body: MoveBody,
    user: User = Depends(current_user),
    server: OctopServer = Depends(get_server),
) -> list[CategoryRow]:
    repo = catalog_categories.category_repo(server.services, kind)
    await asyncio.to_thread(
        catalog_categories.move_category, repo, user, kind, category_id, body.direction
    )
    return [CategoryRow.model_validate(row) for row in await asyncio.to_thread(repo.list_all)]


@router.delete("/{kind}/{category_id}", status_code=204, summary="Delete an unused shared category")
async def delete_category(
    kind: CategoryKind,
    category_id: str,
    user: User = Depends(current_user),
    server: OctopServer = Depends(get_server),
) -> None:
    await asyncio.to_thread(
        catalog_categories.delete_category,
        catalog_categories.category_repo(server.services, kind),
        user,
        kind,
        category_id,
    )
