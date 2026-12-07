"""Publish and install individual shared skills without creating skill packages."""

from __future__ import annotations

import asyncio
import base64
import binascii
import hashlib
import json
from functools import lru_cache
from importlib import resources
from typing import Any
from urllib.error import HTTPError, URLError
from urllib.parse import quote

from octop.infra.agents.builtin_skills import render_builtin_skill_files
from octop.infra.agents.experts.avatar import sniff_avatar_media_type
from octop.infra.agents.manager import skills_disabled_set
from octop.infra.catalog_categories import validate_assignment
from octop.infra.db.repos.profile_avatars import ProfileAvatarRepo
from octop.infra.db.repos.shared_categories import SharedCategoryRepo
from octop.infra.db.repos.shared_skills import SharedSkillRepo
from octop.infra.errors import ErrorCode, OctopError
from octop.infra.skills.install import resolve_url_import
from octop.infra.skills.presentation import apply_skill_presentation
from octop.infra.skills.shared_builtins import packaged_builtin_skills
from octop.infra.skills.skill_packages import (
    SkillPackageError,
    normalize_skill_files,
    validate_skill_slug,
)
from octop.infra.skills.skill_transfer import install_skill_files
from octop.infra.skills.skills_hub import is_supported_skill_url
from octop.infra.users.identity import User
from octop.infra.users.permissions import user_has_permission
from octop.infra.utils.frontmatter import parse_frontmatter
from octop.infra.utils.locale import Locale

_SHARED_ICON_BASE = (
    "https://gh5tc-1253925857.cos.ap-guangzhou.myqcloud.com/media-buddy/icons-3d-all/"
)


@lru_cache(maxsize=1)
def _shared_icon_names() -> frozenset[str]:
    names = resources.files("octop.infra.skills").joinpath("shared_icon_names.json")
    return frozenset(json.loads(names.read_text(encoding="utf-8")))


def _shared_icon_url(meta: dict[str, Any], name: str) -> str:
    metadata = meta.get("metadata")
    octop = metadata.get("octop") if isinstance(metadata, dict) else None
    label = octop.get("label") if isinstance(octop, dict) else None
    candidates = (
        name,
        meta.get("display_name"),
        meta.get("display_name_zh"),
        label.get("zh") if isinstance(label, dict) else None,
    )
    for candidate in candidates:
        stem = str(candidate or "").strip()
        if stem in _shared_icon_names():
            return f"{_SHARED_ICON_BASE}{quote(stem, safe='')}.png"
    return ""


class SharedSkillCatalog:
    def __init__(
        self, repo: SharedSkillRepo, categories: SharedCategoryRepo, avatars: ProfileAvatarRepo
    ) -> None:
        self.repo = repo
        self.categories = categories
        self.avatars = avatars

    def _summary(self, row: dict[str, Any], locale: Locale) -> dict[str, Any]:
        meta, _ = parse_frontmatter(row["manifest"])
        summary = apply_skill_presentation(
            {
                "slug": row["slug"],
                "name": str(meta.get("name") or row["slug"]),
                "description": str(meta.get("description") or ""),
                "category": row["category"],
                "primary_category": row["primary_category"],
                "published": bool(row["published"]),
                "source": row["source"],
                "created_by": row["created_by"],
                "updated_at": row["updated_at"],
            },
            meta,
            locale=locale,
        )
        avatar = self.avatars.get("shared_skill", row["skill_id"]) if row.get("skill_id") else None
        if avatar:
            version = hashlib.sha256(avatar.content).hexdigest()
            summary["icon_url"] = (
                f"/api/shared-skills/{quote(row['slug'], safe='')}/avatar?v={version}"
            )
        elif not summary.get("icon_url"):
            summary["icon_url"] = _shared_icon_url(meta, str(summary["name"]))
        return summary

    def write_avatar(self, slug: str, user: User, data: bytes) -> None:
        self._require_manager(user)
        row = self.repo.get(slug)
        if row is None:
            raise OctopError.localized(ErrorCode.NOT_FOUND)
        media_type = sniff_avatar_media_type(data)
        self.avatars.put("shared_skill", row["skill_id"], data, media_type)

    def read_avatar(self, slug: str, user: User) -> tuple[bytes, str]:
        row = self.repo.get(slug)
        if row is None or (
            not row["published"] and not user_has_permission(user, "shared_skills_manage")
        ):
            raise OctopError.localized(ErrorCode.NOT_FOUND)
        avatar = self.avatars.get("shared_skill", row["skill_id"])
        if avatar is None:
            raise OctopError.localized(ErrorCode.NOT_FOUND)
        return avatar.content, avatar.media_type

    def list_all(self, locale: Locale) -> list[dict[str, Any]]:
        return [self._summary(row, locale) for row in self.repo.list_all() if row["published"]]

    @staticmethod
    def _require_manager(user: User) -> None:
        if not user_has_permission(user, "shared_skills_manage"):
            raise OctopError.localized(ErrorCode.FORBIDDEN)

    def management_list(self, user: User, locale: Locale) -> list[dict[str, Any]]:
        self._require_manager(user)
        return [self._summary(row, locale) for row in self.repo.list_all()]

    def builtin_list(self, user: User, locale: Locale) -> list[dict[str, Any]]:
        self._require_manager(user)
        rows = {row["slug"]: row for row in self.repo.list_all()}
        result = []
        for slug, files in packaged_builtin_skills(locale).items():
            existing = rows.get(slug)
            row = (
                existing
                if existing and existing["source"] == "builtin"
                else {
                    "slug": slug,
                    "manifest": dict(files)["SKILL.md"].decode("utf-8"),
                    "category": "",
                    "primary_category": "媒体技能",
                    "published": False,
                    "source": "builtin",
                    "created_by": "",
                    "updated_at": 0,
                }
            )
            result.append(
                {
                    **self._summary(row, locale),
                    "conflict": bool(existing and existing["source"] != "builtin"),
                }
            )
        return result

    def publish_builtin(
        self,
        slug: str,
        user: User,
        locale: Locale,
        *,
        primary_category: str,
        category: str,
    ) -> str:
        self._require_manager(user)
        files = packaged_builtin_skills(locale).get(slug)
        if files is None:
            raise OctopError.localized(ErrorCode.NOT_FOUND)
        return self.publish(
            slug,
            files,
            user,
            overwrite=True,
            category=category,
            primary_category=primary_category,
            source="builtin",
        )

    def update_listing(
        self,
        slug: str,
        user: User,
        *,
        primary_category: str,
        category: str,
        published: bool,
        raw: str | None = None,
        files: list[dict[str, str]] | None = None,
    ) -> None:
        self._require_manager(user)
        normalized = None
        if files is not None or raw is not None:
            try:
                if files is not None:
                    normalized = list(
                        normalize_skill_files(
                            [
                                (
                                    part["path"],
                                    base64.b64decode(part["content_base64"], validate=True),
                                )
                                for part in files
                            ]
                        )
                    )
                    raw = next(
                        data.decode("utf-8") for path, data in normalized if path == "SKILL.md"
                    )
                else:
                    list(normalize_skill_files([("SKILL.md", (raw or "").encode("utf-8"))]))
            except (SkillPackageError, ValueError, binascii.Error) as exc:
                raise OctopError(ErrorCode.SLASH_BAD_ARGS, str(exc)) from exc
        primary_category, category = validate_assignment(
            self.categories, primary_category, category
        )
        if not self.repo.update_listing(
            slug,
            primary_category=primary_category,
            category=category,
            published=published,
            raw=raw,
            files=normalized,
        ):
            raise OctopError.localized(ErrorCode.NOT_FOUND)

    def management_detail(self, slug: str, user: User, locale: Locale) -> dict[str, Any]:
        self._require_manager(user)
        row = self.repo.get(slug)
        if row is None:
            raise OctopError.localized(ErrorCode.NOT_FOUND)
        _, body = parse_frontmatter(row["manifest"])
        return {**self._summary(row, locale), "raw": row["manifest"], "body": body}

    def detail(self, slug: str, locale: Locale) -> dict[str, Any]:
        row = self.repo.get(slug)
        if row is None or not row["published"]:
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
        primary_category: str = "媒体技能",
        published: bool = True,
        source: str = "upload",
    ) -> str:
        self._require_manager(user)
        primary_category, category = validate_assignment(
            self.categories, primary_category, category
        )
        try:
            slug = validate_skill_slug(slug)
            normalized = list(normalize_skill_files(files))
        except SkillPackageError as exc:
            raise OctopError(ErrorCode.SLASH_BAD_ARGS, str(exc)) from exc
        existing = self.repo.get(slug)
        if not self.repo.publish(
            slug,
            str(user.id),
            normalized,
            overwrite=bool(existing and overwrite),
            category=category.strip(),
            primary_category=primary_category,
            published=published,
            source=source,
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
        primary_category: str = "媒体技能",
        published: bool = True,
    ) -> str:
        try:
            decoded = [(path, base64.b64decode(content, validate=True)) for path, content in files]
        except (ValueError, binascii.Error) as exc:
            raise OctopError(ErrorCode.SLASH_BAD_ARGS, "invalid base64 skill file") from exc
        return self.publish(
            slug,
            decoded,
            user,
            overwrite=overwrite,
            category=category,
            primary_category=primary_category,
            published=published,
        )

    async def import_url(
        self,
        url: str,
        user: User,
        *,
        overwrite: bool = False,
        category: str = "",
        primary_category: str = "媒体技能",
        published: bool = True,
    ) -> str:
        self._require_manager(user)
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
            primary_category=primary_category,
            published=published,
        )

    async def install(self, slug: str, workspace: Any, *, registry: Any, agent_id: str) -> None:
        files = await asyncio.to_thread(self.repo.files, slug, published_only=True)
        if not files:
            raise OctopError(ErrorCode.NOT_FOUND, "shared skill not found")
        row = await asyncio.to_thread(self.repo.get, slug)
        if row and row["source"] == "builtin":
            files = render_builtin_skill_files(workspace, files)
        await install_skill_files(workspace=workspace, slug=slug, files=files)
        manifest = next(data.decode("utf-8") for path, data in files if path == "SKILL.md")
        meta, _ = parse_frontmatter(manifest)
        disabled = skills_disabled_set(registry.get_config(agent_id))
        enabled = disabled - {slug, str(meta.get("name") or slug)}
        if enabled != disabled:
            await registry.persist_skills_disabled(agent_id, enabled)
