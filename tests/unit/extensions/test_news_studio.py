"""News-studio extension: login crypto, upstream proxy, and static SPA routes."""

from __future__ import annotations

import base64
from pathlib import Path

import httpx
import pytest
from cryptography.hazmat.primitives import padding, serialization
from cryptography.hazmat.primitives.asymmetric import padding as asym_padding
from cryptography.hazmat.primitives.asymmetric import rsa
from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes
from fastapi import FastAPI

from octop.api.deps import current_user
from octop.extensions.news_studio.client import (
    NewsStudioClient,
    NewsStudioConfig,
    UpstreamAuthRequired,
)
from octop.extensions.news_studio.crypto import encrypt_login_payload
from octop.extensions.news_studio.router import create_api_router, create_static_router
from octop.infra.users.identity import User


def test_encrypt_login_payload_round_trip() -> None:
    private_key = rsa.generate_private_key(public_exponent=65537, key_size=1024)
    public_der = private_key.public_key().public_bytes(
        encoding=serialization.Encoding.DER,
        format=serialization.PublicFormat.SubjectPublicKeyInfo,
    )
    public_b64 = base64.b64encode(public_der).decode("ascii")

    body_cipher, header = encrypt_login_payload(
        {"clientId": "cid", "username": "u", "password": "p"},
        public_key_b64=public_b64,
        aes_key="A" * 32,
    )

    aes_key_b64 = private_key.decrypt(base64.b64decode(header), asym_padding.PKCS1v15())
    aes_key = base64.b64decode(aes_key_b64)
    assert aes_key == b"A" * 32

    decryptor = Cipher(algorithms.AES(aes_key), modes.ECB()).decryptor()
    padded = decryptor.update(base64.b64decode(body_cipher)) + decryptor.finalize()
    unpadder = padding.PKCS7(128).unpadder()
    plain = unpadder.update(padded) + unpadder.finalize()
    assert b'"username":"u"' in plain
    assert b'"clientId":"cid"' in plain


@pytest.mark.asyncio
async def test_client_logs_in_and_forwards_with_auto_relogin() -> None:
    calls: list[httpx.Request] = []
    login_count = 0

    def handler(request: httpx.Request) -> httpx.Response:
        nonlocal login_count
        calls.append(request)
        if request.url.path.endswith("/auth/login"):
            login_count += 1
            return httpx.Response(
                200,
                json={
                    "code": 200,
                    "data": {"access_token": f"token-{login_count}", "expire_in": 3600},
                },
            )
        if request.headers.get("authorization") == "Bearer token-1":
            return httpx.Response(401, json={"code": 401, "msg": "expired"})
        assert request.headers["authorization"] == "Bearer token-2"
        assert request.headers["clientid"] == "cid"
        return httpx.Response(200, json={"code": 200, "data": {"ok": True}})

    config = NewsStudioConfig(
        base_url="https://upstream.test/ns-api",
        client_id="cid",
        default_username="ceshi",
        default_password="secret",
    )
    client = NewsStudioClient(config, transport=httpx.MockTransport(handler))

    result = await client.request(
        7, "GET", "/admin/ns/news/list", params={"pageNum": "1", "keyword": ""}
    )

    assert result == {"code": 200, "data": {"ok": True}}
    assert login_count == 2
    assert calls[0].method == "POST"
    assert calls[0].url.path == "/ns-api/auth/login"
    assert calls[0].headers["clientid"] == "cid"
    assert calls[0].headers["encrypt-key"]
    assert len(calls) == 4
    assert dict(calls[3].url.params) == {"pageNum": "1"}


@pytest.mark.asyncio
async def test_client_requires_login_without_defaults() -> None:
    client = NewsStudioClient(NewsStudioConfig(base_url="https://upstream.test/ns-api"))
    with pytest.raises(UpstreamAuthRequired):
        await client.request(1, "GET", "/admin/ns/news/list")


@pytest.mark.asyncio
async def test_proxy_router_forwards_and_maps_auth_error() -> None:
    seen: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        if request.url.path.endswith("/auth/login"):
            return httpx.Response(
                200,
                json={"code": 200, "data": {"access_token": "tok", "expire_in": 3600}},
            )
        return httpx.Response(200, json={"code": 200, "data": {"items": []}})

    client = NewsStudioClient(
        NewsStudioConfig(
            base_url="https://upstream.test/ns-api",
            client_id="cid",
            default_username="u",
            default_password="p",
        ),
        transport=httpx.MockTransport(handler),
    )
    app = FastAPI()
    app.include_router(create_api_router(client))

    async def fake_user() -> User:
        return User(id=42, username="admin", role="admin", display_name="Admin")

    app.dependency_overrides[current_user] = fake_user
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="http://test"
    ) as http:
        response = await http.get("/api/news-studio/news/list?pageNum=2&keyword=AI")
        session = await http.get("/api/news-studio/session")

    assert response.status_code == 200
    assert response.json()["code"] == 200
    forwarded = seen[-1]
    assert forwarded.url.path == "/ns-api/admin/ns/news/list"
    assert forwarded.url.params["pageNum"] == "2"
    assert forwarded.url.params["keyword"] == "AI"
    assert session.json()["authenticated"] is True


@pytest.mark.asyncio
async def test_proxy_router_maps_missing_session_to_401() -> None:
    client = NewsStudioClient(NewsStudioConfig(base_url="https://upstream.test/ns-api"))
    app = FastAPI()
    app.include_router(create_api_router(client))

    async def fake_user() -> User:
        return User(id=1, username="u", role="user", display_name=None)

    app.dependency_overrides[current_user] = fake_user
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="http://test"
    ) as http:
        response = await http.get("/api/news-studio/news/list")
        session = await http.get("/api/news-studio/session")

    assert response.status_code == 401
    assert response.json()["detail"]["code"] == "NEWS_STUDIO_AUTH_REQUIRED"
    assert session.status_code == 200
    assert session.json()["authenticated"] is False


@pytest.mark.asyncio
async def test_static_router_serves_spa_and_assets(tmp_path: Path) -> None:
    (tmp_path / "assets").mkdir()
    (tmp_path / "assets" / "app.js").write_text("console.log('ok')", encoding="utf-8")
    (tmp_path / "index.html").write_text("<html>shell</html>", encoding="utf-8")

    app = FastAPI()
    app.include_router(create_static_router(tmp_path))
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="http://test"
    ) as http:
        root = await http.get("/news-studio", follow_redirects=False)
        shell = await http.get("/news-studio/review/123")
        asset = await http.get("/news-studio/assets/app.js")
        missing = await http.get("/news-studio/assets/missing.js")

    assert root.status_code == 307
    assert root.headers["location"] == "/news-studio/"
    assert shell.status_code == 200
    assert "shell" in shell.text
    assert asset.text == "console.log('ok')"
    assert "immutable" in asset.headers["cache-control"]
    assert missing.status_code == 404


@pytest.mark.asyncio
async def test_static_router_traversal_is_rejected(tmp_path: Path) -> None:
    (tmp_path / "index.html").write_text("<html>shell</html>", encoding="utf-8")
    outside = tmp_path.parent / "secret.txt"
    outside.write_text("secret", encoding="utf-8")

    app = FastAPI()
    app.include_router(create_static_router(tmp_path))
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="http://test"
    ) as http:
        response = await http.get("/news-studio/%2e%2e/secret.txt")

    assert response.status_code == 404
    assert "secret" not in response.text


@pytest.mark.asyncio
async def test_extension_mounts_spa_and_protected_api(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    from tests.support.app import ensure_control_plane_bound
    from tests.support.auth import auth_header, bootstrap_admin

    from octop.api.app import build_app
    from octop.infra.server import OctopServer

    monkeypatch.delenv("OCTOP_NEWS_STUDIO_USERNAME", raising=False)
    monkeypatch.delenv("OCTOP_NEWS_STUDIO_PASSWORD", raising=False)
    server = OctopServer(home=tmp_path)
    await server.start()
    await ensure_control_plane_bound(server)
    app = build_app(server)
    try:
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app), base_url="http://test"
        ) as http:
            await bootstrap_admin(http, tmp_path)
            auth = await auth_header(http)
            shell = await http.get("/news-studio/review/abc")
            api_without_token = await http.get("/api/news-studio/session")
            api_with_token = await http.get("/api/news-studio/session", headers=auth)
    finally:
        await server.stop()

    assert shell.status_code == 200
    assert 'id="root"' in shell.text
    assert api_without_token.status_code == 401
    assert api_with_token.status_code == 200
    assert api_with_token.json()["authenticated"] is False


def test_any_import_keeps_public_names() -> None:
    # Guard against accidental renames used by the extension entry point.
    from octop.extensions.news_studio.extension import extension

    assert callable(extension.configure_app)
