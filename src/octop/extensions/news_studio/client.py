"""HTTP client and session cache for the news-studio upstream service."""

from __future__ import annotations

import os
import time
from dataclasses import dataclass
from typing import Any

import httpx

from octop.extensions.news_studio.crypto import DEFAULT_PUBLIC_KEY, encrypt_login_payload

DEFAULT_BASE_URL = "https://int-rag.sztv.com.cn/ns-api"
DEFAULT_CLIENT_ID = "e5cd7e4891bf95d1d19206ce24a7b32e"


class UpstreamAuthRequired(Exception):
    """The upstream token is missing or expired and interactive login is needed."""


class UpstreamError(Exception):
    """The upstream returned an unexpected HTTP status or non-JSON body."""

    def __init__(self, message: str, *, status_code: int = 502) -> None:
        super().__init__(message)
        self.status_code = status_code


@dataclass(frozen=True)
class NewsStudioConfig:
    base_url: str = DEFAULT_BASE_URL
    client_id: str = DEFAULT_CLIENT_ID
    public_key: str = DEFAULT_PUBLIC_KEY
    default_username: str | None = None
    default_password: str | None = None
    timeout: float = 30.0

    @classmethod
    def from_env(cls) -> NewsStudioConfig:
        return cls(
            base_url=(os.environ.get("OCTOP_NEWS_STUDIO_BASE_URL") or DEFAULT_BASE_URL).strip(),
            client_id=(os.environ.get("OCTOP_NEWS_STUDIO_CLIENT_ID") or DEFAULT_CLIENT_ID).strip(),
            public_key=(
                os.environ.get("OCTOP_NEWS_STUDIO_PUBLIC_KEY") or DEFAULT_PUBLIC_KEY
            ).strip(),
            default_username=(os.environ.get("OCTOP_NEWS_STUDIO_USERNAME") or "").strip() or None,
            default_password=(os.environ.get("OCTOP_NEWS_STUDIO_PASSWORD") or "").strip() or None,
            timeout=float(os.environ.get("OCTOP_NEWS_STUDIO_TIMEOUT") or "30"),
        )


@dataclass
class _Session:
    access_token: str
    expires_at: float
    username: str
    expire_in: int


class NewsStudioClient:
    """Proxy requests to the upstream API using per-Octop-user sessions."""

    def __init__(
        self,
        config: NewsStudioConfig | None = None,
        *,
        transport: httpx.AsyncBaseTransport | None = None,
    ) -> None:
        self.config = config or NewsStudioConfig.from_env()
        self._transport = transport
        self._sessions: dict[int, _Session] = {}

    @property
    def auto_login_available(self) -> bool:
        return bool(self.config.default_username and self.config.default_password)

    def _http_client(self) -> httpx.AsyncClient:
        return httpx.AsyncClient(timeout=self.config.timeout, transport=self._transport)

    def _url(self, path: str) -> str:
        return f"{self.config.base_url.rstrip('/')}/{path.lstrip('/')}"

    def _active_session(self, user_id: int) -> _Session | None:
        session = self._sessions.get(user_id)
        if session is None:
            return None
        if session.expires_at <= time.monotonic():
            self._sessions.pop(user_id, None)
            return None
        return session

    async def login(
        self,
        user_id: int,
        *,
        username: str | None = None,
        password: str | None = None,
    ) -> dict[str, Any]:
        """Log in upstream and cache the token for ``user_id``."""
        user = (username or self.config.default_username or "").strip()
        secret = password or self.config.default_password or ""
        if not user or not secret:
            raise UpstreamAuthRequired()

        payload: dict[str, Any] = {
            "clientId": self.config.client_id,
            "grantType": "password",
            "username": user,
            "password": secret,
        }
        body_cipher, encrypt_key = encrypt_login_payload(
            payload, public_key_b64=self.config.public_key
        )
        headers = {
            "Content-Type": "application/json",
            "encrypt-key": encrypt_key,
            "clientid": self.config.client_id,
        }
        try:
            async with self._http_client() as client:
                response = await client.post(
                    self._url("/auth/login"), content=body_cipher, headers=headers
                )
        except httpx.TimeoutException as exc:
            raise UpstreamError("外部系统登录超时，请稍后重试") from exc
        except httpx.HTTPError as exc:
            raise UpstreamError(f"无法连接外部系统：{exc}") from exc

        if response.status_code in (400, 401):
            raise UpstreamAuthRequired()
        if response.status_code != 200:
            raise UpstreamError(f"外部系统登录失败（HTTP {response.status_code}）")
        try:
            body = response.json()
        except ValueError as exc:
            raise UpstreamError("外部系统登录响应格式异常") from exc
        if not isinstance(body, dict):
            raise UpstreamError("外部系统登录响应格式异常")
        data = body.get("data")
        token = data.get("access_token") if isinstance(data, dict) else None
        if (
            body.get("code") != 200
            or not isinstance(data, dict)
            or not isinstance(token, str)
            or not token
        ):
            message = body.get("msg") or "外部系统登录失败"
            raise UpstreamError(str(message), status_code=401)

        expire_in = int(data.get("expire_in") or 3600)
        session = _Session(
            access_token=token,
            expires_at=time.monotonic() + max(expire_in - 60, 30),
            username=user,
            expire_in=expire_in,
        )
        self._sessions[user_id] = session
        return self.session_payload(session)

    async def session_info(self, user_id: int) -> dict[str, Any]:
        session = self._active_session(user_id)
        if session is None and self.auto_login_available:
            return await self.login(user_id)
        return self.session_payload(session)

    def session_payload(self, session: _Session | None) -> dict[str, Any]:
        return {
            "authenticated": session is not None,
            "username": session.username if session else None,
            "expire_in": session.expire_in if session else None,
            "base_url": self.config.base_url,
            "client_id": self.config.client_id,
            "auto_login_available": self.auto_login_available,
        }

    def logout(self, user_id: int) -> None:
        self._sessions.pop(user_id, None)

    async def _ensure_session(self, user_id: int) -> _Session:
        session = self._active_session(user_id)
        if session is not None:
            return session
        if self.auto_login_available:
            await self.login(user_id)
            session = self._active_session(user_id)
            if session is not None:
                return session
        raise UpstreamAuthRequired()

    async def request(
        self,
        user_id: int,
        method: str,
        path: str,
        *,
        params: dict[str, Any] | None = None,
        json_body: Any = None,
    ) -> Any:
        """Forward one upstream request and return its decoded JSON."""
        cleaned = {
            key: value for key, value in (params or {}).items() if value is not None and value != ""
        }
        for attempt in range(2):
            session = await self._ensure_session(user_id)
            headers = {
                "Authorization": f"Bearer {session.access_token}",
                "clientid": self.config.client_id,
            }
            try:
                async with self._http_client() as client:
                    response = await client.request(
                        method.upper(),
                        self._url(path),
                        params=cleaned,
                        json=json_body,
                        headers=headers,
                    )
            except httpx.TimeoutException as exc:
                raise UpstreamError("外部系统响应超时，请稍后重试") from exc
            except httpx.HTTPError as exc:
                raise UpstreamError(f"无法连接外部系统：{exc}") from exc

            if response.status_code == 401:
                self._sessions.pop(user_id, None)
                if attempt == 0 and self.auto_login_available:
                    continue
                raise UpstreamAuthRequired()
            if response.status_code >= 400:
                raise UpstreamError(f"外部系统返回 HTTP {response.status_code}")
            try:
                body = response.json()
            except ValueError as exc:
                raise UpstreamError("外部系统响应格式异常") from exc
            if isinstance(body, dict) and body.get("code") == 401:
                self._sessions.pop(user_id, None)
                if attempt == 0 and self.auto_login_available:
                    continue
                raise UpstreamAuthRequired()
            return body
        raise UpstreamAuthRequired()
