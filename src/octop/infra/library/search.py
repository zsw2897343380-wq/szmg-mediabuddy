"""Search only current, accessible file versions. Never index a user's grants."""

from __future__ import annotations

import math
import re
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, Field

from octop.infra.agents.providers.onnx_service import (
    embed_texts,
    embedding_prerequisites_ok_for_model,
)
from octop.infra.db.services import SharedServices
from octop.infra.errors import ErrorCode, OctopError
from octop.infra.library.drafts import DraftService
from octop.infra.library.versions import Versions
from octop.infra.users.identity import User


class SearchQuery(BaseModel):
    q: str = Field(min_length=1, max_length=512)
    semantic: bool = False
    terms: str = Field("", max_length=256)
    scope: Literal["all", "mine", "shared"] = "all"
    project_id: str | None = None
    folder: str | None = None
    author: str = ""
    extension: str = ""
    since: int | None = None
    until: int | None = None
    offset: int = Field(0, ge=0)
    limit: int = Field(20, ge=1, le=50)


class Hit(BaseModel):
    id: str
    name: str
    project_id: str | None
    version_id: str
    revision: int
    author: str | None
    updated_at: int
    snippet: str
    paragraph: int
    offset: int
    passage_start: int
    source_id: str
    score: float
    match: str = "literal"


def cosine(a: list[float], b: list[float]) -> float:
    norm = math.hypot(*a) * math.hypot(*b)
    return sum(x * y for x, y in zip(a, b, strict=True)) / norm if norm else 0.0


def related(
    body: str, q: str, terms: str, model: str, vector: list[float]
) -> tuple[float, int, str]:
    # When no local encoder is installed the chat model can supply paraphrases.
    alternatives = [s.strip().lower() for s in terms.split("|") if len(s.strip()) >= 2]
    words = set(re.findall(r"[a-z0-9]{2,}|(?=([\u3400-\u9fff]{2}))", q))
    words.discard("")
    words.update(re.findall("[a-z0-9]{2,}", q))
    words -= {
        "什么",
        "怎么",
        "如何",
        "为何",
        "哪些",
        "有没有",
        "关于",
        "介绍",
        "情况",
        "是否",
        "请问",
    }
    best = (0.0, 0, "")
    for start in range(0, len(body), 300):
        fragment = body[start : start + 360]
        lower = fragment.lower()
        for term in alternatives:
            if term in lower and best[0] < 0.92:
                best = (0.92, start + lower.index(term), "terms")
        if model:
            similarity = cosine(vector, embed_texts(model, [fragment])[0])
            if similarity >= 0.55 and similarity > best[0]:
                best = (min(0.94, similarity), start, "embedding")
        else:
            overlap = [lower.index(w) for w in words if w in lower]
            if overlap:
                weight = len(overlap) / max(1, len(words))
                if weight >= 0.2 and weight * 0.8 > best[0]:
                    best = (weight * 0.8, start + min(overlap), "keywords")
    return best


def search(services: SharedServices, user: User, query: SearchQuery) -> list[Hit]:
    drafts = DraftService(services, user)
    if query.project_id and drafts.projects.library_role(query.project_id, user) == "viewer":
        raise OctopError.localized(ErrorCode.FORBIDDEN)
    if query.folder and query.project_id:
        raise OctopError.localized(ErrorCode.LIBRARY_PARENT_INVALID)
    allowed = services.library_repo.descendants(user.id, query.folder) if query.folder else None
    hits = []
    q = query.q.strip().lower()
    if not q:
        return []
    model = (
        (services.settings_repo.get("knowledge_embedding_model") or "").strip()
        if query.semantic
        else ""
    )
    if model and not embedding_prerequisites_ok_for_model(model):
        model = ""
    vector = embed_texts(model, [q])[0] if model else []
    cursor = 0
    while True:
        batch = drafts.search(query.project_id, "", cursor, 100)
        for item in batch:
            if allowed is not None and item.id not in allowed:
                continue
            if (
                query.extension
                and Path(item.name).suffix.lower() != "." + query.extension.strip(".").lower()
            ):
                continue
            if query.since is not None and item.updated_at < query.since:
                continue
            if query.until is not None and item.updated_at > query.until:
                continue
            v = Versions(services, user, item.id, query.project_id)
            if (
                not query.project_id
                and query.scope != "all"
                and (query.scope == "mine") != (v.row.owner_user_id == user.id)
            ):
                continue
            head = v.history().versions[0]
            if query.author and query.author.casefold() != (head.author or "").casefold():
                continue
            try:
                body = v.extracted(head.version_id)
            except OctopError as exc:
                if exc.code not in (
                    ErrorCode.ATTACHMENT_UNSUPPORTED_TYPE,
                    ErrorCode.ATTACHMENT_TOO_LARGE,
                ):
                    raise
                body = ""
            pos = body.lower().find(q)
            score = 1.0 if pos >= 0 else 0.95 if q in item.name.lower() else 0.0
            match = "literal"
            if not score and v.row.owner_user_id == user.id and not query.project_id:
                info = services.library_repo.annotation(head.version_id)
                if q in " ".join(info.values()).lower():
                    score = 0.9
                    match = "metadata"
            if not score and query.semantic:
                score, pos, match = related(body, q, query.terms, model, vector)
            if not score:
                continue
            pos = max(pos, 0)
            hits.append(
                Hit(
                    match=match,
                    id=item.id,
                    name=item.name,
                    project_id=query.project_id,
                    version_id=head.version_id,
                    revision=head.revision,
                    author=head.author,
                    updated_at=item.updated_at,
                    snippet=body[max(0, pos - 75) : pos + (360 if match == "embedding" else 145)],
                    paragraph=body.count("\n", 0, pos) + 1,
                    offset=pos,
                    passage_start=max(body.rfind("\n", 0, pos) + 1, pos - 120),
                    source_id=f"project-library:{query.project_id}:{item.id}"
                    if query.project_id
                    else item.id,
                    score=score,
                )
            )
        if len(batch) < 100:
            break
        cursor += len(batch)
    return sorted(hits, key=lambda h: (h.score, h.updated_at, h.id), reverse=True)[
        query.offset : query.offset + query.limit
    ]
