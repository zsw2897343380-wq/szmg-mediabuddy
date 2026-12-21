"""Project planning and activity HTTP surface."""

from __future__ import annotations

import asyncio
from typing import Literal

from fastapi import APIRouter, Depends, File, Form, Query, Response, UploadFile
from pydantic import BaseModel, Field

from octop.api.common.content_disposition import content_disposition
from octop.api.common.managed_upload import ManagedUploadRoute
from octop.api.common.upload_limit import read_upload_capped
from octop.api.deps import current_user, get_server
from octop.infra.discussions import CommentPreview, Discussion, DiscussionState, Topic
from octop.infra.project_work import Assignment, ProjectWork, ReviewChange, TaskState
from octop.infra.projects import (
    AssetFolder,
    AssetPlacement,
    EventCategory,
    EventView,
    MemberRole,
    PlanChangeRef,
    PlanPreview,
    PlanProposal,
    PlanStatus,
    ProjectActivityList,
    ProjectApplication,
    ProjectFeed,
    ProjectInvitation,
    ProjectLibraryList,
    ProjectMember,
    ProjectPlan,
    ProjectPlanContent,
    ProjectPlanList,
    ProjectService,
)
from octop.infra.references import DocumentReference
from octop.infra.server import OctopServer
from octop.infra.users.identity import InviteCandidate, User

router = APIRouter(prefix="/projects/{project_id}", route_class=ManagedUploadRoute)


class ProjectPlanUpdate(ProjectPlanContent):
    version: int = Field(ge=1, description="Version last read; stale changes return 409.")


def _work(server: OctopServer) -> ProjectWork:
    assert server.services is not None
    return ProjectWork(server.services)


def _service(server: OctopServer) -> ProjectService:
    assert server.services is not None
    return ProjectService(server.services)


class ProjectPin(BaseModel):
    pinned: bool


@router.put("/pin", status_code=204, summary="Pin or unpin a visible project for yourself")
async def pin_project(
    project_id: str,
    body: ProjectPin,
    user: User = Depends(current_user),
    server: OctopServer = Depends(get_server),
) -> None:
    await asyncio.to_thread(_service(server).pin, project_id, user, body.pinned)


class ProjectArchive(BaseModel):
    archived: bool = Field(description="True for read-only access, false to restore the project.")


@router.put(
    "/archive", status_code=204, summary="Archive or restore a project as a current manager"
)
async def archive_project(
    project_id: str,
    body: ProjectArchive,
    user: User = Depends(current_user),
    server: OctopServer = Depends(get_server),
) -> None:
    await asyncio.to_thread(_service(server).set_archived, project_id, user, body.archived)


class InviteOptions(BaseModel):
    role: Literal["viewer", "editor"]
    mode: Literal["direct", "approval"]


class InvitationToken(BaseModel):
    token: str = Field(
        min_length=43, max_length=43, description="Secret from the invitation URL fragment."
    )


@router.post(
    "/invitations",
    summary="Generate a seven-day project invitation",
    response_model=InvitationToken,
)
async def create_invite(
    project_id: str,
    body: InviteOptions,
    response: Response,
    user: User = Depends(current_user),
    server: OctopServer = Depends(get_server),
) -> InvitationToken:
    response.headers["Cache-Control"] = "no-store"
    token = await asyncio.to_thread(
        _service(server).create_invite, project_id, user, body.role, body.mode
    )
    return InvitationToken(token=token)


@router.delete(
    "/invitations", summary="Revoke all outstanding project invitations", status_code=204
)
async def revoke_invites(
    project_id: str, user: User = Depends(current_user), server: OctopServer = Depends(get_server)
) -> None:
    await asyncio.to_thread(_service(server).revoke_invites, project_id, user)


@router.post(
    "/invitations/preview",
    summary="Preview a project invitation without joining",
    response_model=ProjectInvitation,
)
async def preview_invite(
    project_id: str,
    body: InvitationToken,
    response: Response,
    user: User = Depends(current_user),
    server: OctopServer = Depends(get_server),
) -> ProjectInvitation:
    response.headers["Cache-Control"] = "no-store"
    return await asyncio.to_thread(_service(server).invitation, project_id, user, body.token, False)


@router.post(
    "/invitations/join",
    summary="Join directly or request approval according to the invitation",
    response_model=ProjectInvitation,
)
async def join_project(
    project_id: str,
    body: InvitationToken,
    response: Response,
    user: User = Depends(current_user),
    server: OctopServer = Depends(get_server),
) -> ProjectInvitation:
    response.headers["Cache-Control"] = "no-store"
    return await asyncio.to_thread(_service(server).invitation, project_id, user, body.token, True)


class ProjectDecision(BaseModel):
    invitation_id: str = Field(
        min_length=64, max_length=64, description="Invitation identifier from the pending queue."
    )
    decision: Literal["approve", "reject"]


@router.get(
    "/applications",
    summary="List pending project membership requests",
    response_model=list[ProjectApplication],
)
async def applications(
    project_id: str,
    response: Response,
    user: User = Depends(current_user),
    server: OctopServer = Depends(get_server),
) -> list[ProjectApplication]:
    response.headers["Cache-Control"] = "no-store"
    return await asyncio.to_thread(_service(server).applications, project_id, user)


@router.post(
    "/applications/{user_id}",
    summary="Approve or reject a pending member at their invited role",
    status_code=204,
)
async def review_application(
    project_id: str,
    user_id: int,
    body: ProjectDecision,
    user: User = Depends(current_user),
    server: OctopServer = Depends(get_server),
) -> None:
    await asyncio.to_thread(
        _service(server).review,
        project_id,
        user,
        user_id,
        body.invitation_id,
        body.decision == "approve",
    )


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


@router.get("/members/candidates", summary="List active accounts for project invitations")
async def project_candidates(
    project_id: str, user: User = Depends(current_user), server: OctopServer = Depends(get_server)
) -> list[InviteCandidate]:
    return await asyncio.to_thread(_service(server).invite_candidates, project_id, user)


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


@router.post(
    "/plan-changes",
    summary="Propose a private project plan change",
    description="For a new item supply title. For updates supply plan_id, version and changed fields only. Null clears due_date or assignee_id. Only the author can confirm in the dashboard.",
)
async def propose_plan(
    project_id: str,
    body: PlanProposal,
    user: User = Depends(current_user),
    server: OctopServer = Depends(get_server),
) -> PlanChangeRef:
    return await asyncio.to_thread(_service(server).propose_plan, project_id, user, body)


@router.get("/plan-changes/{change_id}", summary="Preview your pending plan change")
async def preview_plan(
    project_id: str,
    change_id: str,
    response: Response,
    user: User = Depends(current_user),
    server: OctopServer = Depends(get_server),
) -> PlanPreview:
    response.headers["Cache-Control"] = "no-store"
    return await asyncio.to_thread(_service(server).preview_plan, project_id, user, change_id)


@router.post(
    "/plan-changes/{change_id}/confirm",
    summary="Apply your proposal once after rechecking access and version",
)
async def confirm_plan(
    project_id: str,
    change_id: str,
    user: User = Depends(current_user),
    server: OctopServer = Depends(get_server),
) -> ProjectPlan:
    return await asyncio.to_thread(_service(server).confirm_plan, project_id, user, change_id)


@router.delete(
    "/plan-changes/{change_id}", status_code=204, summary="Discard your pending plan change"
)
async def cancel_plan(
    project_id: str,
    change_id: str,
    user: User = Depends(current_user),
    server: OctopServer = Depends(get_server),
) -> Response:
    await asyncio.to_thread(_service(server).cancel_plan, project_id, user, change_id)
    return Response(status_code=204)


@router.get(
    "/plans/{plan_id}",
    response_model=ProjectPlan,
    summary="Open a visible plan from a project event",
)
async def get_plan(
    project_id: str,
    plan_id: str,
    user: User = Depends(current_user),
    server: OctopServer = Depends(get_server),
) -> ProjectPlan:
    return await asyncio.to_thread(_service(server).get_plan, project_id, plan_id, user)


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
    description="Owners, administrators and editors may create plans in active projects. Plans and their activity are visible to everyone with project access, including while the runtime is stopped.",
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


@router.get(
    "/library",
    summary="Browse project library bindings or a bound folder",
    response_model=ProjectLibraryList,
)
async def list_library(
    project_id: str,
    response: Response,
    parent_id: str | None = None,
    user: User = Depends(current_user),
    server: OctopServer = Depends(get_server),
) -> ProjectLibraryList:
    response.headers["Cache-Control"] = "private, no-store"
    return await asyncio.to_thread(_service(server).library, project_id, user, parent_id)


@router.put(
    "/library/{item_id}",
    summary="Bind an owned file or folder to the project",
    description="Managers only. All project participants can download the original and current folder descendants.",
    status_code=204,
)
async def bind_library(
    project_id: str,
    item_id: str,
    user: User = Depends(current_user),
    server: OctopServer = Depends(get_server),
) -> None:
    await asyncio.to_thread(_service(server).bind_library, project_id, user, item_id)


@router.delete(
    "/library/{item_id}", summary="Remove a project binding and keep the original", status_code=204
)
async def unbind_library(
    project_id: str,
    item_id: str,
    user: User = Depends(current_user),
    server: OctopServer = Depends(get_server),
) -> None:
    await asyncio.to_thread(_service(server).unbind_library, project_id, user, item_id)


@router.get(
    "/library/{item_id}/download",
    summary="Download a project library file",
    response_class=Response,
    responses={
        200: {
            "content": {
                "application/octet-stream": {"schema": {"type": "string", "format": "binary"}}
            }
        }
    },
)
async def download_library(
    project_id: str,
    item_id: str,
    user: User = Depends(current_user),
    server: OctopServer = Depends(get_server),
) -> Response:
    name, content = await asyncio.to_thread(
        _service(server).library_download, project_id, user, item_id
    )
    return Response(
        content,
        media_type="application/octet-stream",
        headers={
            "Content-Disposition": content_disposition(name, disposition="attachment"),
            "Cache-Control": "private, no-store",
            "X-Content-Type-Options": "nosniff",
        },
    )


@router.get(
    "/library/{item_id}/reference",
    summary="Read a project document for a task",
    response_model=DocumentReference,
    description="Requires a non-viewer role. Returns up to 20,000 characters from the current original.",
)
async def reference_library(
    project_id: str,
    item_id: str,
    response: Response,
    user: User = Depends(current_user),
    server: OctopServer = Depends(get_server),
) -> DocumentReference:
    response.headers["Cache-Control"] = "private, no-store"
    return await asyncio.to_thread(_service(server).library_reference, project_id, user, item_id)


@router.post(
    "/library/{item_id}/submit",
    status_code=204,
    summary="Submit an independent project-owned copy",
    description="Managers may submit their own file. The copy remains accessible to the project after the author leaves or deletes the original.",
)
async def submit_asset(
    project_id: str,
    item_id: str,
    user: User = Depends(current_user),
    server: OctopServer = Depends(get_server),
) -> None:
    await asyncio.to_thread(_service(server).submit_asset, project_id, user, item_id)


@router.get(
    "/assets/folders", summary="List project-owned destinations", response_model=list[AssetFolder]
)
async def asset_folders(
    project_id: str, user: User = Depends(current_user), server: OctopServer = Depends(get_server)
) -> list[AssetFolder]:
    return await asyncio.to_thread(_service(server).folders, project_id, user)


@router.post("/assets/folders", summary="Create a folder in project storage", status_code=204)
async def create_asset_folder(
    project_id: str,
    body: AssetPlacement,
    user: User = Depends(current_user),
    server: OctopServer = Depends(get_server),
) -> None:
    await asyncio.to_thread(_service(server).manage_asset, project_id, user, body)


@router.post("/assets/upload", summary="Upload a project-owned file", status_code=204)
async def upload_asset(
    project_id: str,
    file: UploadFile = File(...),
    parent_id: str | None = Form(None),
    user: User = Depends(current_user),
    server: OctopServer = Depends(get_server),
) -> None:
    assert server.services is not None
    service = _service(server)
    await asyncio.to_thread(service.require_manager, project_id, user)
    data = await read_upload_capped(file, max_bytes=server.services.config.max_upload_bytes)
    await asyncio.to_thread(
        service.manage_asset,
        project_id,
        user,
        AssetPlacement(name=file.filename or "upload", parent_id=parent_id),
        None,
        data,
    )


@router.patch("/assets/{asset_id}", summary="Move or rename a project asset", status_code=204)
async def move_asset(
    project_id: str,
    asset_id: str,
    body: AssetPlacement,
    user: User = Depends(current_user),
    server: OctopServer = Depends(get_server),
) -> None:
    await asyncio.to_thread(_service(server).manage_asset, project_id, user, body, asset_id)


@router.delete(
    "/assets/{asset_id}", summary="Delete a file or empty project folder", status_code=204
)
async def delete_asset(
    project_id: str,
    asset_id: str,
    user: User = Depends(current_user),
    server: OctopServer = Depends(get_server),
) -> None:
    await asyncio.to_thread(_service(server).manage_asset, project_id, user, None, asset_id)


@router.get(
    "/tasks/{thread_id}/work",
    summary="Show task roles, brief and handover history",
    response_model=TaskState,
)
async def task_work(
    project_id: str,
    thread_id: str,
    response: Response,
    user: User = Depends(current_user),
    server: OctopServer = Depends(get_server),
) -> TaskState:
    response.headers["Cache-Control"] = "private, no-store"
    return await asyncio.to_thread(_work(server).state, project_id, thread_id, user)


@router.post(
    "/tasks/{thread_id}/work", summary="Assign, hand off, leave or edit a task", status_code=204
)
async def change_task(
    project_id: str,
    thread_id: str,
    body: Assignment,
    user: User = Depends(current_user),
    server: OctopServer = Depends(get_server),
) -> None:
    await asyncio.to_thread(_work(server).change, project_id, thread_id, user, body)


@router.post(
    "/tasks/{thread_id}/work/review",
    summary="Submit, return, withdraw or finalize a pinned project revision",
    status_code=204,
)
async def review_version(
    project_id: str,
    thread_id: str,
    body: ReviewChange,
    user: User = Depends(current_user),
    server: OctopServer = Depends(get_server),
) -> None:
    await asyncio.to_thread(_work(server).review, project_id, thread_id, user, body)


_DISCUSSION = "/discussions/{kind}/{target}"


def _discussion(
    project_id: str,
    kind: Topic,
    target: str,
    user: User = Depends(current_user),
    server: OctopServer = Depends(get_server),
) -> Discussion:
    assert server.services is not None
    return Discussion(server.services, project_id, kind, target, user)


@router.get(
    "/discussions", summary="List the latest message and count per project discussion thread"
)
def discussion_previews(
    project_id: str, user: User = Depends(current_user), server: OctopServer = Depends(get_server)
) -> list[CommentPreview]:
    assert server.services is not None
    return Discussion(server.services, project_id, "project", project_id, user).previews()


@router.get(_DISCUSSION, summary="Read discussions for a project, plan or project file version")
async def discussion_state(topic: Discussion = Depends(_discussion)) -> DiscussionState:
    return await asyncio.to_thread(topic.state)


@router.post(
    _DISCUSSION,
    summary="Post a comment or reply with optional mentions and attachment",
    status_code=204,
)
async def post_comment(
    body: str = Form("", max_length=5000),
    parent: str | None = Form(None),
    mentions: list[int] = Form(default_factory=list),
    paragraph: int | None = Form(None, ge=1),
    anchor: str | None = Form(
        None,
        max_length=50000,
        description="JSON selection with UTF-16 start/end, exact text, color and style",
    ),
    file: UploadFile | None = File(None),
    topic: Discussion = Depends(_discussion),
    user: User = Depends(current_user),
    server: OctopServer = Depends(get_server),
) -> None:
    assert server.services is not None
    data = (
        await read_upload_capped(file, max_bytes=server.services.config.max_upload_bytes)
        if file
        else None
    )
    await asyncio.to_thread(
        topic.post, body, parent, mentions, paragraph, file.filename if file else None, data, anchor
    )


class Resolution(BaseModel):
    resolved: bool


@router.patch(
    _DISCUSSION + "/{comment_id}", summary="Resolve or reopen a discussion thread", status_code=204
)
async def resolve_comment(
    comment_id: str, change: Resolution, topic: Discussion = Depends(_discussion)
) -> None:
    await asyncio.to_thread(topic.resolve, comment_id, change.resolved)


@router.get(
    _DISCUSSION + "/{comment_id}/attachment",
    summary="Download a comment attachment after checking membership",
)
async def comment_attachment(comment_id: str, topic: Discussion = Depends(_discussion)) -> Response:
    name, data = await asyncio.to_thread(topic.attachment, comment_id)
    return Response(
        content=data,
        media_type="application/octet-stream",
        headers={
            "Content-Disposition": content_disposition(name),
            "Cache-Control": "private, no-store",
            "X-Content-Type-Options": "nosniff",
        },
    )


@router.get(
    "/events",
    response_model=ProjectFeed,
    summary="List visible project events and personal unread count",
    description="Task events require current task access. Audit view requires a project manager and includes configuration field names only.",
)
async def list_events(
    project_id: str,
    view: EventView = "all",
    category: EventCategory = "",
    limit: int = Query(20, ge=1, le=100),
    offset: int = Query(0, ge=0),
    user: User = Depends(current_user),
    server: OctopServer = Depends(get_server),
) -> ProjectFeed:
    return await asyncio.to_thread(
        _service(server).events, project_id, user, view, category, limit, offset
    )


class ReadEvents(BaseModel):
    event_id: str | None = Field(
        None,
        min_length=1,
        description="Omit to mark all visible project events as read for the current user.",
    )


@router.post(
    "/events/read",
    status_code=204,
    summary="Mark one or all visible project events read for yourself",
)
async def read_events(
    project_id: str,
    body: ReadEvents,
    user: User = Depends(current_user),
    server: OctopServer = Depends(get_server),
) -> None:
    await asyncio.to_thread(_service(server).read_events, project_id, user, body.event_id)
