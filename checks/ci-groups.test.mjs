import assert from 'node:assert/strict'
import { execFile, execFileSync, spawnSync } from 'node:child_process'
import { closeSync, existsSync, mkdtempSync, openSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import test from 'node:test'
import { promisify } from 'node:util'
import { covers, divide, onDisk, receipt, share } from '../scripts/ci/groups.mts'
import { plan } from '../scripts/ci/plan.mts'
import { snapshot } from '../scripts/ci/revisions.mts'

const head = snapshot('HEAD'), names = ['part_a', 'part_b', 'part_c'], before = ['select', ...names]
const at = { commit: 'a'.repeat(40), run: '7/1' }, again = { ...at, run: '7/2' }
const full = { base: 'b'.repeat(40), changed: ['scripts/ci/plan.mts'], ...plan(head, head, ['scripts/ci/plan.mts']) }
const focused = { base: 'b'.repeat(40), changed: ['README.md'], ...plan(head, head, ['README.md']) }
const lists = Object.keys(full).filter(name => Array.isArray(full[name]) && !['changed', 'reasons'].includes(name)), flags = ['wire', 'apiTools', 'apiIndex']

/** What GitHub shows the last job when everything went well in this attempt. */
const good = (selection, when = at) => Object.fromEntries(before.map(name => [name,
  name === 'select' || selection.full ? { result: 'success', outputs: { receipt: receipt(when, name, selection), full: String(!!selection.full) } } : { result: 'skipped', outputs: {} }]))

test('the three parts of a full run do everything exactly once, for every number of component files', () => {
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

test('every stage of a full run belongs to one part, and the component files of two parts are all that the runner finds', async t => {
  const run = async (...args) => JSON.parse((await promisify(execFile)(process.execPath, ['scripts/ci/run.mts', '--list', ...args, '--all'], { maxBuffer: 2 ** 24 })).stdout)
  const [whole, ...parts] = await Promise.all([run(), ...[...names, 'verify', 'select'].map(name => run('--group', name))])
  assert.deepEqual(parts.map(part => part.stages), [['wire', 'types', 'bash', 'api', 'repository', 'crates', 'packages'], ['components'], ['models', 'components'], [], []])
  for (const list of lists) assert.deepEqual(parts.flatMap(part => part[list]).sort(), whole[list], list)
  // The runner exits right after its last line. A busy pipe can lose the end of such a list, and a file cannot.
  const dir = mkdtempSync(join(tmpdir(), 'aiur-groups-')), file = openSync(join(dir, 'list'), 'w')
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  assert.equal(spawnSync(process.execPath, ['scripts/test-components.mts', '--list'], { stdio: ['ignore', file, 'inherit'] }).status, 0)
  closeSync(file)
  const found = readFileSync(join(dir, 'list'), 'utf8').trim().split('\n').map(line => JSON.parse(line.slice('selected '.length)))
  assert.deepEqual(parts.flatMap(part => part.tests).sort(), found)
})

test('the preview of a focused run shows every stage under the last job and none under the others', async () => {
  // The same revision on both sides is the smallest focused run.
  const same = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()
  const list = async group => JSON.parse((await promisify(execFile)(process.execPath, ['scripts/ci/run.mts', '--list', '--group', group, '--base', same], { maxBuffer: 2 ** 24 })).stdout)
  const [last, ...others] = await Promise.all(['verify', 'select', ...names].map(list))
  assert.deepEqual([last.full, last.stages, last.checks], [undefined, ['repository'], ['checks/links.test.mjs', 'scripts/ci/plan.test.mts']])
  for (const part of others) assert.deepEqual([part.stages, ...lists.map(name => part[name]), ...flags.map(name => part[name])], [[], ...lists.map(() => []), ...flags.map(() => false)])
})

test('a test file that is missing from every part, or is in two, goes red against the files on disk', () => {
  // Read here without the planner, the groups or the runner. Parts that all lack the same file still agree with each other.
  const disk = readdirSync('components', { recursive: true, withFileTypes: true }).filter(entry => entry.isFile())
    .map(entry => join(entry.parentPath, entry.name)).filter(path => !path.includes('/node_modules/'))
    .filter(path => /\.test\.m?ts$/.test(path) || /\/test\/.+\.spec\.m?ts$/.test(path)).sort()
  const checks = [...readdirSync('checks').filter(name => name.endsWith('.test.mjs')).map(name => 'checks/' + name), 'scripts/ci/plan.test.mts', 'scripts/api-docs.test.mts'].sort()
  const own = onDisk(), parts = names.map(name => divide(full, name)), red = (name, files) => error => error.message === 'Not exactly once in a full run, ' + name + ': ' + files
  assert.deepEqual({ tests: own.tests.sort(), checks: own.checks.sort() }, { tests: disk, checks })
  assert.deepEqual([parts.flatMap(part => part.tests).sort(), parts.flatMap(part => part.checks).sort()], [disk, checks])
  covers(full, own)
  for (const file of [disk[0], disk[1], disk.at(-1)]) {
    const short = { ...full, tests: full.tests.filter(path => path !== file) }, [, two, three] = names.map(name => divide(short, name))
    assert(Math.abs(two.tests.length - three.tests.length) < 2 && !two.tests.some(path => three.tests.includes(path)), file)
    assert.throws(() => covers(short, own), red('tests', file))
    // The selection is right here, and each part leaves out or repeats the file.
    assert.throws(() => covers(full, own, parts.map(part => ({ ...part, tests: part.tests.filter(path => path !== file) }))), red('tests', file))
    assert.throws(() => covers(full, own, [{ ...parts[0], tests: [file] }, ...parts.slice(1)]), red('tests', file))
  }
  // This very test, which would otherwise be the only guard, and each part and kind of work.
  const guard = 'checks/ci-groups.test.mjs'
  assert.throws(() => covers({ ...full, checks: full.checks.filter(path => path !== guard) }, own), red('checks', guard))
  assert.throws(() => covers(full, own, parts.map(part => ({ ...part, checks: part.checks.filter(path => path !== guard) }))), red('checks', guard))
  for (const absent of [0, 1, 2]) assert.throws(() => covers(full, own, parts.filter((_, i) => i !== absent)), /Not exactly once/)
  for (const name of ['models', 'packages', 'wire']) {
    assert.throws(() => covers(full, own, parts.map(part => ({ ...part, [name]: Array.isArray(part[name]) ? [] : false }))), new RegExp('once in a full run, ' + name))
    assert.throws(() => covers(full, own, parts.map(part => ({ ...part, [name]: full[name] }))), new RegExp('once in a full run, ' + name))
  }
})

test('the last job passes a full run only after the same selection and all three parts', () => {
  assert.equal(share(at, 'verify', full, good(full)), undefined)
  assert.equal(share(at, 'verify', focused, good(focused)), focused)
  assert.equal(share(at, 'select', full, {}), undefined)
  for (const name of names) {
    assert.deepEqual(share(at, name, full, { select: good(full).select }), divide(full, name))
    assert.throws(() => share(at, name, focused, { select: good(focused).select }), /stays in one job/)
    for (const jobs of [{}, good(full), { select: { result: 'failure' } }, { select: good(focused).select }]) assert.throws(() => share(at, name, full, jobs))
  }
  const other = (selection, when = at) => name => ({ result: 'success', outputs: { receipt: receipt(when, name, selection) } })
  const wrong = {
    absent: () => undefined, failed: () => ({ result: 'failure', outputs: {} }), cancelled: () => ({ result: 'cancelled', outputs: {} }), skipped: () => ({ result: 'skipped', outputs: {} }),
    unknown: () => ({ outputs: {} }), 'without a receipt': () => ({ result: 'success', outputs: {} }), 'failed with a receipt': name => ({ ...good(full)[name], result: 'failure' }),
    'of another commit': other(full, { ...at, commit: 'c'.repeat(40) }), 'of another run': other(full, { ...at, run: '8/1' }), 'of another job': name => good(full)[before.find(row => row !== name)],
    'without the API index check': other({ ...full, apiIndex: !full.apiIndex }), 'without a base': other({ ...full, full: 'audit or unavailable base' }),
    'with one file less': other({ ...full, tests: full.tests.slice(1) }), 'of a focused run': other(focused),
  }
  for (const [label, job] of Object.entries(wrong)) for (const name of before)
    assert.throws(() => share(at, 'verify', full, { ...good(full), [name]: job(name) }), /Use Re-run all jobs\.$/, label + ' ' + name)
  const { part_c, ...rest } = good(full)
  for (const jobs of [undefined, null, {}, rest, { ...good(full), more: part_c }]) assert.throws(() => share(at, 'verify', full, jobs), /Expected the results/)
  // A first job that saw a full run cannot end as a focused one, and the other way round.
  for (const jobs of [good(full), { ...good(full), select: good(focused).select }, { ...good(focused), select: good(full).select }, { ...good(focused), part_a: { result: 'failure' } }])
    assert.throws(() => share(at, 'verify', focused, jobs))
  assert.throws(() => share(at, 'verify', full, good(focused)))
})

test('only results of the same attempt count, so an older success never covers anything newer', () => {
  const old = good(full), now = good(full, again), message = /^Error: \w+ has no receipt from this attempt for this commit and selection\. Use Re-run all jobs\.$/
  // Everything ran again, as after Re-run all jobs or when the owner lets a held pull request run.
  assert.equal(share(again, 'verify', full, now), undefined)
  assert.equal(share(again, 'verify', focused, good(focused, again)), focused)
  for (const name of names) assert.deepEqual(share(again, name, full, { select: now.select }), divide(full, name))
  for (const name of before) {
    // A success that did not run again, whatever the others did, and a newer end next to an older receipt.
    assert.throws(() => share(again, 'verify', full, { ...now, [name]: old[name] }), message)
    assert.throws(() => share(again, 'verify', full, { ...old, [name]: now[name] }), message)
    for (const result of ['failure', 'cancelled', 'skipped', undefined, 'new'])
      for (const outputs of [old[name].outputs, now[name].outputs]) assert.throws(() => share(again, 'verify', full, { ...now, [name]: { result, outputs } }), /did not pass: .*Use Re-run all jobs\.$/)
  }
  // After Re-run failed jobs the selection is older, also for a part and for a focused run.
  for (const name of names) assert.throws(() => share(again, name, full, { select: old.select }), message)
  assert.throws(() => share(again, 'verify', focused, good(focused)), message)
})

test('the command itself compares the parts with the disk, checks the jobs before it and then does its own part', t => {
  const dir = mkdtempSync(join(tmpdir(), 'aiur-job-')), proof = join(dir, 'receipt'), less = join(dir, 'less')
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const git = (args, env = {}) => execFileSync('git', args, { encoding: 'utf8', env: { ...process.env, ...env } }).trim(), own = git(['rev-parse', '--absolute-git-dir'])
  // Without a usable base this is a full run. Nothing prepares the Rust cache, so part A stops right at its first check.
  const run = (group, jobs, repository = own) => {
    rmSync(proof, { force: true })
    const { status, stdout, stderr } = spawnSync(process.execPath, ['scripts/ci/run.mts', '--group', group, '--base', '0'.repeat(40)], { encoding: 'utf8', maxBuffer: 2 ** 24, timeout: 60_000, env: {
      PATH: process.env.PATH, HOME: dir, AIUR_TYPESCRIPT: process.env.AIUR_TYPESCRIPT, GIT_DIR: repository, AIUR_CI_JOBS: JSON.stringify(jobs), AIUR_CI_RUN: '7/1', AIUR_CI_RECEIPT: proof } })
    const stages = [...stdout.matchAll(/^ci-stage (.*"started".*)$/gm)].map(([, line]) => JSON.parse(line).stage).filter(stage => !['verification', 'selection'].includes(stage))
    return { status, stages, error: /^Error: (.*)$/m.exec(stderr)?.[1], receipt: existsSync(proof) && readFileSync(proof, 'utf8').split('\n')[0].slice('receipt='.length) }
  }
  const { receipt: selected, ...first } = run('select', {}), as = name => selected.replace(':select:', ':' + name + ':')
  assert.deepEqual(first, { status: 0, stages: [], error: undefined })
  assert(selected.startsWith('7/1:' + git(['rev-parse', 'HEAD']) + ':select:full:'), selected)
  const jobs = Object.fromEntries(before.map(name => [name, { result: 'success', outputs: { receipt: as(name) } }]))
  const { error, ...part } = run('part_a', { select: jobs.select })
  assert.deepEqual(part, { status: 1, stages: ['wire'], receipt: false })
  assert.match(error, /^Missing Rust wire evidence/)
  assert.deepEqual(run('verify', jobs), { status: 0, stages: [], error: undefined, receipt: as('verify') })
  assert.deepEqual(run('verify', { ...jobs, part_b: { ...jobs.part_b, result: 'failure' } }), { status: 1, stages: [], error: 'part_b did not pass: failure. Use Re-run all jobs.', receipt: false })
  // A revision without one of the checks on disk, in a repository of its own that borrows the objects. Nothing changes here.
  git(['init', '--quiet', '--bare', less])
  writeFileSync(join(less, 'objects/info/alternates'), resolve(git(['rev-parse', '--git-path', 'objects'])) + '\n')
  const there = { GIT_DIR: less, GIT_WORK_TREE: '.', GIT_INDEX_FILE: join(dir, 'index'), GIT_AUTHOR_NAME: 'x', GIT_AUTHOR_EMAIL: 'x', GIT_COMMITTER_NAME: 'x', GIT_COMMITTER_EMAIL: 'x' }
  git(['read-tree', git(['rev-parse', 'HEAD^{tree}'])], there)
  git(['update-index', '--force-remove', 'checks/order.test.mjs'], there)
  git(['update-ref', 'HEAD', git(['commit-tree', git(['write-tree'], there), '-m', 'x'], there)], there)
  for (const [group, needs] of [['select', {}], ['verify', jobs]])
    assert.deepEqual(run(group, needs, less), { status: 1, stages: [], error: 'Not exactly once in a full run, checks: checks/order.test.mjs', receipt: false })
})

// Compares the text, because running every stage here would take minutes. Update it with a deliberate change of these calls.
test('the command runs every stage of its part, each with its whole list', () => {
  const runner = readFileSync('scripts/ci/run.mts', 'utf8')
  for (const call of ['\n  for (const [stage, task] of stages(selection)) await timed(stage, task)\n', '\n  if (part) await execute(part)\n  writeFileSync(proof, ',
    "'--checks', ...checks)", "'checks/verify-models.mjs', ...models)",
    "'scripts/packages/check.mts', ...(full ? ['--all'] : packages))", "'--require-managers', ...(full && !group ? [] : ['--selected', ...tests])))"]) assert(runner.includes(call), call)
})
