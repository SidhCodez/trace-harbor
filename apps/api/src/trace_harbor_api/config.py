"""Environment-only configuration. Local testing never impersonates GitHub."""

import json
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
    worker_isolation: str = field(default_factory=lambda: env("WORKER_ISOLATION", "linux"))
    worker_memory_mb: int = field(default_factory=lambda: int(env("WORKER_MEMORY_MB", "2048")))
    worker_disk_mb: int = field(default_factory=lambda: int(env("WORKER_DISK_MB", "512")))
    worker_cpu_percent: int = field(default_factory=lambda: int(env("WORKER_CPU_PERCENT", "200")))
    worker_tasks: int = field(default_factory=lambda: int(env("WORKER_TASKS", "64")))
    worker_wall_seconds: int = field(default_factory=lambda: int(env("WORKER_WALL_SECONDS", "600")))
    parser_cache: Path = field(
        default_factory=lambda: Path(env("PARSER_CACHE", str(ROOT / ".local/parser-cache-1.8.1")))
    )
    testing: bool = False

    def __post_init__(self) -> None:
        if self.daily_jobs < 1:
            raise ValueError("DAILY_JOB_LIMIT must be positive")
        from urllib.parse import urlsplit

        origin, callback = urlsplit(self.frontend_url), urlsplit(self.callback_url)
        if (
            origin.scheme not in {"http", "https"}
            or not origin.hostname
            or origin.username
            or origin.password
            or origin.path not in {"", "/"}
            or origin.query
            or origin.fragment
        ):
            raise ValueError("FRONTEND_URL must be an HTTP(S) origin without a path or credentials")
        if (
            callback.scheme not in {"http", "https"}
            or not callback.hostname
            or callback.username
            or callback.password
            or callback.query
            or callback.fragment
        ):
            raise ValueError("GITHUB_CALLBACK_URL must be an HTTP(S) URL without credentials")
        if self.worker_isolation not in {"linux", "android", "local"}:
            raise ValueError("WORKER_ISOLATION must be linux, android or local")
        for value, minimum, maximum in [
            (self.worker_memory_mb, 64, 4096),
            (self.worker_disk_mb, 16, 1024),
            (self.worker_cpu_percent, 25, 400),
            (self.worker_tasks, 16, 256),
            (self.worker_wall_seconds, 10, 600),
        ]:
            if not minimum <= value <= maximum:
                raise ValueError("Worker resource limit is outside the supported range")

    def validate_deployment(self) -> None:
        from urllib.parse import urlsplit

        origin, callback = urlsplit(self.frontend_url), urlsplit(self.callback_url)
        if not self.local_mode and not self.testing:
            if (
                origin.scheme != "https"
                or callback.scheme != "https"
                or origin.netloc != callback.netloc
            ):
                raise ValueError(
                    "Hosted deployment requires same-origin HTTPS frontend and callback"
                )
            if self.worker_isolation not in {"linux", "android"}:
                raise ValueError("Hosted deployment requires Linux or Android worker isolation")
            if not self.parser_cache_ready:
                raise ValueError("Provision the pinned parser cache before hosted deployment")

    @property
    def parser_cache_ready(self) -> bool:
        try:
            metadata = json.loads((self.parser_cache / "ready.json").read_text())
            expected = {
                "version": "1.8.1",
                "languages": [
                    "python",
                    "c",
                    "dart",
                    "swift",
                    "typescript",
                    "tsx",
                    "javascript",
                    "java",
                    "go",
                    "rust",
                ],
            }
            return bool(metadata == expected)
        except (OSError, ValueError):
            return False

    @property
    def github_configured(self) -> bool:
        return bool(self.github_client_id and self.github_client_secret and self.session_secret)
