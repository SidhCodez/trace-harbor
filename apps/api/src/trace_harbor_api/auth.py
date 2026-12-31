"""GitHub OAuth and explicit development-only sessions, never repo credentials."""

import base64
import hashlib
import ipaddress
import re
import secrets
import time
from collections import defaultdict, deque
from typing import Any
from urllib.parse import urlencode, urlsplit

import httpx
from cryptography.fernet import Fernet, InvalidToken
from fastapi import Request, Response
from sqlalchemy import delete

from .config import Settings
from .errors import ApiError
from .snapshot import safe_text
from .store import LoginSession, OAuthState, Store, User

COOKIE = "th_session"
STATE_COOKIE = "th_oauth_state"
SESSION_AGE = 60 * 60 * 24 * 7


def digest(value: str) -> str:
    return hashlib.sha256(value.encode()).hexdigest()


class Auth:
    def __init__(self, settings: Settings, store: Store) -> None:
        self.settings = settings
        self.store = store
        key = hashlib.sha256(
            (settings.session_secret or secrets.token_urlsafe(48)).encode()
        ).digest()
        self.cipher = Fernet(base64.urlsafe_b64encode(key))
        self.requests: dict[str, deque[float]] = defaultdict(deque)

    def local_allowed(self, request: Request) -> bool:
        if not self.settings.local_mode:
            return False
        if self.settings.testing and request.client and request.client.host == "testclient":
            return True
        host = request.url.hostname
        if host not in {"localhost", "127.0.0.1", "::1"}:
            return False
        try:
            return bool(request.client and ipaddress.ip_address(request.client.host).is_loopback)
        except ValueError:
            return False

    def current_user(self, request: Request, required: bool = True) -> User | None:
        token = request.cookies.get(COOKIE)
        if token:
            with self.store.session() as db:
                row = db.get(LoginSession, digest(token))
                if row and row.expires > time.time():
                    user = db.get(User, row.user_id)
                    if user and (user.provider != "local" or self.local_allowed(request)):
                        return user
        if required:
            raise ApiError(401, "SIGN_IN_REQUIRED", "Sign in to continue.")
        return None

    def session_payload(self, request: Request, user: User | None = None) -> dict[str, Any]:
        if user is None:
            user = self.current_user(request, required=False)
        return {
            "user": {"id": user.id, "login": user.login, "avatarUrl": user.avatar}
            if user
            else None,
            "githubConfigured": self.settings.github_configured,
            "localMode": self.local_allowed(request),
        }

    def set_session(self, response: Response, user: User) -> None:
        token = secrets.token_urlsafe(32)
        with self.store.sessions.begin() as db:
            db.add(
                LoginSession(
                    digest=digest(token), user_id=user.id, expires=time.time() + SESSION_AGE
                )
            )
        response.set_cookie(
            COOKIE,
            token,
            max_age=SESSION_AGE,
            httponly=True,
            samesite="lax",
            secure=not self.settings.local_mode,
            path="/",
        )

    def rate_limit(self, key: str, limit: int = 10) -> None:
        now = time.monotonic()
        times = self.requests[key]
        while times and times[0] < now - 60:
            times.popleft()
        if len(times) >= limit:
            raise ApiError(429, "RATE_LIMITED", "Too many requests.", "Wait one minute and retry.")
        times.append(now)
        if len(self.requests) > 10_000:
            for old_key in list(self.requests):
                if self.requests[old_key] and self.requests[old_key][-1] < now - 60:
                    del self.requests[old_key]

    def clear_session(self, request: Request, response: Response) -> None:
        token = request.cookies.get(COOKIE, "")
        with self.store.sessions.begin() as db:
            db.execute(delete(LoginSession).where(LoginSession.digest == digest(token)))
        response.delete_cookie(COOKIE, path="/")

    def local_login(self, request: Request, response: Response) -> dict[str, Any]:
        if not self.local_allowed(request):
            raise ApiError(404, "NOT_FOUND", "This action is unavailable.")
        self.rate_limit(f"local:{request.client.host if request.client else 'unknown'}")
        user = self.current_user(request, required=False)
        if user is None:
            user = User(
                id=f"local-{secrets.token_hex(16)}",
                login="Local tester",
                avatar=None,
                provider="local",
                token=None,
            )
            with self.store.sessions.begin() as db:
                db.add(user)
            self.set_session(response, user)
        return self.session_payload(request, user)

    def begin_oauth(self, response: Response) -> str:
        if not self.settings.github_configured:
            raise ApiError(503, "GITHUB_NOT_CONFIGURED", "GitHub sign-in is not configured.")
        state, verifier = secrets.token_urlsafe(32), secrets.token_urlsafe(48)
        with self.store.sessions.begin() as db:
            db.execute(delete(OAuthState).where(OAuthState.expires < time.time()))
            db.add(OAuthState(digest=digest(state), expires=time.time() + 600, verifier=verifier))
        response.set_cookie(
            STATE_COOKIE,
            state,
            max_age=600,
            httponly=True,
            samesite="lax",
            secure=not self.settings.local_mode,
            path="/",
        )
        challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).rstrip(
            b"="
        )
        return "https://github.com/login/oauth/authorize?" + urlencode(
            {
                "client_id": self.settings.github_client_id,
                "redirect_uri": self.settings.callback_url,
                "scope": "read:user",
                "state": state,
                "code_challenge": challenge.decode(),
                "code_challenge_method": "S256",
            }
        )

    async def finish_oauth(self, request: Request, code: str, state: str) -> User:
        cookie = request.cookies.get(STATE_COOKIE, "")
        if (
            not self.settings.github_configured
            or not cookie
            or not re.fullmatch(r"[A-Za-z0-9_-]{43}", state)
            or not secrets.compare_digest(cookie, state)
        ):
            raise ApiError(400, "INVALID_OAUTH_STATE", "Sign-in expired or could not be verified.")
        with self.store.lock, self.store.sessions.begin() as db:
            verifier = db.scalar(
                delete(OAuthState)
                .where(OAuthState.digest == digest(state), OAuthState.expires >= time.time())
                .returning(OAuthState.verifier)
            )
            if verifier is None:
                raise ApiError(400, "INVALID_OAUTH_STATE", "Sign-in expired. Start sign-in again.")
        try:
            async with httpx.AsyncClient(timeout=15, follow_redirects=False) as client:
                token_response = await client.post(
                    "https://github.com/login/oauth/access_token",
                    headers={"Accept": "application/json"},
                    data={
                        "client_id": self.settings.github_client_id,
                        "client_secret": self.settings.github_client_secret,
                        "code": code,
                        "redirect_uri": self.settings.callback_url,
                        "code_verifier": verifier,
                    },
                )
                token_response.raise_for_status()
                token_payload = token_response.json()
                token = (
                    token_payload.get("access_token") if isinstance(token_payload, dict) else None
                )
                if not isinstance(token, str) or not token:
                    raise ApiError(400, "OAUTH_DENIED", "GitHub did not authorize sign-in.")
                profile_response = await client.get(
                    "https://api.github.com/user", headers=self.github_headers(token)
                )
                profile_response.raise_for_status()
                profile = profile_response.json()
        except (httpx.HTTPError, ValueError, KeyError) as exc:
            raise ApiError(502, "GITHUB_UNAVAILABLE", "GitHub sign-in could not finish.") from exc
        if (
            not isinstance(profile, dict)
            or not isinstance(profile.get("id"), int)
            or isinstance(profile["id"], bool)
            or profile["id"] <= 0
            or not isinstance(profile.get("login"), str)
            or not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9-]{0,38}", profile["login"])
        ):
            raise ApiError(502, "GITHUB_UNAVAILABLE", "GitHub returned an invalid profile.")
        user_id = f"github-{profile['id']}"
        avatar = profile.get("avatar_url")
        if not isinstance(avatar, str) or not avatar.startswith(
            "https://avatars.githubusercontent.com/"
        ):
            avatar = None
        user = User(
            id=user_id,
            login=str(profile["login"])[:100],
            avatar=avatar,
            provider="github",
            token=self.cipher.encrypt(token.encode()).decode(),
        )
        with self.store.sessions.begin() as db:
            db.merge(user)
        return user

    @staticmethod
    def github_headers(token: str) -> dict[str, str]:
        return {"Authorization": f"Bearer {token}", "Accept": "application/vnd.github+json"}

    async def github_repositories(
        self, user: User, page: int, page_size: int, search: str = ""
    ) -> dict[str, Any]:
        if user.provider != "github" or not user.token:
            raise ApiError(
                409,
                "GITHUB_SIGN_IN_REQUIRED",
                "Sign in with GitHub to list your public repositories.",
            )
        try:
            token = self.cipher.decrypt(user.token.encode()).decode()
        except InvalidToken as exc:
            raise ApiError(401, "GITHUB_SESSION_EXPIRED", "Sign in to GitHub again.") from exc
        try:
            async with httpx.AsyncClient(timeout=15, follow_redirects=False) as client:
                headers = self.github_headers(token)
                profile = await client.get("https://api.github.com/user", headers=headers)
                profile.raise_for_status()
                if search.strip():
                    result = await client.get(
                        "https://api.github.com/search/repositories",
                        headers=headers,
                        params={
                            "q": f"user:{user.login} {search.strip()}",
                            "sort": "updated",
                            "order": "desc",
                            "per_page": page_size,
                            "page": page,
                        },
                    )
                else:
                    result = await client.get(
                        f"https://api.github.com/users/{user.login}/repos",
                        headers=headers,
                        params={
                            "type": "owner",
                            "sort": "updated",
                            "per_page": page_size,
                            "page": page,
                        },
                    )
                result.raise_for_status()
                payload = result.json()
                rows = payload.get("items", []) if search.strip() else payload
                profile_data = profile.json()
                if isinstance(profile_data, dict):
                    total = (
                        payload.get("total_count")
                        if search.strip()
                        else profile_data.get("public_repos")
                    )
                else:
                    total = None
                if type(total) is not int or total < 0:
                    raise ValueError("Invalid public repository count")
        except httpx.HTTPStatusError as exc:
            if exc.response.status_code == 401:
                raise ApiError(401, "GITHUB_SESSION_EXPIRED", "Sign in to GitHub again.") from exc
            raise ApiError(
                502, "GITHUB_UNAVAILABLE", "GitHub repositories are unavailable."
            ) from exc
        except (httpx.HTTPError, ValueError) as exc:
            raise ApiError(
                502, "GITHUB_UNAVAILABLE", "GitHub repositories are unavailable."
            ) from exc
        if not isinstance(rows, list) or any(not isinstance(row, dict) for row in rows):
            raise ApiError(502, "GITHUB_UNAVAILABLE", "GitHub repositories are unavailable.")
        return {
            "items": [
                {
                    "id": str(row["id"]),
                    "name": row["name"],
                    "fullName": row["full_name"],
                    "url": row["html_url"],
                    "description": safe_text(row.get("description"))
                    if row.get("description")
                    else None,
                }
                for row in rows
                if not row.get("private")
                and isinstance(row.get("id"), int)
                and isinstance(row.get("name"), str)
                and isinstance(row.get("full_name"), str)
                and isinstance(row.get("html_url"), str)
                and re.fullmatch(
                    r"https://github\.com/[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+", row["html_url"]
                )
            ],
            "total": total,
            "page": page,
            "pageSize": page_size,
        }

    def verify_mutation(self, request: Request) -> None:
        if request.method not in {"POST", "PUT", "PATCH", "DELETE"}:
            return
        if request.headers.get("content-type", "").split(";", 1)[0] != "application/json":
            raise ApiError(415, "JSON_REQUIRED", "Send requests as application/json.")
        origin = request.headers.get("origin")
        allowed = {self.settings.frontend_url.rstrip("/")}
        if self.settings.local_mode:
            allowed.update({"http://localhost:5173", "http://127.0.0.1:5173"})
        if origin and origin.rstrip("/") not in allowed:
            raise ApiError(403, "ORIGIN_REJECTED", "This request origin is not allowed.")
        # fetch-site is supplied by browsers and provides defense for missing Origin.
        if request.headers.get("sec-fetch-site") == "cross-site":
            raise ApiError(403, "ORIGIN_REJECTED", "Cross-site requests are not allowed.")
        if urlsplit(self.settings.frontend_url).scheme == "https" and not self.settings.local_mode:
            if request.url.scheme != "https":
                raise ApiError(400, "HTTPS_REQUIRED", "Use the secure application URL.")
