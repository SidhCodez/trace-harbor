#!/usr/bin/env python3
"""Provision the public language-pack cache before serving jobs; never parse user repos."""
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[1]
LANGUAGES = ['python', 'c', 'dart', 'swift', 'typescript', 'tsx', 'javascript', 'java', 'go', 'rust']
VERSION = '1.8.1'


def main():
    target = Path(os.getenv('PARSER_CACHE') or ROOT / f'.local/parser-cache-{VERSION}').resolve()
    if target.exists():
        raise SystemExit(f'Cache already exists: {target}. Use a new PARSER_CACHE path to rebuild.')
    target.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='parser-provision-', dir=target.parent) as temporary:
        work = Path(temporary)
        cache = work / 'cache'
        cache.mkdir()
        env = {'PATH': os.defpath, 'HOME': str(work), 'XDG_CACHE_HOME': str(cache), 'LANG': 'C.UTF-8'}
        code = (
            'from importlib.metadata import version; '
            f'assert version("tree-sitter-language-pack") == {VERSION!r}; '
            'from tree_sitter_language_pack import get_parser; '
            f'[(get_parser(name).parse(""), print(name, flush=True)) for name in {LANGUAGES!r}]'
        )
        subprocess.run([sys.executable, '-c', code], cwd=work, env=env, check=True, timeout=600)
        (cache / 'ready.json').write_text(json.dumps({'version': VERSION, 'languages': LANGUAGES}) + '\n')
        cache.rename(target)
    print(f'Parser cache ready: {target}')


if __name__ == '__main__':
    main()
