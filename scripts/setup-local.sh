#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
if ! command -v uv >/dev/null; then
  echo 'Install uv from https://docs.astral.sh/uv/ and rerun this command.' >&2
  exit 1
fi
if [ ! -x apps/api/.venv/bin/python ]; then
  uv venv apps/api/.venv --python 3.12
fi
uv pip install --python apps/api/.venv/bin/python -r apps/api/requirements-dev.txt
