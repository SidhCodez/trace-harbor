"""Phone-compatible isolation checks; no Android runtime is required for orchestration tests."""

import asyncio
import json
import os
import sys
import time
from pathlib import Path

import pytest

from trace_harbor_api import sandbox
from trace_harbor_api.config import Settings
from trace_harbor_api.engine import EngineError


def ready_cache(path: Path) -> Path:
    path.mkdir()
    (path / "ready.json").write_text(
        json.dumps(
            {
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
        )
    )
    return path


def android_settings(tmp_path, **kwargs) -> Settings:
    cache = ready_cache(tmp_path / "cache")
    return Settings(local_mode=True, worker_isolation="android", parser_cache=cache, **kwargs)


def test_android_requires_hosted_parser_cache_and_real_android_runtime(tmp_path):
    hosted = Settings(
        frontend_url="https://example.org",
        callback_url="https://example.org/api/auth/github/callback",
        worker_isolation="android",
        parser_cache=ready_cache(tmp_path / "cache"),
    )
    hosted.validate_deployment()
    missing = Settings(
        frontend_url="https://example.org",
        callback_url="https://example.org/api/auth/github/callback",
        worker_isolation="android",
        parser_cache=tmp_path / "missing",
    )
    with pytest.raises(ValueError, match="parser cache"):
        missing.validate_deployment()
    if not Path("/system/build.prop").is_file():
        with pytest.raises(RuntimeError, match="Android PRoot"):
            sandbox.require_android_runtime()
    if os.geteuid() != 0:
        assert sandbox._kernel_uid() == os.getuid()


def test_android_environment_is_sanitized_and_keeps_limits_and_token(tmp_path, monkeypatch):
    monkeypatch.setenv("GITHUB_CLIENT_SECRET", "never-forward")
    settings = android_settings(
        tmp_path,
        worker_memory_mb=128,
        worker_wall_seconds=45,
        worker_tasks=24,
        worker_disk_mb=64,
    )
    token = "a" * 32
    env = sandbox.android_worker_environment(settings, str(tmp_path / "home"), token)
    assert "GITHUB_CLIENT_SECRET" not in env
    assert env["HOME"] == str(tmp_path / "home")
    assert env["TMPDIR"] == str(tmp_path / "home")
    assert env["TRACE_HARBOR_MEMORY_LIMIT_BYTES"] == str(128 * 1024**2)
    assert env["TRACE_HARBOR_PARSER_CACHE"] == str((tmp_path / "cache").resolve())
    assert env["TRACE_HARBOR_ANDROID_DB_SIZE"] == str(1024**3)
    assert env["TRACE_HARBOR_JOB_TOKEN"] == token
    assert f"max(running + tasks, {sandbox.ANDROID_TASK_FLOOR})" in sandbox.ANDROID_LIMIT_EXEC
    command = sandbox.android_worker_command(settings, "https://github.com/octocat/Hello-World")
    assert command[:2] == [sys.executable, "-c"]
    assert command[-5:] == [
        "45",
        str(64 * 1024**2),
        "256",
        "24",
        "https://github.com/octocat/Hello-World",
    ]
    bad = sandbox.android_worker_environment(
        Settings(local_mode=True, worker_isolation="android", parser_cache=tmp_path / "missing"),
        str(tmp_path / "home"),
        "not-a-token",
    )
    assert "TRACE_HARBOR_JOB_TOKEN" not in bad
    assert "TRACE_HARBOR_PARSER_CACHE" not in bad


def test_android_database_cap_patch_keeps_explicit_value(tmp_path, monkeypatch):
    from trace_harbor_api import android_compat

    class Database:
        def __init__(self, database_path=None, *, max_db_size=1 << 43):
            self.database_path = database_path
            self.max_db_size = max_db_size

    module = type(sys)("real_ladybug.database")
    module.Database = Database
    package = type(sys)("real_ladybug")
    package.database = module
    monkeypatch.setitem(sys.modules, "real_ladybug", package)
    monkeypatch.setitem(sys.modules, "real_ladybug.database", module)
    monkeypatch.setenv(android_compat.DATABASE_SIZE_ENV, str(1024**3))
    android_compat.apply_database_size_limit()
    assert Database("graph").max_db_size == 1024**3
    assert Database("graph", max_db_size=4096).max_db_size == 4096
    monkeypatch.delenv(android_compat.DATABASE_SIZE_ENV)
    from trace_harbor_api.engine import worker_environment

    assert "TRACE_HARBOR_ANDROID_DB_SIZE" not in worker_environment(str(tmp_path))
    monkeypatch.setenv(android_compat.DATABASE_SIZE_ENV, str(1024**3))
    assert worker_environment(str(tmp_path))["TRACE_HARBOR_ANDROID_DB_SIZE"] == str(1024**3)


def test_android_worker_result_cleans_descendants(tmp_path, monkeypatch):
    pid_file = tmp_path / "child.pid"
    script = (
        "import json,subprocess\n"
        "child=subprocess.Popen(['/bin/sleep','30'], start_new_session=True, "
        "stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)\n"
        f"open({str(pid_file)!r},'w').write(str(child.pid))\n"
        "print(json.dumps({'type':'progress','stage':'clone'}), flush=True)\n"
        "print(json.dumps({'type':'result','snapshot':{'ok':True}}), flush=True)\n"
    )
    settings = android_settings(tmp_path)
    stages = []

    async def scenario():
        async def progress(stage):
            stages.append(stage)

        return await sandbox.run_isolated(
            settings, "https://github.com/octocat/Hello-World", progress
        )

    monkeypatch.setattr(sandbox, "require_android_runtime", lambda: None)
    monkeypatch.setattr(
        sandbox, "android_worker_command", lambda _settings, _url: [sys.executable, "-c", script]
    )
    assert asyncio.run(scenario()) == {"ok": True}
    assert stages == ["clone"]
    pid = int(pid_file.read_text())
    status = Path(f"/proc/{pid}/stat")
    if status.exists():
        assert status.read_text().rsplit(")", 1)[1].split()[0] == "Z"


def test_android_cancellation_kills_worker_and_new_session_child(tmp_path, monkeypatch):
    pid_file = tmp_path / "child.pid"
    script = (
        "import json,subprocess,time\n"
        "child=subprocess.Popen(['/bin/sleep','30'], start_new_session=True)\n"
        f"open({str(pid_file)!r},'w').write(str(child.pid))\n"
        "print(json.dumps({'type':'progress','stage':'clone'}), flush=True)\n"
        "time.sleep(30)\n"
    )
    settings = android_settings(tmp_path)

    async def scenario():
        started = asyncio.Event()

        async def progress(_stage):
            started.set()

        task = asyncio.create_task(
            sandbox.run_isolated(settings, "https://github.com/octocat/Hello-World", progress)
        )
        await asyncio.wait_for(started.wait(), 10)
        assert pid_file.exists()
        task.cancel()
        with pytest.raises(asyncio.CancelledError):
            await task

    monkeypatch.setattr(sandbox, "require_android_runtime", lambda: None)
    monkeypatch.setattr(
        sandbox, "android_worker_command", lambda _settings, _url: [sys.executable, "-c", script]
    )
    asyncio.run(scenario())
    pid = int(pid_file.read_text())
    deadline = time.monotonic() + 3
    while time.monotonic() < deadline:
        status = Path(f"/proc/{pid}/stat")
        if not status.exists() or status.read_text().rsplit(")", 1)[1].split()[0] == "Z":
            break
        time.sleep(0.05)
    assert not status.exists() or status.read_text().rsplit(")", 1)[1].split()[0] == "Z"


def test_android_memory_disk_and_task_limits_kill_worker(tmp_path, monkeypatch):
    if not Path("/bin/sleep").exists():
        pytest.skip("sleep is required for the task-limit probe")

    memory_code = (
        "import json,time\n"
        "print(json.dumps({'type':'progress','stage':'clone'}), flush=True)\n"
        "data=bytearray(192*1024**2)\n"
        "time.sleep(30)\n"
    )
    disk_code = (
        "import json,os,time\n"
        "print(json.dumps({'type':'progress','stage':'clone'}), flush=True)\n"
        "open(os.path.join(os.environ['TMPDIR'],'large'),'wb').write(b'x'*(20*1024**2))\n"
        "time.sleep(30)\n"
    )
    task_code = (
        "import json,subprocess,time\n"
        "children=[subprocess.Popen(['/bin/sleep','30']) for _ in range(16)]\n"
        "print(json.dumps({'type':'progress','stage':'clone'}), flush=True)\n"
        "time.sleep(30)\n"
    )

    monkeypatch.setattr(sandbox, "require_android_runtime", lambda: None)

    async def scenario():
        for name, code, expected, limits in [
            ("memory", memory_code, "MEMORY_LIMIT", {"worker_memory_mb": 64}),
            ("disk", disk_code, "DISK_LIMIT", {"worker_disk_mb": 16}),
            ("task", task_code, "TASK_LIMIT", {"worker_tasks": 16}),
        ]:
            path = tmp_path / name
            path.mkdir()
            cache = ready_cache(path / "cache")
            settings = Settings(
                local_mode=True, worker_isolation="android", parser_cache=cache, **limits
            )
            monkeypatch.setattr(
                sandbox,
                "android_worker_command",
                lambda _settings, _url, code=code: [sys.executable, "-c", code],
            )
            with pytest.raises(EngineError) as error:
                await sandbox.run_isolated(
                    settings,
                    "https://github.com/octocat/Hello-World",
                    lambda _stage: asyncio.sleep(0),
                )
            assert error.value.code == expected

    asyncio.run(scenario())
