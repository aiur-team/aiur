#!/usr/bin/env bash
set -euo pipefail

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
python3 - "$repo_root" <<'PY'
import json
from pathlib import Path
import os
import shutil
import subprocess
import sys
import tempfile

source = Path(sys.argv[1])
checker = source / 'scripts/check-file-size.py'
workflow = (source / '.github/workflows/ci.yml').read_text()
job = workflow.split('  workflow-security:', 1)[1].split('  build:', 1)[0]
assert 'docs_only' not in job
assert 'fetch-depth: 0' in job
assert 'run: bash scripts/test-check-file-size.sh' in job
handoff = workflow.split('  pre-handoff:', 1)[1].split('  workflow-security:', 1)[0]
action = (source / '.github/actions/pre-handoff/action.yml').read_text()
assert 'fetch-depth: 0' in handoff and 'uses: ./.github/actions/pre-handoff' in handoff
assert 'run: scripts/run-pre-handoff-guards.sh' in action and 'GH_TOKEN' not in action
assert 'python3 scripts/check-file-size.py --base <BASE_SHA>' in (source / 'scripts/pre-handoff-guards.list').read_text()
assert 'File size gate' not in workflow


def git(repo, *args):
    return subprocess.check_output(['git', '-C', str(repo), *args]).decode().strip()


def commit(repo):
    git(repo, 'add', '.')
    git(repo, 'commit', '--allow-empty', '-qm', 'fixture')
    return git(repo, 'rev-parse', 'HEAD')


def write(repo, files):
    for name, data in files.items():
        path = repo / name
        if data is None:
            path.unlink(missing_ok=True)
        elif isinstance(data, tuple) and data[0] == 'symlink':
            path.parent.mkdir(parents=True, exist_ok=True)
            path.symlink_to(data[1])
        else:
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(data)


def run(repo, expected, snippet='', *args, env=None):
    result = subprocess.run(['python3', str(checker), *args], cwd=repo, capture_output=True, text=True, env=env)
    assert result.returncode == expected, (args, result.returncode, result.stdout, result.stderr)
    assert snippet in result.stdout + result.stderr, (snippet, result.stdout, result.stderr)
    return result.stdout


def lines(n):
    return b'x\n' * n


with tempfile.TemporaryDirectory(prefix='file-size-', dir=os.environ.get('TMPDIR')) as scratch:
    root = Path(scratch)
    repo = root / 'repo'
    repo.mkdir()
    git(repo, 'init', '-q', '-b', 'feature')
    for key, value in [('gc.auto', '0'), ('maintenance.auto', 'false'), ('gc.autoDetach', 'false')]:
        git(repo, 'config', key, value)
    git(repo, 'config', 'user.email', 'fixture@example.invalid')
    git(repo, 'config', 'user.name', 'Fixture')
    cases = [
        ('new 500', {}, {'file': lines(500)}, 0, 'notice: file: 500 lines'),
        ('new 501', {}, {'file': lines(501)}, 1, 'file: base 0 -> head 501 (limit 500)'),
        ('600-line Claude skill exempt', {}, {'.claude/skills/x/SKILL.md': lines(600)}, 0, ''),
        ('600-line vendored source exempt', {}, {'src/priv/static/vendor/x.js': lines(600)}, 0, ''),
        ('600-line Stream Deck vendored asset exempt', {}, {'packages/streamdeck/assets/vendor/x.svg': lines(600)}, 0, ''),
        ('build-home design source exempt', {}, {'src/test/fixtures/build_home/design-source/Aiur Dashboard.html': lines(600)}, 0, ''),
        ('build-home fixture sibling remains gated', {}, {'src/test/fixtures/build_home/other/Aiur Dashboard.html': lines(600)}, 1,
         'src/test/fixtures/build_home/other/Aiur Dashboard.html: base 0 -> head 600 (limit 500)'),
        ('build-home design prefix remains gated', {}, {'src/test/fixtures/build_home/design-source-copy/source.js': lines(600)}, 1,
         'src/test/fixtures/build_home/design-source-copy/source.js: base 0 -> head 600 (limit 500)'),
        ('generated docs diagram exempt', {}, {'website/docs-app/public/diagrams/x/x.architecture.html': lines(600)}, 0, ''),
        ('docs public sibling remains gated', {}, {'website/docs-app/public/other/x.html': lines(600)}, 1,
         'website/docs-app/public/other/x.html: base 0 -> head 600 (limit 500)'),
        ('600-line ordinary source still fails', {}, {'src/lib/x.ex': lines(600)}, 1, 'src/lib/x.ex: base 0 -> head 600 (limit 500)'),
        ('no final newline', {}, {'file': lines(499) + b'x'}, 0, 'file: 500 lines'),
        ('unchanged debt', {'file': lines(700)}, {'file': lines(700)}, 0, ''),
        ('crossing limit', {'file': lines(480)}, {'file': lines(520)}, 1, 'base 480 -> head 520'),
        ('shrinking debt', {'file': lines(700)}, {'file': lines(699)}, 0, ''),
        ('growing debt', {'file': lines(700)}, {'file': lines(701)}, 1, 'base 700 -> head 701'),
        ('rename debt', {'old': lines(700)}, {'old': None, 'new': lines(700)}, 1, 'new: base 0 -> head 700'),
        ('copy debt', {'old': lines(700)}, {'new': lines(700)}, 1, 'new: base 0 -> head 700'),
        ('text to NUL binary', {'file': lines(10)}, {'file': lines(10) + b'\0'}, 1, 'base 10 -> head binary'),
        ('text to invalid UTF-8', {'file': lines(10)}, {'file': b'\xff'}, 1, 'base 10 -> head binary'),
        ('new binary', {}, {'file': lines(900) + b'\0'}, 0, ''),
        ('binary to oversized text', {'file': b'\0'}, {'file': lines(501)}, 1, 'base binary -> head 501'),
        ('cohesion notice', {}, {'file': lines(250)}, 0, 'notice: file: 250 lines; give a cohesion reason'),
        ('skill skips cohesion notice', {}, {'.claude/skills/x/SKILL.md': lines(250)}, 0, ''),
        ('vendor skips cohesion notice', {}, {'src/priv/static/vendor/x.js': lines(250)}, 0, ''),
        ('growing cohesion notice', {'file': lines(201)}, {'file': lines(250)}, 0, 'notice: file: 250 lines'),
        ('empty file', {}, {'file': b''}, 0, ''),
        ('empty count', {'file': b''}, {'file': lines(501)}, 1, 'base 0 -> head 501'),
        ('CRLF', {}, {'file': b'x\r\n' * 500}, 0, 'file: 500 lines'),
        ('unusual path', {}, {'tab\tline\nfile': lines(501)}, 1, 'tab\\tline\\nfile: base 0 -> head 501'),
        ('new Claude skill source', {}, {'.claude/skills/aiur-agent/references/new.md': lines(1)}, 0, ''),
        ('Claude skill source edit', {'.claude/skills/aiur-agent/SKILL.md': lines(1)}, {'.claude/skills/aiur-agent/SKILL.md': lines(2)}, 0, ''),
        ('Claude skill symlink', {}, {'.claude/skills/aiur-agent': ('symlink', '../installed/aiur-agent')}, 1, 'tracked symlink under mounted skill path .claude/skills is rejected'),
        ('Codex skill mount', {}, {'.codex/skills/new-skill': b'../.claude/skills/new-skill\n'}, 1, 'new tracked entry under mounted skill path .codex/skills is rejected'),
        ('Codex skill canonical link', {}, {'.codex/skills/new-skill': ('symlink', '../../.claude/skills/new-skill')}, 0, ''),
        ('Codex skill link wrong target', {}, {'.codex/skills/new-skill': ('symlink', '../../.claude/skills/other')}, 1, 'new tracked entry under mounted skill path .codex/skills is rejected'),
        ('Codex skill directory', {}, {'.codex/skills/new-skill/SKILL.md': lines(1)}, 1, 'new tracked entry under mounted skill path .codex/skills is rejected'),
        ('Muse skill mount', {}, {'.agents/skills/new-skill/SKILL.md': lines(1)}, 1, 'new tracked entry under mounted skill path .agents/skills is rejected'),
        ('exact mount root', {}, {'.claude/skills': ('symlink', '../skills')}, 1, 'tracked symlink under mounted skill path .claude/skills is rejected'),
        ('existing mounted skill edit', {'.codex/skills/aiur-agent': b'old target\n'}, {'.codex/skills/aiur-agent': lines(600)}, 0, ''),
        ('existing mounted skill deletion', {'.agents/skills/old/SKILL.md': lines(1)}, {'.agents/skills/old/SKILL.md': None}, 0, ''),
        ('rename out of Codex mount', {'.codex/skills/old.md': lines(1)}, {'.codex/skills/old.md': None, 'moved/old.md': lines(1)}, 0, ''),
    ]
    for title, before, after, expected, snippet in cases:
        for path in repo.iterdir():
            if path.name == '.git':
                continue
            if path.is_dir() and not path.is_symlink():
                shutil.rmtree(path)
            else:
                path.unlink()
        write(repo, before)
        base = commit(repo)
        write(repo, after)
        head = commit(repo)
        run(repo, expected, snippet, '--base', base, '--head', head)
        print(f'PASS: {title}')

    base = commit(repo)
    (root / 'outside').write_bytes(lines(900))
    (repo / 'link').symlink_to(root / 'outside')
    head = commit(repo)
    run(repo, 0, 'link: symlink (not followed)', '--base', base)
    print('PASS: symlink to untracked 900-line target')

    # Baselines deliberately differ from origin/main=HEAD: empty comparisons must not pass.
    for path in repo.iterdir():
        if path.is_file() or path.is_symlink():
            path.unlink()
    write(repo, {'file': lines(480)})
    base = commit(repo)
    write(repo, {'file': lines(520)})
    head = commit(repo)
    git(repo, 'update-ref', 'refs/remotes/origin/main', head)
    (repo / 'scripts').mkdir()
    (repo / 'scripts/check-file-size.py').write_bytes(checker.read_bytes())
    (repo / 'scripts/file_size_census.py').write_bytes((checker.parent / 'file_size_census.py').read_bytes())
    git(repo, 'config', 'remote.origin.url', str(repo))
    git(repo, 'config', 'remote.origin.fetch', '+refs/heads/*:refs/remotes/origin/*')
    git(repo, 'update-ref', 'refs/remotes/origin/integration', base)
    git(repo, 'update-ref', 'refs/remotes/origin/main', base)
    git(repo, 'branch', '--set-upstream-to=origin/integration', 'feature')
    run(repo, 1, 'base 480 -> head 520')
    print('PASS: default merge base with origin/main')
    run(repo, 1, 'base not available; fetch origin/main', '--base', 'missing-base')
    git(repo, 'update-ref', '-d', 'refs/remotes/origin/main')
    run(repo, 1, 'base not available; fetch origin/main')
    print('PASS: unavailable base fails closed')
    shallow = root / 'shallow'
    subprocess.run(['git', '-C', str(root), 'clone', '-q', '--depth=1', f'file://{repo}', str(shallow)], check=True)
    run(shallow, 1, 'base not available; fetch origin/main', '--base', base)
    print('PASS: shallow checkout fails closed')

    write(repo, {'file': lines(480)})
    base = commit(repo)
    write(repo, {'website/docs-app/oversized.md': lines(501)})
    head = commit(repo)
    assert git(repo, 'diff', '--name-only', base, head) == 'website/docs-app/oversized.md'

    # The tool fixture produces known bytes independently of the committed candidate.
    tools = root / 'package-manager-bin'
    tools.mkdir()
    for tool, target, args in (
        ('npm', 'package-lock.json', 'install --package-lock-only --ignore-scripts --no-audit --no-fund'),
        ('bun', 'bun.lock', 'install --lockfile-only --ignore-scripts'),
    ):
        executable = tools / tool
        executable.write_text(
            '#!/bin/sh\nset -eu\n'
            f'test "$*" = "{args}"\n'
            'test -f package.json\n'
            f'cp "$LOCKFILE_FIXTURE" {target}\n'
        )
        executable.chmod(0o755)
    known = root / 'expected-lockfile'
    known.write_bytes(lines(502))
    tool_env = dict(os.environ, PATH=f'{tools}{os.pathsep}{os.environ["PATH"]}', LOCKFILE_FIXTURE=str(known))
    unavailable = dict(tool_env, LOCKFILE_FIXTURE=str(root / 'missing-lockfile'))

    lockfile = 'packages/streamdeck/package-lock.json'
    bun_lockfile = 'website/bun.lock'
    write(repo, {lockfile: lines(501), 'packages/streamdeck/package.json': b'{}\n',
                 'website/package.json': b'{}\n'})
    base = commit(repo)
    write(repo, {lockfile: lines(502), bun_lockfile: lines(502)})
    generated = commit(repo)
    output = run(repo, 0, f'{lockfile}: lockfile regenerates identically',
                 '--base', base, '--head', generated, env=tool_env)
    assert f'{bun_lockfile}: lockfile regenerates identically' in output, output
    print('PASS: regenerated npm and Bun lockfiles can exceed 500 lines')

    write(repo, {lockfile: lines(501) + b'y\n'})
    edited_lockfile = commit(repo)
    run(repo, 1, f'{lockfile}: regeneration did not reproduce', '--base', generated,
        '--head', edited_lockfile, env=tool_env)
    print('PASS: same-size lockfile edit fails byte comparison')

    write(repo, {lockfile: lines(499)})
    smaller = commit(repo)
    run(repo, 1, f'{lockfile}: regeneration did not reproduce', '--base', generated,
        '--head', smaller, env=tool_env)
    print('PASS: edited lockfile below 500 lines fails byte comparison')

    run(repo, 1, f'{lockfile}: could not regenerate lockfile', '--base', base, '--head', generated, env=unavailable)
    run(repo, 0, '', '--base', generated, '--head', generated, env=unavailable)
    print('PASS: generator failure is rejected for changed lockfiles and unchanged lockfiles are skipped')

    for replacement in (b'\0binary', ('symlink', 'package.json')):
        write(repo, {lockfile: None})
        write(repo, {lockfile: replacement})
        replacement_head = commit(repo)
        run(repo, 1, f'{lockfile}: generated lockfile must be a regular text file',
            '--base', generated, '--head', replacement_head, env=tool_env)
    print('PASS: binary and symlink lockfile replacements are rejected')

    lookalike = 'pkg/package-lock.json'
    write(repo, {lockfile: None})
    write(repo, {lockfile: lines(502)})
    write(repo, {lookalike: lines(502)})
    head = commit(repo)
    run(repo, 1, f'{lookalike}: base 0 -> head 502', '--base', generated, '--head', head, env=tool_env)
    print('PASS: unlisted lockfile path remains gated')

    # The fixture already contains one ordinary oversized docs path at both revisions.
    report = json.loads(run(repo, 0, '', '--census', base, head, '--json'))
    assert report['ordinary_oversized_files'] == {'base': 1, 'head': 2}, report
    run(repo, 0, 'Ordinary oversized files: 1 (base), 2 (head).', '--census', base, head)
    print('PASS: census counts ordinary oversized paths and excludes allowlisted lockfiles')

    # Census fixtures use unique lines so rename similarity and edit churn are real.
    content = b''.join(f'line {i}\n'.encode() for i in range(100))
    edited = content.replace(b'line ', b'edit ', 10)
    census_cases = [
        ('delete source', {'src/lib/a.ex': content}, {'src/lib/a.ex': None},
         {'source': (100, 0, 0, 100, 0)}, 0),
        ('unchanged rename', {'src/lib/a.ex': content}, {'src/lib/a.ex': None, 'src/lib/b.ex': content},
         {'source': (100, 100, 0, 0, 100)}, 0),
        ('rename with edits', {'src/lib/a.ex': content}, {'src/lib/a.ex': None, 'src/lib/b.ex': edited},
         {'source': (100, 100, 10, 10, 90)}, 0),
        ('cross-area rename', {'src/lib/a.ex': content}, {'src/lib/a.ex': None, 'src/test/a_test.exs': content},
         {'source': (100, 0, 0, 0, 100), 'test': (0, 100, 0, 0, 0)}, 0),
        ('unchanged copy', {'src/lib/a.ex': content}, {'src/lib/b.ex': content},
         {'source': (100, 200, 0, 0, 100)}, 0),
        ('copy with edits', {'src/lib/a.ex': content}, {'src/lib/b.ex': edited},
         {'source': (100, 200, 10, 10, 90)}, 0),
        ('areas and counter', {}, {'vendor/a.min.js': b'x', 'src/priv/static/vendor/a.js': b'v\n',
                                  'pkg/package-lock.json': b'{}\n', 'mix.lock': b'{}\n',
                                  'pkg/pnpm-lock.yaml': b'p\n', 'pkg/bun.lockb': b'b\n',
                                  'spec/widget.test.js': b't\n', 'docs/a.txt': b'd\n',
                                  'website/docs-app/a.txt': b'w\n', 'README.md': b'r\n', 'misc': b'm\r\n'},
         {'generated/vendor': (0, 6, 6, 0, 0), 'test': (0, 1, 1, 0, 0),
          'docs': (0, 3, 3, 0, 0), 'other': (0, 1, 1, 0, 0)}, 0),
        ('binary changes', {'image': b'\0old', 'src/lib/a.ex': b'x\n'},
         {'image': b'\0new', 'src/lib/a.ex': b'\xff', 'new.bin': b'\0'},
         {'source': (1, 0, 0, 1, 0)}, 3),
        ('binary to text', {'misc': b'\0'}, {'misc': b'x'}, {'other': (0, 1, 1, 0, 0)}, 1),
        ('text with binary Git attribute', {'.gitattributes': b'*.ex -diff\n', 'src/lib/a.ex': content},
         {'src/lib/a.ex': edited}, {'source': (100, 100, 10, 10, 0), 'other': (1, 1, 0, 0, 0)}, 0),
        ('add text with binary Git attribute', {'.gitattributes': b'*.ex -diff\n'},
         {'src/lib/a.ex': content}, {'source': (0, 100, 100, 0, 0), 'other': (1, 1, 0, 0, 0)}, 0),
        ('delete text with binary Git attribute', {'.gitattributes': b'*.ex -diff\n', 'src/lib/a.ex': content},
         {'src/lib/a.ex': None}, {'source': (100, 0, 0, 100, 0), 'other': (1, 1, 0, 0, 0)}, 0),
        ('unusual rename paths', {'src/lib/tab\tline\na.ex': content},
         {'src/lib/tab\tline\na.ex': None, 'docs/tab\tline\nb.md': content},
         {'source': (100, 0, 0, 0, 100), 'docs': (0, 100, 0, 0, 0)}, 0),
    ]
    for index, (title, before, after, expected_rows, binary) in enumerate(census_cases):
        fixture = root / f'census-{index}'
        fixture.mkdir()
        git(fixture, 'init', '-q')
        git(fixture, 'config', 'user.email', 'fixture@example.invalid')
        git(fixture, 'config', 'user.name', 'Fixture')
        write(fixture, before)
        base = commit(fixture)
        write(fixture, after)
        head = commit(fixture)
        report = json.loads(run(fixture, 0, '', '--census', base, head, '--json'))
        assert report['binary_changes'] == binary, (title, report)
        for label, row in report['areas'].items():
            values = tuple(row[key] for key in ('base', 'head', 'added', 'removed', 'moved'))
            assert values == expected_rows.get(label, (0, 0, 0, 0, 0)), (title, label, values)
        markdown = run(fixture, 0, '| Area | Base | Head | Added | Removed | Moved |', '--census', base, head)
        assert f'Binary changes: {binary} (files, not lines).' in markdown
        print(f'PASS: census {title}')

    # Symlink target content is excluded; changing it to regular text counts that text.
    fixture = root / 'census-link'
    fixture.mkdir()
    git(fixture, 'init', '-q')
    git(fixture, 'config', 'user.email', 'fixture@example.invalid')
    git(fixture, 'config', 'user.name', 'Fixture')
    base = commit(fixture)
    (fixture / 'link').symlink_to(root / 'outside')
    head = commit(fixture)
    report = json.loads(run(fixture, 0, '', '--census', base, head, '--json'))
    assert all(value == 0 for row in report['areas'].values() for value in row.values()), report
    assert report['binary_changes'] == 0
    (fixture / 'link').unlink()
    write(fixture, {'link': b'x\n'})
    text_head = commit(fixture)
    report = json.loads(run(fixture, 0, '', '--census', head, text_head, '--json'))
    assert report['areas']['other'] == dict(base=0, head=1, added=1, removed=0, moved=0), report
    run(fixture, 1, 'base not available', '--census', 'missing', text_head)
    run(fixture, 2, '--json requires --census', '--json')
    print('PASS: census symlink exclusion, text transition and invalid arguments')
PY
python3 "$repo_root/scripts/test-prepare-skill-mount-merge.py"
