"""Capture documented, newly generated shims and package stored engine documents."""

import io
import json
import stat
import zipfile
from pathlib import Path
from typing import Any

ARTIFACT_NAMES = ("MAP", "HOTPATHS", "ARCHAEOLOGY", "MENTAL_MODEL", "AGENT_BRIEF", "ARCHITECTURE")
SHIM_PATHS = (
    "CLAUDE.md",
    "AGENTS.md",
    ".cursor/rules/codebase.mdc",
    ".continue/rules/codebase.md",
    *(
        f".claude/skills/codebase-{name}/SKILL.md"
        for name in ("exploring", "debugging", "impact-analysis", "refactoring", "onboarding")
    ),
    ".claude-plugin/plugin.json",
)
MAX_SHIM_BYTES = 64 * 1024


def existing_shims(root: Path) -> set[str]:
    """Record existence before extract; write-if-absent files are not new engine output."""
    return {path for path in SHIM_PATHS if (root / path).exists() or (root / path).is_symlink()}


def capture_shims(root: Path, existing: set[str], captured_at: str, version: str) -> dict[str, Any]:
    files = []
    missing = []
    for relative in SHIM_PATHS:
        if relative in existing:
            continue
        path = root
        for part in Path(relative).parts:
            path = path / part
            if path.is_symlink():
                raise ValueError("Generated shim path contains a symlink")
        if not path.exists():
            missing.append(relative)
            continue
        info = path.stat()
        if not stat.S_ISREG(info.st_mode) or info.st_size > MAX_SHIM_BYTES:
            raise ValueError("Generated shim is not a bounded regular file")
        # Bounded read also protects against growth after stat. No newline translation.
        with path.open("rb") as stream:
            content = stream.read(MAX_SHIM_BYTES + 1)
        if len(content) > MAX_SHIM_BYTES:
            raise ValueError("Generated shim exceeds the storage limit")
        files.append({"path": relative, "content": content.decode("utf-8")})
    return {
        "files": files,
        "skippedExisting": sorted(existing & set(SHIM_PATHS)),
        "missing": missing,
        "capturedAt": captured_at,
        "engineVersion": version,
        "source": "worker",
    }


def bundle_manifest(snapshot: dict[str, Any]) -> dict[str, Any]:
    export = snapshot.get("shimExport")
    return {
        "artifactNames": [a["name"] for a in snapshot["artifacts"] if a["name"] in ARTIFACT_NAMES],
        "shimPaths": [f["path"] for f in export["files"]] if export else [],
        "shimStatus": "captured" if export else "not_captured",
        "skippedExistingPaths": export["skippedExisting"] if export else [],
        "missingShimPaths": export["missing"] if export else [],
        "engineVersion": snapshot["repo"]["engineVersion"],
        "analyzedCommit": snapshot["repo"]["analyzedCommit"],
        "shimCapturedAt": export["capturedAt"] if export else None,
        "shimSource": export["source"] if export else None,
    }


def bundle_zip(snapshot: dict[str, Any]) -> bytes:
    """Fixed engine-relative paths preserve shim links; no repository-selected ZIP paths."""
    stream = io.BytesIO()
    with zipfile.ZipFile(stream, "w", zipfile.ZIP_DEFLATED) as archive:
        for artifact in snapshot["artifacts"]:
            if artifact["name"] in ARTIFACT_NAMES:
                archive.writestr(f"docs/codebase/{artifact['name']}.md", artifact["markdown"])
        for shim in snapshot.get("shimExport", {}).get("files", []):
            if shim["path"] in SHIM_PATHS:
                archive.writestr(shim["path"], shim["content"])
        archive.writestr(
            "trace-harbor-manifest.json", json.dumps(bundle_manifest(snapshot), indent=2)
        )
    return stream.getvalue()
