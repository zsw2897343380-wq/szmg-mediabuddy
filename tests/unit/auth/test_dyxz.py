"""Verified First Scene credentials, account reuse and registration provenance."""

from __future__ import annotations

import asyncio
import base64
import hashlib
import hmac
from dataclasses import replace
from pathlib import Path
from typing import Any

import httpx
import pytest
from cryptography.hazmat.primitives import padding
from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes

from octop.config import OctopConfig
from octop.infra.auth.dyxz import PROFILE_HOST, PROFILE_PATH, PROFILE_URL, DyxzConfig, DyxzService
from octop.infra.db.migrate import run_migrations
from octop.infra.db.pool import SqlitePool
from octop.infra.db.services import build_shared_services
from octop.infra.errors import ErrorCode, OctopError
from octop.infra.users.manager import UserManager
from octop.infra.users.password import verify_password
from octop.infra.utils.paths import PathLayout

PHONE = "13800138000"
KEY = "0123456789abcdef"


@pytest.fixture
async def service(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv("OCTOP_HOME", str(tmp_path))
    paths = PathLayout(tmp_path)
    paths.ensure_root()
    db = SqlitePool(paths.db)
    run_migrations(db)
    services = build_shared_services(db=db, paths=paths, config=OctopConfig())
    users = UserManager(services)
    await users.create(username="admin", password="TestPass12", role="admin")
    yield DyxzService(services, users, DyxzConfig(True, "test-secret", "test-member", KEY, "prod"))
    db.close()


def encrypt_mobile(encoding: str) -> str:
    padder = padding.PKCS7(128).padder()
    padded = padder.update(PHONE.encode()) + padder.finalize()
    cipher = Cipher(algorithms.SM4(KEY.encode()), modes.ECB()).encryptor()
    raw = cipher.update(padded) + cipher.finalize()
    return raw.hex() if encoding == "hex" else base64.b64encode(raw).decode()


def mock_profile(
    monkeypatch: pytest.MonkeyPatch, payload: Any, status: int = 200
) -> list[httpx.Request]:
    requests: list[httpx.Request] = []
    original = httpx.AsyncClient

    def handle(request: httpx.Request) -> httpx.Response:
        requests.append(request)
        return httpx.Response(status, json=payload)

    monkeypatch.setattr(
        "octop.infra.auth.dyxz.httpx.AsyncClient",
        lambda **kwargs: original(transport=httpx.MockTransport(handle), **kwargs),
    )
    return requests


def profile(mobile: str | None = PHONE) -> dict[str, Any]:
    return {
        "code": "0000",
        "data": {"userid": 123, "uid": "uid-123", "mobile": mobile, "nickname": "Member"},
    }


@pytest.mark.parametrize("encoding", ["plain", "hex", "base64"])
async def test_profile_is_verified_and_phone_decrypted(service, monkeypatch, encoding):
    requests = mock_profile(
        monkeypatch, profile(PHONE if encoding == "plain" else encrypt_mobile(encoding))
    )
    identity = await service.verify(token="member-token", uid="uid-123")
    assert identity.mobile == PHONE
    assert identity.subject == "123"
    request = requests[0]
    assert str(request.url).startswith(PROFILE_URL)
    assert request.url.params["token"] == "member-token"
    assert request.url.params["uid"] == "uid-123"
    assert request.headers["Authorization"].startswith('hmac username="yszmember"')
    assert request.headers["yszmember"] == "test-member"


async def test_qr_numeric_member_id_matches_official_userid(service, monkeypatch):
    payload = profile()
    payload["data"].pop("uid")
    payload["data"]["username"] = "member-login-name"
    mock_profile(monkeypatch, payload)
    identity = await service.verify(token="member-token", uid="123")
    assert identity.subject == "123"
    assert identity.mobile == PHONE


async def test_qr_member_id_mismatch_is_rejected(service, monkeypatch):
    payload = profile()
    payload["data"].pop("uid")
    payload["data"]["username"] = "member-login-name"
    mock_profile(monkeypatch, payload)
    with pytest.raises(OctopError) as error:
        await service.verify(token="member-token", uid="456")
    assert error.value.code == ErrorCode.DYXZ_INVALID_CREDENTIALS


@pytest.mark.parametrize(
    ("status", "data", "reason"),
    [
        (401, profile(), "profile_unauthorized"),
        (403, profile(), "profile_unauthorized"),
        (200, {"code": "0401", "data": profile()["data"]}, "profile_rejected"),
        (200, {"code": "0000", "data": None}, "profile_missing"),
        (200, {"code": "0000", "data": {"uid": "uid-123"}}, "member_id_missing"),
        (200, profile() | {"data": {"userid": 456}}, "member_id_mismatch"),
        (200, profile(None), "mobile_missing"),
        (200, profile("138****8000"), "mobile_invalid"),
    ],
)
async def test_rejection_logs_only_failure_category(
    service, monkeypatch, caplog, status, data, reason
):
    mock_profile(monkeypatch, data, status=status)
    with pytest.raises(OctopError) as error:
        await service.verify(token="private-member-token", uid="uid-123")
    assert error.value.code == ErrorCode.DYXZ_INVALID_CREDENTIALS
    assert not error.value.details
    messages = [
        record.getMessage() for record in caplog.records if record.name == "octop.infra.auth.dyxz"
    ]
    assert messages == [f"First Scene credential verification failed: {reason}"]
    assert "private-member-token" not in str(messages)
    assert "uid-123" not in str(messages)
    assert PHONE not in str(messages)


async def test_invalid_profile_json_is_diagnosable(service, monkeypatch, caplog):
    original = httpx.AsyncClient
    monkeypatch.setattr(
        "octop.infra.auth.dyxz.httpx.AsyncClient",
        lambda **kwargs: original(
            transport=httpx.MockTransport(lambda _: httpx.Response(200, text="invalid-json")),
            **kwargs,
        ),
    )
    with pytest.raises(OctopError) as error:
        await service.verify(token="private-member-token", uid="uid-123")
    assert error.value.code == ErrorCode.DYXZ_INVALID_CREDENTIALS
    assert "profile_invalid_json" in caplog.text
    assert not error.value.details


@pytest.mark.parametrize("timeout", [True, False])
async def test_transport_errors_never_expose_request_credentials(
    service, monkeypatch, caplog, timeout
):
    original = httpx.AsyncClient

    def handle(request: httpx.Request) -> httpx.Response:
        error = httpx.ReadTimeout if timeout else httpx.ConnectError
        raise error(f"private-member-token {PHONE} {request.url}", request=request)

    monkeypatch.setattr(
        "octop.infra.auth.dyxz.httpx.AsyncClient",
        lambda **kwargs: original(transport=httpx.MockTransport(handle), **kwargs),
    )
    with pytest.raises(OctopError) as error:
        await service.verify(token="private-member-token", uid="uid-123")
    assert error.value.code == ErrorCode.DYXZ_UNAVAILABLE
    assert not error.value.details
    output = str(error.value.to_envelope()) + caplog.text
    assert "private-member-token" not in output
    assert PHONE not in output
    assert "uid-123" not in output


@pytest.mark.parametrize(
    "payload",
    [
        {"code": "0401", "data": profile()["data"]},
        {"code": "0000", "data": {"userid": 1, "uid": "someone-else", "mobile": PHONE}},
        {"code": "0000", "data": {"userid": 1, "uid": "uid-123", "mobile": "138****8000"}},
        {"code": "0000", "data": {"uid": "uid-123", "mobile": PHONE}},
        [profile()],
    ],
)
async def test_invalid_profiles_cannot_create_users(service, monkeypatch, payload):
    mock_profile(monkeypatch, payload)
    with pytest.raises(OctopError) as error:
        await service.authenticate(token="forged", uid="uid-123")
    assert error.value.code == ErrorCode.DYXZ_INVALID_CREDENTIALS
    assert service._services.user_repo.get_by_username(PHONE) is None


async def test_outage_does_not_fall_back_to_client_identity(service, monkeypatch):
    mock_profile(monkeypatch, profile(), status=503)
    with pytest.raises(OctopError) as error:
        await service.authenticate(token="secret-token", uid="uid-123")
    assert error.value.code == ErrorCode.DYXZ_UNAVAILABLE
    assert "secret-token" not in str(error.value)
    assert service._services.user_repo.get_by_username(PHONE) is None


async def test_disabled_login_never_calls_upstream(service, monkeypatch):
    service._config = DyxzConfig(enabled=False)
    requests = mock_profile(monkeypatch, profile())
    with pytest.raises(OctopError) as error:
        await service.authenticate(token="token", uid="uid-123")
    assert error.value.code == ErrorCode.DYXZ_NOT_CONFIGURED
    assert not requests


def test_default_sdk_configuration_and_env_overrides(monkeypatch):
    keys = ("ENABLED", "HMAC_SECRET", "MEMBER_KEY", "SM4_KEY", "ENV")
    for key in keys:
        monkeypatch.delenv(f"OCTOP_DYXZ_{key}", raising=False)
    default = DyxzConfig.from_env()
    assert default.enabled and default.configured
    assert default.environment == "prod"
    assert len(default.hmac_secret) == len(default.member_key) == 32
    assert len(default.sm4_key.encode()) == 16
    assert default.hmac_secret not in repr(default)
    for key in keys:
        monkeypatch.setenv(f"OCTOP_DYXZ_{key}", "")
    assert DyxzConfig.from_env() == default
    monkeypatch.setenv("OCTOP_DYXZ_HMAC_SECRET", "custom-signing")
    monkeypatch.setenv("OCTOP_DYXZ_MEMBER_KEY", "custom-header")
    monkeypatch.setenv("OCTOP_DYXZ_SM4_KEY", "1234567890abcdef")
    configured = DyxzConfig.from_env()
    assert configured.configured
    assert configured.hmac_secret == "custom-signing"
    assert configured.member_key == "custom-header"
    monkeypatch.setenv("OCTOP_DYXZ_ENABLED", "false")
    assert not DyxzConfig.from_env().configured
    monkeypatch.setenv("OCTOP_DYXZ_ENABLED", "true")
    monkeypatch.setenv("OCTOP_DYXZ_SM4_KEY", "invalid")
    assert not DyxzConfig.from_env().configured


@pytest.mark.parametrize("environment", ["test", "prod"])
async def test_environment_selects_endpoint_and_preserves_sdk_signing_contract(
    service, monkeypatch, environment
):
    service._config = replace(service._config, environment=environment)
    requests = mock_profile(monkeypatch, profile())
    await service.verify(token="token", uid="uid-123")
    request = requests[0]
    expected_host = "te3console.mp.sztv.com.cn" if environment == "test" else PROFILE_HOST
    assert request.url.host == expected_host
    assert request.url.path == PROFILE_PATH
    signed = (
        f"x-date: {request.headers['x-date']}\n@request-target: get {PROFILE_PATH}"
        f"\nhost: {PROFILE_HOST}\nnonce: {request.headers['Nonce']}"
    )
    signature = base64.b64encode(
        hmac.digest(b"test-secret", signed.encode(), hashlib.sha512)
    ).decode()
    assert f'signature="{signature}"' in request.headers["Authorization"]


def test_environment_uses_matching_defaults_and_rejects_unknown_values(monkeypatch):
    monkeypatch.delenv("OCTOP_DYXZ_SM4_KEY", raising=False)
    monkeypatch.setenv("OCTOP_DYXZ_ENABLED", "true")
    monkeypatch.setenv("OCTOP_DYXZ_ENV", "test")
    test = DyxzConfig.from_env()
    monkeypatch.setenv("OCTOP_DYXZ_ENV", "prod")
    prod = DyxzConfig.from_env()
    assert test.configured and prod.configured
    assert test.sm4_key != prod.sm4_key
    assert DyxzConfig(environment="test").sm4_key == test.sm4_key
    assert DyxzConfig(environment="prod").sm4_key == prod.sm4_key
    assert test.hmac_secret == prod.hmac_secret
    assert test.member_key == prod.member_key
    monkeypatch.setenv("OCTOP_DYXZ_ENV", "typo")
    assert not DyxzConfig.from_env().configured


async def test_test_member_id_does_not_reuse_production_identity(service, monkeypatch):
    payload = profile()
    mock_profile(monkeypatch, payload)
    prod_user = await service.authenticate(token="prod-token", uid="uid-123")
    service._config = replace(service._config, environment="test")
    other_phone = "13900139000"
    payload["data"]["mobile"] = other_phone
    test_user = await service.authenticate(token="test-token", uid="uid-123")
    assert test_user.id != prod_user.id
    identities = service._services.user_repo.list_sso_identities(test_user.id)
    assert identities[0].subject == "123"
    assert identities[0].kind == "dyxz_test"


async def test_environment_switch_reuses_phone_without_overwriting_bindings(service, monkeypatch):
    payload = profile()
    mock_profile(monkeypatch, payload)
    prod_user = await service.authenticate(token="prod-token", uid="uid-123")
    service._config = replace(service._config, environment="test")
    payload["data"]["userid"] = 456
    test_user = await service.authenticate(token="test-token", uid="uid-123")
    assert test_user.id == prod_user.id
    identities = service._services.user_repo.list_sso_identities(test_user.id)
    assert {(identity.kind, identity.subject) for identity in identities} == {
        ("dyxz", "123"),
        ("dyxz_test", "456"),
    }


async def test_new_account_source_password_and_repeated_concurrent_login(service, monkeypatch):
    mock_profile(monkeypatch, profile())
    users = await asyncio.gather(
        *(service.authenticate(token="token", uid="uid-123") for _ in range(4))
    )
    assert len({user.id for user in users}) == 1
    row = service._services.user_repo.get(users[0].id)
    assert row.username == PHONE
    assert row.registration_source == "dyxz"
    assert row.role != "admin"
    assert row.password_hash and not verify_password("TestPass12", row.password_hash)
    assert service._services.user_repo.count() == 2
    identities = service._services.user_repo.list_sso_identities(row.id)
    assert [(identity.kind, identity.subject) for identity in identities] == [("dyxz", "123")]


async def test_existing_phone_keeps_password_permissions_and_source(service, monkeypatch):
    existing = await service._users.create(username=PHONE, password="ExistingPass12", role="user")
    before = service._services.user_repo.get(existing.id)
    mock_profile(monkeypatch, profile())
    user = await service.authenticate(token="token", uid="uid-123")
    after = service._services.user_repo.get(user.id)
    assert user.id == existing.id
    assert after.password_hash == before.password_hash
    assert after.registration_source is None
    assert after.role == before.role and after.permissions == before.permissions
    assert await service._users.authenticate(PHONE, "ExistingPass12") is not None


async def test_disabled_existing_phone_cannot_login(service, monkeypatch):
    existing = await service._users.create(username=PHONE, password="ExistingPass12", role="user")
    with service._services.db.transaction() as conn:
        conn.execute("UPDATE users SET disabled = 1 WHERE id = ?", (existing.id,))
    mock_profile(monkeypatch, profile())
    with pytest.raises(OctopError) as error:
        await service.authenticate(token="token", uid="uid-123")
    assert error.value.code == ErrorCode.USER_DISABLED


async def test_conflicting_member_does_not_replace_phone_binding(service, monkeypatch):
    changed = profile()
    mock_profile(monkeypatch, changed)
    await service.authenticate(token="token", uid="uid-123")
    changed["data"]["userid"] = 456
    # The same endpoint may report a different member after a phone is recycled.
    with pytest.raises(OctopError) as error:
        await service.authenticate(token="other-token", uid="uid-123")
    assert error.value.code == ErrorCode.SSO_IDENTITY_TAKEN
    row = service._services.user_repo.get_by_username(PHONE)
    assert service._services.user_repo.list_sso_identities(row.id)[0].subject == "123"


async def test_migration_repairs_source_on_existing_v25(service):
    db = service._services.db
    with db.transaction() as conn:
        conn.execute("ALTER TABLE users DROP COLUMN registration_source")
    run_migrations(db)
    run_migrations(db)
    assert service._services.user_repo.get_by_username("admin").registration_source is None


@pytest.mark.parametrize(
    "payload",
    [
        {"code": 500, "data": {"isGroupUser": True}},
        {"code": 200, "data": {"isGroupUser": "false"}},
        {"code": 200, "data": {"isGroupUser": 1}},
        {"code": 200, "data": None},
        [],
    ],
)
async def test_employee_requires_explicit_group_result(service, monkeypatch, payload):
    from octop.infra.chat_starters.service import defaults, save

    cfg = defaults()
    cfg.modes[0].capsules[0].h5_group_visible = True
    save(service._services.settings_repo, cfg, 0, publish=True)
    requests = mock_profile(monkeypatch, payload)
    assert not await service._group_employee("token", "123")
    assert len(requests) == 1
    from dataclasses import replace

    monkeypatch.setattr(service, "_config", replace(service._config, environment="test"))
    assert not await service._group_employee("token", "123")
    assert len(requests) == 1
