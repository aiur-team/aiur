#!/usr/bin/env python3
"""Grandfather pre-rollout PRs, then validate current local-test evidence."""
import argparse
from datetime import datetime
import json
from pathlib import Path
import re
import subprocess
import tempfile


def timestamp(value):
    return datetime.fromisoformat(value.replace('Z', '+00:00'))


def activation_time(root, base):
    # First-parent history dates rollout at landing, rather than the feature commit.
    dates = subprocess.check_output([
        'git', '-C', str(root), 'log', '--first-parent', '--diff-filter=A',
        '--format=%cI', '--reverse', base, '--', 'scripts/check-pr-body.py',
    ], text=True).splitlines()
    return timestamp(dates[0]) if dates else None


def needs_check(pr, cutoff):
    return cutoff is not None and timestamp(pr['created_at']) > cutoff


TESTED_HEAD = re.compile(r'^Tested head: ([0-9a-fA-F]{40})\s*$', re.M)
REFERENCE = re.compile(
    r'(?i)\b(close|closes|closed|fix|fixes|fixed|resolve|resolves|resolved)\s*:?[ \t]*'
    r'(?P<reference>(?:[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+)?#\d+|'
    r'https?://github\.com/aiur-team/aiur/issues/\d+)'
)
DECLARATION = re.compile(r'(?i)^(?P<kind>part of|refs|closes)\s+#(?P<number>\d+)\s*$')
CLASSIFY = '''
[approved, current, main, body, head] = System.argv()
read = &(&1 |> File.read!() |> JSON.decode!())
case Aiur.Events.GithubCIPoller.ApprovalCarry.classify_diffs(read.(approved), read.(current), read.(main), File.read!(body), head) do
  :carried -> :ok
  verdict -> IO.inspect(verdict, label: "PR body gate: contribution differs"); System.halt(1)
end
'''


GIT_TIMEOUT = 60
UI_LABELS = {'area:ui', 'role:ui'}
DESIGN = re.compile(r'^Design:[ \t]*(?P<value>\S.*?)\s*$', re.M)
COMPONENTS = re.compile(r'^Components:[ \t]*\S', re.M)


def issue_number(reference):
    match = re.search(r'(?:#|/issues/)(\d+)$', reference)
    return match.group(1) if match else None


def check_closing_references(body):
    """Reject prose that makes a non-closing PR close its declared issue."""
    lines = (body or '').splitlines()
    declaration = DECLARATION.match(lines[0].strip()) if lines else None
    if not declaration:
        return True

    kind, declared = declaration.group('kind').lower(), declaration.group('number')
    matches = [
        (line_number, match.group(0).strip(), issue_number(match.group('reference')))
        for line_number, line in enumerate(lines, 1)
        for match in REFERENCE.finditer(line)
    ]
    if kind in ('part of', 'refs'):
        offending = [(number, phrase) for number, phrase, target in matches if target == declared]
        for number, phrase in offending:
            print(f'PR body gate: line {number}: {phrase!r} closes declared {kind.title()} issue #{declared}')
        return not offending

    warnings = [(number, phrase, target) for number, phrase, target in matches
                if target != declared]
    for number, phrase, target in warnings:
        print(f'PR body gate: warning: line {number}: {phrase!r} also closes issue #{target}')
    return True


def check_design_lines(body, labels, root):
    """A UI PR names its Claude Design export (a path in the checkout) and its aiur-style components."""
    if not UI_LABELS & {label.lower() for label in labels}:
        return True
    body = body or ''
    design = DESIGN.search(body)
    problems = []
    if not design:
        problems.append('UI PR needs a "Design: <export path>" line naming the Claude Design export')
    elif not (Path(root) / design.group('value').strip('`')).exists():
        problems.append(f'Design: {design.group("value")!r} is not a path in this checkout')
    if not COMPONENTS.search(body):
        problems.append('UI PR needs a "Components:" line naming the aiur-style components used or added')
    for problem in problems:
        print(f'PR body gate: {problem}')
    return not problems


def git(root, *args):
    return subprocess.check_output(['git', '-C', str(root), *args], text=True, timeout=GIT_TIMEOUT)


def compare(root, base, head):
    """A GitHub compare body built from the checkout's history, so a hung network call cannot stall the gate."""
    base = git(root, 'rev-parse', f'{base}^{{commit}}').strip()
    merge_base = git(root, 'merge-base', base, head).strip()
    raw = iter(git(root, 'diff', '--raw', '-z', '--no-abbrev', '-M', merge_base, head).split('\0')[:-1])
    files = []
    for meta in raw:
        _modes, _new_mode, _old_sha, sha, status = meta.split()
        path = next(raw)
        files.append({'filename': next(raw), 'previous_filename': path, 'sha': sha} if status[0] in 'RC'
                     else {'filename': path, 'sha': sha})
    diff = git(root, 'diff', '--no-color', '--no-ext-diff', '-M', merge_base, head)
    patches = re.split(r'^diff --git .*\n', diff, flags=re.M)[1:]
    if len(patches) != len(files):
        raise ValueError(f'{len(files)} files but {len(patches)} patches')
    for file, chunk in zip(files, patches):
        hunk = re.search(r'^@@ ', chunk, re.M)
        if hunk:
            file['patch'] = chunk[hunk.start():].rstrip('\n')
    return {'status': 'ahead' if merge_base == base else 'diverged',
            'merge_base_commit': {'sha': merge_base}, 'files': files, 'complete': True}


def is_ancestor(root, tested, head):
    return subprocess.run(['git', '-C', str(root), 'merge-base', '--is-ancestor', tested, head],
                          capture_output=True, check=False).returncode == 0


def only_merges_after(root, tested, head):
    """Require every commit on the tested-to-head ancestry path to be a merge."""
    try:
        commits = git(root, 'rev-list', '--reverse', '--ancestry-path', f'{tested}..{head}').splitlines()
        return bool(commits) and all(
            len(git(root, 'rev-list', '--parents', '-n', '1', commit).split()) == 3
            for commit in commits
        )
    except (subprocess.CalledProcessError, subprocess.TimeoutExpired):
        return False


def identical_contribution(pr, tested, root):
    """Accept tested evidence only across merge-only history with unchanged contribution."""
    head = pr['head']['sha']
    if not is_ancestor(root, tested, head) or not only_merges_after(root, tested, head):
        return False
    try:
        base = pr['base']['sha']
        approved, current = compare(root, base, tested), compare(root, base, head)
        bases = approved['merge_base_commit']['sha'], current['merge_base_commit']['sha']
        main = {'files': []} if bases[0] == bases[1] else compare(root, *bases)
    except (subprocess.CalledProcessError, subprocess.TimeoutExpired, ValueError, StopIteration, KeyError, TypeError) as error:
        print(f'PR body gate: contribution comparison unavailable: {error}')
        return False
    if main.get('status', 'ahead') != 'ahead':
        return False
    with tempfile.TemporaryDirectory(prefix='pr-body-carry-') as scratch:
        paths = []
        for name, content in [('approved', json.dumps(approved)), ('current', json.dumps(current)),
                              ('main', json.dumps(main)), ('body', pr['body'] or '')]:
            path = Path(scratch) / name
            path.write_text(content, encoding='utf-8')
            paths.append(str(path))
        return subprocess.run([
            'elixir', '-r', 'src/lib/aiur/events/github_ci_poller/approval_carry.ex',
            '-e', CLASSIFY, '--', *paths, tested,
        ], cwd=root, check=False).returncode == 0


def evidence_head(pr, root):
    """Return the head the evidence must name and the mode that accepts it."""
    head = pr['head']['sha']
    match = TESTED_HEAD.search(pr['body'] or '')
    tested = match and match.group(1).lower()
    if tested and tested != head.lower() and identical_contribution(pr, tested, root):
        return tested, f'tested at {tested}; later commits are main merges only'
    return head, 'exact head'


def check_evidence(pr, root, labels=()):
    if not check_closing_references(pr.get('body')) or not check_design_lines(pr.get('body'), labels, root):
        return 1
    head, mode = evidence_head(pr, root)
    print(f'PR body gate: Tested head mode: {mode}')
    with tempfile.TemporaryDirectory(prefix='pr-body-') as scratch:
        body = Path(scratch) / 'body.md'
        body.write_text(pr['body'] or '', encoding='utf-8')
        return subprocess.run([
            'elixir', '-r', 'src/lib/aiur/local_test_evidence.ex', '-r', 'src/lib/aiur/pr_body_lint.ex',
            '-r', 'src/lib/mix/tasks/pr_body.check.ex',
            '-e', 'Mix.start(); Mix.Tasks.PrBody.Check.run(System.argv())',
            '--', '--file', str(body), '--head', head,
        ], cwd=root, check=False).returncode


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--pr-json', required=True)
    parser.add_argument('--base', required=True)
    parser.add_argument('--issue-json', help='the declared issue; a UI label requires Design: and Components: lines')
    args = parser.parse_args()
    root = Path(__file__).resolve().parent.parent
    pr = json.loads(Path(args.pr_json).read_text(encoding='utf-8'))
    cutoff = activation_time(root, args.base)
    if not needs_check(pr, cutoff):
        print('PR body gate: exempt (opened before rollout, or gate not yet landed on base).')
        return 0
    issue = json.loads(Path(args.issue_json).read_text(encoding='utf-8')) if args.issue_json else {}
    return check_evidence(pr, root, [label['name'] for label in issue.get('labels', [])])


if __name__ == '__main__':
    raise SystemExit(main())
