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


async def test_exchange_returns_standard_error_without_diagnostics(app_client, monkeypatch):
    c, _, home = app_client
    await bootstrap_admin(c, home)

    async def rejected(self: DyxzService, **_: Any) -> DyxzIdentity:
        raise OctopError.localized(ErrorCode.DYXZ_INVALID_CREDENTIALS)

    monkeypatch.setattr(DyxzService, "verify", rejected)
    response = await c.post(
        "/api/auth/dyxz/exchange", json={"token": "private-sdk-token", "uid": "private-uid"}
    )
    assert response.status_code == 401
    assert not response.json()["error"].get("details")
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
    assert (await c.get("/api/auth/dyxz/status")).json() == {"enabled": True, "environment": "prod"}
    monkeypatch.setenv("OCTOP_DYXZ_ENV", "test")
    assert (await c.get("/api/auth/dyxz/status")).json() == {"enabled": True, "environment": "test"}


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


async def test_group_capsules_are_session_scoped(env, monkeypatch):
    import httpx

    from octop.infra.chat_starters.service import defaults, save

    c, server, admin = env
    monkeypatch.setenv("OCTOP_DYXZ_ENV", "prod")

    async def verified(self, **kwargs):
        return DyxzIdentity("123", "13800138000", "Member")

    monkeypatch.setattr(DyxzService, "verify", verified)
    cfg = defaults()
    employees, both, individual = cfg.modes[0].capsules[:3]
    employees.h5_group_visible = both.h5_group_visible = True
    both.h5_allowlist = ["13800138000"]
    individual.h5_allowlist = ["other"]
    repo = server.services.settings_repo
    calls = []

    async def check(self, url, **kwargs):
        assert url == "https://szmgapi.szmg.com.cn/app/user/checkGroupUser"
        assert kwargs["json"] == {"tenantId": "ysz", "token": "sdk", "uid": "123"}
        calls.append(url)
        if len(calls) == 3:
            raise httpx.ReadTimeout("timeout")
        return httpx.Response(
            200,
            request=httpx.Request("POST", url),
            json={"code": 200, "data": {"isGroupUser": len(calls) == 1}},
        )

    from unittest.mock import patch

    async def login():
        post = c.post
        with patch.object(httpx.AsyncClient, "post", check):
            result = await post("/api/auth/dyxz/exchange", json={"token": "sdk", "uid": "123"})
        assert result.status_code == 200
        return {"Authorization": "Bearer " + result.json()["access_token"]}

    async def visible(headers=None, path="/api/chat-starters/h5"):
        result = await c.get(path, headers=headers)
        assert result.status_code == 200 and "h5_group_visible" not in result.text
        return {cap["id"] for mode in result.json()["modes"] for cap in mode["capsules"]}

    save(repo, cfg, 0, publish=False)
    await login()
    assert not calls
    save(repo, cfg, 1, publish=True)
    guest = await visible(path="/api/chat-starters?surface=h5")
    assert employees.id not in guest and both.id not in guest
    assert employees.id in await visible(path="/api/chat-starters")
    assert employees.id not in await visible(admin)
    employee = await login()
    allowed = await visible(employee)
    assert {employees.id, both.id} <= allowed and individual.id not in allowed
    for _ in range(2):
        allowed = await visible(await login())
        assert employees.id not in allowed and both.id in allowed
    assert employees.id in await visible(employee)
    assert len(calls) == 3


async def test_shared_browser_guest(env, monkeypatch):
    c, server, _ = env
    url = "/api/auth/dyxz/guest"
    monkeypatch.delenv("OCTOP_DYXZ_GUEST_ENABLED", raising=False)
    assert (await c.post(url)).status_code == 403
    monkeypatch.setenv("OCTOP_DYXZ_GUEST_ENABLED", "true")
    first = await c.post(url)
    assert first.status_code == 200, first.text
    data = first.json()
    guest = data["user"]
    assert guest["username"] == "h5_guest" and guest["role"] == "user"
    assert guest["permissions"] == []
    assert (await c.post(url)).json()["user"]["id"] == guest["id"]
    headers = {"Authorization": "Bearer " + data["access_token"]}
    assert (await c.get("/api/auth/me", headers=headers)).json()["username"] == "h5_guest"
    assert (await c.get("/api/chat-starters/h5", headers=headers)).status_code == 200
    assert (await c.get("/api/admin/chat-starters", headers=headers)).status_code == 403
    repo = server.services.user_repo
    assert repo.get(guest["id"]).password_hash is None
    repo.set_disabled(guest["id"], True)
    assert (await c.post(url)).status_code == 403
    repo.set_disabled(guest["id"], False)
    repo.set_role(guest["id"], "admin")
    assert (await c.post(url)).status_code == 403
    assert (await c.get("/api/auth/me", headers=headers)).status_code == 403


async def test_browser_guest_does_not_adopt_existing_user(env, monkeypatch):
    c, server, _ = env
    monkeypatch.setenv("OCTOP_DYXZ_GUEST_ENABLED", "true")
    await server.user_manager.create(username="h5_guest", password="ExistingPass12", role="user")
    assert (await c.post("/api/auth/dyxz/guest")).status_code == 403
