#!/usr/bin/env python3
"""Exercise latest PR-body check selection against the GitHub API boundary."""
import importlib.util
import json
import os
from pathlib import Path
import subprocess
import unittest
from unittest.mock import call, patch


MODULE_PATH = Path(__file__).with_name('check-pr-body-check-run.py')
SPEC = importlib.util.spec_from_file_location('pr_body_check_run', MODULE_PATH)
MODULE = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(MODULE)


class PrBodyCheckRunTest(unittest.TestCase):
    def test_latest_pr_body_run_is_selected_and_requires_success(self):
        response = {
            'check_runs': [
                {'id': 10, 'name': 'pr body', 'head_sha': 'head', 'status': 'completed',
                 'conclusion': 'failure'},
                {'id': 11, 'name': 'lint', 'head_sha': 'head', 'status': 'completed',
                 'conclusion': 'success'},
                {'id': 12, 'name': 'pr body', 'head_sha': 'head', 'status': 'completed',
                 'conclusion': 'success'},
            ],
        }
        completed = subprocess.CompletedProcess([], 0, json.dumps(response), '')
        with patch.dict(os.environ, {'GITHUB_REPOSITORY': 'aiur-team/aiur', 'PR_HEAD': 'head'}):
            with patch.object(MODULE.subprocess, 'run', return_value=completed) as run:
                self.assertEqual(MODULE.latest_check()['id'], 12)
        self.assertIn('commits/head/check-runs?per_page=100', run.call_args.args[0][2])

    def test_waits_for_latest_body_result_on_this_head(self):
        stale = {'id': 20, 'name': 'pr body', 'head_sha': 'old-head',
                 'status': 'completed', 'conclusion': 'success'}
        pending = {'id': 21, 'name': 'pr body', 'head_sha': 'head',
                   'status': 'in_progress', 'conclusion': None}
        passed = dict(pending, status='completed', conclusion='success')
        responses = [
            subprocess.CompletedProcess([], 0, json.dumps({'check_runs': checks}), '')
            for checks in [[], [stale], [pending], [passed]]
        ]
        with patch.dict(os.environ, {'GITHUB_REPOSITORY': 'aiur-team/aiur', 'PR_HEAD': 'head'}):
            with patch.object(MODULE.subprocess, 'run', side_effect=responses) as run:
                with patch('time.sleep') as sleep, patch('sys.stdout') as stdout:
                    self.assertEqual(MODULE.main(), 0)

        self.assertEqual(sleep.call_args_list, [call(15)] * 3)
        self.assertEqual(run.call_count, 4)
        for request in run.call_args_list:
            self.assertIn('commits/head/check-runs?per_page=100', request.args[0][2])
        self.assertIn('accepted PR-body check run 21 for head',
                      ''.join(args.args[0] for args in stdout.write.call_args_list))

    def test_missing_pr_body_run_fails_after_deadline(self):
        with patch.object(MODULE, 'latest_check', return_value=None):
            with patch.dict(os.environ, {'PR_HEAD': 'head'}):
                with (patch('time.monotonic', side_effect=[0, 590, 600]),
                      patch('time.sleep') as sleep, patch('sys.stdout'), patch('sys.stderr') as stderr):
                    self.assertEqual(MODULE.main(), 1)
        sleep.assert_called_once_with(10)
        self.assertIn('PR-body check has not reported after 600s',
                      ''.join(args.args[0] for args in stderr.write.call_args_list))


if __name__ == '__main__':
    unittest.main()
