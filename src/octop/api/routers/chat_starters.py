"""Chat starter public projection and permission-controlled publication."""

from fastapi import APIRouter, Depends, Response

from octop.api.deps import get_server, require_permission
from octop.infra.chat_starters import service
from octop.infra.chat_starters.models import PublicConfig, SaveStarter, StarterConfig, StarterState
from octop.infra.server import OctopServer

router = APIRouter()
manage = [Depends(require_permission("chat_starters_manage"))]


@router.get(
    "/chat-starters",
    response_model=PublicConfig,
    summary="Published chat modes, capsules and templates",
)
def public_config(response: Response, server: OctopServer = Depends(get_server)) -> PublicConfig:
    """Anonymous welcome-page data. Internal system instructions are never included."""
    response.headers["Cache-Control"] = "no-store"
    assert server.services is not None
    return service.read_state(server.services.settings_repo).published.public()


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
def draft(body: SaveStarter, server: OctopServer = Depends(get_server)) -> StarterState:
    assert server.services is not None
    return service.save(server.services.settings_repo, body.config, body.revision, publish=False)


@router.post(
    "/admin/chat-starters/publish",
    dependencies=manage,
    response_model=StarterState,
    summary="Publish chat starters to both dashboard and embedded H5",
)
def publish(body: SaveStarter, server: OctopServer = Depends(get_server)) -> StarterState:
    assert server.services is not None
    return service.save(server.services.settings_repo, body.config, body.revision, publish=True)
