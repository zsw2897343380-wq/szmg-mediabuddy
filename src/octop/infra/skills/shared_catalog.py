"""Publish and install individual shared skills without creating skill packages."""

from __future__ import annotations

import asyncio
import base64
import binascii
from typing import Any
from urllib.error import HTTPError, URLError

from octop.infra.agents.manager import skills_disabled_set
from octop.infra.db.repos.shared_skills import SharedSkillRepo
from octop.infra.errors import ErrorCode, OctopError
from octop.infra.skills.install import resolve_url_import
from octop.infra.skills.presentation import apply_skill_presentation
from octop.infra.skills.skill_packages import (
    SkillPackageError,
    normalize_skill_files,
    validate_skill_slug,
)
from octop.infra.skills.skill_transfer import install_skill_files
from octop.infra.skills.skills_hub import is_supported_skill_url
from octop.infra.users.identity import User
from octop.infra.utils.frontmatter import parse_frontmatter
from octop.infra.utils.locale import Locale


class SharedSkillCatalog:
    def __init__(self, repo: SharedSkillRepo) -> None:
        self.repo = repo

    def _summary(self, row: dict[str, Any], locale: Locale) -> dict[str, Any]:
        meta, _ = parse_frontmatter(row["manifest"])
        return apply_skill_presentation(
            {
                "slug": row["slug"],
                "name": str(meta.get("name") or row["slug"]),
                "description": str(meta.get("description") or ""),
                "category": row["category"],
                "created_by": row["created_by"],
                "updated_at": row["updated_at"],
            },
            meta,
            locale=locale,
        )

    def list_all(self, locale: Locale) -> list[dict[str, Any]]:
        return [self._summary(row, locale) for row in self.repo.list_all()]

    def detail(self, slug: str, locale: Locale) -> dict[str, Any]:
        row = self.repo.get(slug)
        if row is None:
            raise OctopError(ErrorCode.NOT_FOUND, "shared skill not found")
        _, body = parse_frontmatter(row["manifest"])
        return {**self._summary(row, locale), "raw": row["manifest"], "body": body}

    def publish(
        self,
        slug: str,
        files: list[tuple[str, bytes]],
        user: User,
        *,
        overwrite: bool = False,
        category: str = "",
    ) -> str:
        try:
            slug = validate_skill_slug(slug)
            normalized = list(normalize_skill_files(files))
        except SkillPackageError as exc:
            raise OctopError(ErrorCode.SLASH_BAD_ARGS, str(exc)) from exc
        existing = self.repo.get(slug)
        if existing and overwrite and not (user.is_admin or existing["created_by"] == str(user.id)):
            raise OctopError(ErrorCode.FORBIDDEN, "shared skill not owned by user")
        if not self.repo.publish(
            slug,
            str(user.id),
            normalized,
            overwrite=bool(existing and overwrite),
            category=category.strip(),
        ):
            raise OctopError.localized(ErrorCode.SKILL_ALREADY_EXISTS, name=slug)
        return slug

    def publish_encoded(
        self,
        slug: str,
        files: list[tuple[str, str]],
        user: User,
        *,
        overwrite: bool = False,
        category: str = "",
    ) -> str:
        try:
            decoded = [(path, base64.b64decode(content, validate=True)) for path, content in files]
        except (ValueError, binascii.Error) as exc:
            raise OctopError(ErrorCode.SLASH_BAD_ARGS, "invalid base64 skill file") from exc
        return self.publish(slug, decoded, user, overwrite=overwrite, category=category)

    async def import_url(
        self, url: str, user: User, *, overwrite: bool = False, category: str = ""
    ) -> str:
        if not is_supported_skill_url(url):
            raise OctopError.localized(ErrorCode.SKILL_IMPORT_UNSUPPORTED_URL)
        try:
            resolved = await asyncio.to_thread(resolve_url_import, bundle_url=url, version="")
        except (SkillPackageError, HTTPError, URLError) as exc:
            raise OctopError(ErrorCode.SLASH_BAD_ARGS, "could not import skill") from exc
        return await asyncio.to_thread(
            self.publish,
            resolved.slug,
            list(resolved.files),
            user,
            overwrite=overwrite,
            category=category,
        )

    async def install(self, slug: str, workspace: Any, *, registry: Any, agent_id: str) -> None:
        files = await asyncio.to_thread(self.repo.files, slug)
        if not files:
            raise OctopError(ErrorCode.NOT_FOUND, "shared skill not found")
        await install_skill_files(workspace=workspace, slug=slug, files=files)
        manifest = next(data.decode("utf-8") for path, data in files if path == "SKILL.md")
        meta, _ = parse_frontmatter(manifest)
        disabled = skills_disabled_set(registry.get_config(agent_id))
        enabled = disabled - {slug, str(meta.get("name") or slug)}
        if enabled != disabled:
            await registry.persist_skills_disabled(agent_id, enabled)
