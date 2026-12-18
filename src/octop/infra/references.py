"""Bounded document snapshots. Source authorization stays with the owning service."""

from pathlib import Path
from tempfile import TemporaryDirectory

from pydantic import BaseModel

from octop.infra.errors import ErrorCode, OctopError
from octop.infra.knowledge.parse import parse_document


class DocumentReference(BaseModel):
    title: str
    content: str
    truncated: bool


def document_text(name: str, content: bytes) -> str:
    if len(content) > 10 * 1024 * 1024:
        raise OctopError.localized(ErrorCode.ATTACHMENT_TOO_LARGE, max_mb=10)
    suffix = Path(name).suffix.lower()
    if suffix not in {
        ".txt",
        ".md",
        ".markdown",
        ".rst",
        ".csv",
        ".tsv",
        ".json",
        ".jsonl",
        ".yaml",
        ".yml",
        ".html",
        ".htm",
        ".pdf",
        ".docx",
        ".xlsx",
        ".pptx",
    }:
        raise OctopError.localized(ErrorCode.ATTACHMENT_UNSUPPORTED_TYPE)
    with TemporaryDirectory() as folder:
        path = Path(folder) / ("source" + suffix)
        path.write_bytes(content)
        try:
            text = parse_document(path).strip()
        except Exception as exc:
            raise OctopError.localized(ErrorCode.ATTACHMENT_UNSUPPORTED_TYPE) from exc
    if not text or "\x00" in text:
        raise OctopError.localized(ErrorCode.ATTACHMENT_UNSUPPORTED_TYPE)
    return text


def document_reference(name: str, content: bytes) -> DocumentReference:
    text = document_text(name, content)
    return DocumentReference(title=name, content=text[:20000], truncated=len(text) > 20000)
