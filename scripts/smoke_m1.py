#!/usr/bin/env python3
"""Opt-in M1 HTTP acceptance check against the running local app (uses GitHub)."""

import argparse
import time
import uuid

from smoke_local import Client, validate


def wait_terminal(client: Client, job_id: str, timeout: float = 660) -> dict:
    deadline = time.monotonic() + timeout
    previous = None
    elapsed = 0
    while time.monotonic() < deadline:
        job = validate('Job', client.request('/job/' + job_id))
        assert job['elapsedSeconds'] >= elapsed
        elapsed = job['elapsedSeconds']
        state = (job['state'], tuple(step['state'] for step in job['steps']))
        if state != previous:
            print(job['state'], [(s['key'], s['state']) for s in job['steps']], flush=True)
            previous = state
        if job['state'] in ('completed', 'failed', 'cancelled'):
            assert job['finishedAt'] is not None
            return job
        time.sleep(2)
    raise TimeoutError('Job did not finish within the worker deadline plus polling allowance')


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--origin', default='http://127.0.0.1:5173')
    args = parser.parse_args()
    clients = [Client(args.origin), Client(args.origin)]
    authenticated = []
    try:
        for client in clients:
            validate('Session', client.request('/auth/local', 'POST'))
            authenticated.append(client)
        owner, stranger = clients
        owner.request('/analyze', 'POST', {'url': 'https://example.com/owner/repo'}, expected=422)
        assert owner.request('/jobs/recent')['total'] == 0
        accepted = validate('AnalyzeResponse', owner.request(
            '/analyze', 'POST', {'url': 'https://github.com/octocat/Hello-World'}, expected=202,
        ))
        stranger.request('/job/' + accepted['jobId'], expected=404)
        completed = wait_terminal(owner, accepted['jobId'])
        assert completed['state'] == 'completed', completed['error']
        assert completed['error'] is None
        assert all(step['state'] == 'done' for step in completed['steps'])
        base = '/repo/' + accepted['repoId']
        summary = validate('Summary', owner.request(base + '/summary'))
        assert summary['repo']['origin'] == 'live'
        assert summary['repo']['engineVersion'] == '0.10.0'
        assert summary['repo']['analyzedCommit']
        for name in ('MAP', 'HOTPATHS', 'ARCHAEOLOGY', 'MENTAL_MODEL', 'AGENT_BRIEF'):
            artifact = validate('Artifact', owner.request(base + '/artifacts/' + name))
            assert artifact['markdown']
        print('Live job completed; five reports and metadata stored:', summary['stats'], flush=True)
        time.sleep(2)
        assert owner.request('/job/' + accepted['jobId'])['elapsedSeconds'] == completed['elapsedSeconds']

        # A fresh random repository name exercises the real clone failure path.
        missing = 'https://github.com/octocat/trace-harbor-missing-' + uuid.uuid4().hex
        failed = validate('AnalyzeResponse', owner.request(
            '/analyze', 'POST', {'url': missing}, expected=202,
        ))
        result = wait_terminal(owner, failed['jobId'])
        assert result['state'] == 'failed'
        assert result['error']['code'] == 'SUBPROCESS_FAILED'
        assert [step['state'] for step in result['steps']] == ['failed', 'pending', 'pending']
        owner.request('/repo/' + failed['repoId'] + '/summary', expected=409)
        assert owner.request(base + '/summary') == summary
        assert stranger.request('/jobs/recent')['total'] == 0
        print('Invalid URL, missing repository, frozen elapsed time and owner isolation passed.', flush=True)
    finally:
        cleanup_errors = []
        for client in authenticated:
            try:
                client.request('/account', 'DELETE')
            except Exception as error:
                cleanup_errors.append(error)
        if cleanup_errors:
            raise RuntimeError('Could not remove every smoke-test account') from cleanup_errors[0]
        print('Smoke-test accounts and results removed.', flush=True)


if __name__ == '__main__':
    main()
