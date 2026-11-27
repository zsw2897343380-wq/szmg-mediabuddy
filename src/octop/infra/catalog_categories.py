"""Category rules shared by the skill and expert publication catalogs."""

from __future__ import annotations

from typing import Any, Literal, cast

from octop.infra.db.repos.shared_categories import SharedCategoryRepo
from octop.infra.errors import ErrorCode, OctopError
from octop.infra.users.identity import User
from octop.infra.users.permissions import user_has_permission

CategoryKind = Literal["skills", "experts"]


def category_repo(services: Any, kind: CategoryKind) -> SharedCategoryRepo:
    return cast(
        SharedCategoryRepo,
        (
            services.shared_skill_category_repo
            if kind == "skills"
            else services.shared_expert_category_repo
        ),
    )


def require_category_manager(user: User, kind: CategoryKind) -> None:
    permission = "shared_skills_manage" if kind == "skills" else "shared_experts_manage"
    if not user_has_permission(user, permission):
        raise OctopError.localized(ErrorCode.FORBIDDEN)


def validate_assignment(repo: SharedCategoryRepo, primary: str, secondary: str) -> tuple[str, str]:
    primary, secondary = primary.strip(), secondary.strip()
    if (
        not primary
        or len(primary) > 80
        or len(secondary) > 80
        or not repo.valid_assignment(primary, secondary)
    ):
        raise OctopError.localized(ErrorCode.SHARED_CATEGORY_INVALID)
    return primary, secondary


def create_category(
    repo: SharedCategoryRepo,
    user: User,
    kind: CategoryKind,
    name: str,
    parent_id: str | None = None,
) -> dict[str, Any]:
    require_category_manager(user, kind)
    name = name.strip()
    if not name or len(name) > 80:
        raise OctopError.localized(ErrorCode.SHARED_CATEGORY_INVALID)
    try:
        row = repo.create(name, parent_id)
    except ValueError as exc:
        raise OctopError.localized(ErrorCode.SHARED_CATEGORY_DUPLICATE) from exc
    if row is None:
        raise OctopError.localized(ErrorCode.NOT_FOUND)
    return row


def rename_category(
    repo: SharedCategoryRepo,
    user: User,
    kind: CategoryKind,
    category_id: str,
    name: str,
) -> None:
    require_category_manager(user, kind)
    name = name.strip()
    if not name or len(name) > 80:
        raise OctopError.localized(ErrorCode.SHARED_CATEGORY_INVALID)
    try:
        updated = repo.rename(category_id, name)
    except ValueError as exc:
        raise OctopError.localized(ErrorCode.SHARED_CATEGORY_DUPLICATE) from exc
    if not updated:
        raise OctopError.localized(ErrorCode.NOT_FOUND)


def move_category(
    repo: SharedCategoryRepo,
    user: User,
    kind: CategoryKind,
    category_id: str,
    direction: Literal["up", "down"],
) -> None:
    require_category_manager(user, kind)
    if not repo.move(category_id, direction):
        raise OctopError.localized(ErrorCode.NOT_FOUND)


def reorder_categories(
    repo: SharedCategoryRepo,
    user: User,
    kind: CategoryKind,
    parent_id: str | None,
    category_ids: list[str],
) -> None:
    require_category_manager(user, kind)
    if not category_ids or not repo.reorder(parent_id, category_ids):
        raise OctopError.localized(ErrorCode.SHARED_CATEGORY_INVALID)


def delete_category(
    repo: SharedCategoryRepo, user: User, kind: CategoryKind, category_id: str
) -> None:
    require_category_manager(user, kind)
    result = repo.delete(category_id)
    if result == "missing":
        raise OctopError.localized(ErrorCode.NOT_FOUND)
    if result == "in_use":
        raise OctopError.localized(ErrorCode.SHARED_CATEGORY_IN_USE)
