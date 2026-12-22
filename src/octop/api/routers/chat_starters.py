"""Chat starter public projection and permission-controlled publication."""

from typing import Literal

from fastapi import APIRouter, Depends, Response
from pydantic import Field, field_validator

from octop.api.deps import current_user, get_server, require_permission
from octop.infra.chat_starters import bindings, service
from octop.infra.chat_starters.icons import validate_svg
from octop.infra.chat_starters.models import (
    PublicConfig,
    SaveStarter,
    StarterConfig,
    StarterState,
    StrictModel,
)
from octop.infra.server import OctopServer
from octop.infra.users.identity import User

router = APIRouter()
manage = [Depends(require_permission("chat_starters_manage"))]


class CapsuleIcon(StrictModel):
    svg: str = Field(max_length=65536, description="Self-contained static SVG, up to 64 KiB.")

    _validate_svg = field_validator("svg")(validate_svg)


@router.post(
    "/admin/chat-starters/icon",
    dependencies=manage,
    response_model=CapsuleIcon,
    summary="Validate an uploaded capsule SVG icon",
)
def upload_icon(body: CapsuleIcon) -> CapsuleIcon:
    return body


@router.get(
    "/admin/chat-starters/resources",
    dependencies=manage,
    response_model=bindings.BindingOptions,
    summary="List active user options, published experts and skills for capsule configuration",
)
def resources(server: OctopServer = Depends(get_server)) -> bindings.BindingOptions:
    assert server.services is not None
    return bindings.options(server.services)


@router.get(
    "/chat-starters/h5",
    response_model=PublicConfig,
    summary="List published First Scene capsules visible to the signed-in user",
)
def h5_config(
    response: Response,
    user: User = Depends(current_user),
    server: OctopServer = Depends(get_server),
) -> PublicConfig:
    response.headers["Cache-Control"] = "private, no-store"
    assert server.services is not None
    mobile, matches = server.services.repos.capsule_list_repo.mobile_access(user.id)
    return service.read_state(server.services.settings_repo).published.public(
        h5_mobile=mobile,
        matches=matches,
        h5_username=user.username,
        group_employee=user.dyxz_employee,
    )


@router.get(
    "/chat-starters",
    response_model=PublicConfig,
    summary="Published chat modes, capsules and templates",
)
def public_config(
    response: Response,
    surface: Literal["desktop", "h5"] = "desktop",
    server: OctopServer = Depends(get_server),
) -> PublicConfig:
    """Anonymous welcome-page data. Internal system instructions are never included."""
    response.headers["Cache-Control"] = "no-store"
    assert server.services is not None
    return service.read_state(server.services.settings_repo).published.public(
        h5_username="" if surface == "h5" else None
    )


@router.get(
    "/admin/chat-starters",
    dependencies=manage,
    response_model=StarterState,
    summary="Read chat starter draft and publication",
)
def management(server: OctopServer = Depends(get_server)) -> StarterState:
    assert server.services is not None
    return service.read_state(server.services.settings_repo)


@router.get(
    "/admin/chat-starters/defaults",
    dependencies=manage,
    response_model=StarterConfig,
    summary="Read default chat starter configuration",
)
def defaults() -> StarterConfig:
    return service.defaults()


@router.put(
    "/admin/chat-starters/draft",
    dependencies=manage,
    response_model=StarterState,
    summary="Save a draft without changing the chat pages",
)
def draft(
    body: SaveStarter, user: User = Depends(current_user), server: OctopServer = Depends(get_server)
) -> StarterState:
    assert server.services is not None
    return service.save(
        server.services.settings_repo,
        body.config,
        body.revision,
        actor=f"user:{user.id}",
        publish=False,
    )


@router.post(
    "/admin/chat-starters/publish",
    dependencies=manage,
    response_model=StarterState,
    summary="Publish chat starters to both dashboard and embedded H5",
)
def publish(
    body: SaveStarter, user: User = Depends(current_user), server: OctopServer = Depends(get_server)
) -> StarterState:
    assert server.services is not None
    bindings.validate_publication(server.services, body.config)
    return service.save(
        server.services.settings_repo,
        body.config,
        body.revision,
        actor=f"user:{user.id}",
        publish=True,
    )
