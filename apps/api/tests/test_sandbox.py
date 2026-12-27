"""Opt-in kernel-enforced sandbox checks. Only fixed test code runs, never repo code."""

import asyncio
import json
import os
import subprocess
import sys
import uuid

import pytest

from trace_harbor_api.config import ROOT, Settings
from trace_harbor_api.engine import EngineError
from trace_harbor_api.sandbox import manager_environment, run_isolated, sandbox_command

pytestmark = pytest.mark.sandbox


def probe(code, **limits):
    unit = "trace-harbor-test-" + uuid.uuid4().hex
    settings = Settings(local_mode=True, **limits)
    result = subprocess.run(
        sandbox_command(settings, unit, [sys.executable, "-c", code]),
        env=manager_environment(),
        text=True,
        capture_output=True,
        timeout=30,
    )
    return result


def test_private_mounts_environment_and_all_kernel_limits(tmp_path, monkeypatch):
    sentinel = tmp_path / "private-app-data"
    sentinel.write_text("must not be visible")
    monkeypatch.setenv("GITHUB_CLIENT_SECRET", "must-not-be-forwarded")
    code = f"""
import os,json
from pathlib import Path
relative=Path('/proc/self/cgroup').read_text().strip().split('::')[1].lstrip('/')
cgroup=Path('/sys/fs/cgroup') / relative
print(json.dumps({{
    'uid':os.geteuid(), 'private':Path({str(sentinel)!r}).exists(),
    'env':os.getenv('GITHUB_CLIENT_SECRET'),
    'appenv':Path({str(ROOT / "apps/api/.env")!r}).exists(),
    'memory':(cgroup/'memory.max').read_text().strip(),
    'swap':(cgroup/'memory.swap.max').read_text().strip(),
    'tasks':(cgroup/'pids.max').read_text().strip(),
    'cpu':(cgroup/'cpu.max').read_text().strip(),
    'tmp':os.statvfs('/tmp').f_blocks*os.statvfs('/tmp').f_frsize,
}}))
"""
    result = probe(
        code, worker_memory_mb=128, worker_disk_mb=16, worker_tasks=32, worker_cpu_percent=50
    )
    assert result.returncode == 0, result.stderr
    data = json.loads(result.stdout)
    assert data["uid"] == os.geteuid() != 0
    assert not data["private"] and not data["appenv"] and data["env"] is None
    assert data["memory"] == str(128 * 1024**2)
    assert data["swap"] == "0" and data["tasks"] == "32"
    quota, period = map(int, data["cpu"].split())
    assert quota / period == 0.5
    assert data["tmp"] == 16 * 1024**2


def test_disk_and_memory_limits_are_enforced_by_kernel():
    disk = probe(
        "import errno\ntry:\n f=open('/tmp/fill','wb'); "
        "f.write(b'x'*20*1024**2); f.flush()\nexcept OSError as e:\n "
        "assert e.errno==errno.ENOSPC; print('disk limited')",
        worker_disk_mb=16,
        worker_memory_mb=128,
    )
    assert disk.returncode == 0 and "disk limited" in disk.stdout
    memory = probe(
        "data=bytearray(256*1024**2); print('unexpected allocation')", worker_memory_mb=64
    )
    assert memory.returncode != 0 and "unexpected allocation" not in memory.stdout


def test_bounded_worker_returns_safe_invalid_url_failure():
    async def scenario():
        async def progress(_):
            raise AssertionError("Invalid URL must not start a clone")

        with pytest.raises(EngineError) as failure:
            await run_isolated(Settings(local_mode=True), "https://evil.invalid/repo", progress)
        assert failure.value.code == "INVALID_URL"

    asyncio.run(scenario())


def test_cancellation_removes_entire_worker_scope(monkeypatch):
    from trace_harbor_api import sandbox

    original = sandbox.sandbox_command
    units = []

    def sleeping(settings, unit, command):
        units.append(unit)
        return original(
            settings,
            unit,
            [
                sys.executable,
                "-c",
                "import subprocess,sys,time,json;"
                "subprocess.Popen([sys.executable,'-c','import time;time.sleep(60)'],"
                "start_new_session=True);"
                "print(json.dumps({'type':'progress','stage':'clone'}),flush=True);time.sleep(60)",
            ],
        )

    monkeypatch.setattr(sandbox, "sandbox_command", sleeping)

    async def scenario():
        started = asyncio.Event()

        async def progress(_):
            started.set()

        task = asyncio.create_task(
            run_isolated(
                Settings(local_mode=True), "https://github.com/octocat/Hello-World", progress
            )
        )
        await asyncio.wait_for(started.wait(), 15)
        task.cancel()
        with pytest.raises(asyncio.CancelledError):
            await task

    asyncio.run(scenario())
    assert units
    response = subprocess.run(
        [
            "/usr/bin/systemctl",
            "--user",
            "show",
            units[0] + ".scope",
            "-p",
            "ActiveState",
            "--value",
        ],
        capture_output=True,
        text=True,
    )
    assert response.stdout.strip() in {"inactive", "failed", ""}


def test_prewarmed_grammars_load_without_network_and_cache_is_read_only():
    settings = Settings(local_mode=True)
    if not settings.parser_cache_ready:
        pytest.skip("Run scripts/prewarm-parsers.py before parser acceptance")
    code = """
import errno
from tree_sitter_language_pack import get_parser
from pathlib import Path
for language in ['python','c','dart','swift','typescript','tsx','javascript','java','go','rust']:
    get_parser(language).parse('')
try:
    Path('/opt/trace-harbor-parser-cache/write-probe').write_text('blocked')
except OSError as error:
    assert error.errno == errno.EROFS
else:
    raise AssertionError('Parser cache must be read only')
print('offline parsers ready')
"""
    args = sandbox_command(
        settings, "trace-harbor-test-" + uuid.uuid4().hex, [sys.executable, "-c", code]
    )
    args.insert(args.index("/usr/bin/bwrap") + 1, "--unshare-net")
    result = subprocess.run(
        args, env=manager_environment(), text=True, capture_output=True, timeout=30
    )
    assert result.returncode == 0, result.stderr
    assert "offline parsers ready" in result.stdout
