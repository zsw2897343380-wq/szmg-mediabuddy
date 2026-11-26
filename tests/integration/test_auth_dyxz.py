from __future__ import annotations

from typing import Any

from octop.infra.auth.dyxz import DyxzIdentity, DyxzService
from octop.infra.errors import ErrorCode, OctopError
from tests.support.auth import bootstrap_admin


async def test_sdk_exchange_creates_source_and_issues_usable_session(app_client, monkeypatch):
    c, server, home = app_client
    await bootstrap_admin(c, home)

    async def verified(self: DyxzService, **kwargs: Any) -> DyxzIdentity:
        assert kwargs == {"token": "sdk-token", "uid": "uid-123"}
        return DyxzIdentity("123", "13800138000", "Member")

    monkeypatch.setattr(DyxzService, "verify", verified)
    response = await c.post(
        "/api/auth/dyxz/exchange", json={"token": "sdk-token", "uid": "uid-123"}
    )
    assert response.status_code == 200
    body = response.json()
    assert body["user"]["username"] == "13800138000"
    assert body["user"]["registration_source"] == "dyxz"
    me = await c.get("/api/auth/me", headers={"Authorization": f"Bearer {body['access_token']}"})
    assert me.status_code == 200 and me.json()["registration_source"] == "dyxz"
    assert server.services.user_repo.get_by_username("13800138000").password_hash


async def test_sdk_exchange_rejects_client_phone_or_source(app_client):
    c, _, home = app_client
    await bootstrap_admin(c, home)
    for field, value in [("mobile", "13800138000"), ("registration_source", "dyxz")]:
        response = await c.post(
            "/api/auth/dyxz/exchange", json={"token": "token", "uid": "uid", field: value}
        )
        assert response.status_code == 422


async def test_exchange_exposes_safe_test_build_diagnostics(app_client, monkeypatch):
    c, _, home = app_client
    await bootstrap_admin(c, home)
    details = {
        "diagnostic_reason": "profile_unauthorized",
        "diagnostic_stage": "member_profile",
        "upstream_status": 401,
    }

    async def rejected(self: DyxzService, **_: Any) -> DyxzIdentity:
        raise OctopError.localized(ErrorCode.DYXZ_INVALID_CREDENTIALS, details=details)

    monkeypatch.setattr(DyxzService, "verify", rejected)
    response = await c.post(
        "/api/auth/dyxz/exchange", json={"token": "private-sdk-token", "uid": "private-uid"}
    )
    assert response.status_code == 401
    assert response.json()["error"]["details"] == details
    assert "private-sdk-token" not in response.text
    assert "private-uid" not in response.text


async def test_sdk_status_can_be_explicitly_disabled(app_client, monkeypatch):
    c, _, home = app_client
    await bootstrap_admin(c, home)
    monkeypatch.setenv("OCTOP_DYXZ_ENABLED", "false")
    assert (await c.get("/api/auth/dyxz/status")).json()["enabled"] is False
    response = await c.post("/api/auth/dyxz/exchange", json={"token": "token", "uid": "uid"})
    assert response.status_code == 503
    assert response.json()["error"]["code"] == "DYXZ_NOT_CONFIGURED"


async def test_sdk_status_enabled_without_configuration(app_client, monkeypatch):
    c, _, home = app_client
    await bootstrap_admin(c, home)
    for key in ("ENABLED", "HMAC_SECRET", "MEMBER_KEY", "SM4_KEY", "ENV"):
        monkeypatch.delenv(f"OCTOP_DYXZ_{key}", raising=False)
    assert (await c.get("/api/auth/dyxz/status")).json() == {"enabled": True, "environment": "test"}
    monkeypatch.setenv("OCTOP_DYXZ_ENV", "prod")
    assert (await c.get("/api/auth/dyxz/status")).json() == {"enabled": True, "environment": "prod"}


async def test_sdk_respects_existing_mfa(app_client, monkeypatch):
    from octop.infra.auth.mfa import MfaService

    c, server, home = app_client
    await bootstrap_admin(c, home)
    user = await server.user_manager.create(
        username="13800138000", password="ExistingPass12", role="user"
    )

    async def verified(self: DyxzService, **_: Any) -> DyxzIdentity:
        return DyxzIdentity("123", user.username, "Member")

    monkeypatch.setattr(DyxzService, "verify", verified)
    monkeypatch.setattr(MfaService, "has_verified_factor", lambda self, user_id: True)
    monkeypatch.setattr(MfaService, "methods_for", lambda self, user_id: ["totp"])
    response = await c.post("/api/auth/dyxz/exchange", json={"token": "token", "uid": "uid"})
    assert response.status_code == 200
    assert response.json()["mfa_required"] is True
    assert "access_token" not in response.json()
