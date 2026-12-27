"""One disposable Linux namespace/cgroup per analysis; no app data or credentials mounted."""

from __future__ import annotations

import asyncio
import json
import os
import shutil
import signal
import sys
import uuid
from collections.abc import Awaitable, Callable
from pathlib import Path
from typing import Any

from .config import ROOT, Settings
from .engine import EngineError, worker_environment

MAX_RESULT_BYTES = 25 * 1024 * 1024
CACHE_MOUNT = "/opt/trace-harbor-parser-cache"


def require_runtime() -> None:
    if (
        sys.platform != "linux"
        or os.geteuid() == 0
        or not all(shutil.which(p) for p in ("bwrap", "systemd-run", "systemctl"))
    ):
        raise RuntimeError(
            "Linux isolation requires an unprivileged user, Bubblewrap and a systemd user manager"
        )


def sandbox_command(settings: Settings, unit: str, command: list[str]) -> list[str]:
    require_runtime()
    args = [
        "/usr/bin/systemd-run",
        "--user",
        "--scope",
        "--quiet",
        f"--unit={unit}",
        f"--property=MemoryMax={settings.worker_memory_mb}M",
        "--property=MemorySwapMax=0",
        f"--property=CPUQuota={settings.worker_cpu_percent}%",
        f"--property=TasksMax={settings.worker_tasks}",
        f"--property=RuntimeMaxSec={settings.worker_wall_seconds}s",
        "/usr/bin/bwrap",
        "--die-with-parent",
        "--unshare-user",
        "--unshare-pid",
        "--unshare-ipc",
        "--unshare-uts",
        "--cap-drop",
        "ALL",
        "--new-session",
        "--ro-bind",
        "/usr",
        "/usr",
    ]
    for path in ("/lib", "/lib64", "/bin", "/sbin"):
        if Path(path).is_symlink():
            args += ["--symlink", os.readlink(path), path]
        elif Path(path).exists():
            args += ["--ro-bind", path, path]
    # Exact trusted runtime/code mounts. No workspace root, database, .env, home or host /tmp.
    mounts = {
        Path(sys.prefix),
        Path(sys.base_prefix),
        ROOT / "apps/api/src",
        ROOT / "packages/contracts",
    }
    for runtime_path in sorted(mounts):
        if not str(runtime_path).startswith("/usr/"):
            args += ["--ro-bind", str(runtime_path), str(runtime_path)]
    # uv uses a stable minor-version symlink in the venv interpreter target.
    executable = Path(sys.executable)
    if executable.is_symlink():
        target = Path(os.readlink(executable))
        if target.is_absolute() and target.parent.parent != Path(sys.base_prefix):
            args += ["--ro-bind", sys.base_prefix, str(target.parent.parent)]
    for path in (
        "/etc/ssl/certs",
        "/etc/resolv.conf",
        "/etc/hosts",
        "/etc/nsswitch.conf",
        "/sys/fs/cgroup",
    ):
        if Path(path).exists():
            args += ["--ro-bind", path, path]
    args += [
        "--proc",
        "/proc",
        "--dev",
        "/dev",
        "--size",
        str(settings.worker_disk_mb * 1024**2),
        "--tmpfs",
        "/tmp",
        "--chdir",
        "/tmp",
        "--clearenv",
    ]
    cache_ready = settings.parser_cache_ready
    if cache_ready:
        args += ["--ro-bind", str(settings.parser_cache.resolve()), CACHE_MOUNT]
    for key, value in {
        **worker_environment("/tmp"),
        "PYTHONPATH": str(ROOT / "apps/api/src"),
    }.items():
        args += ["--setenv", key, value]
    if cache_ready:
        args += ["--setenv", "XDG_CACHE_HOME", CACHE_MOUNT]
    return [*args, "--", *command]


def manager_environment() -> dict[str, str]:
    # Only the launcher may contact the user's manager. Bubblewrap clears this again.
    return {"PATH": os.defpath, "XDG_RUNTIME_DIR": f"/run/user/{os.getuid()}", "LANG": "C.UTF-8"}


async def run_isolated(
    settings: Settings, url: str, progress: Callable[[str], Awaitable[None]]
) -> dict[str, Any]:
    unit = "trace-harbor-job-" + uuid.uuid4().hex
    try:
        args = sandbox_command(
            settings, unit, [sys.executable, "-m", "trace_harbor_api.worker_cli", url]
        )
    except RuntimeError as exc:
        raise EngineError(
            "SANDBOX_UNAVAILABLE",
            "The isolated worker is unavailable.",
            "Configure Bubblewrap and the systemd user manager.",
        ) from exc
    process = await asyncio.create_subprocess_exec(
        *args,
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.DEVNULL,
        stdin=asyncio.subprocess.DEVNULL,
        env=manager_environment(),
        start_new_session=True,
        limit=MAX_RESULT_BYTES + 4096,
    )
    result = None
    total = 0
    try:
        async with asyncio.timeout(settings.worker_wall_seconds + 5):
            assert process.stdout is not None
            while line := await process.stdout.readline():
                total += len(line)
                if total > MAX_RESULT_BYTES + 4096:
                    raise EngineError(
                        "RESULT_TOO_LARGE", "Analysis output exceeds the storage limit."
                    )
                event = json.loads(line)
                if not isinstance(event, dict):
                    raise ValueError("Worker event must be an object")
                if event.get("type") == "progress" and event.get("stage") in {
                    "clone",
                    "extract",
                    "export",
                }:
                    await progress(event["stage"])
                elif event.get("type") == "result" and result is None:
                    result = event["snapshot"]
                elif event.get("type") == "error":
                    raise EngineError(event["code"], event["message"], event.get("hint", ""))
                else:
                    raise ValueError("Unexpected worker event")
            code = await process.wait()
            if code or not isinstance(result, dict):
                raise EngineError(
                    "ISOLATED_WORKER_FAILED",
                    "Analysis stopped inside the resource sandbox.",
                    "The worker may have reached a resource limit; try a smaller repository.",
                )
            return result
    except TimeoutError as exc:
        raise EngineError("TIMEOUT", "Analysis exceeded the isolated worker time limit.") from exc
    except (ValueError, KeyError) as exc:
        raise EngineError(
            "INVALID_WORKER_OUTPUT", "The worker could not return valid results."
        ) from exc
    finally:
        # A PID namespace ends all descendants; stopping the cgroup is defense in depth.
        stop = await asyncio.create_subprocess_exec(
            "/usr/bin/systemctl",
            "--user",
            "stop",
            f"{unit}.scope",
            stdout=asyncio.subprocess.DEVNULL,
            stderr=asyncio.subprocess.DEVNULL,
            env=manager_environment(),
        )
        try:
            await asyncio.wait_for(stop.wait(), 5)
        except TimeoutError:
            stop.kill()
            await stop.wait()
        if process.returncode is None:
            try:
                os.killpg(process.pid, signal.SIGKILL)
            except ProcessLookupError:
                pass
        await process.wait()
