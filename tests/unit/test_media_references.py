from types import SimpleNamespace

from fastapi import FastAPI
from fastapi.testclient import TestClient
from pytest import MonkeyPatch

from octop.api.deps import current_user
from octop.extensions.media_buddy import references


def test_snapshot_needs_tab_proof_and_binds_first_chat_user(monkeypatch: MonkeyPatch) -> None:
    app = FastAPI()
    references.mount_references(app)
    user = SimpleNamespace(id=1)
    app.dependency_overrides[current_user] = lambda: user
    route = "/extensions/media-buddy/references"
    data = {"kind": "news", "title": "topic", "fields": {"body": "local data"}}
    with TestClient(app) as client:
        assert client.post(route, json=data).status_code == 403
        client.headers["Origin"] = "http://testserver"
        assert client.post(route, json={**data, "title": " "}).status_code == 422
        assert client.post(route, content=b"x" * 131073).status_code == 413
        grant = client.post(route, json=data).json()
        path = "/api/media-buddy/references/" + grant["id"]
        assert client.post(path).status_code == 404
        client.headers["X-Media-Proof"] = grant["proof"]
        response = client.post(path)
        assert response.json() == data
        assert response.headers["Cache-Control"] == "no-store"
        user.id = 2
        assert client.post(path).status_code == 404
        user.id = 1
        assert client.post(path).json() == data
        now = references.time.monotonic()
        monkeypatch.setattr(references, "time", SimpleNamespace(monotonic=lambda: now + 601))
        assert client.post(path).status_code == 404
