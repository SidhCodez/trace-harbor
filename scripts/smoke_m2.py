#!/usr/bin/env python3
"""Verify stored M2 read models over HTTP using saved evidence; no remote clone."""

import argparse
from collections import Counter
import io
import json
from pathlib import Path
import zipfile

from smoke_local import Client, validate

ROOT = Path(__file__).resolve().parents[1]


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--origin', default='http://127.0.0.1:5173')
    args = parser.parse_args()
    evidence = ROOT / 'fixtures/tiny'
    metadata = json.loads((evidence / 'metadata.json').read_text())
    raw_history = json.loads((evidence / 'structured/archaeology_tool.json').read_text())
    owner, stranger = Client(args.origin), Client(args.origin)
    authenticated = []
    try:
        for client in (owner, stranger):
            validate('Session', client.request('/auth/local', 'POST'))
            authenticated.append(client)
        repo_id = validate('DemoResponse', owner.request('/demo', 'POST'))['repoId']
        base = '/repo/' + repo_id
        summary = validate('Summary', owner.request(base + '/summary'))
        assert summary['repo']['origin'] == 'fixture'
        assert summary['stats'] == {
            'supportedSourceFiles': metadata['supportedSourceFiles'],
            'sourceDefinitions': metadata['sourceDefinitions'],
            'graphSymbolNodes': metadata['graphSymbolNodes'],
            'commits': metadata['nonMergeCommits'],
            'languages': [{'name': 'python', 'count': 2}], 'unsupportedFiles': 1,
        }
        assert summary['confidence'] == metadata['confidenceCounts']
        graph = validate('Graph', owner.request(base + '/graph'))
        assert Counter(n['kind'] for n in graph['nodes']) == {'File': 2, 'Symbol': 5}
        assert Counter(e['kind'] for e in graph['edges']) == {
            'DEFINES': 5, 'CALLS': 1, 'CO_CHANGES_WITH': 1,
        }
        assert not graph['truncated']
        bounded = validate('Graph', owner.request(base + '/graph?limit=2'))
        assert len(bounded['nodes']) == 2 and bounded['truncated']
        hotpaths = validate('Hotpaths', owner.request(base + '/hotpaths'))
        row = hotpaths['items'][0]
        assert (row['name'], row['path'], row['callers']) == ('greet', 'src/helpers.py', 1)
        assert row['confidence'] == {'EXTRACTED': 1, 'INFERRED': 0, 'AMBIGUOUS': 0}
        detail = validate('HotpathDetail', owner.request(base + '/hotpaths/' + row['id']))
        assert detail['callers'][0]['name'] == 'src/main.py::main'
        history = validate('Archaeology', owner.request(base + '/archaeology'))
        assert history['commitTotal'] == 3 and not history['commitsTruncated']
        assert history['authors'] == []
        assert history['fileHistoryCoverage'] == {'graphFiles': 2, 'queriedFiles': 1, 'availableFiles': 1}
        helpers = validate('FileDetail', owner.request(base + '/file?path=src%2Fhelpers.py'))
        assert helpers['history']['totalCommits'] == raw_history['total_commits']
        assert helpers['history']['busFactor'] == raw_history['bus_factor']
        assert helpers['history']['defectProximity'] == raw_history['defect_proximity']
        assert helpers['history']['authors'][0]['sharePercent'] == raw_history['authors'][0]['share_pct']
        main = owner.request(base + '/file?path=src%2Fmain.py')
        assert main['history']['unavailableReason'] == 'not_exported'
        assert main['history']['defectCommits'] is None
        assert owner.request(base + '/file?path=notes.xyz')['supported'] is False
        tree = validate('Files', owner.request(base + '/files?parent=src'))
        assert [entry['path'] for entry in tree['items']] == ['src/helpers.py', 'src/main.py']
        archive = zipfile.ZipFile(io.BytesIO(owner.request(base + '/artifacts.zip', binary=True)))
        for path in sorted((evidence / 'artifacts').glob('*.md')):
            artifact = validate('Artifact', owner.request(base + '/artifacts/' + path.stem))
            assert artifact['markdown'].encode() == path.read_bytes()
            assert archive.read("docs/codebase/" + path.name) == path.read_bytes()
            assert artifact['timestampSource'] == 'fixture_capture_day'
            assert artifact['generatedAt'] == metadata['capturedAt']
            assert artifact['analyzedCommit'] == summary['repo']['analyzedCommit']
        stranger.request(base + '/summary', expected=404)
        stranger.request(base + '/artifacts/AGENT_BRIEF', expected=404)
        print('M2 HTTP checks passed: saved counts, graph, hotpaths, history, partial coverage, all artifact bytes and ownership.', flush=True)
    finally:
        errors = []
        for client in authenticated:
            try:
                client.request('/account', 'DELETE')
            except Exception as error:
                errors.append(error)
        if errors:
            raise RuntimeError('Could not clean up all M2 smoke accounts') from errors[0]
        print('M2 smoke accounts and results removed.', flush=True)


if __name__ == '__main__':
    main()
