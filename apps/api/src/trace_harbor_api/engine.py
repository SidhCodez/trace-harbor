"""Bounded worker-only integration with the repo-clone public CLI/MCP contract."""

from __future__ import annotations

import asyncio
import contextlib
import json
import os
import re
import shutil
import signal
import sys
import tempfile
from collections.abc import Awaitable, Callable
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from mcp import ClientSession, StdioServerParameters
from mcp.client.stdio import stdio_client

from .artifacts import ARTIFACT_NAMES, capture_shims, existing_shims
from .config import ROOT
from .snapshot import (
    REQUIRED_ARTIFACTS,
    TAGS,
    build_snapshot,
    safe_text,
    zero_counts,
)

ENGINE_VERSION = "0.10.0"
HISTORY_LIMIT = 100
MAX_FILES = 2000
MAX_BYTES = 128 * 1024 * 1024
MAX_WORK_BYTES = 512 * 1024 * 1024
MAX_NODES = 5000
MAX_EDGES = 20000
MAX_HISTORY_FILES = 100
MAX_RECENT_COMMITS = 1000
MAX_ARTIFACT_BYTES = 2 * 1024 * 1024
MAX_CAPTURE_BYTES = 2 * 1024 * 1024
WALL_SECONDS = 300
URL_PATTERN = re.compile(
    json.loads((ROOT / "packages/contracts/schema.json").read_text())["$defs"]["AnalyzeRequest"][
        "properties"
    ]["url"]["pattern"]
)
# This wrapper only executes trusted installed commands; arguments never enter a shell.
LIMIT_EXEC = """
import os, resource, signal, sys, time
resource.setrlimit(resource.RLIMIT_CPU, (180, 180))
resource.setrlimit(resource.RLIMIT_FSIZE, (256 * 1024**2, 256 * 1024**2))
resource.setrlimit(resource.RLIMIT_NOFILE, (256, 256))
resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
os.umask(0o077)
memory_limit = int(os.environ.get('TRACE_HARBOR_MEMORY_LIMIT_BYTES', 2 * 1024**3))
# Ladybug reserves 8 TiB of virtual address space even for tiny graphs. An
# RLIMIT_AS cap prevents startup, so watch resident memory for the whole group.
# Deployment must also impose a hard cgroup/container memory ceiling.
parent = os.getpid()
group = os.getpgrp()
if os.fork() == 0:
    for fd in (0, 1, 2):
        os.close(fd)
    page_size = os.sysconf('SC_PAGE_SIZE')
    while os.getppid() == parent:
        resident = 0
        for entry in os.scandir('/proc'):
            if not entry.name.isdigit():
                continue
            try:
                with open(entry.path + '/stat') as source:
                    fields = source.read().rsplit(')', 1)[1].split()
                if int(fields[2]) == group:
                    resident += int(fields[21]) * page_size
            except (FileNotFoundError, ProcessLookupError, PermissionError):
                continue
        if resident > memory_limit:
            os.killpg(group, signal.SIGKILL)
        time.sleep(0.1)
    os._exit(0)
os.execv(sys.argv[1], sys.argv[1:])
"""


class EngineError(Exception):
    def __init__(self, code: str, message: str, hint: str = "") -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.hint = hint


def _leaf_exceptions(error: BaseException) -> list[BaseException]:
    if isinstance(error, BaseExceptionGroup):
        leaves: list[BaseException] = []
        for child in error.exceptions:
            leaves.extend(_leaf_exceptions(child))
        return leaves
    return [error]


def validate_url(url: str) -> tuple[str, str]:
    match = URL_PATTERN.fullmatch(url)
    if not match:
        raise EngineError(
            "INVALID_URL",
            "Enter a public GitHub repository URL.",
            "Use https://github.com/owner/repo without query strings or extra paths.",
        )
    return match[1], match[2]


def worker_environment(worker_home: str) -> dict[str, str]:
    """Do not propagate OAuth, cloud, SSH-agent or LLM credentials into analysis."""
    parser_cache = Path(
        os.getenv("TRACE_HARBOR_PARSER_CACHE", "/opt/trace-harbor-parser-cache")
    )
    env = {
        "HOME": worker_home,
        "XDG_CACHE_HOME": str(parser_cache)
        if (parser_cache / "ready.json").is_file()
        else worker_home,
        "TMPDIR": worker_home,
        "PATH": os.defpath,
        "LANG": "C.UTF-8",
        "LC_ALL": "C.UTF-8",
        "PYTHONUNBUFFERED": "1",
        "PYTHONDONTWRITEBYTECODE": "1",
        "PYTHONPATH": str(ROOT / "apps/api/src"),
        "GIT_CONFIG_NOSYSTEM": "1",
        "GIT_CONFIG_GLOBAL": os.devnull,
        "GIT_TERMINAL_PROMPT": "0",
        "GIT_ASKPASS": "/bin/false",
        "GIT_LFS_SKIP_SMUDGE": "1",
        "NO_COLOR": "1",
        "OPENBLAS_NUM_THREADS": "1",
        "OMP_NUM_THREADS": "1",
    }
    memory_limit = os.getenv("TRACE_HARBOR_MEMORY_LIMIT_BYTES", "")
    if memory_limit.isdigit():
        env["TRACE_HARBOR_MEMORY_LIMIT_BYTES"] = memory_limit
    database_limit = os.getenv("TRACE_HARBOR_ANDROID_DB_SIZE", "")
    if database_limit.isdigit() and int(database_limit) > 0:
        env["TRACE_HARBOR_ANDROID_DB_SIZE"] = database_limit
    token = os.getenv("TRACE_HARBOR_JOB_TOKEN", "")
    if re.fullmatch(r"[0-9a-f]{32}", token):
        env["TRACE_HARBOR_JOB_TOKEN"] = token
    return env


def inspect_tree(root: Path, *, work_tree: bool = False) -> list[str]:
    """Reject all symlinks; applying a stricter policy avoids following repository paths."""
    if not root.exists():
        return []
    total = 0
    inventory: list[str] = []
    count = 0
    for current, dirs, files in os.walk(root, followlinks=False):
        directory = Path(current)
        for name in dirs + files:
            path = directory / name
            if path.is_symlink():
                raise EngineError(
                    "UNSAFE_SYMLINK", "Repositories containing symlinks are unsupported."
                )
        for name in files:
            path = directory / name
            try:
                size = path.stat().st_size
            except FileNotFoundError:  # Git can atomically rename pack files while cloning.
                continue
            total += size
            if total > (MAX_WORK_BYTES if work_tree else MAX_BYTES):
                raise EngineError(
                    "REPOSITORY_TOO_LARGE",
                    "Repository exceeded the disk limit.",
                    "Choose a smaller public repository.",
                )
            relative = path.relative_to(root)
            if relative.parts[0] != ".git":
                count += 1
                if count > MAX_FILES + (100 if work_tree else 0):
                    raise EngineError("TOO_MANY_FILES", "Repository exceeded the file-count limit.")
                inventory.append(relative.as_posix())
    return sorted(inventory)


async def run_command(
    command: list[str],
    *,
    cwd: Path,
    monitored_root: Path | None = None,
    timeout: float = WALL_SECONDS,
) -> bytes:
    """Bound output and resource use, terminate the entire group on failure/cancellation."""
    if sys.platform != "linux" or os.geteuid() == 0:
        raise EngineError("WORKER_ISOLATION", "Run the worker as an unprivileged Linux user.")
    with tempfile.TemporaryDirectory(prefix="trace-harbor-home-") as worker_home:
        process = await asyncio.create_subprocess_exec(
            sys.executable,
            "-c",
            LIMIT_EXEC,
            *command,
            cwd=cwd,
            env=worker_environment(worker_home),
            stdin=asyncio.subprocess.DEVNULL,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.DEVNULL,
            start_new_session=True,
        )
        output = bytearray()

        async def collect() -> None:
            assert process.stdout is not None
            while chunk := await process.stdout.read(65536):
                if len(output) + len(chunk) > MAX_CAPTURE_BYTES:
                    raise EngineError("OUTPUT_LIMIT", "Engine output exceeded the capture limit.")
                output.extend(chunk)

        async def monitor() -> None:
            while process.returncode is None:
                if monitored_root:
                    await asyncio.to_thread(inspect_tree, monitored_root, work_tree=True)
                await asyncio.to_thread(inspect_tree, Path(worker_home), work_tree=True)
                await asyncio.sleep(0.25)

        read_task = asyncio.create_task(collect())
        monitor_task = asyncio.create_task(monitor())
        wait_task = asyncio.create_task(process.wait())
        try:
            async with asyncio.timeout(timeout):
                # Monitor/output exceptions must end the process immediately, not wait for its exit.
                done, _ = await asyncio.wait(
                    [read_task, monitor_task, wait_task], return_when=asyncio.FIRST_EXCEPTION
                )
                for task in done:
                    task.result()
                await wait_task
                await read_task
            if process.returncode:
                raise EngineError(
                    "SUBPROCESS_FAILED",
                    "Repository clone or engine extraction failed.",
                    "Check the public repository URL and retry a smaller repository.",
                )
            return bytes(output)
        except TimeoutError as exc:
            raise EngineError(
                "TIMEOUT",
                "Analysis exceeded the five-minute stage limit.",
                "Choose a smaller repository or a shorter history window.",
            ) from exc
        finally:
            # Also kill descendants left behind by a parent that already exited.
            with contextlib.suppress(ProcessLookupError):
                os.killpg(process.pid, signal.SIGKILL)
            if process.returncode is None:
                await process.wait()
            for task in (read_task, monitor_task, wait_task):
                if not task.done():
                    task.cancel()
            await asyncio.gather(read_task, monitor_task, wait_task, return_exceptions=True)
            output.clear()


def engine_command() -> str:
    local = Path(sys.executable).with_name("forensic")
    command = str(local) if local.is_file() else shutil.which("forensic")
    if not command:
        raise EngineError(
            "ENGINE_UNAVAILABLE",
            "The analysis engine is not installed.",
            "Install apps/api/requirements.txt into the API virtual environment.",
        )
    return command


async def export_snapshot(
    repo_path: Path,
    metadata: dict[str, Any],
    inventory: list[str],
    shim_export: dict[str, Any] | None = None,
) -> dict[str, Any]:
    try:
        return await _export_snapshot(repo_path, metadata, inventory, shim_export)
    except TimeoutError as exc:
        raise EngineError(
            "TIMEOUT",
            "Engine export exceeded the five-minute stage limit.",
            "Choose a smaller repository or a shorter history window.",
        ) from exc
    except BaseExceptionGroup as exc:
        leaves = _leaf_exceptions(exc)
        engine_error = next((item for item in leaves if isinstance(item, EngineError)), None)
        if engine_error is not None:
            raise engine_error from exc
        if any(isinstance(item, TimeoutError) for item in leaves):
            raise EngineError(
                "TIMEOUT",
                "Engine export exceeded the five-minute stage limit.",
                "Choose a smaller repository or a shorter history window.",
            ) from exc
        if any(isinstance(item, asyncio.CancelledError) for item in leaves):
            raise asyncio.CancelledError from exc
        raise


async def _export_snapshot(
    repo_path: Path,
    metadata: dict[str, Any],
    inventory: list[str],
    shim_export: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Use only the discoverable public query/archaeology tools on a private stdio pipe."""
    command = engine_command()
    notes: list[str] = []
    # The engine's local registry/cache stays disposable. Never read or rewrite
    # the operator's registry, and never send repository stderr to application logs.
    with (
        tempfile.TemporaryDirectory(prefix="trace-harbor-home-") as worker_home,
        open(os.devnull, "w") as errlog,
    ):
        params = StdioServerParameters(
            command=sys.executable,
            args=["-c", LIMIT_EXEC, command, "serve", "--repo", str(repo_path)],
            env=worker_environment(worker_home),
            cwd=repo_path,
        )
        async with asyncio.timeout(WALL_SECONDS):
            async with stdio_client(params, errlog=errlog) as (read, write):
                async with ClientSession(read, write) as session:
                    await session.initialize()

                    async def call(name: str, arguments: dict[str, Any]) -> dict[str, Any]:
                        try:
                            async with asyncio.timeout(30):
                                result = await session.call_tool(name, arguments)
                        except TimeoutError as exc:
                            raise EngineError(
                                "TIMEOUT",
                                "The engine did not answer the result export in time.",
                                "Retry the analysis; the host may have been busy.",
                            ) from exc
                        if result.isError:
                            raise EngineError(
                                "EXPORT_FAILED", "The engine could not export its graph."
                            )
                        payload = result.structuredContent
                        if payload is None:
                            texts = [getattr(block, "text", "") for block in result.content]
                            payload = json.loads("".join(texts))
                        if not isinstance(payload, dict) or "error" in payload:
                            raise EngineError(
                                "EXPORT_FAILED", "The engine returned an invalid export."
                            )
                        return payload

                    async def query(cypher: str) -> list[Any]:
                        payload = await call("query_tool", {"cypher": cypher})
                        rows = payload.get("rows")
                        if not isinstance(rows, list):
                            raise EngineError(
                                "EXPORT_FAILED", "The engine returned invalid graph rows."
                            )
                        return rows

                    nodes = [
                        row[0]
                        for row in await query(
                            "MATCH (n) WHERE label(n) IN "
                            "['File','Symbol','Module','Endpoint','DbTable'] "
                            f"RETURN n LIMIT {MAX_NODES + 1}"
                        )
                    ]
                    if len(nodes) > MAX_NODES:
                        raise EngineError(
                            "GRAPH_LIMIT",
                            "Repository graph exceeds the node export limit.",
                            "Choose a smaller repository.",
                        )
                    edges = [
                        row[0]
                        for row in await query(f"MATCH ()-[r]->() RETURN r LIMIT {MAX_EDGES + 1}")
                    ]
                    if len(edges) > MAX_EDGES:
                        raise EngineError(
                            "GRAPH_LIMIT",
                            "Repository graph exceeds the edge export limit.",
                            "Choose a smaller repository.",
                        )
                    confidence = zero_counts()
                    for tag, count in await query("MATCH ()-[r]->() RETURN r.confidence, count(r)"):
                        if tag not in TAGS:
                            raise EngineError("EXPORT_CONFIDENCE", "Unknown engine confidence tag.")
                        confidence[tag] = int(count)
                    commit_total = int((await query("MATCH (c:Commit) RETURN count(c)"))[0][0])
                    commit_rows = await query(
                        "MATCH (c:Commit) OPTIONAL MATCH (c)-[:AUTHORED_BY]->(a:Author) "
                        "RETURN c.sha, c.date, a.name, c.message, c.files_touched_count "
                        f"ORDER BY c.date DESC, c.sha LIMIT {MAX_RECENT_COMMITS}"
                    )
                    commits = [
                        dict(
                            zip(
                                ("sha", "date", "author", "message", "files_touched_count"),
                                row,
                                strict=True,
                            )
                        )
                        for row in commit_rows
                    ]
                    histories = {}
                    files = sorted(n["path"] for n in nodes if n.get("_LABEL") == "File")
                    # Bound per-file tool calls. Missing coverage is explicitly unavailable.
                    if len(files) > MAX_HISTORY_FILES:
                        notes.append(
                            f"Per-file history is limited to the first {MAX_HISTORY_FILES} "
                            "supported paths; other files are not analyzed for history."
                        )
                    for path in files[:MAX_HISTORY_FILES]:
                        histories[path] = await call("archaeology_tool", {"file_or_symbol": path})
                    definitions = await query(
                        "MATCH (n:Symbol) WHERE NOT n.node_id STARTS WITH 'module:' RETURN count(n)"
                    )
                    languages = await query("MATCH (n:File) RETURN n.language,count(n)")
    artifacts = []
    for name in ARTIFACT_NAMES:
        file = repo_path / "docs" / "codebase" / f"{name}.md"
        if name not in REQUIRED_ARTIFACTS and not file.exists():
            continue
        if not file.is_file() or file.is_symlink():
            raise EngineError(
                "MISSING_ARTIFACT", "The engine did not produce the required reports."
            )
        if file.stat().st_size > MAX_ARTIFACT_BYTES:
            raise EngineError("ARTIFACT_LIMIT", "An engine report exceeds the storage limit.")
        markdown = file.read_bytes().decode("utf-8")
        artifacts.append(
            {
                "name": name,
                "markdown": markdown,
                "generatedAt": metadata["analyzedAt"],
                "engineVersion": ENGINE_VERSION,
                "timestampSource": "wrapper_capture",
                "analyzedCommit": metadata["analyzedCommit"],
            }
        )
    return build_snapshot(
        nodes=nodes,
        edges=edges,
        commits=commits,
        histories=histories,
        repo=metadata,
        inventory=inventory,
        artifacts=artifacts,
        shim_export=shim_export,
        confidence=confidence,
        warnings=notes,
        source_stats={
            "supportedSourceFiles": len(files),
            "sourceDefinitions": int(definitions[0][0]),
            "graphSymbolNodes": sum(n.get("_LABEL") == "Symbol" for n in nodes),
            "commits": commit_total,
            "languages": [
                {"name": safe_text(name), "count": int(count)} for name, count in languages
            ],
            "unsupportedFiles": len(set(inventory) - set(files)),
        },
    )


async def analyze_repository(
    url: str, progress: Callable[[str], Awaitable[None]]
) -> dict[str, Any]:
    """Clone, extract, export and clean up. Only called by the persistent job worker."""
    owner, name = validate_url(url)
    git = shutil.which("git")
    if not git:
        raise EngineError("GIT_UNAVAILABLE", "Git is not installed on the worker.")
    with tempfile.TemporaryDirectory(prefix="trace-harbor-job-") as temporary:
        workdir = Path(temporary)
        repo_path = workdir / "repository"
        try:
            async with asyncio.timeout(WALL_SECONDS * 2):
                await progress("clone")
                await run_command(
                    [
                        git,
                        "-c",
                        "core.hooksPath=/dev/null",
                        "-c",
                        "core.fsmonitor=false",
                        "-c",
                        "credential.helper=",
                        "-c",
                        "protocol.file.allow=never",
                        "clone",
                        "--no-local",
                        "--no-recurse-submodules",
                        "--single-branch",
                        f"--depth={HISTORY_LIMIT}",
                        "--",
                        url,
                        str(repo_path),
                    ],
                    cwd=workdir,
                    monitored_root=repo_path,
                )
                inventory = inspect_tree(repo_path)
                commit = (
                    (await run_command([git, "rev-parse", "HEAD"], cwd=repo_path)).decode().strip()
                )
                branch = (
                    (await run_command([git, "branch", "--show-current"], cwd=repo_path))
                    .decode()
                    .strip()
                )
                truncated = (
                    await run_command([git, "rev-parse", "--is-shallow-repository"], cwd=repo_path)
                ).decode().strip() == "true"
                prior_shims = existing_shims(repo_path)
                await progress("extract")
                await run_command(
                    [engine_command(), "extract", str(repo_path), "--workers", "1"],
                    cwd=workdir,
                    monitored_root=repo_path,
                )
                inspect_tree(repo_path, work_tree=True)
                graph = repo_path / ".deepdive" / "graph.lbug"
                if not graph.is_file() or graph.is_symlink() or not graph.stat().st_size:
                    raise EngineError(
                        "MISSING_GRAPH", "The engine did not produce a valid graph file."
                    )
                await progress("export")
                metadata: dict[str, Any] = {
                    "id": "",
                    "url": url,
                    "owner": owner,
                    "name": name,
                    "defaultBranch": safe_text(branch),
                    "analyzedCommit": commit,
                    "analyzedAt": datetime.now(UTC).isoformat(),
                    "engineVersion": ENGINE_VERSION,
                    "origin": "live",
                    "historyLimit": HISTORY_LIMIT,
                    "historyTruncated": truncated,
                    "historyLimitKind": "clone_depth",
                }
                try:
                    shims = capture_shims(
                        repo_path, prior_shims, metadata["analyzedAt"], ENGINE_VERSION
                    )
                except (ValueError, OSError) as exc:
                    raise EngineError(
                        "SHIM_EXPORT_FAILED", "Generated editor files could not be stored safely."
                    ) from exc
                return await export_snapshot(repo_path, metadata, inventory, shims)
        except TimeoutError as exc:
            raise EngineError(
                "TIMEOUT",
                "Analysis exceeded the time limit.",
                "Choose a smaller repository or a shorter history window.",
            ) from exc
        except EngineError:
            raise
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            # Exception text may contain repository source, credentials or author identities.
            raise EngineError(
                "ANALYSIS_FAILED",
                "Analysis could not finish safely.",
                "Try a smaller public repository.",
            ) from exc
