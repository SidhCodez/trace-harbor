#!/usr/bin/env python3
"""Run the local API and web app together; Ctrl-C stops only these child processes."""
from __future__ import annotations

import os
from pathlib import Path
import secrets
import signal
import socket
import subprocess
import sys
import time
import urllib.request

ROOT = Path(__file__).resolve().parents[1]


def main() -> int:
    python = ROOT / 'apps/api/.venv/bin/python'
    if not python.is_file():
        print('API environment missing. Run npm run setup:local first.', file=sys.stderr)
        return 1
    for port in (8000, 5173):
        with socket.socket() as probe:
            # Recently closed development sockets may still be in TIME_WAIT.
            # Live listeners still fail this bind; do not kill unrelated servers.
            probe.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
            try:
                probe.bind(('127.0.0.1', port))
            except OSError:
                print(f'Port {port} is already in use. Stop its existing server before starting.', file=sys.stderr)
                return 1
    local = ROOT / '.local'
    local.mkdir(mode=0o700, exist_ok=True)
    secret_file = local / 'session-secret'
    if not secret_file.exists():
        fd = os.open(secret_file, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        with os.fdopen(fd, 'w') as file:
            file.write(secrets.token_urlsafe(48))
    env = dict(os.environ)
    env.update(LOCAL_MODE='true', FRONTEND_URL='http://127.0.0.1:5173',
               GITHUB_CALLBACK_URL='http://127.0.0.1:5173/api/auth/github/callback',
               SESSION_SECRET=secret_file.read_text())
    commands = [
        [str(python), '-m', 'uvicorn', 'trace_harbor_api.main:app', '--app-dir', 'apps/api/src',
         '--host', '127.0.0.1', '--port', '8000', '--no-access-log'],
        ['npm', 'run', 'dev', '-w', '@trace-harbor/web', '--', '--host', '127.0.0.1'],
    ]
    if (ROOT / 'apps/api/.env').exists():
        commands[0].extend(['--env-file', str(ROOT / 'apps/api/.env')])
    children: list[subprocess.Popen[bytes]] = []
    stopping = False

    def stop(signum: int, frame: object) -> None:
        nonlocal stopping
        stopping = True

    signal.signal(signal.SIGINT, stop)
    signal.signal(signal.SIGTERM, stop)
    try:
        for command in commands:
            children.append(subprocess.Popen(command, cwd=ROOT, env=env, start_new_session=True))
        started = time.monotonic()
        ready = False
        while not stopping:
            if any(child.poll() is not None for child in children):
                print('A development server exited; stopping its companion.', file=sys.stderr)
                return 1
            if not ready:
                try:
                    with urllib.request.urlopen('http://127.0.0.1:5173/api/health', timeout=1) as response:
                        ready = response.status == 200
                except (OSError, TimeoutError):
                    pass
                if ready:
                    print('\nTrace Harbor is ready: http://127.0.0.1:5173\nChoose Sign in, then Continue locally to begin. Ctrl-C stops both servers.\n', flush=True)
                elif time.monotonic() - started > 45:
                    print('Servers did not become ready within 45 seconds.', file=sys.stderr)
                    return 1
            time.sleep(0.3)
        return 0
    finally:
        for child in children:
            if child.poll() is None:
                os.killpg(child.pid, signal.SIGTERM)
        for child in children:
            try:
                child.wait(timeout=8)
            except subprocess.TimeoutExpired:
                os.killpg(child.pid, signal.SIGKILL)
                child.wait()


if __name__ == '__main__':
    raise SystemExit(main())
