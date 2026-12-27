"""Security acceptance through real request/transaction interfaces; no external provider."""

from urllib.parse import parse_qs, urlsplit

import httpx
import pytest
from fastapi.testclient import TestClient
from test_platform import login, settings

from trace_harbor_api import auth as auth_module
from trace_harbor_api.auth import digest
from trace_harbor_api.config import Settings
from trace_harbor_api.main import create_app
from trace_harbor_api.store import LoginSession, OAuthState, Store, User


def oauth_app(tmp_path, monkeypatch, profile=None, token_status=200):
    configured = settings(
        tmp_path,
        github_client_id="test-client",
        github_client_secret="test-secret",
        session_secret="s" * 48,
    )
    calls = []

    def handler(request):
        calls.append(request)
        if request.url.path.endswith("/access_token"):
            return httpx.Response(token_status, json={"access_token": "provider-test-token"})
        if request.url.path == "/user":
            return httpx.Response(
                200,
                json=profile
                if profile is not None
                else {
                    "id": 42,
                    "login": "fixture-user",
                    "avatar_url": "https://evil.invalid/track",
                },
            )
        return httpx.Response(200, json=[])

    original = httpx.AsyncClient
    monkeypatch.setattr(
        auth_module.httpx,
        "AsyncClient",
        lambda **kwargs: original(transport=httpx.MockTransport(handler), **kwargs),
    )
    return create_app(configured), calls


def authorize(client):
    response = client.get("/auth/github", follow_redirects=False)
    assert response.status_code == 302
    query = parse_qs(urlsplit(response.headers["location"]).query)
    assert query["scope"] == ["read:user"]
    assert query["code_challenge_method"] == ["S256"]
    assert "httponly" in response.headers["set-cookie"].lower()
    return query["state"][0]


def test_oauth_consumes_state_rotates_session_and_stores_only_encrypted_token(
    tmp_path, monkeypatch
):
    app, calls = oauth_app(tmp_path, monkeypatch)
    with TestClient(app) as client:
        login(client)
        previous = digest(client.cookies["th_session"])
        state = authorize(client)
        response = client.get(
            "/auth/github/callback",
            params={"code": "test-code", "state": state},
            follow_redirects=False,
        )
        assert response.status_code == 302
        assert client.get("/session").json()["user"] == {
            "id": "github-42",
            "login": "fixture-user",
            "avatarUrl": None,
        }
        with app.state.store.session() as db:
            assert db.get(LoginSession, previous) is None
            assert db.get(OAuthState, digest(state)) is None
            assert db.get(User, "github-42").token != "provider-test-token"
        body = parse_qs(calls[0].content.decode())
        assert body["code_verifier"][0]
        assert calls[1].headers["Authorization"] == "Bearer provider-test-token"
        assert (
            client.get(
                "/auth/github/callback", params={"code": "test-code", "state": state}
            ).status_code
            == 400
        )
        assert len(calls) == 2
        assert client.post("/auth/logout", json={}).status_code == 200
        assert client.get("/session").json()["user"] is None


@pytest.mark.parametrize(
    "profile",
    [
        {},
        [],
        {"id": True, "login": "safe"},
        {"id": 12, "login": "../user"},
        {"id": "oops", "login": "safe"},
    ],
)
def test_invalid_provider_profile_never_creates_session(tmp_path, monkeypatch, profile):
    app, _ = oauth_app(tmp_path, monkeypatch, profile=profile)
    with TestClient(app) as client:
        state = authorize(client)
        response = client.get("/auth/github/callback", params={"state": state, "code": "test"})
        assert response.status_code == 502
        assert client.get("/session").json()["user"] is None


def test_oauth_state_is_bound_to_browser_and_denial_does_not_leak_provider_body(
    tmp_path, monkeypatch
):
    app, calls = oauth_app(tmp_path, monkeypatch, token_status=503)
    with TestClient(app) as owner:
        state = authorize(owner)
        stranger = TestClient(app)
        assert (
            stranger.get(
                "/auth/github/callback", params={"state": state, "code": "test"}
            ).status_code
            == 400
        )
        assert not calls
        response = owner.get("/auth/github/callback", params={"state": state, "code": "test"})
        assert response.status_code == 502
        assert "provider-test-token" not in response.text
        assert owner.get("/session").json()["user"] is None


def test_second_runtime_cannot_recover_or_consume_first_process_jobs(tmp_path):
    configured = settings(tmp_path)
    app = create_app(configured)
    with TestClient(app) as owner:
        login(owner)
        with pytest.raises(RuntimeError, match="Another Trace Harbor"):
            with TestClient(create_app(configured)):
                pass
        assert owner.get("/session").json()["user"] is not None
    with TestClient(create_app(configured)) as restarted:
        assert restarted.get("/health").status_code == 200


def test_sqlite_foreign_keys_reject_orphan_sessions(tmp_path):
    from sqlalchemy.exc import IntegrityError

    store = Store(settings(tmp_path).database_url)
    store.initialize()
    with pytest.raises(IntegrityError):
        with store.sessions.begin() as db:
            db.add(LoginSession(digest="x", user_id="missing", expires=1))
    store.engine.dispose()


def test_host_guard_read_rate_limit_and_cache_isolation(tmp_path):
    with TestClient(create_app(settings(tmp_path))) as owner:
        assert owner.get("/health", headers={"Host": "evil.invalid"}).status_code == 400
        login(owner)
        repo = owner.post("/demo", json={}).json()["repoId"]
        base = f"/repo/{repo}/summary"
        response = owner.get(base)
        assert response.headers["x-frame-options"] == "DENY"
        assert response.headers["x-content-type-options"] == "nosniff"
        assert "private" in response.headers["cache-control"]
        assert (
            owner.get(base, headers={"If-None-Match": response.headers["etag"]}).status_code == 304
        )
        stranger = TestClient(owner.app)
        login(stranger)
        assert (
            stranger.get(base, headers={"If-None-Match": response.headers["etag"]}).status_code
            == 404
        )
        statuses = [owner.get("/jobs/recent").status_code for _ in range(242)]
        assert 429 in statuses
        limited = owner.get("/jobs/recent")
        assert limited.headers["retry-after"] == "60"


@pytest.mark.parametrize(
    "kwargs",
    [
        {"frontend_url": "https://example.org/path"},
        {"frontend_url": "https://name:password@example.org"},
        {"worker_isolation": "unknown"},
        {"worker_memory_mb": 1},
        {"worker_disk_mb": 10000},
    ],
)
def test_invalid_configuration_fails_closed(kwargs):
    with pytest.raises(ValueError):
        Settings(local_mode=True, **kwargs)


def test_hosted_settings_require_https_and_isolation():
    with pytest.raises(ValueError, match="HTTPS"):
        Settings(local_mode=False).validate_deployment()
    with pytest.raises(ValueError, match="Linux"):
        Settings(
            frontend_url="https://example.org",
            callback_url="https://example.org/api/auth/github/callback",
            worker_isolation="local",
        ).validate_deployment()


def test_hosted_startup_requires_versioned_parser_cache(tmp_path):
    configured = Settings(
        frontend_url="https://example.org",
        callback_url="https://example.org/api/auth/github/callback",
        parser_cache=tmp_path / "missing",
    )
    with pytest.raises(ValueError, match="parser cache"):
        configured.validate_deployment()


@pytest.mark.parametrize("count", [None, -1, True, "4"])
def test_invalid_provider_repository_count_is_a_safe_error(tmp_path, monkeypatch, count):
    app, _ = oauth_app(
        tmp_path, monkeypatch, profile={"id": 42, "login": "fixture-user", "public_repos": count}
    )
    with TestClient(app) as client:
        state = authorize(client)
        assert (
            client.get(
                "/auth/github/callback",
                params={"code": "test-code", "state": state},
                follow_redirects=False,
            ).status_code
            == 302
        )
        response = client.get("/github/repos")
        assert response.status_code == 502
        assert response.json()["error"]["code"] == "GITHUB_UNAVAILABLE"
