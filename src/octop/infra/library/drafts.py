"""Save visible replies and find original documents under the speaker's current grants."""

from __future__ import annotations

import asyncio
import json
import re
from io import BytesIO
from typing import TYPE_CHECKING, Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

from octop.infra.db.repos.agents import AgentRow
from octop.infra.db.repos.library import DraftOrigin
from octop.infra.db.services import SharedServices
from octop.infra.errors import ErrorCode, OctopError
from octop.infra.gateway.process.message_keys import STREAM_ERROR_FLAG
from octop.infra.gateway.threads import thread_visible_to
from octop.infra.library.live_references import BATCH_MARKER, SINGLE_MARKER
from octop.infra.library.service import LibraryService, _name
from octop.infra.library.versions import Versions
from octop.infra.projects import ProjectLibraryItem, ProjectService
from octop.infra.users.access import user_may_access_agent
from octop.infra.users.identity import User
from octop.infra.users.permissions import user_has_permission

if TYPE_CHECKING:
    from octop.infra.agents.manager import AgentManager


class SaveDraft(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    title: str = Field(min_length=1, max_length=240)
    format: Literal["md", "txt", "docx"] = "md"
    content: str | None = Field(
        None,
        min_length=1,
        max_length=500000,
        description="Visible article only. Omit to use the last completed assistant reply in the current conversation.",
    )
    project_id: str | None = Field(
        None,
        min_length=1,
        max_length=128,
        description="Existing project. Omit both project fields for My files.",
    )
    new_project: str | None = Field(
        None,
        min_length=1,
        max_length=100,
        description="Create a private project with this name before saving.",
    )
    folder: str = Field(
        "",
        max_length=1024,
        description="Relative folder path. Missing folders are created. In projects the first component is a bound folder.",
    )
    copy_on_conflict: bool = Field(
        False, description="Append a number instead of overwriting a file with the same name."
    )
    thread_id: str | None = Field(None, min_length=1, max_length=255)
    message_id: str | None = Field(None, min_length=1, max_length=255)

    @model_validator(mode="after")
    def check_destination(self) -> SaveDraft:
        if self.project_id and self.new_project:
            raise ValueError("Choose one project destination")
        return self


class DraftSource(BaseModel):
    kind: str
    title: str
    source_id: str | None = None
    version_id: str | None = None
    paragraph: int | None = None
    offset: int | None = None


class DraftReceipt(BaseModel):
    kind: Literal["library_draft"] = "library_draft"
    id: str
    name: str
    project_id: str | None
    folder: str
    source_count: int


class DraftDetails(BaseModel):
    offset: int
    next_offset: int | None
    paragraph: int
    total: int
    version_id: str
    id: str
    title: str
    content: str
    truncated: bool
    source_id: str
    thread_id: str | None = None
    agent_id: str | None = None
    message_id: str | None = None
    sources: list[DraftSource] = Field(default_factory=list)


class DraftProject(BaseModel):
    id: str
    name: str
    can_save: bool


def _sources(text: str) -> list[DraftSource]:
    marker = max((BATCH_MARKER, SINGLE_MARKER), key=text.rfind)
    if marker not in text:
        return []
    try:
        payload = json.loads(text.rpartition(marker)[2].partition("\n")[2])
    except (ValueError, RecursionError):
        return []
    if not isinstance(payload, dict):
        return []
    items = payload.get("snapshots") if marker == BATCH_MARKER else [payload.get("snapshot")]
    if not isinstance(items, list):
        return []
    return [
        DraftSource(
            kind=str(item["kind"])[:50],
            title=str(item["title"])[:255],
            version_id=item.get("revisionId") if isinstance(item.get("revisionId"), str) else None,
            paragraph=item.get("paragraph") if type(item.get("paragraph")) is int else None,
            offset=item.get("offset") if type(item.get("offset")) is int else None,
            source_id=str(item["sourceId"])[:512] if item.get("sourceId") else None,
        )
        for item in items[:8]
        if isinstance(item, dict) and item.get("kind") and item.get("title")
    ]


def _encode(text: str, fmt: str) -> bytes:
    if fmt != "docx":
        return text.encode()
    from docx import Document

    doc = Document()
    for line in text.splitlines():
        heading = re.match(r"^(#{1,6})\s+(.+)", line)
        if heading:
            doc.add_heading(heading[2], level=len(heading[1]))
        else:
            doc.add_paragraph(line)
    output = BytesIO()
    doc.save(output)
    return output.getvalue()


class DraftService:
    def __init__(self, services: SharedServices, user: User):
        self.services = services
        self.user = user
        self.library = LibraryService(services)
        self.projects = ProjectService(services)

    def destinations(self) -> list[DraftProject]:
        repo = self.services.agent_repo
        rows = repo.list_by_user(self.user.id) + repo.list_shared(
            exclude_user_id=self.user.id, viewer_user_id=self.user.id
        )
        return [
            DraftProject(
                id=r.agent_id,
                name=r.name,
                can_save=not r.archived
                and (
                    self.user.is_admin
                    or r.user_id == self.user.id
                    or self.services.repos.project_repo.member_role(r.agent_id, self.user.id)
                    == "admin"
                ),
            )
            for r in rows
            if r.kind == "project"
        ]

    def search(
        self, project_id: str | None, q: str, offset: int, limit: int
    ) -> list[ProjectLibraryItem]:
        if project_id:
            return self.projects.search_library(project_id, self.user, q.strip(), offset, limit)
        rows, _ = self.services.library_repo.list_items(
            self.user.id,
            parent_id=None,
            query=q.strip(),
            favorite=None,
            view="documents",
            sort="updated",
            offset=offset,
            limit=limit,
        )
        return [ProjectLibraryItem.model_validate(row) for row in rows]

    def _thread_agent(self, thread_id: str) -> str | None:
        thread = self.services.thread_repo.get(thread_id)
        if not thread or not thread_visible_to(thread, self.user.id):
            return None
        agent = self.services.agent_repo.get(thread.agent_id)
        if not agent or not user_may_access_agent(agent, self.user, repos=self.services.repos):
            return None
        return thread.agent_id

    def read(
        self,
        item_id: str,
        project_id: str | None,
        offset: int,
        limit: int,
        version_id: str | None = None,
        paragraph: int | None = None,
    ) -> DraftDetails:
        if project_id and self.projects.library_role(project_id, self.user) == "viewer":
            raise OctopError.localized(ErrorCode.FORBIDDEN)
        versions = Versions(self.services, self.user, item_id, project_id)
        version_id = version_id or versions.history().versions[0].version_id
        text = versions.extracted(version_id)
        if paragraph:
            offset = 0
            for _ in range(paragraph - 1):
                end = text.find("\n", offset)
                if end < 0:
                    offset = len(text)
                    break
                offset = end + 1
        end = offset + limit
        result = DraftDetails(
            version_id=version_id,
            offset=offset,
            next_offset=end if end < len(text) else None,
            total=len(text),
            paragraph=text.count("\n", 0, offset) + 1,
            id=item_id,
            title=versions.row.name,
            content=text[offset:end],
            truncated=end < len(text),
            source_id=f"project-library:{project_id}:{item_id}" if project_id else item_id,
        )
        origin = self.services.library_repo.draft_origin(self.user.id, item_id)
        if (
            offset == 0
            and origin
            and origin.thread_id
            and (agent := self._thread_agent(origin.thread_id))
        ):
            result.thread_id = origin.thread_id
            result.agent_id = agent
            result.message_id = origin.message_id
            result.sources = [
                DraftSource.model_validate(s) for s in json.loads(origin.sources_json)
            ]
        return result

    def _reply(self, body: SaveDraft) -> tuple[str, str | None, list[DraftSource]]:
        text = body.content
        message_id = body.message_id
        sources: list[DraftSource] = []
        matched = False
        if body.thread_id:
            if not self._thread_agent(body.thread_id):
                raise OctopError.localized(ErrorCode.FORBIDDEN)
            # Streamed dashboard IDs can be temporary. Only fall back to an
            # unambiguous text match within this already-authorized thread.
            candidate: str | None = None
            ambiguous = False
            for row in self.services.thread_message_repo.newest_first(body.thread_id):
                if not matched and row.role not in ("ai", "assistant"):
                    continue
                if not matched and message_id and message_id != row.message_id and text is None:
                    continue
                wire = json.loads(row.message_json)
                data = wire.get("data", wire)
                content = data.get("content")
                if isinstance(content, list):
                    content = "".join(
                        b if isinstance(b, str) else str(b.get("text", ""))
                        for b in content
                        if isinstance(b, str) or isinstance(b, dict) and b.get("type") == "text"
                    )
                if not isinstance(content, str):
                    continue
                if matched:
                    if row.role in ("user", "human"):
                        sources = _sources(content)
                        break
                    continue
                if (data.get("additional_kwargs") or {}).get(STREAM_ERROR_FLAG) and not text:
                    break
                if data.get("tool_calls"):
                    continue
                content = re.sub(r"<think>.*?(?:</think>|\Z)", "", content, flags=re.S).strip()
                # A model may echo the original with extra paragraph breaks.
                if text is not None and re.sub(r"\n{2,}", "\n", content) != re.sub(
                    r"\n{2,}", "\n", text.strip()
                ):
                    continue
                if message_id and message_id != row.message_id:
                    if row.message_id:
                        ambiguous = candidate is not None
                        candidate = row.message_id
                    continue
                text = content
                message_id = row.message_id
                matched = True
            if not matched and candidate and not ambiguous:
                return self._reply(
                    body.model_copy(update={"message_id": candidate, "content": None})
                )
        visible = re.sub(r"<think>.*?(?:</think>|\Z)", "", text or "", flags=re.S).strip()
        if not visible or re.search(r"[\x00-\x08\x0b\x0c\x0e-\x1f]", visible):
            raise OctopError.localized(ErrorCode.LIBRARY_DRAFT_EMPTY)
        return visible, message_id if body.thread_id and matched else None, sources

    def _folder(self, project_id: str | None, path: list[str]) -> str | None:
        parent = None
        for name in path:
            if project_id and parent is None:
                roots = [
                    r
                    for r in self.services.repos.project_repo.library_items(project_id, None)
                    if r.name.casefold() == name.casefold()
                ]
                if len(roots) > 1:
                    raise OctopError.localized(ErrorCode.LIBRARY_NAME_TAKEN)
                node = roots[0] if roots else None
            else:
                node = self.services.library_repo.owned_child(self.user.id, parent, name)
            if node is None:
                node = self.library.create_folder(self.user.id, name, parent)
                if project_id and parent is None:
                    self.projects.bind_library(project_id, self.user, node.id)
            if node.owner_user_id != self.user.id or node.kind != "folder":
                raise OctopError.localized(ErrorCode.LIBRARY_PARENT_INVALID)
            if self.services.library_repo.folder_has_other_readers(node.id, project_id):
                raise OctopError.localized(ErrorCode.FORBIDDEN)
            parent = node.id
        return parent

    def _store(
        self,
        body: SaveDraft,
        project_id: str | None,
        path: list[str],
        filename: str,
        content: bytes,
        message_id: str | None,
        sources: list[DraftSource],
    ) -> DraftReceipt:
        if project_id:
            self.projects.require_manager(project_id, self.user)
        parent = self._folder(project_id, path)
        origin = DraftOrigin(
            body.thread_id,
            message_id,
            json.dumps([s.model_dump() for s in sources], ensure_ascii=False),
            project_id if parent is None else None,
        )
        stem, _, ext = filename.rpartition(".")
        name = filename
        index = 1
        if body.copy_on_conflict:
            while self.services.library_repo.owned_child(self.user.id, parent, name):
                index += 1
                name = f"{stem} ({index}).{ext}"
        item = self.library.upload(self.user.id, name, parent, content, draft=origin)
        return DraftReceipt(
            id=item.id,
            name=item.name,
            project_id=project_id,
            folder="/".join(path),
            source_count=len(sources),
        )

    async def save(self, body: SaveDraft, manager: AgentManager) -> DraftReceipt:
        project_id = body.project_id
        if body.new_project and not user_has_permission(self.user, "experts"):
            raise OctopError.localized(ErrorCode.FORBIDDEN)
        if project_id:
            self.projects.require_manager(project_id, self.user)
        path = [_name(segment) for segment in body.folder.split("/")] if body.folder else []
        if len(path) > 16:
            raise OctopError.localized(ErrorCode.LIBRARY_NAME_INVALID)
        filename = (
            _name(re.sub(r"\.(md|txt|docx)$", "", body.title, flags=re.I)) + "." + body.format
        )
        text, message_id, sources = await asyncio.to_thread(self._reply, body)
        content = await asyncio.to_thread(_encode, text, body.format)
        if body.new_project:
            from octop.infra.agents.manager import AgentCreateSpec

            if (path or not body.copy_on_conflict) and self.services.library_repo.owned_child(
                self.user.id, None, path[0] if path else filename
            ):
                raise OctopError.localized(ErrorCode.LIBRARY_NAME_TAKEN)
            receipt: DraftReceipt

            async def publish(row: AgentRow, _workspace: object) -> None:
                nonlocal receipt
                receipt = await asyncio.to_thread(
                    self._store, body, row.agent_id, path, filename, content, message_id, sources
                )

            await manager.create(
                AgentCreateSpec(name=body.new_project, kind="project", user_id=self.user.id),
                workspace_initializer=publish,
                defer_bootstrap=True,
            )
            return receipt
        return await asyncio.to_thread(
            self._store, body, project_id, path, filename, content, message_id, sources
        )
