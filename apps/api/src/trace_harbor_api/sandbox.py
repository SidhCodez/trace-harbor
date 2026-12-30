"""One disposable Linux namespace/cgroup per analysis; no app data or credentials mounted."""

from __future__ import annotations

import asyncio
import contextlib
import json
import os
import re
import shutil
import signal
import stat
import sys
import tempfile
import uuid
from collections.abc import Awaitable, Callable
from pathlib import Path
from typing import Any

from .config import ROOT, Settings
from .engine import EngineError, worker_environment

MAX_RESULT_BYTES = 25 * 1024 * 1024
CACHE_MOUNT = "/opt/trace-harbor-parser-cache"

# Android/PRoot has no namespaces, cgroups or Bubblewrap. The Android app sandbox is the
# outer boundary; inside it drop to nobody where possible and enforce process/file limits.
# PRoot setuid is not a filesystem boundary; only trusted engine code runs in this process.
ANDROID_TASK_FLOOR = 1024
ANDROID_LIMIT_EXEC = f"""
import os, resource, sys
cpu, fsize, nofile, tasks, url = sys.argv[1:6]
cpu, fsize, nofile, tasks = int(cpu), int(fsize), int(nofile), int(tasks)
real_uid = None
try:
    with open('/proc/self/status') as source:
        for line in source:
            if line.startswith('Uid:'):
                real_uid = int(line.split()[1])
                break
except OSError:
    pass
tasks_limit = tasks
if real_uid is not None:
    running = 0
    for name in os.listdir('/proc'):
        if not name.isdigit():
            continue
        try:
            with open('/proc/' + name + '/status') as source:
                for line in source:
                    if line.startswith('Uid:') and int(line.split()[1]) == real_uid:
                        for info in source:
                            if info.startswith('Threads:'):
                                running += int(info.split()[1])
                                break
                        break
        except (OSError, ValueError):
            pass
    # Hidden host tasks share the real app UID; a small exact headroom can block worker threads.
    tasks_limit = max(running + tasks, {ANDROID_TASK_FLOOR})
for limit, value in (
    (resource.RLIMIT_CPU, cpu),
    (resource.RLIMIT_FSIZE, fsize),
    (resource.RLIMIT_NOFILE, nofile),
    (resource.RLIMIT_NPROC, tasks_limit),
    (resource.RLIMIT_CORE, 0),
):
    resource.setrlimit(limit, (value, value))
os.umask(0o077)
if os.geteuid() == 0:
    try:
        os.setgroups([])
    except OSError:
        pass
    os.setgid(65534)
    os.setuid(65534)
os.execv(sys.executable, [sys.executable, '-m', 'trace_harbor_api.worker_cli', url])
"""


def _kernel_uid() -> int | None:
    try:
        with open("/proc/self/status") as source:
            for line in source:
                if line.startswith("Uid:"):
                    return int(line.split()[1])
    except (OSError, ValueError, IndexError):
        pass
    return None


def require_runtime() -> None:
    if (
        sys.platform != "linux"
        or os.geteuid() == 0
        or not all(shutil.which(p) for p in ("bwrap", "systemd-run", "systemctl"))
    ):
        raise RuntimeError(
            "Linux isolation requires an unprivileged user, Bubblewrap and a systemd user manager"
        )


def require_android_runtime() -> None:
    if sys.platform != "linux" or not Path("/system/build.prop").is_file():
        raise RuntimeError("Android isolation requires the Android PRoot runtime")
    uid = _kernel_uid()
    if uid is None or uid == 0:
        raise RuntimeError("Android isolation requires an unprivileged Android app user")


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
        "TRACE_HARBOR_MEMORY_LIMIT_BYTES": str(settings.worker_memory_mb * 1024**2),
    }.items():
        args += ["--setenv", key, value]
    if cache_ready:
        args += ["--setenv", "XDG_CACHE_HOME", CACHE_MOUNT]
    return [*args, "--", *command]


def manager_environment() -> dict[str, str]:
    # Only the launcher may contact the user's manager. Bubblewrap clears this again.
    return {"PATH": os.defpath, "XDG_RUNTIME_DIR": f"/run/user/{os.getuid()}", "LANG": "C.UTF-8"}


def android_worker_command(settings: Settings, url: str) -> list[str]:
    return [
        sys.executable,
        "-c",
        ANDROID_LIMIT_EXEC,
        str(settings.worker_wall_seconds),
        str(settings.worker_disk_mb * 1024**2),
        "256",
        str(settings.worker_tasks),
        url,
    ]


def android_worker_environment(
    settings: Settings, worker_home: str, token: str
) -> dict[str, str]:
    env = {
        "HOME": worker_home,
        "TMPDIR": worker_home,
        "PATH": os.defpath,
        "LANG": "C.UTF-8",
        "LC_ALL": "C.UTF-8",
        "PYTHONUNBUFFERED": "1",
        "PYTHONDONTWRITEBYTECODE": "1",
        "PYTHONPATH": str(ROOT / "apps/api/src"),
        "TRACE_HARBOR_MEMORY_LIMIT_BYTES": str(settings.worker_memory_mb * 1024**2),
        # Android's arm64 loader rejects LadybugDB's 8 TiB virtual-memory reservation.
        "TRACE_HARBOR_ANDROID_DB_SIZE": str(1024**3),
    }
    if re.fullmatch(r"[0-9a-f]{32}", token):
        env["TRACE_HARBOR_JOB_TOKEN"] = token
    if settings.parser_cache_ready:
        env["TRACE_HARBOR_PARSER_CACHE"] = str(settings.parser_cache.resolve())
    return env


def _job_processes(token: str) -> list[tuple[int, int]]:
    marker = ("TRACE_HARBOR_JOB_TOKEN=" + token).encode()
    found: list[tuple[int, int]] = []
    try:
        entries = os.listdir("/proc")
    except OSError:
        return found
    for name in entries:
        if not name.isdigit():
            continue
        try:
            environment = Path(f"/proc/{name}/environ").read_bytes().split(b"\0")
        except OSError:
            continue
        if marker not in environment:
            continue
        rss = 0
        try:
            for line in Path(f"/proc/{name}/status").read_text().splitlines():
                if line.startswith("VmRSS:"):
                    rss = int(line.split()[1]) * 1024
                    break
        except (OSError, ValueError, IndexError):
            pass
        found.append((int(name), rss))
    return found


def _kill_job(token: str, root_pid: int) -> None:
    with contextlib.suppress(ProcessLookupError, PermissionError):
        os.killpg(root_pid, signal.SIGKILL)
    for _ in range(3):
        pids = [pid for pid, _ in _job_processes(token)]
        if not pids:
            break
        for pid in pids:
            with contextlib.suppress(ProcessLookupError, PermissionError):
                os.kill(pid, signal.SIGKILL)


def _directory_bytes(root: Path) -> int:
    total = 0
    for current, dirs, files in os.walk(root, followlinks=False):
        for name in dirs + files:
            try:
                info = os.lstat(os.path.join(current, name))
            except OSError:
                continue
            if stat.S_ISREG(info.st_mode):
                total += info.st_size
    return total


async def _monitor_android(
    settings: Settings,
    work_home: str,
    token: str,
    process: asyncio.subprocess.Process,
    errors: list[EngineError],
) -> None:
    memory_limit = settings.worker_memory_mb * 1024**2
    disk_limit = settings.worker_disk_mb * 1024**2
    while process.returncode is None:
        await asyncio.sleep(0.5)
        processes = await asyncio.to_thread(_job_processes, token)
        if len(processes) > settings.worker_tasks:
            errors.append(
                EngineError(
                    "TASK_LIMIT",
                    "Analysis exceeded the worker process limit.",
                    "Choose a smaller repository.",
                )
            )
            _kill_job(token, process.pid)
            return
        if sum(rss for _, rss in processes) > memory_limit:
            errors.append(
                EngineError(
                    "MEMORY_LIMIT",
                    "Analysis exceeded the worker memory limit.",
                    "Choose a smaller repository.",
                )
            )
            _kill_job(token, process.pid)
            return
        if await asyncio.to_thread(_directory_bytes, Path(work_home)) > disk_limit:
            errors.append(
                EngineError(
                    "DISK_LIMIT",
                    "Analysis exceeded the temporary disk limit.",
                    "Choose a smaller repository.",
                )
            )
            _kill_job(token, process.pid)
            return


async def _read_worker_events(
    process: asyncio.subprocess.Process, progress: Callable[[str], Awaitable[None]]
) -> dict[str, Any]:
    result = None
    total = 0
    assert process.stdout is not None
    while line := await process.stdout.readline():
        total += len(line)
        if total > MAX_RESULT_BYTES + 4096:
            raise EngineError("RESULT_TOO_LARGE", "Analysis output exceeds the storage limit.")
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


async def _run_android_isolated(
    settings: Settings, url: str, progress: Callable[[str], Awaitable[None]]
) -> dict[str, Any]:
    require_android_runtime()
    token = uuid.uuid4().hex
    with tempfile.TemporaryDirectory(prefix="trace-harbor-android-") as worker_home:
        process = await asyncio.create_subprocess_exec(
            *android_worker_command(settings, url),
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.DEVNULL,
            stdin=asyncio.subprocess.DEVNULL,
            env=android_worker_environment(settings, worker_home, token),
            start_new_session=True,
            limit=MAX_RESULT_BYTES + 4096,
        )
        errors: list[EngineError] = []
        monitor = asyncio.create_task(
            _monitor_android(settings, worker_home, token, process, errors)
        )
        try:
            try:
                async with asyncio.timeout(settings.worker_wall_seconds + 5):
                    result = await _read_worker_events(process, progress)
            except TimeoutError as exc:
                raise EngineError(
                    "TIMEOUT", "Analysis exceeded the isolated worker time limit."
                ) from exc
            except EngineError:
                if errors:
                    raise errors[0] from None
                raise
            except (ValueError, KeyError) as exc:
                if errors:
                    raise errors[0] from exc
                raise EngineError(
                    "INVALID_WORKER_OUTPUT", "The worker could not return valid results."
                ) from exc
            if errors:
                raise errors[0]
            return result
        finally:
            monitor.cancel()
            await asyncio.gather(monitor, return_exceptions=True)
            _kill_job(token, process.pid)
            if process.returncode is None:
                await process.wait()


async def run_isolated(
    settings: Settings, url: str, progress: Callable[[str], Awaitable[None]]
) -> dict[str, Any]:
    if settings.worker_isolation == "android":
        return await _run_android_isolated(settings, url, progress)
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
    try:
        try:
            async with asyncio.timeout(settings.worker_wall_seconds + 5):
                return await _read_worker_events(process, progress)
        except TimeoutError as exc:
            raise EngineError(
                "TIMEOUT", "Analysis exceeded the isolated worker time limit."
            ) from exc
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
