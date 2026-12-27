"""Environment-only configuration. Local testing never impersonates GitHub."""

import os
from dataclasses import dataclass, field
from pathlib import Path

ROOT = Path(__file__).resolve().parents[4]


def env(name: str, default: str = "") -> str:
    return os.getenv(name, "").strip() or default


@dataclass(frozen=True)
class Settings:
    database_url: str = field(
        default_factory=lambda: env(
            "DATABASE_URL", f"sqlite:///{ROOT / '.local/trace-harbor.sqlite3'}"
        )
    )
    local_mode: bool = field(default_factory=lambda: env("LOCAL_MODE", "false").lower() == "true")
    frontend_url: str = field(default_factory=lambda: env("FRONTEND_URL", "http://localhost:5173"))
    callback_url: str = field(
        default_factory=lambda: env(
            "GITHUB_CALLBACK_URL", "http://localhost:5173/api/auth/github/callback"
        )
    )
    github_client_id: str = field(default_factory=lambda: env("GITHUB_CLIENT_ID"))
    github_client_secret: str = field(default_factory=lambda: env("GITHUB_CLIENT_SECRET"))
    session_secret: str = field(default_factory=lambda: env("SESSION_SECRET"))
    daily_jobs: int = field(default_factory=lambda: int(env("DAILY_JOB_LIMIT", "5")))
    testing: bool = False

    def __post_init__(self) -> None:
        if self.daily_jobs < 1:
            raise ValueError("DAILY_JOB_LIMIT must be positive")
        if not self.frontend_url.startswith(("http://", "https://")):
            raise ValueError("FRONTEND_URL must be an HTTP(S) origin")

    @property
    def github_configured(self) -> bool:
        return bool(self.github_client_id and self.github_client_secret and self.session_secret)
