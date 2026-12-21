"""Project-only conversations. Never expose task messages or linked personal drafts."""

from __future__ import annotations

import json
from typing import Literal

from pydantic import BaseModel, Field, ValidationError

from octop.infra.db.services import SharedServices
from octop.infra.errors import ErrorCode, OctopError
from octop.infra.library.versions import Versions
from octop.infra.projects import ProjectMember, ProjectService
from octop.infra.users.identity import User

Topic = Literal["project", "plan", "version"]


class Anchor(BaseModel):
    start: int = Field(ge=0, strict=True)
    end: int = Field(gt=0, strict=True)
    exact: str = Field(min_length=1, max_length=4000)
    color: Literal["yellow", "red", "green", "blue"]
    style: Literal["highlight", "underline"]
    prefix: str = ""
    suffix: str = ""

    def validate_text(self, text: str) -> None:
        # DOM text positions count UTF-16 units. Reject split surrogate pairs.
        raw = text.encode("utf-16-le")
        lo, hi = self.start * 2, self.end * 2
        if (
            not lo < hi <= len(raw)
            or not self.exact.strip()
            or raw[lo:hi] != self.exact.encode("utf-16-le")
        ):
            raise OctopError.localized(ErrorCode.PROJECT_COMMENT_INVALID)
        self.prefix = raw[max(0, lo - 128) : lo].decode("utf-16-le", "ignore")[-32:]
        self.suffix = raw[hi : hi + 128].decode("utf-16-le", "ignore")[:32]


class Comment(BaseModel):
    anchor: Anchor | None
    comment_id: str
    parent_id: str | None
    author: str
    body: str
    mentions: list[str]
    paragraph: int | None
    excerpt: str
    filename: str | None
    created_at: int
    resolved_by: str | None
    can_resolve: bool


class CommentPreview(BaseModel):
    comment_id: str
    plan_id: str | None
    plan_title: str | None
    asset_id: str | None
    version_id: str | None
    filename: str | None
    revision: int | None
    paragraph: int | None
    resolved_by: str | None
    total: int
    author: str
    created_at: int
    preview: str
    attachment: str | None


class DiscussionState(BaseModel):
    comments: list[Comment]
    members: list[ProjectMember]
    writable: bool
    paragraphs: list[str]
    text: str


class Discussion:
    def __init__(
        self, services: SharedServices, project_id: str, kind: Topic, target: str, user: User
    ):
        self.services = services
        self.projects = ProjectService(services)
        self.repo = services.repos.project_repo
        self.user = user
        self.pid = project_id
        role = self.projects.collaboration_role(project_id, user)
        self.manager = role in ("owner", "admin")
        self.writable = role != "viewer"
        self.asset: str | None = None
        if kind == "version":
            self.asset = self.repo.discussion_asset(project_id, target)
            if not self.asset:
                raise OctopError.localized(ErrorCode.NOT_FOUND)
        elif kind == "plan":
            if not self.repo.get(project_id, target):
                raise OctopError.localized(ErrorCode.NOT_FOUND)
        elif target != project_id:
            raise OctopError.localized(ErrorCode.NOT_FOUND)
        self.scope = (
            project_id,
            target if kind == "plan" else "",
            target if kind == "version" else "",
        )

    def previews(self) -> list[CommentPreview]:
        return [CommentPreview.model_validate(r) for r in self.repo.comment_previews(self.pid)]

    def _text(self) -> str:
        if not self.asset:
            return ""
        versions = Versions(self.services, self.user, self.asset, self.pid)
        try:
            text = (
                versions.body(self.scope[2]) if versions.text else versions.extracted(self.scope[2])
            )
        except OctopError as exc:
            if exc.code not in (
                ErrorCode.ATTACHMENT_UNSUPPORTED_TYPE,
                ErrorCode.ATTACHMENT_TOO_LARGE,
            ):
                raise
            return ""
        return text.replace("\r\n", "\n").replace("\r", "\n")

    @staticmethod
    def _paragraphs(text: str) -> list[str]:
        return [line.strip()[:240] for line in text.splitlines() if line.strip()]

    def _members(self) -> list[ProjectMember]:
        if not self.writable:
            return []
        return [m for m in self.projects.members(self.pid, self.user) if m.user_id != self.user.id]

    def state(self) -> DiscussionState:
        comments = []
        for row in self.repo.comments(self.scope):
            if row["anchor"]:
                row["anchor"] = Anchor.model_validate_json(row["anchor"])
            row["mentions"] = json.loads(row["mentions"])
            comments.append(
                Comment.model_validate(
                    {
                        **row,
                        "can_resolve": self.writable
                        and not row["parent_id"]
                        and (self.manager or row["author_id"] == self.user.id),
                    }
                )
            )
        text = self._text()
        return DiscussionState(
            comments=comments,
            members=self._members(),
            writable=self.writable,
            text=text,
            paragraphs=self._paragraphs(text),
        )

    def post(
        self,
        body: str,
        parent: str | None,
        mentions: list[int],
        paragraph: int | None,
        filename: str | None,
        data: bytes | None,
        anchor: str | None = None,
    ) -> None:
        if not self.writable:
            raise OctopError.localized(ErrorCode.FORBIDDEN)
        invalid = ErrorCode.PROJECT_COMMENT_INVALID
        excerpt = ""
        if anchor is not None:
            if parent or paragraph or not self.asset:
                raise OctopError.localized(invalid)
            try:
                selection = Anchor.model_validate_json(anchor)
            except ValidationError as exc:
                raise OctopError.localized(invalid) from exc
            selection.validate_text(self._text())
            anchor = selection.model_dump_json()
            excerpt = selection.exact[:240]
        if not body.strip() and not data and not anchor or "\x00" in body:
            raise OctopError.localized(invalid)
        if filename is not None and (
            not filename.strip() or len(filename) > 255 or any(c in filename for c in "/\\\r\n\x00")
        ):
            raise OctopError.localized(invalid)
        names = {m.user_id: m.username for m in self._members()}
        if not set(mentions) <= names.keys():
            raise OctopError.localized(invalid)
        if paragraph is not None:
            lines = self._paragraphs(self._text())
            if parent or not 1 <= paragraph <= len(lines):
                raise OctopError.localized(invalid)
            excerpt = lines[paragraph - 1]
        if not self.repo.add_comment(
            self.scope,
            parent,
            self.user.id,
            self.user.username,
            body.strip(),
            json.dumps([names[i] for i in dict.fromkeys(mentions)]),
            paragraph,
            excerpt,
            filename,
            data,
            anchor,
            mentions,
        ):
            raise OctopError.localized(invalid)

    def resolve(self, cid: str, resolved: bool) -> None:
        if not self.writable or not self.repo.resolve_comment(
            self.scope, cid, self.user.id, self.manager, self.user.username if resolved else None
        ):
            raise OctopError.localized(ErrorCode.FORBIDDEN)

    def attachment(self, cid: str) -> tuple[str, bytes]:
        file = self.repo.comment_file(self.scope, cid)
        if not file:
            raise OctopError.localized(ErrorCode.NOT_FOUND)
        return file
