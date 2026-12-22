"""A First Scene session and a dashboard session can launch the bundled extension."""

import pytest

from octop.extensions import media_buddy
from octop.extensions.media_buddy import session
from octop.infra.auth.dyxz import DyxzIdentity, DyxzService


@pytest.fixture
def bundled_extension(tmp_path, monkeypatch):
    monkeypatch.setattr(media_buddy, "__file__", str(tmp_path / "__init__.py"))
    static = tmp_path / "static"
    static.mkdir()
    (static / "index.html").write_text("MediaBuddy", encoding="utf-8")


async def test_media_handoff(bundled_extension, env, monkeypatch):
    c, _, admin = env

    async def verified(self, **kwargs):
        return DyxzIdentity("123", "13800138000", "Member")

    async def gateway(username, password):
        assert username == "ceshi"
        return {"username": username, "access_token": "test-business-session"}

    monkeypatch.setattr(DyxzService, "verify", verified)
    monkeypatch.setattr(session, "login_demo_account", gateway)
    monkeypatch.delenv("OCTOP_MEDIA_BUDDY_AUTO_LOGIN_USERNAME", raising=False)
    monkeypatch.setenv("OCTOP_MEDIA_BUDDY_AUTO_LOGIN_PASSWORD", "fixture")
    monkeypatch.delenv("OCTOP_MEDIA_BUDDY_REQUIRE_LOGIN", raising=False)
    login = await c.post("/api/auth/dyxz/exchange", json={"token": "sdk-test", "uid": "123"})
    h5 = {"Authorization": "Bearer " + login.json()["access_token"]}
    issue = "/api/media-buddy/session-grant"
    exchange = "/extensions/media-buddy/session"
    assert (await c.post(issue)).status_code == 401
    for headers in (admin, h5):
        grant = (await c.post(issue, headers=headers)).json()["grant"]
        handoff = {"Origin": str(c.base_url).rstrip("/"), "X-Media-Grant": grant}
        result = await c.post(exchange, headers=handoff)
        assert result.status_code == 200 and result.json()["username"] == "ceshi"
        assert (await c.post(exchange, headers=handoff)).status_code == 404

    monkeypatch.setenv("OCTOP_MEDIA_BUDDY_REQUIRE_LOGIN", "true")
    assert (await c.post(issue, headers=h5)).json()["grant"] is None
