"""Explicit publication of shared expert snapshots, separate from personal agents."""

from __future__ import annotations

import tempfile
from pathlib import Path
from typing import Any

from octop_harness.backends.workspace import BackendWorkspace

from octop.infra.agents.experts.avatar import (
    AVATAR_RELPATHS,
    LEGACY_AVATAR_RELPATHS,
    avatar_relpath_for_media,
    sniff_avatar_media_type,
)
from octop.infra.agents.experts.catalog import ExpertCatalog
from octop.infra.agents.experts.composer_files import (
    ComposerApplyReport,
    ComposerWorkspacePatch,
    apply_composer_workspace_patch,
)
from octop.infra.agents.experts.publish import (
    PublishedExpertSnapshotMeta,
    composer_snapshot_files,
    resolve_published_expert_slug,
    shared_snapshot_files,
)
from octop.infra.agents.experts.snapshot_store import delete_snapshot, persist_snapshot_dir
from octop.infra.backend.compat import adapt_backend_protocol
from octop.infra.backend.resolve_backend import resolve_octop_backend
from octop.infra.catalog_categories import validate_assignment
from octop.infra.db.repos.control_files import ControlFileRepo
from octop.infra.db.repos.published_experts import PublishedExpertRepo, PublishedExpertRow
from octop.infra.db.repos.shared_categories import SharedCategoryRepo
from octop.infra.errors import ErrorCode, OctopError
from octop.infra.skills.zip_import import read_package_files
from octop.infra.users.identity import User
from octop.infra.users.permissions import user_has_permission
from octop.infra.utils.frontmatter import parse_frontmatter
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


def _package_files(data: bytes) -> dict[str, bytes]:
    files = read_package_files(data)
    roots = {path.split("/", 1)[0] for path in files}
    if (
        len(roots) == 1
        and not roots.intersection({"skills", ".octop", "agents"})
        and all("/" in path for path in files)
    ):
        files = {path.split("/", 1)[1]: content for path, content in files.items()}
    if ".codebuddy-plugin/plugin.json" not in files:
        return files

    # A CodeBuddy agent is the main persona, not a subordinate agent.
    agents = [path for path in files if path.startswith("agents/") and path.endswith(".md")]
    if len(agents) != 1:
        raise ValueError("Expected one CodeBuddy agent")
    _, prompt = parse_frontmatter(files[agents[0]].decode("utf-8-sig"))
    result = {"SOUL.md": prompt.encode()}
    skill_dirs = [
        path.rsplit("/", 1)[0]
        for path in files
        if path.startswith("skills/") and path.count("/") == 2 and path.endswith("/SKILL.md")
    ]
    runtime_root = skill_dirs[0] if len(skill_dirs) == 1 else "skills"
    for path, content in files.items():
        if path.startswith("skills/"):
            result[path] = content
        elif path.startswith("runtime/"):
            # Keep bundled runtime assets in the seedable skills tree.
            destination = f"{runtime_root}/{path}"
            if destination in files:
                raise ValueError("Duplicate runtime asset")
            result[destination] = content
    return result


async def compose_files(
    patch: ComposerWorkspacePatch,
    copies: tuple[tuple[str, Any], ...],
    report: ComposerApplyReport,
) -> dict[str, bytes]:
    """Stage selected skills without provisioning an administrator-owned agent."""
    if report.copy_skill_errors:
        raise OctopError.localized(ErrorCode.INVALID_EXPERT_PACKAGE)
    if not copies and not patch.hub_skills:
        return {path: content.encode() for path, content in patch.file_overrides}
    with tempfile.TemporaryDirectory(prefix="octop-compose-") as folder:
        root = Path(folder).resolve()
        spec = {"type": "filesystem", "root_dir": str(root), "virtual_mode": True}
        backend = adapt_backend_protocol(resolve_octop_backend(spec, workspace_dir=root))
        workspace = BackendWorkspace(backend, root)
        await apply_composer_workspace_patch(workspace, patch, copies=copies, report=report)
        if report.copy_skill_errors or report.hub_skill_errors:
            raise OctopError.localized(ErrorCode.INVALID_EXPERT_PACKAGE)
        return await composer_snapshot_files(workspace)


def create_listing(
    services: Any,
    user: User,
    *,
    name: str,
    description: str,
    primary_category: str,
    category: str,
    published: bool,
    prompt: str,
    archive: bytes | None,
    composed: dict[str, bytes] | None = None,
    welcome_message: str = "",
    quick_prompts: tuple[dict[str, Any], ...] = (),
    color: str = "",
    icon_url: str | None = None,
) -> PublishedExpertRow:
    """Create a durable catalog snapshot without provisioning a running agent."""
    require_manager(user)
    name = name.strip()
    if not name:
        raise OctopError.localized(ErrorCode.SLASH_BAD_ARGS)
    primary_category, category = validate_assignment(
        services.shared_expert_category_repo, primary_category, category
    )
    repo = services.published_expert_repo
    slug = resolve_published_expert_slug(repo=repo, name=name)
    try:
        files = _package_files(archive) if archive is not None else (composed or {})
        if prompt.strip():
            files["SOUL.md"] = prompt.encode()
        metadata = PublishedExpertSnapshotMeta(
            name=name,
            description=description,
            label_zh=name,
            label_en=name,
            color=color or None,
            icon_name=None,
            icon_url=icon_url,
            welcome_message_zh=welcome_message,
            welcome_message_en=welcome_message,
            quick_prompts=quick_prompts,
        )
        payloads = shared_snapshot_files(metadata, slug, files)
    except ValueError as exc:
        raise OctopError.localized(ErrorCode.INVALID_EXPERT_PACKAGE) from exc
    expert_id = new_ulid()
    services.control_file_repo.replace_tree(ControlFileRepo.PUBLISHED_EXPERT, expert_id, payloads)
    try:
        row: PublishedExpertRow = repo.create(
            id=expert_id,
            slug=slug,
            color=color,
            name=name,
            description=description,
            created_by=str(user.id),
            primary_category=primary_category,
            category=category,
            published=published,
        )
        return row
    except Exception:
        delete_snapshot(services.control_file_repo, expert_id)
        raise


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
