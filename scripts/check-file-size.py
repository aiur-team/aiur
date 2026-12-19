#!/usr/bin/env python3
"""Prevent new oversized text files and growth of existing debt using Git blobs."""

import argparse
import os
from pathlib import Path, PurePosixPath
import subprocess
import sys
import tempfile

from file_size_census import census, render

LIMIT = 500
# Package managers generate one complete dependency graph per lockfile.
GENERATED_LOCKFILES = {
    b'packages/aiur-conversation/package-lock.json',
    b'packages/aiur-mobile/package-lock.json',
    b'packages/aiur-style/package-lock.json',
    b'packages/streamdeck/package-lock.json',
    b'website/bun.lock',
    b'website/docs-app/bun.lock',
    b'website/package-lock.json',
}
LOCKFILE_REGEN = {
    'package-lock.json': ['npm', 'install', '--package-lock-only', '--ignore-scripts', '--no-audit', '--no-fund'],
    'bun.lock': ['bun', 'install', '--lockfile-only', '--ignore-scripts'],
}
LOCKFILE_REGEN_TIMEOUT = 120
SKILL_MOUNTS = ('.codex/skills', '.agents/skills')
CLAUDE_SKILLS = '.claude/skills'
SKILL_PATHS = (CLAUDE_SKILLS, *SKILL_MOUNTS)
VENDORED_DIRS = {'vendor', 'vendored', 'third_party'}
# Imported design and Khala contract retained byte-for-byte as vendored source.
# Docs diagrams are generated standalone HTML/SVG exports (aiur-diagram skill); the JSON beside each is the source.
VENDORED_PATHS = {'src/test/fixtures/build_home/design-source', 'src/priv/listener_spec/v1',
                  'website/docs-app/public/diagrams'}


def line_count_exempt(path):
    """Whether a tracked path is exempt from the line-count limit."""
    if path in GENERATED_LOCKFILES:
        return True
    parts = PurePosixPath(os.fsdecode(path)).parts
    if any(parts[:len(PurePosixPath(root).parts)] == PurePosixPath(root).parts for root in SKILL_PATHS):
        return True
    if VENDORED_DIRS.intersection(parts):
        return True
    return any(
        parts[:len(PurePosixPath(root).parts)] == PurePosixPath(root).parts
        for root in VENDORED_PATHS
    )


def git(*args):
    return subprocess.check_output(['git', '-C', str(Path.cwd()), *args], stderr=subprocess.PIPE)


def counts(revision, batch, cache):
    files = {}
    for entry in git('ls-tree', '-r', '-z', revision).split(b'\0'):
        if not entry:
            continue
        metadata, path = entry.split(b'\t', 1)
        mode, kind, sha = metadata.split()
        if kind != b'blob':
            continue
        if mode == b'120000':
            files[path] = 'symlink'
            continue
        if sha not in cache:
            batch.stdin.write(sha + b'\n')
            batch.stdin.flush()
            header = batch.stdout.readline().split()
            if len(header) != 3 or header[1] != b'blob':
                raise ValueError('cannot read Git blob')
            blob = batch.stdout.read(int(header[2]))
            if batch.stdout.read(1) != b'\n':
                raise ValueError('incomplete Git blob response')
            try:
                blob.decode('utf-8')
                cache[sha] = 'binary' if b'\0' in blob else blob.count(b'\n') + int(bool(blob) and not blob.endswith(b'\n'))
            except UnicodeDecodeError:
                cache[sha] = 'binary'
        files[path] = cache[sha]
    return files


def lockfile_verified(head, path):
    """Check that the package manager reproduces the committed lockfile byte for byte."""
    lockfile = PurePosixPath(os.fsdecode(path))
    try:
        with tempfile.TemporaryDirectory(prefix='lockfile-') as scratch:
            manifest = lockfile.with_name('package.json')
            (Path(scratch) / manifest.name).write_bytes(git('show', f'{head}:{manifest}'))
            expected = git('show', f'{head}:{lockfile}')
            output = Path(scratch) / lockfile.name
            output.write_bytes(expected)
            subprocess.run(LOCKFILE_REGEN[lockfile.name], cwd=scratch, check=True, capture_output=True,
                           timeout=LOCKFILE_REGEN_TIMEOUT)
            if output.read_bytes() == expected:
                return True
    except (subprocess.SubprocessError, OSError):
        print(f'{lockfile}: could not regenerate lockfile (check package manager, manifest, or registry); failing closed')
        return False
    print(f'{lockfile}: regeneration did not reproduce the committed lockfile byte for byte')
    return False


def trees(base, head):
    cache = {}
    with subprocess.Popen(['git', '-C', str(Path.cwd()), 'cat-file', '--batch'], stdin=subprocess.PIPE, stdout=subprocess.PIPE) as batch:
        try:
            before = counts(base, batch, cache)
            after = counts(head, batch, cache)
        finally:
            batch.stdin.close()
            batch.wait()
    return before, after


def check(base, head):
    changed = subprocess.check_output(
        ['git', '-C', str(Path.cwd()), 'diff', '--no-renames', '--diff-filter=ACDMRT', '--name-only', '-z', base, head]
    ).split(b'\0')
    added = set(subprocess.check_output(
        ['git', '-C', str(Path.cwd()), 'diff', '--no-renames', '--diff-filter=A', '--name-only', '-z', base, head]
    ).split(b'\0'))
    mount_failures = 0
    for path in changed:
        if not path:
            continue
        name = path.decode('utf-8', errors='backslashreplace')
        display_name = name.encode('unicode_escape').decode('ascii')
        for mount in SKILL_MOUNTS:
            if name == mount or name.startswith(mount + '/'):
                if path in added and not (mount == '.codex/skills' and is_canonical_codex_link(head, path)):
                    print(f'{display_name}: new tracked entry under mounted skill path {mount} is rejected')
                    mount_failures += 1
                break
        else:
            if name == CLAUDE_SKILLS or name.startswith(CLAUDE_SKILLS + '/'):
                before = tree_entry(base, path)
                after = tree_entry(head, path)
                symlink = before == '120000' or after == '120000'
                if symlink:
                    print(f'{display_name}: tracked symlink under mounted skill path {CLAUDE_SKILLS} is rejected')
                    mount_failures += 1

    before, after = trees(base, head)
    failures = mount_failures
    for path, current in sorted(after.items()):
        previous = before.get(path, 0)
        exempt = line_count_exempt(path)
        name = path.decode('utf-8', errors='backslashreplace')
        # Escape control characters so each result occupies exactly one line.
        name = name.encode('unicode_escape').decode('ascii')
        if path in GENERATED_LOCKFILES and path in changed:
            if not isinstance(current, int):
                print(f'{name}: generated lockfile must be a regular text file')
                failures += 1
            elif not lockfile_verified(head, path):
                failures += 1
            else:
                print(f'{name}: lockfile regenerates identically')
            continue
        if current == 'symlink':
            print(f'{name}: symlink (not followed)')
            continue
        text_before = isinstance(previous, int)
        if current == 'binary':
            failed = text_before and path in before
        else:
            baseline = previous if text_before else 0
            failed = not exempt and current > LIMIT and (baseline <= LIMIT or current > baseline)
            if not exempt and not failed and 200 < current <= LIMIT and current > baseline:
                print(f'notice: {name}: {current} lines; give a cohesion reason above 200')
        if failed:
            print(f'{name}: base {previous} -> head {current} (limit {LIMIT})')
            failures += 1
    return int(bool(failures))


def is_canonical_codex_link(revision, path):
    """A new `.codex/skills/<name>` entry is allowed only as the symlink `../../.claude/skills/<name>`."""
    name = os.fsdecode(path).removeprefix('.codex/skills/')
    if '/' in name or tree_entry(revision, path) != '120000':
        return False
    return git('cat-file', 'blob', f'{revision}:{os.fsdecode(path)}') == f'../../.claude/skills/{name}'.encode()


def tree_entry(revision, path):
    result = subprocess.run(
        ['git', 'ls-tree', '-z', revision, '--', os.fsdecode(path)],
        check=True, capture_output=True,
    ).stdout
    for entry in result.split(b'\0'):
        if not entry:
            continue
        metadata, name = entry.split(b'\t', 1)
        if name == path:
            return metadata.split(b' ', 1)[0].decode('ascii')
    return None


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--base', help='baseline commit (default: merge base with origin/main)')
    parser.add_argument('--head', default='HEAD', help='commit to check (default: HEAD)')
    parser.add_argument('--census', nargs=2, metavar=('BASE', 'HEAD'), help='report tracked-text LOC by area, excluding moves from churn')
    parser.add_argument('--json', action='store_true', help='emit census as JSON')
    args = parser.parse_args()
    if args.json and not args.census:
        parser.error('--json requires --census')
    try:
        base_arg, head_arg = args.census or (args.base, args.head)
        head = git('rev-parse', '--verify', f'{head_arg}^{{commit}}').decode().strip()
        base = base_arg or git('merge-base', head, 'origin/main').decode().strip()
        base = git('rev-parse', '--verify', f'{base}^{{commit}}').decode().strip()
        if args.census:
            report = census(*trees(base, head), git, base, head, limit=LIMIT, exempt=line_count_exempt)
            render(report, args.json)
            return 0
        return check(base, head)
    except (subprocess.CalledProcessError, ValueError, OSError) as error:
        print(f'file size gate: base not available; fetch origin/main (or the supplied base); {error}', file=sys.stderr)
        return 1


if __name__ == '__main__':
    sys.exit(main())
