"""Project planning and activity HTTP surface."""

from __future__ import annotations

import asyncio

from fastapi import APIRouter, Depends, Query, Response
from pydantic import BaseModel, Field

from octop.api.deps import current_user, get_server
from octop.infra.projects import (
    MemberRole,
    PlanStatus,
    ProjectActivityList,
    ProjectMember,
    ProjectPlan,
    ProjectPlanContent,
    ProjectPlanList,
    ProjectService,
)
from octop.infra.server import OctopServer
from octop.infra.users.identity import User

router = APIRouter(prefix="/projects/{project_id}")


class ProjectPlanUpdate(ProjectPlanContent):
    version: int = Field(ge=1, description="Version last read; stale changes return 409.")


def _service(server: OctopServer) -> ProjectService:
    assert server.services is not None
    return ProjectService(server.services)


class TaskAudience(BaseModel):
    user_ids: list[int] = Field(
        min_length=1, max_length=100, description="Invited members or owner."
    )


@router.put(
    "/tasks/{thread_id}/members",
    status_code=204,
    summary="Share your task with selected members",
    description="Replaces the current audience. Use the thread contributed flag to switch back to private or project-wide.",
)
async def share_task(
    project_id: str,
    thread_id: str,
    body: TaskAudience,
    user: User = Depends(current_user),
    server: OctopServer = Depends(get_server),
) -> None:
    await asyncio.get_running_loop().run_in_executor(
        None, _service(server).share_task, project_id, user, thread_id, body.user_ids
    )


class MemberChange(BaseModel):
    username: str = Field(min_length=1, max_length=255, description="Local account name.")
    role: MemberRole


@router.get(
    "/members",
    response_model=list[ProjectMember],
    summary="List the project owner and individually invited members",
)
async def project_members(
    project_id: str, user: User = Depends(current_user), server: OctopServer = Depends(get_server)
) -> list[ProjectMember]:
    return await asyncio.get_running_loop().run_in_executor(
        None, _service(server).members, project_id, user
    )


@router.put(
    "/members", status_code=204, summary="Invite a project member or update their project role"
)
async def change_member(
    project_id: str,
    body: MemberChange,
    user: User = Depends(current_user),
    server: OctopServer = Depends(get_server),
) -> Response:
    await asyncio.get_running_loop().run_in_executor(
        None, _service(server).change_member, project_id, user, body.username, body.role
    )
    return Response(status_code=204)


@router.delete(
    "/members",
    status_code=204,
    summary="Remove a direct invitation or leave a project",
    description="Group and public access remain independent.",
)
async def remove_member(
    project_id: str,
    username: str = Query(min_length=1, max_length=255),
    user: User = Depends(current_user),
    server: OctopServer = Depends(get_server),
) -> Response:
    await asyncio.get_running_loop().run_in_executor(
        None, _service(server).change_member, project_id, user, username, None
    )
    return Response(status_code=204)


@router.get("/plans", response_model=ProjectPlanList, summary="List project plans")
async def list_plans(
    project_id: str,
    status: PlanStatus | None = None,
    limit: int = Query(default=30, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    user: User = Depends(current_user),
    server: OctopServer = Depends(get_server),
) -> ProjectPlanList:
    return await asyncio.get_running_loop().run_in_executor(
        None, _service(server).list_plans, project_id, user, status, limit, offset
    )


@router.post(
    "/plans",
    response_model=ProjectPlan,
    status_code=201,
    summary="Create a project plan",
    description="Any user with project access may create a plan. Plans and their activity are visible to everyone with project access, including while the runtime is stopped.",
)
async def create_plan(
    project_id: str,
    body: ProjectPlanContent,
    user: User = Depends(current_user),
    server: OctopServer = Depends(get_server),
) -> ProjectPlan:
    return await asyncio.get_running_loop().run_in_executor(
        None, _service(server).create, project_id, user, body
    )


@router.put(
    "/plans/{plan_id}",
    response_model=ProjectPlan,
    summary="Update a project plan",
    description="Requires the plan creator, project owner, or an administrator. The version must match the current stored version. Every successful change appends activity atomically.",
)
async def update_plan(
    project_id: str,
    plan_id: str,
    body: ProjectPlanUpdate,
    user: User = Depends(current_user),
    server: OctopServer = Depends(get_server),
) -> ProjectPlan:
    return await asyncio.get_running_loop().run_in_executor(
        None, _service(server).update, project_id, plan_id, user, body, body.version
    )


@router.delete("/plans/{plan_id}", status_code=204, summary="Delete a project plan")
async def delete_plan(
    project_id: str,
    plan_id: str,
    version: int = Query(ge=1, description="Version last read; prevents deleting a changed plan."),
    user: User = Depends(current_user),
    server: OctopServer = Depends(get_server),
) -> Response:
    await asyncio.get_running_loop().run_in_executor(
        None, _service(server).delete, project_id, plan_id, user, version
    )
    return Response(status_code=204)


@router.get(
    "/activities",
    response_model=ProjectActivityList,
    summary="List project plan activity",
    description="Newest first. Records plan creation, edits and deletion; private conversation contents are not included. Access follows the project's current visibility.",
)
async def list_activities(
    project_id: str,
    limit: int = Query(default=30, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    user: User = Depends(current_user),
    server: OctopServer = Depends(get_server),
) -> ProjectActivityList:
    return await asyncio.get_running_loop().run_in_executor(
        None, _service(server).activities, project_id, user, limit, offset
    )
