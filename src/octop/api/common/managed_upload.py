"""Upload route adapter: archive originals, then let the endpoint materialize them.

Dependencies (including authentication) run before the wrapped endpoint. Failed
validation/processing removes staged originals. New multipart upload routers must
use this route class unless their domain service owns the storage receipt itself.
"""

from __future__ import annotations

import asyncio
import base64
import binascii
import inspect
import logging
from collections.abc import Callable
from functools import partial, wraps
from typing import Any, TypeVar

from fastapi.routing import APIRoute
from pydantic import BaseModel
from starlette.datastructures import UploadFile

from octop.api.common.upload_limit import read_upload_capped
from octop.infra.errors import ErrorCode, OctopError
from octop.infra.file_storage.service import FileStorageService
from octop.infra.skills.zip_import import SkillImportResult

logger = logging.getLogger(__name__)
Endpoint = TypeVar("Endpoint", bound=Callable[..., Any])


def original_upload_limit(max_bytes: int) -> Callable[[Endpoint], Endpoint]:
    """Keep an existing import endpoint's size allowance when archiving originals."""

    def decorate(endpoint: Endpoint) -> Endpoint:
        endpoint._original_upload_limit = max_bytes  # type: ignore[attr-defined]
        return endpoint

    return decorate


class EncodedUpload(BaseModel):
    """Explicit marker for JSON file uploads (skill directory uploads)."""

    path: str
    content_base64: str


def domain_managed_upload[T: Callable[..., Any]](endpoint: T) -> T:
    """The domain persists the original and its resource reference together."""
    endpoint._domain_managed_upload = True  # type: ignore[attr-defined]
    return endpoint


class ManagedUploadRoute(APIRoute):
    def __init__(self, path: str, endpoint: Callable[..., Any], **kwargs: Any) -> None:
        if not getattr(endpoint, "_managed_upload", False):
            original = endpoint

            async def invoke(values: dict[str, Any]) -> Any:
                if inspect.iscoroutinefunction(original):
                    return await original(**values)
                return await asyncio.get_running_loop().run_in_executor(
                    None, partial(original, **values)
                )

            @wraps(original)
            async def managed(**values: Any) -> Any:
                if getattr(original, "_domain_managed_upload", False):
                    return await invoke(values)
                uploads: list[UploadFile | EncodedUpload] = [
                    item
                    for value in values.values()
                    for item in (value if isinstance(value, list) else [value])
                    if isinstance(item, UploadFile)
                ]
                uploads.extend(
                    part
                    for value in values.values()
                    if isinstance(value, BaseModel)
                    for part in (getattr(value, "files", None) or [])
                    if isinstance(part, EncodedUpload) and not part.path.endswith("/")
                )
                if not uploads:
                    return await invoke(values)
                server = values["server"]
                # Existing permission-gated endpoints name unused actors `_`
                # or `_user`; retain their signatures and authorization checks.
                user = next(values[name] for name in ("user", "_user", "_") if name in values)
                service = FileStorageService(server.services)
                max_bytes = getattr(
                    original, "_original_upload_limit", server.services.config.max_upload_bytes
                )
                loop = asyncio.get_running_loop()
                config_id = await loop.run_in_executor(None, service.active_id)
                staged: list[str] = []
                try:
                    for file in uploads:
                        if isinstance(file, EncodedUpload):
                            try:
                                data = base64.b64decode(file.content_base64, validate=True)
                            except (binascii.Error, ValueError) as exc:
                                raise OctopError.localized(ErrorCode.SLASH_BAD_ARGS) from exc
                            name, mime = file.path, "application/octet-stream"
                        else:
                            data = await read_upload_capped(file, max_bytes=max_bytes)
                            await file.seek(0)
                            name = file.filename or "upload.bin"
                            mime = file.content_type or "application/octet-stream"
                        row = await loop.run_in_executor(
                            None,
                            partial(
                                service.put,
                                user.id,
                                name,
                                data,
                                mime,
                                path,
                                config_id=config_id,
                                max_bytes=max_bytes,
                            ),
                        )
                        staged.append(row.id)
                    result = await invoke(values)
                    if getattr(result, "status_code", 200) >= 400 or (
                        isinstance(result, SkillImportResult) and result.imported == 0
                    ):
                        for file_id in staged:
                            await loop.run_in_executor(None, service.delete, file_id)
                    return result
                except BaseException:
                    for file_id in staged:
                        try:
                            await asyncio.shield(
                                loop.run_in_executor(None, service.delete, file_id)
                            )
                        except Exception:
                            logger.warning("Could not roll back uploaded original %s", file_id)
                    raise

            # Preserve evaluated annotations: FastAPI sees this wrapper's module,
            # while forward references belong to the endpoint's original module.
            managed.__signature__ = inspect.signature(original, eval_str=True)  # type: ignore[attr-defined]
            managed._managed_upload = True  # type: ignore[attr-defined]
            endpoint = managed
        super().__init__(path, endpoint, **kwargs)
