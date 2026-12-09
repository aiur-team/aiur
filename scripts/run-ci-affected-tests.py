#!/usr/bin/env python3
"""Run the existing selector's command without evaluating it as shell code."""
import base64
import json
import os
from pathlib import Path
import shlex
import selectors
import signal
import subprocess
import sys
import tempfile
import time

SELECTED_TEST_TIMEOUT_SECONDS = 600
SELECTOR_TIMEOUT_SECONDS = int(os.environ.get('AIUR_CI_SELECTOR_TIMEOUT_SECONDS', 8 * 60))
MAX_CHANGED_TEST_MODULES = 8
TIME_BOMB_CHECK = os.environ.get('AIUR_TIME_BOMB_CHECK', str(Path(__file__).with_name('check-test-time-bombs.py')))
TIME_BOMB_TIMEOUT_SECONDS = float(os.environ.get('AIUR_TIME_BOMB_TIMEOUT_SECONDS',
                                                 str(SELECTED_TEST_TIMEOUT_SECONDS)))
# check-test-time-bombs.py shifts every fixture date literal this many days into
# the past; its `--days` default must stay equal to this value.
TIME_BOMB_SHIFT_DAYS = 35
MAX_REPORTED_TIME_BOMB_FILES = 8


def run_timed(label, command, **options):
    started = time.monotonic()
    try:
        return subprocess.run(command, check=True, **options)
    except subprocess.TimeoutExpired:
        timeout = options.get('timeout')
        print(f'::error::affected-tests {label} exceeded its {timeout}s timeout', file=sys.stderr, flush=True)
        raise
    finally:
        elapsed = time.monotonic() - started
        print(f'::notice::affected-tests {label} duration: {elapsed:.1f}s', file=sys.stderr, flush=True)


def run_selected_tests(command):
    return run_timed('selected tests', command, timeout=SELECTED_TEST_TIMEOUT_SECONDS)


def run_selector(base):
    selector_env = os.environ.copy()
    selector_env["AIUR_CI_SELECTOR_DIAGNOSTICS"] = "1"
    process = subprocess.Popen(
        ['mix', 'aiur.affected_tests', base],
        text=True,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        start_new_session=True,
        env=selector_env,
    )
    output = bytearray()
    deadline = time.monotonic() + SELECTOR_TIMEOUT_SECONDS
    selector_timed_out = False
    with selectors.DefaultSelector() as selector:
        selector.register(process.stdout, selectors.EVENT_READ)
        while selector.get_map():
            remaining = deadline - time.monotonic()
            if remaining <= 0:
                selector_timed_out = True
                break
            if not selector.select(remaining):
                if time.monotonic() >= deadline:
                    selector_timed_out = True
                    break
                continue
            chunk = os.read(process.stdout.fileno(), 8192)
            if chunk:
                output.extend(chunk)
                sys.stdout.buffer.write(chunk)
                sys.stdout.buffer.flush()
            else:
                selector.unregister(process.stdout)

    timed_out = selector_timed_out or (time.monotonic() >= deadline and process.poll() is None)
    if not timed_out and process.poll() is None:
        try:
            process.wait(timeout=max(0, deadline - time.monotonic()))
        except subprocess.TimeoutExpired:
            timed_out = True

    if timed_out:
        try:
            os.killpg(process.pid, signal.SIGTERM)
        except ProcessLookupError:
            pass
        try:
            process.wait(timeout=10)
        except subprocess.TimeoutExpired:
            pass
        # The group can outlive its leader (for example, a child that ignores
        # SIGTERM), so check and kill the group independently before returning.
        try:
            os.killpg(process.pid, 0)
        except ProcessLookupError:
            pass
        else:
            try:
                os.killpg(process.pid, signal.SIGKILL)
            except ProcessLookupError:
                pass
        if process.poll() is None:
            process.wait()
        process.stdout.close()
        raise TimeoutError(
            f'affected-test selector exceeded {SELECTOR_TIMEOUT_SECONDS}s; '
            'see the last selector stage above'
        )

    process.stdout.close()
    selection = output.decode(errors='replace')
    if process.returncode:
        raise subprocess.CalledProcessError(process.returncode, process.args)
    # Preserve the legacy blank line after the selector output.
    print(flush=True)
    return selection


def defer_to_merge_group(notice):
    print(f'::notice::{notice}', flush=True)
    summary_path = os.environ.get('GITHUB_STEP_SUMMARY')
    if summary_path:
        with open(summary_path, 'a', encoding='utf-8') as summary:
            summary.write(f'{notice}\n')


def changed_test_files(base):
    paths = subprocess.check_output(
        ['git', 'diff', '--name-only', base, 'HEAD', '--', 'test'], text=True
    ).splitlines()
    return [path.removeprefix('src/') for path in paths if path.endswith('_test.exs')]


def report_time_bomb_failure(selected):
    """Name a failed time-bomb rerun in the step log.

    The rerun's own error line only reaches the check run as an annotation, so a
    reader of the step log sees a red step with no reason (#7545).
    """
    shown = ', '.join(selected[:MAX_REPORTED_TIME_BOMB_FILES])
    if len(selected) > MAX_REPORTED_TIME_BOMB_FILES:
        shown += f', +{len(selected) - MAX_REPORTED_TIME_BOMB_FILES} more'
    print(f'::error::affected-tests merge-group time-bomb rerun failed: '
          f'scripts/check-test-time-bombs.py exited non-zero for {len(selected)} changed test '
          f'file(s) [{shown}] with every fixture date moved {TIME_BOMB_SHIFT_DAYS} days back. '
          'This is the shifted-date rerun failing, not a timeout (#7545); a fixed date compared '
          'with the real clock is the usual cause (#4691).',
          file=sys.stderr, flush=True)


def run_merge_group_time_bombs(selected):
    started = time.monotonic()
    label = 'merge-group time-bomb rerun'
    timed_out = False
    failed = False
    with tempfile.TemporaryDirectory(prefix='aiur-time-bomb-count-') as temp_dir:
        count_file = Path(temp_dir) / 'count'
        child_env = dict(os.environ, AIUR_TIME_BOMB_COUNT_FILE=str(count_file))
        try:
            try:
                subprocess.run([sys.executable, TIME_BOMB_CHECK, *selected], check=True,
                               timeout=TIME_BOMB_TIMEOUT_SECONDS, env=child_env)
            except subprocess.TimeoutExpired:
                timed_out = True
            except subprocess.CalledProcessError:
                failed = True
                report_time_bomb_failure(selected)
                raise
        finally:
            elapsed = time.monotonic() - started
            file_count = count_file.read_text(encoding='utf-8') if count_file.exists() else 'unknown'
            report = f'{label}: {file_count} dated test files, {elapsed:.1f}s'
            if timed_out:
                report += f' (stopped at its {TIME_BOMB_TIMEOUT_SECONDS:g}s budget)'
                print(f'::warning::affected-tests {report}', file=sys.stderr, flush=True)
            elif not failed:
                print(f'::notice::affected-tests {label} duration: {elapsed:.1f}s', file=sys.stderr, flush=True)
            summary_path = os.environ.get('GITHUB_STEP_SUMMARY')
            if summary_path:
                with open(summary_path, 'a', encoding='utf-8') as summary:
                    summary.write(f'{report}\n')


def merge_group_changed_paths(base):
    """Return paths changed by this merge-group candidate vs its base."""
    return subprocess.check_output(
        ['git', 'diff', '--name-only', f'{base}...HEAD'], text=True
    ).splitlines()


def changed_test_modules(base):
    """Return added or modified ExUnit modules introduced by this PR."""
    changed = subprocess.check_output(
        ['git', 'diff', '--name-only', '--diff-filter=ACMRT', f'{base}...HEAD', '--', 'test'],
        text=True,
    ).splitlines()
    return sorted({
        path.removeprefix('src/')
        for path in changed
        if path.startswith('src/test/') and path.endswith('_test.exs')
    })


def run_changed_test_modules(base):
    modules = changed_test_modules(base)
    for path in modules[:MAX_CHANGED_TEST_MODULES]:
        run_timed(f'changed test module {path}',
                  ['mix', 'test', '--max-cases', '4', path],
                  timeout=SELECTED_TEST_TIMEOUT_SECONDS)
    skipped = modules[MAX_CHANGED_TEST_MODULES:]
    if skipped:
        print('::notice::changed-module isolation ran the first '
              f'{MAX_CHANGED_TEST_MODULES} of {len(modules)} modules; '
              'the grouped affected-tests run still covers skipped modules: '
              + ', '.join(skipped), flush=True)


def main():
    if os.environ.get('GITHUB_EVENT_NAME') == 'merge_group':
        paths = merge_group_changed_paths(sys.argv[1])
        os.environ['AIUR_CI_CHANGED_PATHS_B64'] = base64.b64encode(
            json.dumps(paths).encode('utf-8')
        ).decode('ascii')
    run_changed_test_modules(sys.argv[1])

    selection_started = time.monotonic()
    selection = run_selector(sys.argv[1])
    print(f'::notice::affected-tests selection duration: {time.monotonic() - selection_started:.1f}s',
          file=sys.stderr, flush=True)

    commands = [line for line in selection.splitlines() if line.startswith('cd src && mise exec -- ')]
    if not commands:
        if '# no affected test files detected' not in selection:
            raise ValueError('selector did not produce a supported command')
        if os.environ.get('GITHUB_EVENT_NAME') == 'merge_group':
            print('::notice::merge-group time-bomb guard has no selected tests', flush=True)
        return
    else:
        if len(commands) != 1:
            raise ValueError('selector produced multiple commands')
        command = shlex.split(commands[0].removeprefix('cd src && mise exec -- '))
        if os.environ.get('GITHUB_EVENT_NAME') == 'merge_group':
            selected = changed_test_files(sys.argv[1])
            if selected:
                run_merge_group_time_bombs(selected)
            else:
                print('::notice::merge-group time-bomb guard has no changed test files', flush=True)
            return
        if command == ['make', 'ci']:
            reason = next((line.removeprefix('# full suite recommended: ')
                           for line in selection.splitlines()
                           if line.startswith('# full suite recommended: ')), 'unknown')
            defer_to_merge_group(f'Unsafe affected selection deferred to full CI in the merge queue: {reason}')
        elif command[:4] != ['mix', 'test', '--max-cases', '4']:
            raise ValueError('unsupported selector command')
        else:
            selected_count = len(command[4:])
            if selected_count > 300:
                notice = f'selection {selected_count} files > 300; covered by the merge_group full suite'
                defer_to_merge_group(notice)
            else:
                run_selected_tests(command)
                run_timed('time-bomb rerun', [sys.executable, TIME_BOMB_CHECK, *command[4:]],
                          timeout=SELECTED_TEST_TIMEOUT_SECONDS)


if __name__ == '__main__':
    main()
