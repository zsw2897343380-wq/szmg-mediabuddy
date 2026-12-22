"""Management API for reusable H5 audiences."""

import asyncio

from fastapi import APIRouter, BackgroundTasks, Body, Depends, Query, Request, Response, UploadFile

from octop.api.common.managed_upload import ManagedUploadRoute, original_upload_limit
from octop.api.common.upload_limit import read_upload_capped
from octop.api.deps import get_server, require_permission
from octop.infra.chat_starters.imports import Imports, Job
from octop.infra.chat_starters.lists import Audience, ListEdit, Lists, Member, Name, Page
from octop.infra.chat_starters.spreadsheet import Operation, export
from octop.infra.server import OctopServer
from octop.infra.users.identity import User
from octop.infra.utils.locale import resolve_request_locale

manage = require_permission("chat_starters_manage")
router = APIRouter(
    route_class=ManagedUploadRoute,
    prefix="/admin/chat-starters/lists",
    dependencies=[Depends(manage)],
)


def service(server: OctopServer = Depends(get_server)) -> Imports:
    assert server.services is not None
    return Imports(server.services)


@router.get("", summary="List H5 audiences and published and draft capsule references")
def all_lists(response: Response, svc: Lists = Depends(service)) -> list[Audience]:
    response.headers["Cache-Control"] = "private, no-store"
    return svc.all()


@router.post("", status_code=201, summary="Create an empty audience")
def create(body: Name, svc: Lists = Depends(service), user: User = Depends(manage)) -> str:
    return svc.create(body.name, f"user:{user.id}")


@router.put("/{wid}", status_code=204, summary="Rename, enable or pause an audience")
def edit(
    wid: str, body: ListEdit, svc: Lists = Depends(service), user: User = Depends(manage)
) -> Response:
    svc.edit(wid, f"user:{user.id}", body.revision, body)
    return Response(status_code=204)


@router.delete("/{wid}", status_code=204, summary="Delete an unreferenced audience and its members")
def delete(
    wid: str,
    revision: int = Query(ge=1),
    svc: Lists = Depends(service),
    user: User = Depends(manage),
) -> Response:
    svc.edit(wid, f"user:{user.id}", revision)
    return Response(status_code=204)


@router.post("/{wid}/members/search", summary="Search members with masked phone numbers")
def members(
    wid: str,
    response: Response,
    q: str = Body("", embed=True, max_length=120),
    offset: int = Query(0, ge=0),
    limit: int = Query(30, ge=1, le=100),
    svc: Lists = Depends(service),
) -> Page:
    response.headers["Cache-Control"] = "private, no-store"
    return svc.page(wid, q, offset, limit)


@router.post(
    "/{wid}/members", status_code=204, summary="Add one mobile number without registering a user"
)
def add_member(
    wid: str,
    body: Member,
    revision: int = Query(ge=1),
    svc: Lists = Depends(service),
    user: User = Depends(manage),
) -> Response:
    svc.member(wid, f"user:{user.id}", revision, None, body)
    return Response(status_code=204)


@router.put(
    "/{wid}/members/{mid}",
    status_code=204,
    summary="Edit membership, omitting mobile to preserve the number",
)
def update_member(
    wid: str,
    mid: str,
    body: Member,
    revision: int = Query(ge=1),
    svc: Lists = Depends(service),
    user: User = Depends(manage),
) -> Response:
    svc.member(wid, f"user:{user.id}", revision, mid, body)
    return Response(status_code=204)


@router.delete("/{wid}/members/{mid}", status_code=204, summary="Remove an audience member")
def remove_member(
    wid: str,
    mid: str,
    revision: int = Query(ge=1),
    svc: Lists = Depends(service),
    user: User = Depends(manage),
) -> Response:
    svc.member(wid, f"user:{user.id}", revision, mid, None)
    return Response(status_code=204)


MAX_SHEET = 16 * 1024 * 1024


def xlsx(data: bytes) -> Response:
    return Response(
        data,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={
            "Cache-Control": "private, no-store",
            "Content-Disposition": "attachment; filename=audience.xlsx",
        },
    )


@router.get(
    "/template",
    summary="Download the First Scene member workbook template",
    response_class=Response,
)
def template(request: Request) -> Response:
    return xlsx(export(resolve_request_locale(request)))


@router.post(
    "/{wid}/imports",
    status_code=202,
    summary="Parse a workbook in the background, without modifying the audience",
)
@original_upload_limit(MAX_SHEET)
async def upload(
    wid: str,
    operation: Operation,
    file: UploadFile,
    tasks: BackgroundTasks,
    server: OctopServer = Depends(get_server),
    svc: Imports = Depends(service),
    user: User = Depends(manage),
) -> str:
    data = await read_upload_capped(file, max_bytes=MAX_SHEET)
    jid = await asyncio.to_thread(svc.begin, wid, user, operation)
    tasks.add_task(svc.run, wid, user, jid, operation, data=data)
    return jid


@router.get("/{wid}/imports", summary="Show the last 30 imports created by this operator")
def history(
    wid: str, response: Response, svc: Imports = Depends(service), user: User = Depends(manage)
) -> list[Job]:
    response.headers["Cache-Control"] = "private, no-store"
    return svc.history(wid, user)


@router.post(
    "/{wid}/imports/{jid}/confirm",
    status_code=202,
    summary="Apply a preview once if the audience revision still matches",
)
async def confirm(
    wid: str,
    jid: str,
    tasks: BackgroundTasks,
    svc: Imports = Depends(service),
    user: User = Depends(manage),
) -> str:
    job = await asyncio.to_thread(svc.decide, wid, user, jid, True)
    tasks.add_task(svc.run, wid, user, jid, job.operation, job=job)
    return jid


@router.delete("/{wid}/imports/{jid}", status_code=204, summary="Discard a pending preview")
def cancel(
    wid: str, jid: str, svc: Imports = Depends(service), user: User = Depends(manage)
) -> Response:
    svc.decide(wid, user, jid, False)
    return Response(status_code=204)


@router.get(
    "/{wid}/imports/{jid}/errors",
    summary="Download invalid and duplicate row numbers with reasons",
    response_class=Response,
)
def errors(
    wid: str,
    jid: str,
    request: Request,
    svc: Imports = Depends(service),
    user: User = Depends(manage),
) -> Response:
    return xlsx(svc.report(wid, user, jid, resolve_request_locale(request)))
