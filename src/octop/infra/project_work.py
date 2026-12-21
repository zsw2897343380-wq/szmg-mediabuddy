"""Assignment permissions for project tasks. Conversation authorship never changes."""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field

from octop.infra.db.services import SharedServices
from octop.infra.errors import ErrorCode, OctopError
from octop.infra.gateway.threads import thread_visible_to
from octop.infra.projects import ProjectMember, ProjectService
from octop.infra.users.identity import User


class TaskEvent(BaseModel):
    revision: int
    actor: str
    action: str
    details: str
    created_at: int


class ReviewEvent(TaskEvent):
    asset_id: str
    version_id: str
    name: str
    number: int
    reviewer: int
    submitter: int


class ReviewChange(BaseModel):
    revision: int = Field(ge=0)
    action: Literal["submit", "return", "final", "withdraw"]
    asset_id: str
    version_id: str
    reviewer: int
    note: str = Field("", max_length=2000)


class ReviewFile(BaseModel):
    id: str
    name: str


class TaskState(BaseModel):
    reviews: list[ReviewEvent]
    files: list[ReviewFile]
    reviewers: list[int]
    can_review: bool
    can_withdraw: bool
    revision: int
    author: int
    lead: int | None
    collaborators: list[int]
    members: list[ProjectMember]
    can_assign: bool
    can_edit: bool
    can_leave: bool
    brief: str
    events: list[TaskEvent]


class Assignment(BaseModel):
    revision: int = Field(ge=0)
    action: Literal["assign", "leave", "brief"]
    lead: int | None = None
    collaborators: list[int] = Field(default_factory=list, max_length=200)
    note: str = Field("", max_length=2000)


class ProjectWork:
    def __init__(self, services: SharedServices):
        self.services = services
        self.projects = ProjectService(services)
        self.repo = services.repos.project_repo

    def state(self, pid: str, tid: str, user: User) -> TaskState:
        role = self.projects.collaboration_role(pid, user)
        row = self.services.thread_repo.get(tid)
        if not row or row.agent_id != pid or not thread_visible_to(row, user.id):
            raise OctopError.localized(ErrorCode.FORBIDDEN)
        events = [TaskEvent.model_validate(r) for r in self.repo.task_log(tid)]
        manage = role != "viewer" and (
            user.id in (row.user_id, row.task_lead) or role in ("owner", "admin")
        )
        members = self.projects.members(pid, user)
        reviewers = [
            m.user_id
            for m in members
            if m.role in ("owner", "admin")
            and thread_visible_to(row, m.user_id)
            and m.user_id != user.id
        ]
        reviews = [ReviewEvent.model_validate(r) for r in self.repo.review_history(tid)]
        pending = reviews[0] if reviews and reviews[0].action == "submit" else None
        editable = manage or (role != "viewer" and user.id in row.task_editors)
        files = (
            [ReviewFile(id=a.id, name=a.name) for a in self.repo.assets(pid) if a.kind == "file"]
            if editable
            else []
        )
        return TaskState(
            revision=events[0].revision if events else 0,
            author=row.user_id,
            lead=row.task_lead,
            collaborators=[uid for uid in row.task_editors if uid != row.task_lead],
            members=members,
            can_assign=manage,
            files=files,
            reviews=reviews,
            reviewers=reviewers,
            can_review=bool(pending and pending.reviewer == user.id and role in ("owner", "admin")),
            can_withdraw=bool(
                pending and (user.id == pending.submitter or manage) and role != "viewer"
            ),
            can_edit=editable,
            can_leave=role != "viewer" and user.id in row.task_editors,
            events=events,
            brief=next((e.details for e in events if e.action == "brief"), ""),
        )

    def review(self, pid: str, tid: str, user: User, body: ReviewChange) -> None:
        state = self.state(pid, tid, user)
        if body.revision != state.revision:
            raise OctopError.localized(ErrorCode.PROJECT_TASK_CONFLICT)
        previous = state.reviews[0] if state.reviews else None
        note = body.note.strip()
        invalid = ErrorCode.PROJECT_REVIEW_INVALID
        if body.action == "submit":
            if not state.can_edit:
                raise OctopError.localized(ErrorCode.FORBIDDEN)
            if body.reviewer not in state.reviewers or (
                previous and previous.action in ("submit", "final")
            ):
                raise OctopError.localized(invalid)
            if not any(f.id == body.asset_id for f in state.files):
                raise OctopError.localized(invalid)
            version = next(
                (
                    v
                    for v in self.services.library_repo.versions(body.asset_id)
                    if v["version_id"] == body.version_id
                ),
                None,
            )
            if not version:
                raise OctopError.localized(invalid)
            last_return = next((r for r in state.reviews if r.action == "return"), None)
            if last_return and (
                last_return.asset_id != body.asset_id or version["revision"] <= last_return.number
            ):
                raise OctopError.localized(invalid)
            submitter = user.id
        else:
            if not previous or previous.action != "submit":
                raise OctopError.localized(invalid)
            if not (state.can_withdraw if body.action == "withdraw" else state.can_review):
                raise OctopError.localized(ErrorCode.FORBIDDEN)
            if (body.asset_id, body.version_id, body.reviewer) != (
                previous.asset_id,
                previous.version_id,
                previous.reviewer,
            ) or (body.action == "return" and not note):
                raise OctopError.localized(invalid)
            submitter = previous.submitter
        try:
            self.repo.record_review(
                pid,
                tid,
                state.revision,
                user.username,
                body.action,
                note,
                body.asset_id,
                body.version_id,
                submitter,
                body.reviewer,
            )
        except (LookupError, FileExistsError) as exc:
            raise OctopError.localized(ErrorCode.PROJECT_TASK_CONFLICT) from exc

    def change(self, pid: str, tid: str, user: User, body: Assignment) -> None:
        state = self.state(pid, tid, user)
        if body.revision != state.revision:
            raise OctopError.localized(ErrorCode.PROJECT_TASK_CONFLICT)
        lead = state.lead
        peers = set(state.collaborators)
        action: str = body.action
        details = body.note.strip()
        if action == "leave":
            if not state.can_leave:
                raise OctopError.localized(ErrorCode.FORBIDDEN)
            if lead == user.id:
                lead = None
            peers.discard(user.id)
        elif action == "brief":
            if not state.can_edit:
                raise OctopError.localized(ErrorCode.FORBIDDEN)
        else:
            if not state.can_assign:
                raise OctopError.localized(ErrorCode.FORBIDDEN)
            lead = body.lead
            peers = set(body.collaborators)
            names = {m.user_id: m.username for m in state.members if m.role != "viewer"}
            if (
                lead is not None and (lead not in names or lead in peers)
            ) or not peers <= names.keys():
                raise OctopError.localized(ErrorCode.PROJECT_MEMBER_INVALID)
            if state.lead and lead != state.lead:
                action = "transfer"
            details = f"{names.get(state.lead or 0, '—')} → {names.get(lead or 0, '—')} · {', '.join(names[i] for i in sorted(peers))}  {details}".strip()
        try:
            self.repo.assign(pid, tid, state.revision, user.username, action, details, lead, peers)
        except FileExistsError as exc:
            raise OctopError.localized(ErrorCode.PROJECT_TASK_CONFLICT) from exc
