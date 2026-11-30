"""Client navigation metadata and permission-controlled publication."""

from fastapi import APIRouter, Depends, Response

from octop.api.deps import get_server, require_permission
from octop.infra.client_menus import service
from octop.infra.client_menus.models import MenuConfig, MenuState, SaveMenus
from octop.infra.server import OctopServer

router = APIRouter()
manage = [Depends(require_permission("client_menus_manage"))]


@router.get(
    "/client-menus", response_model=MenuConfig, summary="Published PC and H5 navigation metadata"
)
def published(response: Response, server: OctopServer = Depends(get_server)) -> MenuConfig:
    """Public menu metadata and web destinations; built-in feature permissions still apply."""
    response.headers["Cache-Control"] = "no-store"
    assert server.services is not None
    return service.read_state(server.services.settings_repo).published


@router.get(
    "/admin/client-menus",
    dependencies=manage,
    response_model=MenuState,
    summary="Read menu draft and publication",
)
def management(server: OctopServer = Depends(get_server)) -> MenuState:
    assert server.services is not None
    return service.read_state(server.services.settings_repo)


@router.get(
    "/admin/client-menus/defaults",
    dependencies=manage,
    response_model=MenuConfig,
    summary="Read default client menus",
)
def defaults() -> MenuConfig:
    return service.defaults()


@router.put(
    "/admin/client-menus/draft",
    dependencies=manage,
    response_model=MenuState,
    summary="Save menu draft without publishing",
)
def draft(body: SaveMenus, server: OctopServer = Depends(get_server)) -> MenuState:
    assert server.services is not None
    return service.save(server.services.settings_repo, body.config, body.revision, publish=False)


@router.post(
    "/admin/client-menus/publish",
    dependencies=manage,
    response_model=MenuState,
    summary="Publish PC and H5 menus atomically",
)
def publish(body: SaveMenus, server: OctopServer = Depends(get_server)) -> MenuState:
    assert server.services is not None
    return service.save(server.services.settings_repo, body.config, body.revision, publish=True)
