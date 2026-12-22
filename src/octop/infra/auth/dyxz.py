"""First Scene SDK credential verification and Octop account provisioning.

The member profile endpoint and HMAC contract match SDK Lite 2.0.0.
Never use SDK localStorage or a caller-supplied phone as identity evidence.
"""

from __future__ import annotations

import base64
import binascii
import hashlib
import hmac
import logging
import os
import re
import secrets
from dataclasses import dataclass, field, replace
from email.utils import formatdate

import httpx
from cryptography.hazmat.primitives import padding
from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes

from octop.infra.chat_starters.service import read_state
from octop.infra.db.services import SharedServices
from octop.infra.errors import ErrorCode, OctopError
from octop.infra.users.identity import User
from octop.infra.users.manager import UserManager

PROFILE_HOST = "memberrestysz.mp.sztv.com.cn"
PROFILE_PATH = "/memberapi/api/users/profile"
PROFILE_URL = f"https://{PROFILE_HOST}{PROFILE_PATH}"
TEST_PROFILE_URL = f"https://te3console.mp.sztv.com.cn{PROFILE_PATH}"
logger = logging.getLogger(__name__)
_MOBILE = re.compile(r"1[2-9][0-9]{9}")

# Public SDK Lite 2.0.0 connection defaults, also used in the verified local login.
# These identify the SDK integration; member identity still requires server verification.
_DEFAULT_HMAC_SECRET = "s0eGo6GNp6K3seyy9SuaZJhwBoWD6A0x"
_DEFAULT_MEMBER_KEY = "eihoexai7aisheiG4queeGaip4Geish0"
_DEFAULT_SM4_KEY = "rqkiAZF7BOMtr6tW"

_TEST_SM4_KEY = "BrffaA1F7Oc356t3"


@dataclass(frozen=True)
class DyxzConfig:
    enabled: bool = True
    hmac_secret: str = field(default=_DEFAULT_HMAC_SECRET, repr=False)
    member_key: str = field(default=_DEFAULT_MEMBER_KEY, repr=False)
    sm4_key: str = field(default="", repr=False)
    environment: str = "prod"

    def __post_init__(self) -> None:
        if not self.sm4_key:
            object.__setattr__(
                self, "sm4_key", _TEST_SM4_KEY if self.environment == "test" else _DEFAULT_SM4_KEY
            )

    @classmethod
    def from_env(cls) -> DyxzConfig:
        environment = (os.environ.get("OCTOP_DYXZ_ENV") or "prod").strip().lower()
        return cls(
            enabled=(os.environ.get("OCTOP_DYXZ_ENABLED") or "true").strip().lower()
            in {"1", "true"},
            hmac_secret=os.environ.get("OCTOP_DYXZ_HMAC_SECRET") or _DEFAULT_HMAC_SECRET,
            member_key=os.environ.get("OCTOP_DYXZ_MEMBER_KEY") or _DEFAULT_MEMBER_KEY,
            sm4_key=os.environ.get("OCTOP_DYXZ_SM4_KEY") or "",
            environment=environment,
        )

    @property
    def profile_url(self) -> str:
        return TEST_PROFILE_URL if self.environment == "test" else PROFILE_URL

    @property
    def configured(self) -> bool:
        return bool(
            self.enabled
            and self.environment in {"test", "prod"}
            and self.hmac_secret
            and self.member_key
            and len(self.sm4_key.encode()) == 16
        )


@dataclass(frozen=True)
class DyxzIdentity:
    subject: str
    mobile: str
    display_name: str | None


def _invalid(reason: str) -> OctopError:
    # Only log fixed categories; SDK tokens and member data must never appear here.
    logger.warning("First Scene credential verification failed: %s", reason)
    return OctopError.localized(ErrorCode.DYXZ_INVALID_CREDENTIALS)


def _mobile(value: object, key: str) -> str:
    if not isinstance(value, str):
        raise _invalid("mobile_missing")
    if _MOBILE.fullmatch(value):
        return value
    # The profile API encrypts mobile with SM4 ECB / PKCS#7 (hex or Base64).
    for encoding in ("hex", "base64"):
        try:
            raw = (
                bytes.fromhex(value)
                if encoding == "hex"
                else base64.b64decode(value, validate=True)
            )
            decryptor = Cipher(algorithms.SM4(key.encode()), modes.ECB()).decryptor()
            padded = decryptor.update(raw) + decryptor.finalize()
            unpadder = padding.PKCS7(128).unpadder()
            phone = (unpadder.update(padded) + unpadder.finalize()).decode()
        except (ValueError, UnicodeError, binascii.Error):
            continue
        if _MOBILE.fullmatch(phone):
            return phone
    raise _invalid("mobile_invalid")


class DyxzService:
    def __init__(
        self, services: SharedServices, users: UserManager, config: DyxzConfig | None = None
    ) -> None:
        self._services = services
        self._users = users
        self._config = config if config is not None else DyxzConfig.from_env()

    @property
    def enabled(self) -> bool:
        return self._config.configured and self._users.count() > 0

    @property
    def environment(self) -> str:
        return self._config.environment

    async def browser_guest(self) -> User:
        if not self.enabled or os.getenv("OCTOP_DYXZ_GUEST_ENABLED", "").strip().lower() not in {
            "1",
            "true",
        }:
            raise OctopError.localized(ErrorCode.FORBIDDEN)
        return await self._users.h5_guest()

    async def verify(self, *, token: str, uid: str) -> DyxzIdentity:
        if not self.enabled:
            raise OctopError.localized(ErrorCode.DYXZ_NOT_CONFIGURED)
        date = formatdate(usegmt=True)
        nonce = secrets.token_hex(16)
        # SDK 2.0.0 uses this fixed signing host in BOTH environments, even
        # when the request URL is the test gateway. Match its signing contract.
        signed = f"x-date: {date}\n@request-target: get {PROFILE_PATH}\nhost: {PROFILE_HOST}\nnonce: {nonce}"
        signature = base64.b64encode(
            hmac.digest(self._config.hmac_secret.encode(), signed.encode(), hashlib.sha512)
        ).decode()
        headers = {
            "yszmember": self._config.member_key,
            "x-date": date,
            "Nonce": nonce,
            "Authorization": (
                'hmac username="yszmember", algorithm="hmac-sha512", '
                'headers="x-date @request-target host nonce", '
                f'signature="{signature}"'
            ),
        }
        try:
            async with httpx.AsyncClient(timeout=15, follow_redirects=False) as client:
                response = await client.get(
                    self._config.profile_url,
                    params={"tenantId": "ysz", "token": token, "uid": uid, "source": "h5"},
                    headers=headers,
                )
            if response.status_code in {401, 403}:
                raise _invalid("profile_unauthorized")
            response.raise_for_status()
            payload = response.json()
        except httpx.HTTPError as exc:
            # Do not log HTTP exception URLs: this upstream API puts tokens in the query.
            status = exc.response.status_code if isinstance(exc, httpx.HTTPStatusError) else None
            reason = (
                "profile_timeout"
                if isinstance(exc, httpx.TimeoutException)
                else "profile_http_error"
                if status is not None
                else "profile_transport_error"
            )
            logger.warning("First Scene profile request failed: %s", reason)
            raise OctopError.localized(ErrorCode.DYXZ_UNAVAILABLE) from None
        except ValueError:
            raise _invalid("profile_invalid_json") from None
        if not isinstance(payload, dict) or payload.get("code") != "0000":
            raise _invalid("profile_rejected")
        profile = payload.get("data")
        if not isinstance(profile, dict):
            raise _invalid("profile_missing")
        member_id = profile.get("userid")
        if (
            isinstance(member_id, bool)
            or not isinstance(member_id, (str, int))
            or not str(member_id).strip()
        ):
            raise _invalid("member_id_missing")
        # The profile must belong to the credential requested, not another lookup result.
        if uid not in {
            str(profile.get("uid", "")),
            str(profile.get("username", "")),
            str(member_id),
        }:
            raise _invalid("member_id_mismatch")
        mobile = _mobile(profile.get("mobile"), self._config.sm4_key)
        name = profile.get("nickname")
        return DyxzIdentity(str(member_id), mobile, name if isinstance(name, str) else None)

    async def _group_employee(self, token: str, uid: str) -> bool:
        # The group endpoint is production-only. Do not forward sandbox credentials.
        if self.environment != "prod" or uid == "-1":
            return False
        published = read_state(self._services.settings_repo).published
        if not any(
            m.enabled and c.enabled and c.h5_group_visible
            for m in published.modes
            for c in m.capsules
        ):
            return False
        try:
            async with httpx.AsyncClient(timeout=3, follow_redirects=False) as client:
                resp = await client.post(
                    "https://szmgapi.szmg.com.cn/app/user/checkGroupUser",
                    json={"tenantId": "ysz", "token": token, "uid": uid},
                )
                resp.raise_for_status()
                body = resp.json()
        except (httpx.HTTPError, ValueError):
            logger.warning("First Scene group membership unavailable")
            return False
        return (
            isinstance(body, dict)
            and body.get("code") == 200
            and isinstance(body.get("data"), dict)
            and body["data"].get("isGroupUser") is True
        )

    async def authenticate(self, *, token: str, uid: str) -> User:
        identity = await self.verify(token=token, uid=uid)
        # Separate providers allow the same verified phone to bind in each
        # environment without colliding on unrelated member IDs.
        provider_kind = "dyxz_test" if self.environment == "test" else "dyxz"
        provider = self._services.sso_repo.get_by_kind(provider_kind)
        if provider is None:
            provider = self._services.sso_repo.upsert_by_kind(
                provider_kind,
                enabled=True,
                display_name="",
                issuer="",
                client_id="",
                client_secret_enc=None,
                scopes="",
                dashboard_origin=None,
            )
        user = await self._users.resolve_or_create_dyxz_user(
            provider_id=provider.id,
            subject=identity.subject,
            mobile=identity.mobile,
            display_name=identity.display_name,
        )
        self._services.repos.capsule_list_repo.verify_mobile(user.id, identity.mobile)
        self._services.user_repo.touch_last_login(user.id)
        self._services.audit_repo.write(
            actor=user.username, action="auth.dyxz_login", target=user.username
        )
        return replace(user, dyxz_employee=await self._group_employee(token, uid))
