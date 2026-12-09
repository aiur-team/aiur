#!/usr/bin/env python3
"""Require the latest PR-body workflow check for the current PR head."""
import json
import os
import subprocess
import sys
import time


WAIT_SECONDS = 600
POLL_SECONDS = 15


def latest_check():
    head = os.environ['PR_HEAD']
    result = subprocess.run([
        'gh', 'api',
        f'repos/{os.environ["GITHUB_REPOSITORY"]}/commits/{head}/check-runs?per_page=100',
    ], check=True, text=True, capture_output=True, timeout=POLL_SECONDS)
    checks = json.loads(result.stdout)['check_runs']
    matching = [check for check in checks if check['name'] == 'pr body' and check['head_sha'] == head]
    return max(matching, key=lambda check: check['id'], default=None)


def wait_for_check():
    deadline = time.monotonic() + WAIT_SECONDS
    check = latest_check()
    if check and check['status'] == 'completed':
        return check

    print(f'Waiting up to {WAIT_SECONDS}s for PR-body validation on {os.environ["PR_HEAD"]}', flush=True)
    while not check or check['status'] != 'completed':
        remaining = deadline - time.monotonic()
        if remaining <= 0:
            break
        time.sleep(min(POLL_SECONDS, remaining))
        check = latest_check()
    return check


def main():
    try:
        check = wait_for_check()
    except (subprocess.SubprocessError, json.JSONDecodeError) as error:
        print(f'ci gate could not read PR-body check: {error}', file=sys.stderr)
        return 1
    if not check:
        print(f'ci gate failed: PR-body check has not reported after {WAIT_SECONDS}s', file=sys.stderr)
        return 1
    if check['status'] != 'completed' or check['conclusion'] != 'success':
        print(
            f'ci gate failed: latest PR-body check is {check["status"]}/'
            f'{check["conclusion"] or "pending"}', file=sys.stderr,
        )
        return 1
    print(f'ci gate accepted PR-body check run {check["id"]} for {check["head_sha"]}')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
