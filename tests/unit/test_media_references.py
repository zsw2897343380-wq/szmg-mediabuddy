from types import SimpleNamespace

from fastapi import FastAPI
from fastapi.testclient import TestClient
from pytest import MonkeyPatch, mark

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


@mark.parametrize("kind", ["review", "dubbing"])
def test_business_source_keeps_identity(kind: str) -> None:
    app = FastAPI()
    references.mount_references(app)
    app.dependency_overrides[current_user] = lambda: SimpleNamespace(id=2)
    data = {"kind": kind, "title": "sample", "sourceId": "42", "fields": {"text": "body"}}
    with TestClient(app, headers={"Origin": "http://testserver"}) as client:
        route = "/extensions/media-buddy/references"
        assert client.post(route, json={**data, "kind": "library"}).status_code == 422
        grant = client.post(route, json=data).json()
        response = client.post(
            "/api/media-buddy/references/" + grant["id"], headers={"X-Media-Proof": grant["proof"]}
        )
        assert response.json() == data


def test_proxy_origin_and_cross_site_rejection() -> None:
    app = FastAPI()
    references.mount_references(app)
    route = "/extensions/media-buddy/references"
    data = {"kind": "hotspot", "title": "topic", "fields": {"heat": "5728"}}
    origin = "https://media.example"
    with TestClient(app, base_url="http://octop:8088") as client:

        def stage(**headers: str) -> int:
            return client.post(route, headers={"Origin": origin, **headers}, json=data).status_code

        assert stage() == 403
        assert (
            stage(
                **{
                    "X-Forwarded-Host": "media.example",
                    "X-Forwarded-Proto": "https",
                    "X-Forwarded-Port": "443",
                }
            )
            == 200
        )
        assert stage(Host="media.example") == 403
        assert stage(Host="media.example", **{"Sec-Fetch-Site": "same-origin"}) == 200
        assert stage(Host="media.example:8080", **{"Sec-Fetch-Site": "same-origin"}) == 403
        assert stage(Host="other.example", **{"Sec-Fetch-Site": "same-origin"}) == 403
        app.state.octop_server = SimpleNamespace(config=SimpleNamespace(public_base_url=origin))
        assert stage() == 200
        assert stage(**{"X-Forwarded-Proto": "http"}) == 200
        assert stage(**{"Sec-Fetch-Site": "cross-site"}) == 403
        assert stage(Origin="https://media.example.evil.test") == 403
