"""Short-lived, per-tab MediaBuddy handoff. Only an authenticated chat can claim it."""

import secrets
import time
from dataclasses import dataclass
from typing import Annotated, Any, Literal

from fastapi import Depends, FastAPI, Header, HTTPException, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field, ValidationError

from octop.api.deps import current_user
from octop.extensions.media_buddy.origin import same_origin


class Snapshot(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    kind: Literal["hotspot", "news", "review", "dubbing"]
    sourceId: str | None = Field(default=None, min_length=1, max_length=512)
    title: str = Field(min_length=1, max_length=1000)
    fields: dict[str, str] = Field(min_length=1, max_length=40)


@dataclass
class Pending:
    expires: float
    proof: str
    snapshot: Snapshot
    owner: int | None = None


def mount_references(app: FastAPI) -> None:
    pending: dict[str, Pending] = {}

    def expire() -> None:
        now = time.monotonic()
        for key in list(pending):
            if pending[key].expires <= now:
                del pending[key]

    @app.post("/extensions/media-buddy/references", include_in_schema=False)
    async def stage(request: Request) -> JSONResponse:
        if not same_origin(request):
            raise HTTPException(403)
        body = bytearray()
        async for chunk in request.stream():
            if len(body) + len(chunk) > 131072:
                raise HTTPException(413)
            body.extend(chunk)
        try:
            snapshot = Snapshot.model_validate_json(body)
        except (ValidationError, ValueError, RecursionError) as exc:
            raise HTTPException(422) from exc
        expire()
        if len(pending) >= 128:
            raise HTTPException(429)
        key = secrets.token_urlsafe(24)
        proof = secrets.token_urlsafe(32)
        pending[key] = Pending(time.monotonic() + 600, proof, snapshot)
        return JSONResponse({"id": key, "proof": proof}, headers={"Cache-Control": "no-store"})

    @app.post("/api/media-buddy/references/{key}", include_in_schema=False)
    async def claim(
        key: str, user: Annotated[Any, Depends(current_user)], x_media_proof: str = Header("")
    ) -> JSONResponse:
        expire()
        entry = pending.get(key)
        if (
            not entry
            or not x_media_proof.isascii()
            or not secrets.compare_digest(entry.proof, x_media_proof)
            or entry.owner not in (None, user.id)
        ):
            raise HTTPException(404)
        entry.owner = user.id
        return JSONResponse(
            entry.snapshot.model_dump(exclude_none=True), headers={"Cache-Control": "no-store"}
        )
