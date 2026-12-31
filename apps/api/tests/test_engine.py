import asyncio
import contextlib
import json
import os
import sys
from pathlib import Path

import pytest
from jsonschema import validate

from trace_harbor_api import engine
from trace_harbor_api.engine import EngineError, inspect_tree, run_command, validate_url


@pytest.mark.parametrize(
    "url",
    [
        "http://github.com/a/b",
        "https://github.com/a/b/",
        "https://github.com/a/b?x=1",
        "https://github.com/a/b#x",
        "https://github.com/a/b/tree/main",
        "file:///tmp/repo",
        "https://github.com.evil.test/a/b",
        "https://a@github.com/a/b",
        "https://github.com/a/..",
        "https://github.com/a/b\n",
        " https://github.com/a/b",
        "git@github.com:a/b",
    ],
)
def test_strict_public_github_url(url):
    with pytest.raises(EngineError, match="public GitHub"):
        validate_url(url)


def test_valid_url_does_not_accept_shell_arguments():
    assert validate_url("https://github.com/octocat/Hello-World") == ("octocat", "Hello-World")


def test_worker_environment_does_not_forward_credentials(tmp_path, monkeypatch):
    monkeypatch.setenv("GITHUB_TOKEN", "secret")
    monkeypatch.setenv("ANTHROPIC_API_KEY", "secret")
    monkeypatch.setenv("SSH_AUTH_SOCK", "/tmp/socket")
    env = engine.worker_environment(str(tmp_path))
    assert not {"GITHUB_TOKEN", "ANTHROPIC_API_KEY", "SSH_AUTH_SOCK"} & env.keys()
    assert env["HOME"] == str(tmp_path)
    assert env["TMPDIR"] == str(tmp_path)
    assert env["GIT_CONFIG_GLOBAL"] == os.devnull
    assert env["GIT_TERMINAL_PROMPT"] == "0"
    assert env["PYTHONPATH"] == str(Path(__file__).resolve().parents[1] / "src")


def test_tree_rejects_symlinks_and_excess_size(tmp_path, monkeypatch):
    (tmp_path / "unsafe").symlink_to("/etc/passwd")
    with pytest.raises(EngineError) as error:
        inspect_tree(tmp_path)
    assert error.value.code == "UNSAFE_SYMLINK"
    (tmp_path / "unsafe").unlink()
    (tmp_path / "large").write_bytes(b"x" * 100)
    monkeypatch.setattr(engine, "MAX_BYTES", 50)
    with pytest.raises(EngineError) as error:
        inspect_tree(tmp_path)
    assert error.value.code == "REPOSITORY_TOO_LARGE"


def test_subprocess_timeout_is_bounded(tmp_path):
    async def scenario():
        with pytest.raises(EngineError) as error:
            await run_command(
                [sys.executable, "-c", "import time; time.sleep(30)"], cwd=tmp_path, timeout=0.1
            )
        assert error.value.code == "TIMEOUT"

    asyncio.run(scenario())


def test_subprocess_output_limit_kills_child(tmp_path, monkeypatch):
    monkeypatch.setattr(engine, "MAX_CAPTURE_BYTES", 256)

    async def scenario():
        with pytest.raises(EngineError) as error:
            await run_command([sys.executable, "-c", "print('x' * 10000)"], cwd=tmp_path)
        assert error.value.code == "OUTPUT_LIMIT"

    asyncio.run(scenario())


def test_cancellation_stops_process_group(tmp_path):
    pid_file = tmp_path / "pid"
    child_file = tmp_path / "child"

    async def scenario():
        code = (
            "import os,subprocess,sys,time; "
            "child=subprocess.Popen([sys.executable,'-c','import time; time.sleep(30)']); "
            "open(sys.argv[2],'w').write(str(child.pid)); "
            "open(sys.argv[1],'w').write(str(os.getpid())); time.sleep(30)"
        )
        task = asyncio.create_task(
            run_command([sys.executable, "-c", code, str(pid_file), str(child_file)], cwd=tmp_path)
        )
        async with asyncio.timeout(3):
            while not pid_file.exists():
                await asyncio.sleep(0.01)
        pid = int(pid_file.read_text())
        task.cancel()
        with pytest.raises(asyncio.CancelledError):
            await task
        with pytest.raises(ProcessLookupError):
            os.kill(pid, 0)
        descendant = Path("/proc") / child_file.read_text() / "stat"
        # A killed grandchild can briefly be an init-owned zombie pending reaping.
        if descendant.exists():
            assert descendant.read_text().rsplit(")", 1)[1].split()[0] == "Z"

    asyncio.run(scenario())


def test_failed_clone_cleans_working_directory(tmp_path, monkeypatch):
    created = []

    async def fail_command(command, *, cwd, **kwargs):
        created.append(Path(cwd))
        raise EngineError("SUBPROCESS_FAILED", "Safe failure")

    monkeypatch.setattr(engine, "run_command", fail_command)

    async def progress(stage):
        assert stage == "clone"

    with pytest.raises(EngineError):
        asyncio.run(engine.analyze_repository("https://github.com/octocat/Hello-World", progress))
    assert created and not created[0].exists()


def test_resident_memory_limit_stops_entire_group(tmp_path, monkeypatch):
    monkeypatch.setattr(
        engine, "LIMIT_EXEC", engine.LIMIT_EXEC.replace("2 * 1024**3", "64 * 1024**2")
    )

    async def scenario():
        with pytest.raises(EngineError) as error:
            await run_command(
                [sys.executable, "-c", "import time; data=bytearray(128*1024**2); time.sleep(30)"],
                cwd=tmp_path,
                timeout=5,
            )
        assert error.value.code == "SUBPROCESS_FAILED"

    asyncio.run(scenario())


def test_cancellation_stops_mcp_export_process_group(tmp_path, monkeypatch):
    server = tmp_path / "synthetic-server"
    server.write_text(
        f"#!{sys.executable}\n"
        "import os, pathlib, subprocess, sys, time\n"
        "child = subprocess.Popen([sys.executable, '-c', 'import time; time.sleep(30)'])\n"
        "pathlib.Path('child.pid').write_text(str(child.pid))\n"
        "pathlib.Path('server.pid').write_text(str(os.getpid()))\n"
        "time.sleep(30)\n"
    )
    server.chmod(0o700)
    monkeypatch.setattr(engine, "engine_command", lambda: str(server))

    async def scenario():
        task = asyncio.create_task(engine.export_snapshot(tmp_path, {}, []))
        async with asyncio.timeout(5):
            while not (tmp_path / "server.pid").exists():
                await asyncio.sleep(0.01)
        task.cancel()
        with pytest.raises(asyncio.CancelledError):
            await task
        for filename in ("server.pid", "child.pid"):
            status = Path("/proc") / (tmp_path / filename).read_text() / "stat"
            if status.exists():
                assert status.read_text().rsplit(")", 1)[1].split()[0] == "Z"

    asyncio.run(scenario())


def test_export_unwraps_anyio_timeout_group(tmp_path, monkeypatch):
    class FakeSession:
        def __init__(self, read, write):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, exc_type, exc, tb):
            if exc is not None:
                raise ExceptionGroup("session", [exc]) from None

        async def initialize(self):
            return None

        async def call_tool(self, name, arguments):
            raise TimeoutError

    @contextlib.asynccontextmanager
    async def fake_stdio(*args, **kwargs):
        try:
            yield object(), object()
        except BaseException as exc:
            raise ExceptionGroup("stdio", [exc]) from None

    monkeypatch.setattr(engine, "engine_command", lambda: "forensic")
    monkeypatch.setattr(engine, "stdio_client", fake_stdio)
    monkeypatch.setattr(engine, "ClientSession", FakeSession)

    async def scenario():
        with pytest.raises(EngineError) as error:
            await engine.export_snapshot(tmp_path, {}, [])
        assert error.value.code == "TIMEOUT"
        assert "export" in error.value.message

    asyncio.run(scenario())


def test_export_unwraps_anyio_engine_error_group(tmp_path, monkeypatch):
    class FailingResult:
        isError = True
        content = []
        structuredContent = None

    class FakeSession:
        def __init__(self, read, write):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, exc_type, exc, tb):
            if exc is not None:
                raise ExceptionGroup("session", [exc]) from None

        async def initialize(self):
            return None

        async def call_tool(self, name, arguments):
            return FailingResult()

    @contextlib.asynccontextmanager
    async def fake_stdio(*args, **kwargs):
        try:
            yield object(), object()
        except BaseException as exc:
            raise ExceptionGroup("stdio", [exc]) from None

    monkeypatch.setattr(engine, "engine_command", lambda: "forensic")
    monkeypatch.setattr(engine, "stdio_client", fake_stdio)
    monkeypatch.setattr(engine, "ClientSession", FakeSession)

    async def scenario():
        with pytest.raises(EngineError) as error:
            await engine.export_snapshot(tmp_path, {}, [])
        assert error.value.code == "EXPORT_FAILED"

    asyncio.run(scenario())


def test_subprocess_home_is_private_and_removed(tmp_path):
    async def scenario():
        output = await run_command(
            [sys.executable, "-c", "from pathlib import Path; print(Path.home())"], cwd=tmp_path
        )
        worker_home = Path(output.decode().strip())
        assert worker_home != Path.home()
        assert worker_home.name.startswith("trace-harbor-home-")
        assert not worker_home.exists()

    asyncio.run(scenario())


@pytest.mark.engine
def test_real_engine_extracts_and_exports_public_contract(tmp_path, monkeypatch):
    """Exercise the installed engine and stdio MCP, including Ladybug's virtual mapping."""
    registry = Path.home() / ".deepdive" / "registry.json"
    registry_before = registry.read_bytes() if registry.exists() else None
    monkeypatch.setattr(engine, "MAX_RECENT_COMMITS", 1)
    (tmp_path / "main.py").write_text(
        'def greet(name):\n    return "Hello " + name\n\ndef main():\n    return greet("world")\n'
    )

    async def scenario():
        for args in (
            ["init", "-b", "main"],
            ["add", "main.py"],
            [
                "-c",
                "user.name=Synthetic Fixture",
                "-c",
                "user.email=fixture@example.invalid",
                "commit",
                "-m",
                "Add greeting",
            ],
        ):
            await run_command(["/usr/bin/git", *args], cwd=tmp_path)
        with (tmp_path / "main.py").open("a") as source:
            source.write("\n# Second authored fixture revision.\n")
        await run_command(["/usr/bin/git", "add", "main.py"], cwd=tmp_path)
        await run_command(
            [
                "/usr/bin/git",
                "-c",
                "user.name=Synthetic Fixture",
                "-c",
                "user.email=fixture@example.invalid",
                "commit",
                "-m",
                "Document greeting",
            ],
            cwd=tmp_path,
        )
        await run_command(
            [engine.engine_command(), "extract", str(tmp_path), "--workers", "1"],
            cwd=tmp_path,
            monitored_root=tmp_path,
        )
        sha = (
            (await run_command(["/usr/bin/git", "rev-parse", "HEAD"], cwd=tmp_path))
            .decode()
            .strip()
        )
        metadata = {
            "id": "",
            "url": "",
            "owner": "fixtures",
            "name": "worker-test",
            "defaultBranch": "main",
            "analyzedCommit": sha,
            "analyzedAt": "2026-12-27T00:00:00Z",
            "engineVersion": engine.ENGINE_VERSION,
            "origin": "fixture",
            "historyLimit": 1,
            "historyTruncated": False,
        }
        # ARCHITECTURE is an optional sixth output, not one of the five-report contract.
        (tmp_path / "docs/codebase/ARCHITECTURE.md").unlink()
        return await engine.export_snapshot(tmp_path, metadata, ["main.py"])

    snapshot = asyncio.run(scenario())
    assert snapshot["stats"] == {
        "supportedSourceFiles": 1,
        "sourceDefinitions": 2,
        "graphSymbolNodes": 3,
        "commits": 2,
        "languages": [{"name": "python", "count": 1}],
        "unsupportedFiles": 0,
    }
    assert snapshot["confidence"] == {"EXTRACTED": 8, "INFERRED": 0, "AMBIGUOUS": 0}
    assert snapshot["hotpaths"][0]["name"] == "greet"
    assert snapshot["hotpaths"][0]["callers"] == 1
    assert snapshot["files"][0]["history"]["busFactor"] == 1
    assert snapshot["files"][0]["history"]["authors"][0]["sharePercent"] == 100
    assert snapshot["archaeology"]["authors"] == []
    assert snapshot["archaeology"]["commitTotal"] == 2
    assert len(snapshot["archaeology"]["commits"]) == 1
    assert snapshot["archaeology"]["commits"][0]["filesTouchedCount"] == 1
    assert snapshot["archaeology"]["commitsTruncated"] is True
    assert len(snapshot["artifacts"]) == 5
    assert all(a["timestampSource"] == "wrapper_capture" for a in snapshot["artifacts"])
    assert "fixture@example.invalid" not in json.dumps(snapshot)
    root = Path(__file__).resolve().parents[3]
    validate(snapshot, json.loads((root / "packages/contracts/schema.json").read_text()))
    registry_after = registry.read_bytes() if registry.exists() else None
    assert registry_after == registry_before
