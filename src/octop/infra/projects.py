"""Project-wide plans; private conversation content never enters their activity feed."""

from __future__ import annotations

import hashlib
import mimetypes
import secrets
import time
from datetime import date
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

from octop.infra.db.repos.agents import AgentRow
from octop.infra.db.repos.projects import ProjectPlanRow
from octop.infra.db.services import SharedServices
from octop.infra.errors import ErrorCode, OctopError
from octop.infra.library.service import LibraryService, _name
from octop.infra.references import DocumentReference, document_reference
from octop.infra.users.access import user_may_access_agent
from octop.infra.users.identity import InviteCandidate, User

PlanStatus = Literal["todo", "in_progress", "done"]


class ProjectPlanContent(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")
    title: str = Field(min_length=1, max_length=200)
    description: str = Field(default="", max_length=10000)
    status: PlanStatus = "todo"
    assignee_id: int | None = Field(
        default=None, gt=0, description="Active project owner, administrator or editor ID."
    )
    due_date: date | None = Field(
        default=None, description="Calendar date, without a time or timezone."
    )


class ProjectPlan(ProjectPlanContent):
    model_config = ConfigDict(from_attributes=True)
    id: str
    project_id: str
    creator_user_id: int | None
    creator_name: str
    version: int
    can_edit: bool = False
    created_at: int
    updated_at: int


class PlanProposal(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")
    plan_id: str | None = Field(None, min_length=1)
    version: int | None = Field(None, ge=1)
    title: str | None = Field(None, min_length=1, max_length=200)
    description: str | None = Field(None, max_length=10000)
    status: PlanStatus | None = None
    due_date: date | None = None
    assignee_id: int | None = Field(None, gt=0)

    @model_validator(mode="after")
    def check_target(self) -> PlanProposal:
        if (self.plan_id is None) != (self.version is None) or (
            not self.plan_id and not self.title
        ):
            raise ValueError("Expected a new title or plan_id and version")
        if any(
            getattr(self, k) is None
            for k in self.model_fields_set & {"title", "description", "status"}
        ):
            raise ValueError("Only due_date and assignee_id can be cleared")
        return self


class PlanChangeRef(BaseModel):
    kind: Literal["plan_proposal"] = "plan_proposal"
    project_id: str
    change_id: str


class PlanPreview(PlanChangeRef):
    project_name: str
    before: ProjectPlan | None
    after: ProjectPlanContent
    stale: bool


class ProjectPlanList(BaseModel):
    items: list[ProjectPlan]
    total: int


class ProjectActivity(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    plan_id: str
    actor_name: str
    action: Literal["created", "updated", "deleted"]
    title: str
    status: PlanStatus
    created_at: int


class ProjectActivityList(BaseModel):
    items: list[ProjectActivity]
    total: int


MemberRole = Literal["admin", "editor", "viewer"]


class ProjectMember(BaseModel):
    user_id: int
    username: str
    display_name: str | None
    role: Literal["owner", "admin", "editor", "viewer"]


class ProjectInvitation(BaseModel):
    project_name: str
    inviter: str
    role: Literal["viewer", "editor"]
    mode: Literal["direct", "approval"]
    member_count: int
    expires_at: int
    state: Literal["joined", "pending", "rejected"] | None


class ProjectApplication(BaseModel):
    user_id: int
    username: str
    display_name: str | None
    role: Literal["viewer", "editor"]
    invitation_id: str
    requested_at: int


class ProjectLibraryItem(BaseModel):
    project_owned: bool = False
    model_config = ConfigDict(from_attributes=True)
    id: str
    name: str
    kind: Literal["file", "folder"]
    size_bytes: int
    mime_type: str
    updated_at: int


class AssetPlacement(BaseModel):
    name: str = Field(min_length=1, max_length=255)
    parent_id: str | None = Field(None, min_length=1)


class AssetFolder(BaseModel):
    id: str
    parent_id: str | None
    name: str


class ProjectLibraryList(BaseModel):
    items: list[ProjectLibraryItem]
    can_manage: bool


EventView = Literal["all", "mine", "unread", "audit"]
EventCategory = Literal["", "plan", "member", "file", "config", "task", "review", "comment"]


class ProjectEvent(BaseModel):
    event_id: str
    actor: str
    category: str
    action: str
    target: str
    label: str
    created_at: int
    direct: bool
    unread: bool
    comment_id: str | None
    plan_id: str | None
    version_id: str | None
    filename: str | None
    asset_kind: str | None
    plan_title: str | None


class ProjectFeed(BaseModel):
    items: list[ProjectEvent]
    total: int
    unread: int
    can_audit: bool


class ProjectService:
    def __init__(self, services: SharedServices) -> None:
        self._services = services
        self._repo = services.repos.project_repo

    def _project(self, project_id: str, user: User) -> AgentRow:
        row = self._services.agent_repo.get(project_id)
        if row is None or row.kind != "project":
            raise OctopError.localized(ErrorCode.NOT_FOUND)
        if not user_may_access_agent(row, user, repos=self._services.repos):
            raise OctopError.localized(ErrorCode.FORBIDDEN)
        return row

    def _role(self, project: AgentRow, user: User) -> str:
        if user.is_admin or project.user_id == user.id:
            return "owner"
        return self._repo.member_role(project.agent_id, user.id) or "editor"

    def pin(self, pid: str, user: User, pinned: bool) -> None:
        self._project(pid, user)
        self._repo.pin(pid, user.id, pinned)

    def set_archived(self, pid: str, user: User, archived: bool) -> None:
        project = self._project(pid, user)
        if self._role(project, user) not in ("owner", "admin"):
            raise OctopError.localized(ErrorCode.FORBIDDEN)
        if project.archived != archived and not self._repo.set_archived(
            pid, user.id, archived, user.is_admin
        ):
            raise OctopError.localized(ErrorCode.FORBIDDEN)

    def collaboration_role(self, pid: str, user: User) -> str:
        project = self._project(pid, user)
        return "viewer" if project.archived else self._role(project, user)

    def library_role(self, project_id: str, user: User) -> str:
        return self._role(self._project(project_id, user), user)

    def invite_candidates(self, project_id: str, user: User) -> list[InviteCandidate]:
        self.require_manager(project_id, user)
        return [
            InviteCandidate(**row) for row in self._services.user_repo.invite_candidates(user.id)
        ]

    def require_manager(self, project_id: str, user: User) -> None:
        if self.collaboration_role(project_id, user) not in ("owner", "admin"):
            raise OctopError.localized(ErrorCode.FORBIDDEN)

    def library(self, project_id: str, user: User, parent_id: str | None) -> ProjectLibraryList:
        role = self.collaboration_role(project_id, user)
        rows = self._repo.library_items(project_id, parent_id)
        return ProjectLibraryList(
            items=[ProjectLibraryItem.model_validate(row) for row in rows],
            can_manage=role in ("owner", "admin"),
        )

    def folders(self, pid: str, user: User) -> list[AssetFolder]:
        self.require_manager(pid, user)
        return [
            AssetFolder(id=a.id, name=a.name, parent_id=a.parent_id)
            for a in self._repo.assets(pid)
            if a.kind == "folder"
        ]

    def manage_asset(
        self,
        pid: str,
        user: User,
        placement: AssetPlacement | None,
        asset: str | None = None,
        content: bytes | None = None,
    ) -> None:
        self.require_manager(pid, user)
        try:
            if placement is None:
                assert asset
                self._repo.delete_asset(pid, asset, user.id)
                return
            name = _name(placement.name)
            self._repo.write_asset(
                pid,
                user.id,
                asset,
                placement.parent_id,
                name,
                mimetypes.guess_type(name)[0] or "application/octet-stream",
                content,
            )
        except PermissionError as exc:
            raise OctopError.localized(ErrorCode.PROJECT_ASSET_IN_USE) from exc
        except FileExistsError as exc:
            raise OctopError.localized(ErrorCode.LIBRARY_NAME_TAKEN) from exc
        except ValueError as exc:
            raise OctopError.localized(ErrorCode.LIBRARY_PARENT_INVALID) from exc
        except LookupError as exc:
            raise OctopError.localized(ErrorCode.LIBRARY_ITEM_NOT_FOUND) from exc

    def submit_asset(self, project_id: str, user: User, item_id: str) -> None:
        self.require_manager(project_id, user)
        repo = self._services.library_repo
        item = repo.get(user.id, item_id)
        if not item or item.owner_user_id != user.id or item.kind != "file":
            raise OctopError.localized(ErrorCode.LIBRARY_ITEM_NOT_FOUND)
        version = repo.versions(item_id)[0]["version_id"]
        content = LibraryService(self._services).read_original(item, version)
        try:
            self._repo.submit_asset(project_id, user.id, item, version, content)
        except FileExistsError as exc:
            raise OctopError.localized(ErrorCode.LIBRARY_NAME_TAKEN) from exc

    def bind_library(self, project_id: str, user: User, item_id: str) -> None:
        self.require_manager(project_id, user)
        if not self._repo.bind_library(project_id, item_id, user.id):
            raise OctopError.localized(ErrorCode.LIBRARY_ITEM_NOT_FOUND)

    def unbind_library(self, project_id: str, user: User, item_id: str) -> None:
        self.require_manager(project_id, user)
        self._repo.unbind_library(project_id, item_id, user.id)

    def search_library(
        self, project_id: str, user: User, query: str, offset: int, limit: int
    ) -> list[ProjectLibraryItem]:
        self._project(project_id, user)
        return [
            ProjectLibraryItem.model_validate(row)
            for row in self._repo.search_library(project_id, query, offset, limit)
        ]

    def library_download(self, project_id: str, user: User, item_id: str) -> tuple[str, bytes]:
        self._project(project_id, user)
        row = self._repo.library_file(project_id, item_id)
        if row is None:
            raise OctopError.localized(ErrorCode.LIBRARY_ITEM_NOT_FOUND)
        return row.name, LibraryService(self._services).read_original(row)

    def reference_source(self, project_id: str, user: User, item_id: str) -> tuple[str, bytes]:
        if self._role(self._project(project_id, user), user) == "viewer":
            raise OctopError.localized(ErrorCode.FORBIDDEN)
        return self.library_download(project_id, user, item_id)

    def library_reference(self, project_id: str, user: User, item_id: str) -> DocumentReference:
        return document_reference(*self.reference_source(project_id, user, item_id))

    def create_invite(self, project_id: str, user: User, role: str, mode: str) -> str:
        self.require_manager(project_id, user)
        token = secrets.token_urlsafe(32)
        self._repo.create_invite(
            project_id,
            user.id,
            hashlib.sha256(token.encode()).hexdigest(),
            role,
            mode,
            int(time.time()) + 7 * 86400,
        )
        return token

    def revoke_invites(self, project_id: str, user: User) -> None:
        self.require_manager(project_id, user)
        self._repo.revoke_invites(project_id, user.id)

    def invitation(
        self, project_id: str, user: User, token: str, submit: bool
    ) -> ProjectInvitation:
        row = self._repo.invitation(
            project_id, hashlib.sha256(token.encode()).hexdigest(), user.id, submit
        )
        if not row:
            raise OctopError.localized(ErrorCode.NOT_FOUND)
        return ProjectInvitation.model_validate(row)

    def applications(self, project_id: str, user: User) -> list[ProjectApplication]:
        self.require_manager(project_id, user)
        return [
            ProjectApplication.model_validate(row)
            for row in self._repo.pending_applications(project_id)
        ]

    def review(
        self, project_id: str, user: User, uid: int, invitation_id: str, approve: bool
    ) -> None:
        self.require_manager(project_id, user)
        if uid == user.id:
            raise OctopError.localized(ErrorCode.FORBIDDEN)
        if not self._repo.review_application(project_id, uid, invitation_id, approve, user.id):
            raise OctopError.localized(ErrorCode.NOT_FOUND)

    def members(self, project_id: str, user: User) -> list[ProjectMember]:
        project = self._project(project_id, user)
        rows = [ProjectMember.model_validate(r) for r in self._repo.members(project_id)]
        owner = (
            self._services.user_repo.get(project.user_id) if project.user_id is not None else None
        )
        if owner:
            rows.insert(
                0,
                ProjectMember(
                    user_id=owner.id,
                    username=owner.username,
                    display_name=owner.display_name,
                    role="owner",
                ),
            )
        return rows

    def change_member(
        self, project_id: str, user: User, username: str, role: MemberRole | None
    ) -> None:
        project = self._project(project_id, user)
        if project.archived:
            raise OctopError.localized(ErrorCode.PROJECT_ARCHIVED)
        actor = self._role(project, user)
        leaving = role is None and username == user.username
        if actor not in ("owner", "admin") and not leaving:
            raise OctopError.localized(ErrorCode.FORBIDDEN)
        target = self._services.user_repo.get_by_username(username.strip())
        if (
            target is None
            or (role is not None and target.disabled)
            or target.id == project.user_id
            or (not leaving and target.id == user.id)
        ):
            raise OctopError.localized(ErrorCode.PROJECT_MEMBER_INVALID)
        if (
            actor != "owner"
            and not leaving
            and (role == "admin" or self._repo.member_role(project_id, target.id) == "admin")
        ):
            raise OctopError.localized(ErrorCode.FORBIDDEN)
        self._repo.set_member(project_id, target.id, role, user.id)

    def share_task(self, project_id: str, user: User, thread_id: str, user_ids: list[int]) -> None:
        project = self._project(project_id, user)
        if project.archived or self._role(project, user) == "viewer":
            raise OctopError.localized(ErrorCode.FORBIDDEN)
        recipients = set(user_ids)
        eligible = {r.user_id for r in self.members(project_id, user)} - {user.id}
        if not recipients or not recipients <= eligible:
            raise OctopError.localized(ErrorCode.PROJECT_MEMBER_INVALID)
        if not self._repo.share_task(project_id, thread_id, user.id, recipients):
            raise OctopError.localized(ErrorCode.FORBIDDEN)

    def _can_edit(self, project: AgentRow, plan: ProjectPlanRow, user: User) -> bool:
        if project.archived:
            return False
        role = self._role(project, user)
        return role in ("owner", "admin") or (role == "editor" and plan.creator_user_id == user.id)

    def _view(self, project: AgentRow, plan: ProjectPlanRow, user: User) -> ProjectPlan:
        return ProjectPlan.model_validate(plan).model_copy(
            update={"can_edit": self._can_edit(project, plan, user)}
        )

    def _editable(self, project_id: str, plan_id: str, user: User) -> AgentRow:
        project = self._project(project_id, user)
        plan = self._repo.get(project_id, plan_id)
        if plan is None:
            raise OctopError.localized(ErrorCode.NOT_FOUND)
        if not self._can_edit(project, plan, user):
            raise OctopError.localized(ErrorCode.FORBIDDEN)
        return project

    def get_plan(self, pid: str, plan_id: str, user: User) -> ProjectPlan:
        project = self._project(pid, user)
        row = self._repo.get(pid, plan_id)
        if not row:
            raise OctopError.localized(ErrorCode.NOT_FOUND)
        return self._view(project, row, user)

    def list_plans(
        self, project_id: str, user: User, status: PlanStatus | None, limit: int, offset: int
    ) -> ProjectPlanList:
        project = self._project(project_id, user)
        rows, total = self._repo.list_plans(project_id, status, limit, offset)
        return ProjectPlanList(items=[self._view(project, row, user) for row in rows], total=total)

    def propose_plan(self, pid: str, user: User, proposal: PlanProposal) -> PlanChangeRef:
        project = self._project(pid, user)
        if project.archived or self._role(project, user) == "viewer":
            raise OctopError.localized(ErrorCode.FORBIDDEN)
        original = None
        if proposal.plan_id:
            plan = self.get_plan(pid, proposal.plan_id, user)
            if not plan.can_edit:
                raise OctopError.localized(ErrorCode.FORBIDDEN)
            if plan.version != proposal.version:
                raise OctopError.localized(ErrorCode.CONFIG_CONFLICT)
            original = ProjectPlanContent.model_validate(
                plan.model_dump(include=set(ProjectPlanContent.model_fields))
            )
        patch = proposal.model_dump(exclude_unset=True, exclude={"plan_id", "version"})
        content = ProjectPlanContent.model_validate(
            {**(original.model_dump() if original else {}), **patch}
        )
        if content == original:
            raise OctopError.localized(ErrorCode.CONFIG_CONFLICT)
        self._assignee(pid, content.assignee_id)
        cid = self._repo.propose_plan(
            pid, user.id, proposal.plan_id, proposal.version, content.model_dump_json()
        )
        return PlanChangeRef(project_id=pid, change_id=cid)

    def preview_plan(self, pid: str, user: User, cid: str) -> PlanPreview:
        project = self._project(pid, user)
        row = self._repo.plan_change(pid, user.id, cid)
        if not row:
            raise OctopError.localized(ErrorCode.NOT_FOUND)
        before = self.get_plan(pid, row["plan_id"], user) if row["plan_id"] else None
        return PlanPreview(
            project_id=pid,
            project_name=project.name,
            change_id=cid,
            before=before,
            after=ProjectPlanContent.model_validate_json(row["content"]),
            stale=before is not None and before.version != row["base_version"],
        )

    def confirm_plan(self, pid: str, user: User, cid: str) -> ProjectPlan:
        change = self.preview_plan(pid, user, cid)
        if change.stale:
            raise OctopError.localized(ErrorCode.CONFIG_CONFLICT)
        try:
            if change.before:
                return self.update(
                    pid, change.before.id, user, change.after, change.before.version, change_id=cid
                )
            return self.create(pid, user, change.after, change_id=cid)
        except LookupError as exc:
            raise OctopError.localized(ErrorCode.CONFIG_CONFLICT) from exc

    def cancel_plan(self, pid: str, user: User, cid: str) -> None:
        self._project(pid, user)
        try:
            self._repo.cancel_change(pid, user.id, cid)
        except LookupError as exc:
            raise OctopError.localized(ErrorCode.NOT_FOUND) from exc

    def _assignee(self, pid: str, uid: int | None) -> int | None:
        if uid is not None:
            target = self._services.user_repo.get(uid)
            project = self._services.agent_repo.get(pid)
            if (
                not target
                or target.disabled
                or not project
                or (
                    project.user_id != uid
                    and self._repo.member_role(pid, uid) not in ("admin", "editor")
                )
            ):
                raise OctopError.localized(ErrorCode.PROJECT_MEMBER_INVALID)
        return uid

    def create(
        self,
        project_id: str,
        user: User,
        content: ProjectPlanContent,
        *,
        change_id: str | None = None,
    ) -> ProjectPlan:
        project = self._project(project_id, user)
        if project.archived or self._role(project, user) == "viewer":
            raise OctopError.localized(ErrorCode.FORBIDDEN)
        plan = self._repo.create(
            project_id,
            user.id,
            user.label,
            change_id=change_id,
            assignee_id=self._assignee(project_id, content.assignee_id),
            title=content.title,
            description=content.description,
            status=content.status,
            due_date=content.due_date.isoformat() if content.due_date else None,
        )
        return self._view(project, plan, user)

    def update(
        self,
        project_id: str,
        plan_id: str,
        user: User,
        content: ProjectPlanContent,
        version: int,
        *,
        change_id: str | None = None,
    ) -> ProjectPlan:
        project = self._editable(project_id, plan_id, user)
        if "assignee_id" not in content.model_fields_set:
            content = content.model_copy(
                update={"assignee_id": self.get_plan(project_id, plan_id, user).assignee_id}
            )
        plan = self._repo.update(
            project_id,
            plan_id,
            version,
            user.label,
            actor_id=user.id,
            change_id=change_id,
            assignee_id=self._assignee(project_id, content.assignee_id),
            title=content.title,
            description=content.description,
            status=content.status,
            due_date=content.due_date.isoformat() if content.due_date else None,
        )
        if plan is None:
            raise OctopError.localized(ErrorCode.CONFIG_CONFLICT)
        return self._view(project, plan, user)

    def delete(self, project_id: str, plan_id: str, user: User, version: int) -> None:
        self._editable(project_id, plan_id, user)
        if not self._repo.delete(project_id, plan_id, version, user.label, user.id):
            raise OctopError.localized(ErrorCode.CONFIG_CONFLICT)

    def activities(
        self, project_id: str, user: User, limit: int, offset: int
    ) -> ProjectActivityList:
        self._project(project_id, user)
        rows, total = self._repo.activities(project_id, limit, offset)
        return ProjectActivityList(
            items=[ProjectActivity.model_validate(row) for row in rows], total=total
        )

    def config_event(self, pid: str, user: User, fields: set[str]) -> None:
        if fields:
            self._repo.config_event(pid, user.id, ",".join(sorted(fields)))

    def events(
        self,
        pid: str,
        user: User,
        view: EventView,
        category: EventCategory,
        limit: int,
        offset: int,
    ) -> ProjectFeed:
        manager = self.library_role(pid, user) in ("owner", "admin")
        if view == "audit" and not manager:
            raise OctopError.localized(ErrorCode.FORBIDDEN)
        rows, total, unread = self._repo.events(
            pid, user.id, manager, view, category, limit, offset
        )
        items = []
        for row in rows:
            row["direct"] = bool(row["direct"])
            if view != "audit" and row["category"] == "config":
                row["label"] = ""
            items.append(ProjectEvent.model_validate(row))
        return ProjectFeed(items=items, total=total, unread=unread, can_audit=manager)

    def read_events(self, pid: str, user: User, eid: str | None) -> None:
        manager = self.library_role(pid, user) in ("owner", "admin")
        self._repo.read_events(pid, user.id, manager, eid)
