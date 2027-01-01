import assert from 'node:assert/strict'
import { lstatSync, readdirSync, readFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import test from 'node:test'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const limit = 1_000
const skipped = new Set(['node_modules', 'vendor', 'vendored', 'third_party', 'third-party',
  'generated', '__generated__', 'dist', 'target', 'coverage'])

function isTest(path) {
  const name = path.split('/').at(-1)
  if (!/\.(?:[cm]?[jt]s|[jt]sx|rs|bash|sh|bats)$/.test(name)) return false
  if (/\.d\.[cm]?ts$/.test(name)) return false
  // A generated label cannot exempt a suite selected by the repository runners.
  if (/^checks\/[^/]+\.test\.mjs$/.test(path)) return true
  if (path.startsWith('components/') && /\.test\.m?ts$|\/test\/.+\.spec\.m?ts$/.test(path)) return true
  if (path.startsWith('docs/formal/')) return true
  if (path.split('/').some(part => skipped.has(part)) || /(?:^|\.)(?:generated|vendor)\./.test(name)) return false
  if (path.startsWith('checks/')) return true
  if (/\/(?:tests?|__tests__)\//.test(path)) return true
  if (/^(?:components|docs\/research)\//.test(path) && /^test[-_]/.test(name)) return true
  return /(?:^|[._-])(?:tests?|spec)\.[^.]+$/.test(name)
}

function checkSize(path, text) {
  const lines = text.split(/\r\n?|\n/)
  if (lines.at(-1) === '') lines.pop()
  assert(lines.length <= limit, path + ' has ' + lines.length + ' lines. Split tests by behavior to stay within ' + limit + '.')
}

function checkFolder(directory, root = '.') {
  for (const entry of readdirSync(join(root, directory), { withFileTypes: true })) {
    const path = directory + '/' + entry.name
    if (entry.name === 'node_modules') continue
    assert(!entry.isSymbolicLink(), 'Cannot check linked test path ' + path)
    if (entry.isDirectory()) {
      if (!skipped.has(entry.name) || path.startsWith('components/') || path.startsWith('docs/formal/')) checkFolder(path, root)
    } else if (isTest(path)) {
      assert(entry.isFile(), 'Expected a regular test at ' + path)
      checkSize(path, readFileSync(join(root, path), 'utf8'))
    }
  }
}

test('first-party tests and executable decision models stay within 1,000 physical lines', () => {
  for (const root of ['checks', 'components', 'scripts', 'docs/formal', 'docs/research']) {
    assert(lstatSync(root).isDirectory(), 'Expected a regular directory at ' + root)
    checkFolder(root)
  }
})

test('a nested model is counted even inside a folder named generated', t => {
  const root = mkdtempSync(join(tmpdir(), 'aiur-line-check-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const folder = 'docs/formal/BO-02/generated'
  mkdirSync(join(root, folder), { recursive: true })
  writeFileSync(join(root, folder, 'rule.mts'), '// one line\n'.repeat(1_001))
  assert.throws(() => checkFolder('docs/formal', root), /rule\.mts has 1001 lines/)
})

test('a line ending completes a line and a second ending adds a blank line', () => {
  for (const end of ['\n', '\r\n']) {
    const first = ('// Case' + end).repeat(999)
    checkSize('ok', first + 'last')
    checkSize('ok', first + 'last' + end)
    checkSize('ok', first + end)
    const full = first + 'last' + end
    for (const extra of [end, 'more', 'more' + end])
      assert.throws(() => checkSize('long', full + extra), /long has 1001 lines/)
  }
})

test('include test helpers and composition models without imposing a production limit', () => {
  for (const path of ['components/a/src/x.test.ts', 'components/a/test/helper.mts', 'components/a/test-services.mjs',
    'components/a/generated/a.test.ts', 'components/a/test/file.generated.spec.ts',
    'components/a/src/cache.generated.test.mts', 'checks/job.generated.test.mjs',
    'docs/research/demo/benchmark/pilot.test.mts', 'docs/research/demo/tools/test-view.mjs',
    'docs/formal/BO-02/aux.generated.mts',
    'components/a/tests/cli.rs', 'components/a/src/helper_tests.rs', 'checks/test.cjs', 'scripts/setup.test.bash',
    'components/a/examples/d.test.ts', 'components/a/src/board.spec.tsx', 'scripts/api-docs.test.mts',
    'scripts/tools.spec.sh', 'docs/formal/BO-02/allowance.mts', 'docs/formal/Aiur.mts', 'docs/formal/flows/Landing.mts'])
    assert(isTest(path), path)
  for (const path of ['components/a/src/x.ts', 'components/a/src/checks.ts', 'components/a/tools/check.mts',
    'components/a/review.sh', 'scripts/test-components.mts', 'checks/data.json', 'checks/name.generated.mjs',
    'components/a/vendor/other.spec.ts', 'checks/bundle.vendor.js', 'docs/formal/flows/types.d.ts'])
    assert(!isTest(path), path)
})

test('contributors and the planning, work and review skills link to one source standard', () => {
  const read = path => readFileSync(path, 'utf8')
  assert.match(read('CONTRIBUTING.md'), /^## Source standards$/m)
  const target = 'CONTRIBUTING.md#source-standards'
  assert(read('AGENTS.md').includes('](' + target + ')'))
  assert(read('CONTRIBUTING.md').includes('](#source-standards)'))
  for (const skill of ['ponytail', 'tdd', 'code-review']) {
    const path = '.agents/skills/aiur-' + skill + '/SKILL.md'
    assert(read(path).includes('](../../../' + target + ')'), path)
  }
})
