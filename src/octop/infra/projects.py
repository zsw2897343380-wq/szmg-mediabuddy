"""Project-wide plans; private conversation content never enters their activity feed."""

from __future__ import annotations

from datetime import date
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from octop.infra.db.repos.agents import AgentRow
from octop.infra.db.repos.projects import ProjectPlanRow
from octop.infra.db.services import SharedServices
from octop.infra.errors import ErrorCode, OctopError
from octop.infra.users.access import user_may_access_agent
from octop.infra.users.identity import User

PlanStatus = Literal["todo", "in_progress", "done"]


class ProjectPlanContent(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")
    title: str = Field(min_length=1, max_length=200)
    description: str = Field(default="", max_length=10000)
    status: PlanStatus = "todo"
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

    @staticmethod
    def _can_edit(project: AgentRow, plan: ProjectPlanRow, user: User) -> bool:
        return user.is_admin or project.user_id == user.id or plan.creator_user_id == user.id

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

    def list_plans(
        self, project_id: str, user: User, status: PlanStatus | None, limit: int, offset: int
    ) -> ProjectPlanList:
        project = self._project(project_id, user)
        rows, total = self._repo.list_plans(project_id, status, limit, offset)
        return ProjectPlanList(items=[self._view(project, row, user) for row in rows], total=total)

    def create(self, project_id: str, user: User, content: ProjectPlanContent) -> ProjectPlan:
        project = self._project(project_id, user)
        plan = self._repo.create(
            project_id,
            user.id,
            user.label,
            title=content.title,
            description=content.description,
            status=content.status,
            due_date=content.due_date.isoformat() if content.due_date else None,
        )
        return self._view(project, plan, user)

    def update(
        self, project_id: str, plan_id: str, user: User, content: ProjectPlanContent, version: int
    ) -> ProjectPlan:
        project = self._editable(project_id, plan_id, user)
        plan = self._repo.update(
            project_id,
            plan_id,
            version,
            user.label,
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
        if not self._repo.delete(project_id, plan_id, version, user.label):
            raise OctopError.localized(ErrorCode.CONFIG_CONFLICT)

    def activities(
        self, project_id: str, user: User, limit: int, offset: int
    ) -> ProjectActivityList:
        self._project(project_id, user)
        rows, total = self._repo.activities(project_id, limit, offset)
        return ProjectActivityList(
            items=[ProjectActivity.model_validate(row) for row in rows], total=total
        )
