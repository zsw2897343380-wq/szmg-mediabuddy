"""Exchange verified First Scene SDK credentials for an Octop session."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends
from pydantic import BaseModel, ConfigDict, Field

from octop.api.deps import get_server
from octop.api.routers.auth import _user_json
from octop.infra.auth.dyxz import DyxzService
from octop.infra.auth.mfa import MfaService
from octop.infra.errors import ErrorCode, OctopError
from octop.infra.users.identity import User

router = APIRouter()


class DyxzStatus(BaseModel):
    enabled: bool
    environment: str = Field(description="SDK and member API environment: test or prod.")


class DyxzExchangeBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    token: str = Field(min_length=1, max_length=4096, description="First Scene member token.")
    uid: str = Field(
        min_length=1,
        max_length=256,
        description="SDK UserInfo.MemberUid, or legacy UserInfo.Eszid / member uid.",
    )


class DyxzUserProfile(BaseModel):
    id: int
    username: str
    role: str
    display_name: str | None
    locale: str
    permissions: list[str]
    registration_source: str | None = None


class DyxzLoginResponse(BaseModel):
    access_token: str
    token_type: str = "Bearer"
    expires_in: int
    user: DyxzUserProfile


class DyxzMfaResponse(BaseModel):
    mfa_required: bool = True
    mfa_token: str
    methods: list[str]
    user_hint: str | None = None
    locale: str | None = None


@router.get("/dyxz/status", response_model=DyxzStatus, summary="First Scene login availability")
async def status(server: Any = Depends(get_server)) -> DyxzStatus:
    service = DyxzService(server.services, server.user_manager)
    return DyxzStatus(enabled=service.enabled, environment=service.environment)


@router.post(
    "/dyxz/exchange",
    response_model=DyxzLoginResponse | DyxzMfaResponse,
    summary="Sign in with First Scene SDK",
    description=(
        "Verify the SDK credential with First Scene, then match the verified mobile to an "
        "Octop username. Only newly created users receive registration_source=dyxz and a "
        "random initial password. Existing accounts retain their source, password and permissions. "
        "Enrolled MFA is required before an access token is issued."
    ),
)
async def exchange(
    body: DyxzExchangeBody, server: Any = Depends(get_server)
) -> DyxzLoginResponse | DyxzMfaResponse:
    user = await DyxzService(server.services, server.user_manager).authenticate(
        token=body.token, uid=body.uid
    )
    mfa = MfaService(server.services)
    if mfa.has_verified_factor(user.id):
        return DyxzMfaResponse.model_validate(mfa.issue_mfa_challenge(user, amr="dyxz"))
    return _session(server, user, mfa)


@router.post(
    "/dyxz/guest",
    response_model=DyxzLoginResponse,
    summary="Open a shared browser guest session",
    description="Opt-in public H5 access. All visitors share one ordinary account and its history. No caller-selected identity is accepted.",
)
async def browser_guest(server: Any = Depends(get_server)) -> DyxzLoginResponse:
    guest = await DyxzService(server.services, server.user_manager).browser_guest()
    mfa = MfaService(server.services)
    if mfa.has_verified_factor(guest.id):
        raise OctopError.localized(ErrorCode.FORBIDDEN)
    return _session(server, guest, mfa)


def _session(server: Any, user: User, mfa: MfaService) -> DyxzLoginResponse:
    token, ttl = mfa.mint_access_token(user)
    profile = _user_json(user, locale=user.locale)
    profile["registration_source"] = server.user_manager.get_row(user.id).registration_source
    return DyxzLoginResponse(
        access_token=token, expires_in=ttl, user=DyxzUserProfile.model_validate(profile)
    )
