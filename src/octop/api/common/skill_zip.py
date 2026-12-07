"""HTTP upload adapters for skill ZIP import."""

from __future__ import annotations

import asyncio
import base64

from fastapi import UploadFile
from pydantic import BaseModel

from octop.api.common.upload_limit import read_upload_capped
from octop.infra.skills.skill_packages import MAX_SKILL_BYTES, ResolvedSkillPackage
from octop.infra.skills.zip_import import read_skill_zip


class ZipImportSummary(BaseModel):
    imported: int
    skipped: int
    failed: int


async def uploaded_skills(file: UploadFile) -> list[ResolvedSkillPackage]:
    data = await read_upload_capped(file, max_bytes=MAX_SKILL_BYTES)
    return await asyncio.to_thread(read_skill_zip, data, file.filename or "skill.zip")


def encoded_skill_files(package: ResolvedSkillPackage) -> list[dict[str, str]]:
    return [
        {"path": path, "content_base64": base64.b64encode(data).decode("ascii")}
        for path, data in package.files
    ]
