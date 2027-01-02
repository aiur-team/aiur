import assert from 'node:assert/strict'
import { execFile, spawnSync } from 'node:child_process'
import { closeSync, mkdtempSync, openSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { promisify } from 'node:util'
import { divide, receipt, share } from '../scripts/ci/groups.mts'
import { plan } from '../scripts/ci/plan.mts'
import { snapshot } from '../scripts/ci/revisions.mts'

const head = snapshot('HEAD'), names = ['early_a', 'early_b', 'verify'], commit = 'a'.repeat(40)
const full = { base: 'b'.repeat(40), changed: ['scripts/ci/plan.mts'], ...plan(head, head, ['scripts/ci/plan.mts']) }
const focused = { base: 'b'.repeat(40), changed: ['README.md'], ...plan(head, head, ['README.md']) }
const lists = Object.keys(full).filter(name => Array.isArray(full[name]) && !['changed', 'reasons'].includes(name)), flags = ['wire', 'apiTools', 'apiIndex']

/** What GitHub shows the last job when everything went well. */
const good = selection => Object.fromEntries(['select', 'early_a', 'early_b'].map(name => [name,
  name === 'select' || selection.full ? { result: 'success', outputs: { receipt: receipt(commit, name, selection), full: String(!!selection.full) } } : { result: 'skipped', outputs: {} }]))

test('the three groups of a full run do everything exactly once, for every number of component files', () => {
  const { tests } = full
  for (const files of [[], tests.slice(0, 1), tests.slice(0, 2), tests.slice(0, 7), tests, ['components/a/new.test.ts', ...tests], tests.slice(1)]) for (const apiIndex of [true, false]) {
    const selection = { ...full, tests: files, apiIndex, unpacked: ['x'] }, parts = names.map(name => divide(selection, name))
    for (const list of lists) assert.deepEqual(parts.flatMap(part => part[list]).sort(), [...selection[list]].sort(), list)
    for (const flag of flags) assert.equal(parts.filter(part => part[flag]).length, Number(selection[flag]), flag)
    assert(Math.abs(parts[1].tests.length - parts[2].tests.length) < 2)
  }
  assert(Object.keys(full).every(name => ['base', 'changed', 'full', 'reasons', ...lists, ...flags].includes(name)))
  for (const name of names) assert.throws(() => divide({ ...full, browsers: ['x'] }, name), /No CI group does browsers/)
})

test('every stage of a full run belongs to one group, and the component files of two groups are all that the runner finds', async t => {
  const run = async (...args) => JSON.parse((await promisify(execFile)(process.execPath, ['scripts/ci/run.mts', '--list', ...args, '--all'], { maxBuffer: 2 ** 24 })).stdout)
  const [whole, ...parts] = await Promise.all([run(), ...names.map(name => run('--group', name))])
  assert.deepEqual(parts.map(part => part.stages), [['wire', 'types', 'bash', 'api', 'repository', 'crates'], ['packages', 'components'], ['models', 'components']])
  for (const list of lists) assert.deepEqual(parts.flatMap(part => part[list]).sort(), whole[list], list)
  // The runner exits right after its last line. A busy pipe can lose the end of such a list, and a file cannot.
  const dir = mkdtempSync(join(tmpdir(), 'aiur-groups-')), file = openSync(join(dir, 'list'), 'w')
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  assert.equal(spawnSync(process.execPath, ['scripts/test-components.mts', '--list'], { stdio: ['ignore', file, 'inherit'] }).status, 0)
  closeSync(file)
  const found = readFileSync(join(dir, 'list'), 'utf8').trim().split('\n').map(line => JSON.parse(line.slice('selected '.length)))
  assert.deepEqual(parts.flatMap(part => part.tests).sort(), found)
})

test('a component file that is missing from both halves, or is in both, goes red against the files on disk', () => {
  // Read here without the planner, the groups or the runner. Halves that all lack the same file still agree with each other.
  const disk = readdirSync('components', { recursive: true, withFileTypes: true }).filter(entry => entry.isFile())
    .map(entry => join(entry.parentPath, entry.name)).filter(path => !path.includes('/node_modules/'))
    .filter(path => /\.test\.m?ts$/.test(path) || /\/test\/.+\.spec\.m?ts$/.test(path)).sort()
  const halves = tests => ['early_b', 'verify'].map(name => divide({ ...full, tests }, name).tests)
  const agree = ([one, two]) => !one.some(file => two.includes(file)) && Math.abs(one.length - two.length) < 2
  const check = parts => {
    const all = parts.flat()
    assert.deepEqual({ missing: disk.filter(file => !all.includes(file)), twice: all.filter((file, i) => all.indexOf(file) !== i), unknown: all.filter(file => !disk.includes(file)) },
      { missing: [], twice: [], unknown: [] })
  }
  const parts = halves(full.tests)
  assert(disk.length > 1 && agree(parts))
  check(parts)
  for (const file of [disk[0], disk[1], disk.at(-1)]) {
    const short = halves(full.tests.filter(path => path !== file))
    assert(agree(short), file)
    assert.throws(() => check(short), error => assert.deepEqual(error.actual, { missing: [file], twice: [], unknown: [] }) ?? true)
    const both = parts.map(half => half.includes(file) ? half : [...half, file])
    assert.throws(() => check(both), error => assert.deepEqual(error.actual, { missing: [], twice: [file], unknown: [] }) ?? true)
  }
})

test('the last job goes on only after the same selection and, on a full run, both other parts', () => {
  assert.deepEqual(share(commit, 'verify', full, good(full)), divide(full, 'verify'))
  assert.equal(share(commit, 'verify', focused, good(focused)), focused)
  assert.equal(share(commit, 'select', full, {}), undefined)
  for (const name of ['early_a', 'early_b']) {
    assert.deepEqual(share(commit, name, full, { select: good(full).select }), divide(full, name))
    assert.throws(() => share(commit, name, focused, { select: good(focused).select }), /stays in one job/)
    for (const jobs of [{}, good(full), { select: { result: 'failure' } }, { select: good(focused).select }]) assert.throws(() => share(commit, name, full, jobs))
  }
  const other = (selection, sha = commit) => name => ({ result: 'success', outputs: { receipt: receipt(sha, name, selection) } })
  const wrong = {
    absent: () => undefined, failed: () => ({ result: 'failure', outputs: {} }), cancelled: () => ({ result: 'cancelled', outputs: {} }), skipped: () => ({ result: 'skipped', outputs: {} }),
    'without a receipt': () => ({ result: 'success', outputs: {} }), 'failed with a receipt': name => ({ ...good(full)[name], result: 'failure' }),
    'of another commit': other(full, 'c'.repeat(40)), 'of another group': name => good(full)[names.find(row => row !== name)] ?? good(full).early_a,
    'without the API index check': other({ ...full, apiIndex: !full.apiIndex }), 'without a base': other({ ...full, full: 'audit or unavailable base' }),
    'with one file less': other({ ...full, tests: full.tests.slice(1) }), 'of a focused run': other(focused),
  }
  for (const [label, job] of Object.entries(wrong)) for (const name of ['select', 'early_a', 'early_b'])
    assert.throws(() => share(commit, 'verify', full, { ...good(full), [name]: job(name) }), label + ' ' + name)
  const { early_b, ...two } = good(full)
  for (const jobs of [undefined, null, {}, two, { ...good(full), more: early_b }]) assert.throws(() => share(commit, 'verify', full, jobs), /Expected the results/)
  // A first job that saw a full run cannot end as a focused one, and the other way round.
  for (const jobs of [good(full), { ...good(full), select: good(focused).select }, { ...good(focused), select: good(full).select }, { ...good(focused), early_a: { result: 'failure' } }])
    assert.throws(() => share(commit, 'verify', focused, jobs))
  assert.throws(() => share(commit, 'verify', full, good(focused)))
})
