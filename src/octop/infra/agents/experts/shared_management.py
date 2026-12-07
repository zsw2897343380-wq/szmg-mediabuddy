"""Explicit publication of shared expert snapshots, separate from personal agents."""

from __future__ import annotations

from typing import Any

from octop.infra.agents.experts.avatar import (
    AVATAR_RELPATHS,
    LEGACY_AVATAR_RELPATHS,
    avatar_relpath_for_media,
    sniff_avatar_media_type,
)
from octop.infra.agents.experts.catalog import ExpertCatalog
from octop.infra.agents.experts.publish import resolve_published_expert_slug
from octop.infra.agents.experts.snapshot_store import delete_snapshot, persist_snapshot_dir
from octop.infra.catalog_categories import validate_assignment
from octop.infra.db.repos.control_files import ControlFileRepo
from octop.infra.db.repos.published_experts import PublishedExpertRepo, PublishedExpertRow
from octop.infra.db.repos.shared_categories import SharedCategoryRepo
from octop.infra.errors import ErrorCode, OctopError
from octop.infra.users.identity import User
from octop.infra.users.permissions import user_has_permission
from octop.infra.utils.locale import Locale
from octop.infra.utils.ulid import new_ulid


def require_manager(user: User) -> None:
    if not user_has_permission(user, "shared_experts_manage"):
        raise OctopError.localized(ErrorCode.FORBIDDEN)


def management_list(repo: PublishedExpertRepo, user: User) -> list[PublishedExpertRow]:
    require_manager(user)
    return repo.list_all()


def upload_avatar(
    repo: PublishedExpertRepo,
    files: ControlFileRepo,
    user: User,
    expert_id: str,
    data: bytes,
) -> PublishedExpertRow:
    require_manager(user)
    row = repo.get(expert_id)
    if row is None:
        raise OctopError.localized(ErrorCode.NOT_FOUND)
    media_type = sniff_avatar_media_type(data)
    files.replace_paths(
        ControlFileRepo.PUBLISHED_EXPERT,
        expert_id,
        AVATAR_RELPATHS + LEGACY_AVATAR_RELPATHS,
        [(avatar_relpath_for_media(media_type), data)],
    )
    return row


def public_list(repo: PublishedExpertRepo) -> list[PublishedExpertRow]:
    return [row for row in repo.list_all() if row.published]


def update_listing(
    repo: PublishedExpertRepo,
    categories: SharedCategoryRepo,
    user: User,
    expert_id: str,
    *,
    primary_category: str,
    category: str,
    published: bool,
    name: str | None = None,
    description: str | None = None,
    file_contents: list[dict[str, str]] | None = None,
    files_repo: ControlFileRepo | None = None,
) -> PublishedExpertRow:
    require_manager(user)
    if name is not None:
        name = name.strip()
        if not name:
            raise OctopError.localized(ErrorCode.SLASH_BAD_ARGS)
    if file_contents is not None:
        assert files_repo is not None
        allowed = {part["name"] for part in editable_files(repo, files_repo, user, expert_id)}
        names = [part["name"] for part in file_contents]
        if len(set(names)) != len(names) or any(path not in allowed for path in names):
            raise OctopError.localized(ErrorCode.SLASH_BAD_ARGS)
    primary_category, category = validate_assignment(categories, primary_category, category)
    row = repo.update_listing(
        expert_id,
        primary_category=primary_category,
        category=category,
        published=published,
        name=name,
        description=description,
        file_contents=file_contents,
    )
    if row is None:
        raise OctopError.localized(ErrorCode.NOT_FOUND)
    return row


def editable_files(
    repo: PublishedExpertRepo,
    files_repo: ControlFileRepo,
    user: User,
    expert_id: str,
) -> list[dict[str, str]]:
    require_manager(user)
    if repo.get(expert_id) is None:
        raise OctopError.localized(ErrorCode.NOT_FOUND)
    result = []
    for path, content in files_repo.list_files(ControlFileRepo.PUBLISHED_EXPERT, expert_id):
        if not path.lower().endswith(".md"):
            continue
        try:
            text = content.decode("utf-8")
        except UnicodeDecodeError:
            continue
        result.append({"name": path, "content": text})
    return result


def builtin_candidates(
    repo: PublishedExpertRepo,
    catalog: ExpertCatalog,
    user: User,
    locale: Locale,
) -> list[dict[str, Any]]:
    require_manager(user)
    rows = {row.builtin_template_id: row for row in repo.list_all() if row.builtin_template_id}
    result = []
    for summary in catalog.list_summaries():
        row = rows.get(summary.id)
        result.append(
            {
                "template_id": summary.id,
                "name": (summary.label_zh if locale == "zh" else summary.label_en) or summary.id,
                "description": summary.description_zh if locale == "zh" else summary.description_en,
                "listing_id": row.id if row else None,
                "primary_category": row.primary_category if row else "media",
                "category": row.category if row else "",
                "published": row.published if row else False,
            }
        )
    return result


def publish_builtin(
    services: Any,
    catalog: ExpertCatalog,
    user: User,
    template_id: str,
    locale: Locale,
    *,
    primary_category: str,
    category: str,
    published: bool,
) -> PublishedExpertRow:
    require_manager(user)
    primary_category, category = validate_assignment(
        services.shared_expert_category_repo, primary_category, category
    )
    # Only packaged candidates, never a caller-controlled filesystem path.
    candidate = next(
        (
            item
            for item in builtin_candidates(services.published_expert_repo, catalog, user, locale)
            if item["template_id"] == template_id
        ),
        None,
    )
    if candidate is None:
        raise OctopError.localized(ErrorCode.NOT_FOUND)
    if candidate["listing_id"]:
        return update_listing(
            services.published_expert_repo,
            services.shared_expert_category_repo,
            user,
            candidate["listing_id"],
            primary_category=primary_category,
            category=category,
            published=published,
        )
    expert = catalog.get(template_id)
    assert expert is not None
    expert_id = new_ulid()
    slug = resolve_published_expert_slug(repo=services.published_expert_repo, name=template_id)
    try:
        persist_snapshot_dir(services.control_file_repo, expert_id, catalog.expert_dir(template_id))
        row: PublishedExpertRow = services.published_expert_repo.create(
            id=expert_id,
            slug=slug,
            name=candidate["name"],
            description=candidate["description"],
            created_by=str(user.id),
            icon_name=expert.summary.icon_name or "",
            color=expert.summary.color or "",
            builtin_template_id=template_id,
            primary_category=primary_category,
            category=category,
            published=published,
        )
        return row
    except Exception:
        delete_snapshot(services.control_file_repo, expert_id)
        raise
