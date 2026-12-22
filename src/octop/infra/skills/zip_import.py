"""Index skill manifests on publication; expand assets only for installation."""

from __future__ import annotations

import io
import logging
import stat
import zipfile
import zlib
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from pathlib import PurePosixPath

from octop.infra.errors import ErrorCode, OctopError
from octop.infra.skills.skill_packages import (
    MAX_SKILL_BYTES,
    MAX_SKILL_FILES,
    ResolvedSkillPackage,
    SkillPackageError,
    normalize_skill_files,
    validate_skill_slug,
)

logger = logging.getLogger(__name__)
_ZIP_ERRORS = (
    SkillPackageError,
    zipfile.BadZipFile,
    RuntimeError,
    NotImplementedError,
    EOFError,
    OSError,
    ValueError,
    zlib.error,
)


@dataclass(frozen=True)
class ArchivedSkill:
    slug: str
    root: str
    manifest: str


def _members(archive: zipfile.ZipFile) -> dict[str, zipfile.ZipInfo]:
    members = archive.infolist()
    if len(members) > MAX_SKILL_FILES or sum(m.file_size for m in members) > MAX_SKILL_BYTES:
        raise SkillPackageError("expanded archive too large")
    # ZipInfo.filename normalizes backslashes on Windows; validate the stored name.
    paths = normalize_skill_files([(m.orig_filename, b"") for m in members], require_manifest=False)
    result = {}
    for (path, _), member in zip(paths, members, strict=True):
        if stat.S_ISLNK(member.external_attr >> 16) or member.flag_bits & 1:
            raise SkillPackageError("links and encrypted members are unsupported")
        if "__macosx/" not in path.lower() and ".ds_store" not in path.lower():
            result[path] = member
    return result


def _read(archive: zipfile.ZipFile, member: zipfile.ZipInfo, limit: int) -> bytes:
    if member.file_size > limit:
        raise SkillPackageError("archive member too large")
    with archive.open(member) as stream:
        data = stream.read(limit + 1)
    if len(data) > limit:
        raise SkillPackageError("archive member too large")
    return data


def read_package_files(data: bytes) -> dict[str, bytes]:
    """Read a bounded ZIP with the same path and member checks as skill imports."""
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            return {
                path: _read(archive, member, MAX_SKILL_BYTES)
                for path, member in _members(archive).items()
                if not member.is_dir()
            }
    except _ZIP_ERRORS as exc:
        raise SkillPackageError("Invalid package archive") from exc


def _index(
    archive: zipfile.ZipFile, filename: str
) -> tuple[list[ArchivedSkill], dict[str, zipfile.ZipInfo]]:
    members = _members(archive)
    paths = list(members)
    wrapper = ""
    tops = {p.split("/")[0] for p in paths}
    if len(tops) == 1:
        top = next(iter(tops))
        if f"{top}/SKILL.md" not in members and any(p.startswith(f"{top}/") for p in paths):
            wrapper = f"{top}/"
    roots = []
    for path in paths:
        relative = path.removeprefix(wrapper)
        if relative == "SKILL.md":
            roots.append((PurePosixPath(filename).stem, wrapper))
        elif relative.count("/") == 1 and relative.endswith("/SKILL.md"):
            roots.append((relative.split("/")[0], path.removesuffix("SKILL.md")))
    if not roots or len({slug for slug, _ in roots}) != len(roots):
        raise SkillPackageError("missing or duplicate skills")
    result = [
        ArchivedSkill(
            validate_skill_slug(slug),
            root,
            _read(archive, members[f"{root}SKILL.md"], 2_000_000).decode("utf-8"),
        )
        for slug, root in roots
    ]
    return result, members


def inspect_skill_zip(data: bytes, filename: str) -> list[ArchivedSkill]:
    """Read only directory metadata and SKILL.md, never resource member contents."""
    try:
        if len(data) > MAX_SKILL_BYTES:
            raise SkillPackageError("archive too large")
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            return _index(archive, filename)[0]
    except _ZIP_ERRORS as exc:
        raise OctopError.localized(ErrorCode.SLASH_BAD_ARGS) from exc


def extract_skill_zip(data: bytes, filename: str, root: str) -> list[tuple[str, bytes]]:
    """Resolve one indexed skill to installation files without host extraction."""
    try:
        if len(data) > MAX_SKILL_BYTES:
            raise SkillPackageError("archive too large")
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            skills, members = _index(archive, filename)
            if root not in {skill.root for skill in skills}:
                raise SkillPackageError("skill no longer present")
            nested = [s.root for s in skills if s.root != root and s.root.startswith(root)]
            files = []
            for path, member in members.items():
                if (
                    not path.startswith(root)
                    or path == root
                    or any(path.startswith(p) for p in nested)
                ):
                    continue
                files.append(
                    (
                        path[len(root) :],
                        b"" if member.is_dir() else _read(archive, member, MAX_SKILL_BYTES),
                    )
                )
            return list(normalize_skill_files(files))
    except _ZIP_ERRORS as exc:
        raise OctopError.localized(ErrorCode.SLASH_BAD_ARGS) from exc


def read_skill_zip(data: bytes, filename: str) -> list[ResolvedSkillPackage]:
    return [
        ResolvedSkillPackage(s.slug, tuple(extract_skill_zip(data, filename, s.root)), "upload")
        for s in inspect_skill_zip(data, filename)
    ]


@dataclass
class SkillImportResult:
    imported: int = 0
    skipped: int = 0
    failed: int = 0


async def import_skill_archive(
    packages: list[ResolvedSkillPackage],
    install: Callable[[ResolvedSkillPackage], Awaitable[object]],
    *,
    overwrite: bool,
) -> SkillImportResult:
    result = SkillImportResult()
    for package in packages:
        try:
            await install(package)
            result.imported += 1
        except OctopError as exc:
            if exc.code == ErrorCode.SKILL_ALREADY_EXISTS and not overwrite:
                result.skipped += 1
            else:
                result.failed += 1
        except Exception:
            logger.exception("Could not install archived skill %s", package.slug)
            result.failed += 1
    return result
