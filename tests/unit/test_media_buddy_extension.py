"""MediaBuddy gateway and loopback demo session boundaries."""

from pathlib import Path
from typing import Any

import httpx
from fastapi import FastAPI
from fastapi.testclient import TestClient
from pytest import MonkeyPatch, mark

from octop.extensions import media_buddy
from octop.extensions.media_buddy import gateway, session


def test_loopback_also_requires_authenticated_grant(monkeypatch: MonkeyPatch) -> None:
    async def sign_in(username: str, password: str) -> dict[str, Any]:
        assert (username, password) == ("local-demo", "local-password")
        return {"access_token": "demo-token", "expire_in": 60, "username": username}

    monkeypatch.delenv("OCTOP_MEDIA_BUDDY_REQUIRE_LOGIN", raising=False)
    monkeypatch.setenv("OCTOP_MEDIA_BUDDY_AUTO_LOGIN_USERNAME", "local-demo")
    monkeypatch.setenv("OCTOP_MEDIA_BUDDY_AUTO_LOGIN_PASSWORD", "local-password")
    monkeypatch.setattr(session, "login_demo_account", sign_in)

    app = FastAPI()
    from octop.api.deps import current_user

    session.mount_session_grants(app)
    app.get("/policy")(session.login_policy)
    app.post("/session")(session.local_demo_session)
    origin = "http://127.0.0.1:18765"
    with TestClient(app, base_url=origin, client=("127.0.0.1", 12345)) as browser:
        assert browser.post("/session", headers={"Origin": origin}).status_code == 404
        app.dependency_overrides[current_user] = lambda: object()
        grant = browser.post("/api/media-buddy/session-grant").json()["grant"]
        browser.headers["X-Media-Grant"] = grant
        unauthorized = browser.post("/session", headers={"Origin": "http://localhost:3000"})
        assert unauthorized.status_code == 404
        authorized = browser.post("/session", headers={"Origin": origin})
        assert authorized.status_code == 200
        assert browser.post("/session", headers={"Origin": origin}).status_code == 404
        assert authorized.headers["Cache-Control"] == "no-store"
        assert authorized.json()["access_token"] == "demo-token"
        assert "local-password" not in authorized.text
        assert browser.get("/policy").json() == {"require_login": False}
        monkeypatch.setenv("OCTOP_MEDIA_BUDDY_REQUIRE_LOGIN", "true")
        policy = browser.get("/policy")
        assert policy.json() == {"require_login": True}
        assert policy.headers["Cache-Control"] == "no-store"
        assert browser.post("/session", headers={"Origin": origin}).status_code == 404
        monkeypatch.setenv("OCTOP_MEDIA_BUDDY_REQUIRE_LOGIN", "false")

    with TestClient(app, base_url=origin, client=("192.0.2.4", 12345)) as remote:
        assert remote.post("/session", headers={"Origin": origin}).status_code == 404


def test_gateway_default(monkeypatch: MonkeyPatch) -> None:
    monkeypatch.delenv("OCTOP_MEDIA_BUDDY_GATEWAY", raising=False)
    assert gateway.gateway_url() == "https://teaistudioapi.sztv.com.cn"
    monkeypatch.setenv("OCTOP_MEDIA_BUDDY_GATEWAY", "  ")
    assert gateway.gateway_url() == gateway.DEFAULT_GATEWAY


@mark.parametrize(
    "base",
    ["https://media.example.com/ns-api", "http://smart-production-platform-boot.szmg-project"],
)
async def test_gateway_login_uses_env_file(
    monkeypatch: MonkeyPatch, tmp_path: Path, base: str
) -> None:
    from octop.infra.utils.env_file import apply_env_file

    monkeypatch.setenv("OCTOP_MEDIA_BUDDY_GATEWAY", "")
    config = tmp_path / "env"
    config.write_text(f"OCTOP_MEDIA_BUDDY_GATEWAY={base}/\n")
    apply_env_file(config)

    async def post(client: httpx.AsyncClient, url: str, **kwargs: Any) -> httpx.Response:
        assert url == f"{base}/auth/login"
        return httpx.Response(
            200,
            request=httpx.Request("POST", url),
            json={"code": 200, "data": {"access_token": "ok"}},
        )

    monkeypatch.setattr(httpx.AsyncClient, "post", post)
    result = await session.login_demo_account("demo", "test")
    assert result["access_token"] == "ok"


@mark.parametrize(
    "base",
    ["https://media.example.com/ns-api", "http://smart-production-platform-boot.szmg-project"],
)
def test_gateway_forwards_only_supported_media_requests(
    monkeypatch: MonkeyPatch, base: str
) -> None:
    monkeypatch.setenv("OCTOP_MEDIA_BUDDY_GATEWAY", f" {base}/ ")

    def respond(request: httpx.Request) -> httpx.Response:
        assert str(request.url) == f"{base}/admin/ns/news/list?pageNum=2"
        assert request.headers["authorization"] == "Bearer media-token"
        assert "cookie" not in request.headers
        return httpx.Response(200, json={"rows": [], "total": 0})

    original_client = httpx.AsyncClient

    def gateway_client(**kwargs: Any) -> httpx.AsyncClient:
        return original_client(transport=httpx.MockTransport(respond), **kwargs)

    monkeypatch.setattr(gateway.httpx, "AsyncClient", gateway_client)
    app = FastAPI()
    app.add_api_route("/gateway/{path:path}", gateway.media_gateway, methods=["GET", "POST"])

    with TestClient(app) as browser:
        result = browser.get(
            "/gateway/admin/ns/news/list?pageNum=2",
            headers={"Authorization": "Bearer media-token", "Cookie": "octop_session=value"},
        )
        assert result.json() == {"rows": [], "total": 0}
        assert browser.get("/gateway/admin/system/users").status_code == 404
        assert browser.post("/gateway/admin/ns/news/list").status_code == 404
        for invalid in (
            "http://insecure.example",
            "http://smart-production-platform-boot.szmg-project.example",
            "http://mediabuddy.szmg-project",
            "https://user@test.example",
            "invalid",
        ):
            monkeypatch.setenv("OCTOP_MEDIA_BUDDY_GATEWAY", invalid)
            assert browser.get("/gateway/admin/ns/news/list").status_code == 503


def test_extension_mount_keeps_dashboard_and_api_routes_separate(
    tmp_path: Path, monkeypatch: MonkeyPatch
) -> None:
    monkeypatch.setattr(media_buddy, "__file__", str(tmp_path / "__init__.py"))
    missing = FastAPI()
    media_buddy.mount_media_buddy(missing)
    assert TestClient(missing).get("/extensions/media-buddy/login-policy").status_code == 404
    static = tmp_path / "static"
    static.mkdir()
    (static / "index.html").write_text("MediaBuddy", encoding="utf-8")
    app = FastAPI()
    app.get("/api/status")(lambda: "original")
    media_buddy.mount_media_buddy(app)
    app.get("/{path:path}")(lambda path: "dashboard")
    with TestClient(app) as browser:
        assert browser.get("/extensions/media-buddy/").text == "MediaBuddy"
        assert browser.get("/api/status").json() == "original"
        for path in ("/chat", "/projects", "/library", "/extensions/other"):
            assert browser.get(path).json() == "dashboard"


def test_remote_capsule_requires_single_use_octop_grant(monkeypatch: MonkeyPatch) -> None:
    from types import SimpleNamespace

    from octop.api.deps import current_user

    async def sign_in(username: str, password: str) -> dict[str, Any]:
        return {"access_token": "media", "username": username}

    monkeypatch.setenv("OCTOP_MEDIA_BUDDY_AUTO_LOGIN_USERNAME", "demo")
    monkeypatch.setenv("OCTOP_MEDIA_BUDDY_AUTO_LOGIN_PASSWORD", "password")
    monkeypatch.delenv("OCTOP_MEDIA_BUDDY_REQUIRE_LOGIN", raising=False)
    monkeypatch.setattr(session, "login_demo_account", sign_in)
    app = FastAPI()
    session.mount_session_grants(app)
    app.post("/session")(session.local_demo_session)
    app.dependency_overrides[current_user] = lambda: object()
    grant_path = "/api/media-buddy/session-grant"
    origin = "https://test.example"
    with TestClient(app, base_url=origin) as browser:
        browser.headers["Origin"] = origin
        assert browser.post("/session").status_code == 404
        key = browser.post(grant_path).json()["grant"]
        browser.headers["X-Media-Grant"] = key
        assert (
            browser.post("/session", headers={"Origin": "https://other.example"}).status_code == 404
        )
        browser.headers.update(
            {"Host": "octop:8088", "X-Forwarded-Host": "test.example", "X-Forwarded-Proto": "https"}
        )
        assert browser.post("/session").json()["access_token"] == "media"
        assert browser.post("/session").status_code == 404
        browser.headers["X-Media-Grant"] = browser.post(grant_path).json()["grant"]
        now = session.time.monotonic()
        monkeypatch.setattr(session, "time", SimpleNamespace(monotonic=lambda: now + 61))
        assert browser.post("/session").status_code == 404
        browser.headers["X-Media-Grant"] = browser.post(grant_path).json()["grant"]
        monkeypatch.setenv("OCTOP_MEDIA_BUDDY_REQUIRE_LOGIN", "true")
        assert browser.post(grant_path).json()["grant"] is None
        assert browser.post("/session").status_code == 404


def test_media_default_password_is_private_and_account_scoped(
    tmp_path: Path, monkeypatch: MonkeyPatch
) -> None:
    monkeypatch.setenv("OCTOP_HOME", str(tmp_path))
    for suffix in ("AUTO_LOGIN_USERNAME", "AUTO_LOGIN_PASSWORD", "REQUIRE_LOGIN"):
        monkeypatch.delenv("OCTOP_MEDIA_BUDDY_" + suffix, raising=False)
    assert session.demo_credentials() is None
    (tmp_path / "media-buddy-ceshi.secret").write_text("private-default\n", encoding="utf-8")
    assert session.demo_credentials() == ("ceshi", "private-default")
    monkeypatch.setenv("OCTOP_MEDIA_BUDDY_AUTO_LOGIN_PASSWORD", "explicit")
    assert session.demo_credentials() == ("ceshi", "explicit")
    monkeypatch.setenv("OCTOP_MEDIA_BUDDY_AUTO_LOGIN_PASSWORD", "")
    assert session.demo_credentials() == ("ceshi", "private-default")
    monkeypatch.setenv("OCTOP_MEDIA_BUDDY_AUTO_LOGIN_USERNAME", "other")
    assert session.demo_credentials() is None
    monkeypatch.setenv("OCTOP_MEDIA_BUDDY_AUTO_LOGIN_USERNAME", "ceshi")
    monkeypatch.setenv("OCTOP_MEDIA_BUDDY_REQUIRE_LOGIN", "true")
    assert session.demo_credentials() is None
