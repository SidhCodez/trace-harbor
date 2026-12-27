#!/usr/bin/env python3
"""Exercise the running local platform over HTTP. No browser credentials required."""
from __future__ import annotations
import argparse
from http.cookiejar import CookieJar
import io
import json
from pathlib import Path
import time
from urllib.error import HTTPError
from urllib.request import Request, build_opener, HTTPCookieProcessor
import zipfile
from jsonschema import Draft202012Validator

ROOT = Path(__file__).resolve().parents[1]
SCHEMA = json.loads((ROOT / 'packages/contracts/schema.json').read_text())


class Client:
    def __init__(self, origin: str):
        self.origin = origin
        self.opener = build_opener(HTTPCookieProcessor(CookieJar()))

    def request(self, path: str, method: str = 'GET', data: dict | None = None, expected: int = 200, binary: bool = False):
        headers = {'Accept': 'application/json', 'Origin': self.origin}
        if method != 'GET': headers['Content-Type'] = 'application/json'
        request = Request(self.origin + '/api' + path, headers=headers, method=method,
                          data=json.dumps(data or {}).encode() if method != 'GET' else None)
        try:
            response = self.opener.open(request, timeout=30)
        except HTTPError as error:
            response = error
        with response:
            assert response.status == expected, f'{method} {path}: expected {expected}, got {response.status}'
            raw = response.read()
            return raw if binary else json.loads(raw)


def validate(name: str, payload: dict) -> dict:
    Draft202012Validator({'$ref': '#/$defs/' + name, '$defs': SCHEMA['$defs']}).validate(payload)
    return payload


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--origin', default='http://127.0.0.1:5173')
    parser.add_argument('--live', action='store_true')
    args = parser.parse_args()
    first, second = Client(args.origin), Client(args.origin)
    validate('Session', first.request('/session'))
    validate('Session', first.request('/auth/local', 'POST'))
    validate('Session', second.request('/auth/local', 'POST'))
    repo_id = validate('DemoResponse', first.request('/demo', 'POST'))['repoId']
    base = '/repo/' + repo_id
    summary = validate('Summary', first.request(base + '/summary'))
    assert summary['repo']['origin'] == 'fixture'
    assert summary['stats']['supportedSourceFiles'] == 2
    assert summary['confidence'] == {'EXTRACTED': 16, 'INFERRED': 1, 'AMBIGUOUS': 0}
    validate('Graph', first.request(base + '/graph?limit=300'))
    hotpaths = validate('Hotpaths', first.request(base + '/hotpaths'))
    assert hotpaths['items'][0]['name'] == 'greet'
    validate('HotpathDetail', first.request(base + '/hotpaths/' + hotpaths['items'][0]['id']))
    validate('Archaeology', first.request(base + '/archaeology'))
    validate('Files', first.request(base + '/files'))
    validate('FileDetail', first.request(base + '/file?path=src%2Fhelpers.py'))
    artifact = validate('Artifact', first.request(base + '/artifacts/AGENT_BRIEF'))
    assert artifact['markdown'] == (ROOT / 'fixtures/tiny/artifacts/AGENT_BRIEF.md').read_text()
    archive = zipfile.ZipFile(io.BytesIO(first.request(base + '/artifacts.zip', binary=True)))
    assert any(name.endswith('AGENT_BRIEF.md') for name in archive.namelist())
    second.request(base + '/summary', expected=404)
    second.request(base, 'DELETE', expected=404)
    validate('RecentJobs', first.request('/jobs/recent'))
    print('HTTP fixture journey, all read models, byte-exact artifact and owner isolation passed.', flush=True)
    if args.live:
        job = first.request('/analyze', 'POST', {'url': 'https://github.com/octocat/Hello-World'}, expected=202)
        deadline = time.monotonic() + 660
        previous = None
        while time.monotonic() < deadline:
            result = validate('Job', first.request('/job/' + job['jobId']))
            state = (result['state'], tuple(step['state'] for step in result['steps']))
            if state != previous:
                print('Live job:', result['state'], [(s['key'], s['state']) for s in result['steps']], flush=True)
                previous = state
            if result['state'] in ('completed', 'failed', 'cancelled'):
                assert result['state'] == 'completed', result['error']
                live_summary = validate('Summary', first.request('/repo/' + job['repoId'] + '/summary'))
                assert live_summary['repo']['origin'] == 'live'
                assert live_summary['stats']['supportedSourceFiles'] == 0
                print('Live GitHub clone → engine → private MCP export → stored API results passed.', flush=True)
                break
            time.sleep(2)
        else: raise TimeoutError('Live analysis did not finish')
    first.request('/account', 'DELETE')
    second.request('/account', 'DELETE')
    print('Temporary test accounts/results deleted.', flush=True)

if __name__ == '__main__': main()
