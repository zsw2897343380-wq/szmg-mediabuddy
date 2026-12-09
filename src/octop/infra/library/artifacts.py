"""Restrict the library picker to ordinary workspace content."""

from __future__ import annotations

from typing import Literal, overload

from octop.infra.errors import ErrorCode, OctopError


@overload
def artifact_path(path: str, *, strict: Literal[True] = True) -> str: ...


@overload
def artifact_path(path: str, *, strict: Literal[False]) -> str | None: ...


def artifact_path(path: str, *, strict: bool = True) -> str | None:
    parts = path.replace("\\", "/").strip("/").split("/")
    if any(
        part == ".." or part.startswith(".") and part != "." or ":" in part or "\x00" in part
        for part in parts
    ):
        if strict:
            raise OctopError.localized(ErrorCode.FORBIDDEN)
        return None
    return "/".join(part for part in parts if part not in {"", "."}) or "."
