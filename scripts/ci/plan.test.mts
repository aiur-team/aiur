import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { test } from 'node:test'
import { files } from '../../docs/formal/catalog.mts'
import { affectedBy, componentCase } from './consumers.mts'
import { reuseImports, validateInputs } from './inputs.mts'
import { requireCase, type Owner } from '../packages/index.mts'
import { ts } from '../api-docs/inspect.mts'
import { checkSourceReferences } from '../packages/compile.mts'
import { packagesFor } from './packages.mts'
import { cratesFor } from './crates.mts'
import { checkWire, checkWireReport } from './wire.mts'
import { plan } from './plan.mts'
import { compare, snapshot } from './revisions.mts'

const current = snapshot('HEAD')
const select = (...paths: string[]) => plan(current, current, paths)
const owner = (slug: string, entry: string) => 'components/' + slug + '/' + entry
const runner = (path: string) => owner('group-runner', path)
const progress = ['group-providers','group-runner','group-telemetry','run-snapshots']
// The Runner bundle already packs Model Registry as an optional peer for funded workers.
const operator = ['cli', 'group-build-order', 'request-service', 'shared-contracts']
const subscription = ['aiur-sdk','cli','event-journal','shared-contracts']
const cliHosts = [...new Set([...operator, ...subscription])].sort()
// Packing Workflow already brings its optional Request and HTTP peers.
const workflowInputs = ['event-journal','group-workflow','shared-contracts']
const workflowReviews = [...workflowInputs, 'request-service', 'web-api-host'].sort()
const admission = ['group-build-order','group-scheduler','group-tickets','group-tracker','repository-mirror']
const landing = ['merge-queue','review-policy']
const family = ['group-providers','group-runner', ...landing]
const restart = ['configuration','group-queue','group-runner','host-capacity','project-runtime']
const running = [...new Set([...progress.filter(name => name !== 'group-providers'), ...landing, ...restart])].sort()
const session = [...running, 'group-usage'].sort()
const reviewCycle = ['group-runner','group-tickets','group-triggers','group-workflow','message-delivery','repository-mirror','review-policy']
const reviewingSession = [...new Set([...session, ...reviewCycle, 'group-intake', 'spend-limits', 'work-claims'])].sort()
const verify = (path: string) => owner('verify', path)
const tests = (p: ReturnType<typeof plan>, path: string) => p.tests.some(file => file === path)

test('a single case stays a single case, a docs correction starts no component or model', () => {
  const file = verify('test/page.test.ts')
  const p = select(file)
  assert.deepEqual(p.tests, [file])
  assert.deepEqual(p.models, [])
  assert.deepEqual(p.types, [file])
  const docs = select('README.md')
  assert.ok(docs.checks.includes('checks/links.test.mjs'))
  assert.ok(docs.checks.includes('checks/evidence.test.mjs'))
  for (const files of [docs.tests, docs.models, docs.types, docs.api]) assert.deepEqual(files, [])
})

test('a spec follows an imported component without installing packages for a spec edit', () => {
  const path = owner('fixture', 'test/embed.spec.ts'), other = owner('fixture', 'test/other.test.ts')
  const head = new Map(current)
  head.set(path, { oid: 'changed', code: "import { x } from '../../request/request-widget/card.ts'" })
  head.set(other, { oid: 'unrelated', code: '' })
  const selected = plan(current, head, [path])
  assert.deepEqual(selected.tests, [path])
  assert.deepEqual(selected.types, [path])
  assert.deepEqual(selected.packages, [])
  assert.deepEqual(selected.models, [])
  const consumer = plan(head, head, [owner('request', 'request-widget/card.ts')])
  assert.equal(consumer.tests.filter(file => file === path).length, 1)
  assert.ok(!consumer.tests.includes(other))
  assert.ok(plan(undefined, head).tests.includes(path))
})

test('moving an unchanged spec within an owner does not trigger its unrelated install cases', () => {
  const oldPath = owner('group-testing', 'test/old.spec.ts'), newPath = owner('group-testing', 'test/new.spec.ts')
  const entry = { oid: 'original', code: '' }, before = new Map(current).set(oldPath, entry)
  const after = new Map(current).set(newPath, entry), moved = plan(before, after, compare(before, after))
  assert.deepEqual(moved.tests, [newPath])
  assert.deepEqual(moved.packages, [])
  assert.deepEqual(moved.models, [])
  const duplicate = owner('group-testing', 'test/another.spec.ts'), twoRemoved = new Map(before).set(duplicate, entry)
  const oneMoved = plan(twoRemoved, after, compare(twoRemoved, after))
  assert.ok(oneMoved.tests.includes(owner('group-testing', 'test/consumer.test.ts')))
  const retired = plan(before, current, [oldPath])
  assert.ok(retired.tests.includes(owner('group-testing', 'test/consumer.test.ts')))
  assert.deepEqual(retired.packages, [])
})

test('refreshing the API index checks the generated bytes without selecting component suites', () => {
  const path = 'docs/api.json', p = select(path)
  assert.equal(p.apiIndex, true)
  assert.equal(p.apiTools, false)
  assert.deepEqual(p.checks, ['scripts/api-docs.test.mts', 'scripts/ci/plan.test.mts'])
  for (const values of [p.tests, p.models, p.types, p.api, p.packages]) assert.deepEqual(values, [])
  const removed = new Map(current)
  removed.delete(path)
  assert.equal(plan(current, removed, [path]).apiIndex, true)
  assert.equal(plan(undefined, current).apiIndex, true)
  assert.equal(select('docs/api.md').apiIndex, false)
  const single = select(runner('src/session.ts'))
  assert.equal(single.apiIndex, false)
  assert.ok(single.checks.includes('scripts/ci/plan.test.mts'))
  assert.ok(!single.checks.includes('scripts/api-docs.test.mts'))
  const both = select(path, runner('src/session.ts'))
  assert.equal(both.apiIndex, true)
  assert.deepEqual(both.tests, single.tests)
  assert.deepEqual(both.packages, single.packages)
})

test('a generator change verifies the saved result even if no component changed', () => {
  for (const input of ['scripts/api-docs.mts', 'scripts/api-docs/inspect.mts']) {
    const p = select(input)
    assert.equal(p.apiIndex, true)
    assert.equal(p.apiTools, true)
    assert.deepEqual(p.tests, input.endsWith('inspect.mts') ? [sdk] : [])
  }
})

test('a generator test edit stays local even if a previous source patch left the index stale', () => {
  const file = 'scripts/api-docs.test.mts', p = select(file)
  assert.equal(p.apiIndex, false)
  assert.deepEqual(p.types, [file])
  assert.ok(p.checks.includes(file))
  for (const values of [p.tests, p.models, p.api, p.packages]) assert.deepEqual(values, [])
})

test('model roots and helper paths run once without unrelated implementation tests', () => {
  const p = select('docs/formal/BO-52/controls.test.mts')
  assert.deepEqual(p.models, ['BO-52'])
  assert.deepEqual(p.tests, [])
  assert.ok(p.checks.includes('checks/formal.test.mjs'))
  assert.deepEqual(select('docs/formal/flows/Resume.mts').models, ['Resume'])
  for (const root of ['BO-77', 'BO-01','Aiur','flows/Resume'])
    assert.ok(tests(select('docs/formal/' + root + '.mts'), verify('test/tool.test.ts')))
})

test('a Runner edit includes real peers, a subprocess, callers and the handoff it exercises', () => {
  const p = select(runner('src/session.ts'))
  for (const test of ['features.test.mts', 'test/handoff.test.mts', 'test/profile.test.mts', 'examples/delegate.test.mts'])
    assert.ok(tests(p, runner(test)), test)
  assert.ok(!tests(p, verify('test/page.test.ts')))
  assert.ok(p.models.includes('BO-01'))
  assert.ok(p.models.includes('Dispatch'))
  assert.ok(!p.models.includes('BO-77'))
  assert.ok(p.api.includes(runner('src/session.ts')))
})

test('selection follows cross-package runtime and type imports in the consumer direction', () => {
  const p = select(owner('group-testing', 'src/assess.ts'))
  for (const file of ['test/table.test.ts','test/evidence.test.ts']) assert.ok(tests(p, verify(file)))
  assert.ok(!tests(p, verify('test/page.test.ts')))
  const q = select(owner('group-skills','manifest.ts'))
  assert.ok(tests(q, runner('test/profile.test.mts')))
  assert.ok(!tests(q, verify('test/page.test.ts')))
})

test('the public docs example follows the installed verifier, guide and both rendered styles', () => {
  const spec = owner('documentation-site', 'test/public-site.spec.ts')
  for (const file of ['LICENSE', 'NOTICE', 'scripts/packages/compile.mts']) {
    assert.ok(tests(select(file), spec), file)
  }
  for (const path of ['conversation-widget/src/media.ts', 'conversation-widget/package.json',
    'documentation-site/src/publication.ts', 'documentation-site/examples/embed.md',
    'group-build-order/styles/review.css', 'ui-kit/styles/scoped-controls.css']) {
    assert.ok(tests(select('components/' + path), spec), path)
  }
  assert.ok(!tests(select('docs/api.md'), spec))
})

test('a remote pickup follows the worker packet and tool inputs without broadening unrelated cases', () => {
  const pickup = owner('group-scheduler', 'examples/pickup.test.mts')
  for (const file of ['pickup', 'pickup-host'])
    assert.deepEqual(select(owner('group-scheduler', 'examples/' + file + '.mts')).tests, [pickup])
  assert.deepEqual(select('docs/standalone.mts').tests,
    [runner('examples/assignment.test.mts'), pickup, owner('group-scheduler', 'examples/team.test.mts')])
  for (const file of [
    'docs/v1.mts', 'docs/formal/BO-30.mts', verify('tools/check.mts'), runner('examples/assignment.mts'),
    '.agents/skills/aiur-verify/SKILL.md', '.agents/skills/aiur-typescript/SKILL.md',
    owner('work-claims', 'examples/peer.mts'), owner('workspace-prewarming', 'examples/ready.mts'),
    owner('workspace-manager', 'examples/local.mts'), 'docs/formal/Donate.mts', 'docs/spec/volunteer-agents.md',
  ]) assert.ok(tests(select(file), pickup), file)
  assert.ok(!tests(select(owner('work-claims', 'examples/handoff.mts')), pickup))
})

test('declared inputs cover skills, subprocesses, rendered assets and the Git fixture', () => {
  for (const guide of [verify('SKILL.md'), '.agents/skills/aiur-verify/SKILL.md', 'docs/v1.mts']) {
    const p = select(guide)
    for (const caller of ['profile','handoff']) assert.ok(tests(p, runner('test/' + caller + '.test.mts')))
  }
  assert.ok(tests(select('.agents/skills/aiur-tdd/SKILL.md'), owner('group-skills','features.test.mts')))
  assert.deepEqual(select('.gitignore').tests, [])
  assert.ok(tests(select(verify('tools/native.bash')), verify('test/native.test.ts')))
  const page = select(verify('src/page.css'))
  assert.ok(tests(page, verify('test/page.test.ts')))
  assert.ok(!tests(page, verify('test/table.test.ts')))
  assert.deepEqual(page.models, [])
  const donate = select(owner('donate','review.sh'))
  assert.ok(donate.bash.includes(owner('donate','review.sh')))
  assert.ok(donate.tests.includes(owner('donate','feedback.test.mjs')))
  assert.ok(!donate.checks.includes('checks/donate.test.mjs'))
})

// The Scheduler test starts the Telemetry test with its own recorder and compares the exact files. No import shows either of them.
test('the Scheduler recorder test follows the Telemetry test that it starts, and the recorder', () => {
  const recorder = owner('group-scheduler', 'examples/local-check.test.mts'), telemetry = owner('group-telemetry', 'examples/invocations')
  const activity = [owner('dashboard', 'build-ticket-activity.test.ts'), owner('group-delivery', 'examples/activity.test.mts'),
    owner('group-intake', 'examples/inspect.test.mts'), owner('work-claims', 'examples/return.test.mts')]
  for (const [input, cases] of [[telemetry + '.test.mts', [recorder, telemetry + '.test.mts']],
    [telemetry + '.mts', [...activity, recorder, telemetry + '.test.mts'].sort()],
    [owner('group-scheduler', 'examples/check-reads.mts'), [recorder]], [owner('group-delivery', 'examples/activity.mts'), activity]] as const)
    assert.deepEqual([input, select(input).tests, select(input).reasons], [input, cases, ['changed files, their callers and declared inputs']])
})

test('the two trees keep old and new consumers, including import types and re-exports', () => {
  const path = (part: string) => 'components/group-runner/temporary/' + part
  const tree = (producer: string, test: string) => {
    const result = new Map(current)
    for (const [key, code] of [
      [producer + '.ts', 'export const a = 1'],
      ['bridge.ts', "export { a } from './" + producer + ".ts'"],
      ['outer.ts', "type Original = typeof import('./bridge.ts')"],
      [test + '.test.ts', "await import('./outer.ts')"],
    ]) result.set(path(key), { oid: key, code })
    return result
  }
  const before = tree('from', 'old'), after = tree('to', 'new')
  after.set(path('old.test.ts'), { oid: 'kept', code: 'export {}' })
  const p = plan(before, after, [path('from.ts'), path('to.ts')])
  assert.deepEqual(p.tests, [path('new.test.ts'), path('old.test.ts')])
  assert.ok(!p.types.includes(path('from.ts')))
  assert.ok(p.types.includes(path('bridge.ts')))
  const changed = compare(before, after)
  for (const file of ['from.ts','to.ts','old.test.ts','new.test.ts']) assert.ok(changed.includes(path(file)))
})

test('changing selector expectations preserves the scope of the other edits', () => {
  const expectations = 'scripts/ci/plan.test.mts', single = select(expectations)
  assert.equal(single.full, undefined)
  assert.ok(single.checks.includes(expectations))
  assert.ok(single.types.includes(expectations))
  for (const field of ['tests', 'models', 'packages', 'crates'] as const) assert.deepEqual(single[field], [])
  assert.equal(single.wire, false)

  for (const file of ['components/request/request-service/open.ts', 'scripts/packages/cases/accounting.test.mjs',
    'scripts/packages/pack.mts', 'scripts/ci/plan.mts', '.github/workflows/v1.yml', 'new-engine/future.data']) {
    const prior = select(file), changed = select(file, expectations)
    for (const field of ['full', 'tests', 'models', 'packages', 'wire', 'crates', 'api'] as const)
      assert.deepEqual(changed[field], prior[field], file + ' ' + field)
    for (const path of [...prior.types, ...prior.checks]) assert.ok([...changed.types, ...changed.checks].includes(path))
  }

  const missing = new Map(current)
  missing.delete(expectations)
  assert.ok(plan(current, missing, [expectations]).full)
  assert.ok(plan(missing, current, [expectations]).full)
})

test('no guessed success for infrastructure, an unknown path or a missing Git base', () => {
  for (const input of [undefined, ['scripts/ci/plan.mts'], ['.github/workflows/v1.yml'], ['new-engine/future.data']]) {
    const p = plan(current, current, input)
    assert.ok(p.full)
    assert.deepEqual(p.tests, [...current.keys()].filter(path => componentCase.test(path) && !path.endsWith('.mjs')).sort())
    assert.deepEqual(p.models, [...files.keys()].sort())
    assert.ok(p.checks.includes('checks/donate.test.mjs'))
    assert.ok(!p.tests.some(f => f.endsWith('.mjs')))
  }
  assert.throws(() => snapshot('--work-tree=/tmp'), /revision/)
})

test('removing the last case cannot pass as an unrelated docs change', () => {
  const head = new Map(current), path = 'components/review-policy/src/missing.test.ts'
  const initial = new Map([...head].filter(([name]) => !name.startsWith('components/review-policy/')))
  initial.set(path, { oid: 'prior', code: '' })
  const later = new Map(initial)
  later.delete(path)
  assert.throws(() => plan(initial, later, [path]), /last test/)
  assert.throws(() => plan(initial, later, [path, 'scripts/ci/plan.mts']), /last test/)
})

test('Verify model edits stay independent of the component consumers of the reference CLI', () => {
  const p = select('docs/formal/BO-01.mts')
  assert.deepEqual(p.models, ['BO-01'])
  assert.deepEqual(p.tests, [verify('test/tool.test.ts')])
  const q = select('docs/formal/BO-01.mts', 'docs/formal/BO-01.mts', 'docs/formal/flows/Dispatch.mts')
  assert.deepEqual(q.models, ['BO-01','Dispatch'])
})

test('donation registration is checked exactly once and focused changes remain narrow', () => {
  const manifest = select('checks/donate.test.mjs')
  assert.deepEqual(manifest.tests, [])
  const notice = select('components/donate/notice.mjs')
  assert.ok(tests(notice, 'components/donate/notice.test.mjs'))
  assert.ok(notice.checks.includes('checks/offers.test.mjs'))
  assert.ok(!notice.checks.includes('checks/donate.test.mjs'))
  assert.ok(select('scripts/api-docs/inspect.mts').api.length > 30)
  assert.ok(select('NOTICE').checks.includes('checks/branch.test.mjs'))
})

test('the dispatch guide retains its pilot order check', () => {
  const p = select('V1.md')
  assert.equal(p.full, undefined)
  assert.ok(p.checks.includes('checks/plan.test.mjs'))
  assert.deepEqual(p.tests, [])
  assert.deepEqual(p.packages, [])
})

test('a renamed fixture or its reader needs a new declaration', () => {
  validateInputs(current)
  for (const path of ['components/group-skills/features.test.mts', '.agents/skills/aiur-tdd/SKILL.md', owner('group-scheduler', 'examples/check-reads.mts'),
    owner('group-scheduler', 'examples/local-check.test.mts'), owner('group-telemetry', 'examples/invocations.test.mts')]) {
    const moved = new Map(current)
    moved.delete(path)
    assert.throws(() => validateInputs(moved), /Missing declared/)
  }
})

const sdk = 'components/aiur-sdk/test/isolated-client.test.ts'
const outside = 'components/shared-contracts/test/outside-consumer.test.mts'

test('the two wire readers follow each other and their original bytes without unrelated crates', () => {
  const tool = 'checks/shared-contracts-rust/', model = 'docs/formal/BO-04.mts'
  const fixture = 'components/shared-contracts/fixtures/versions.json'
  for (const file of [tool + 'Cargo.toml', tool + 'Cargo.lock', tool + 'reader.rs', fixture, model, outside, outside.replace('.test.mts', '.mts')]) {
    const p = select(file)
    assert.equal(p.wire, true, file)
    assert.equal(p.full, undefined)
    assert.deepEqual(p.crates, [])
    assert.ok(p.models.includes('BO-04'))
    assert.deepEqual(p.packages, [])
    assert.deepEqual(p.tests, [outside], file)
    const removed = new Map(current)
    removed.delete(file)
    assert.throws(() => validateInputs(removed), /Missing declared/)
  }
  for (const unrelated of ['README.md', runner('src/session.ts'), 'docs/formal/BO-03.mts', 'scripts/packages/check.mts']) {
    assert.equal(select(unrelated).wire, false, unrelated)
  }
  assert.ok(select(tool + 'unexpected.rs').full)
  assert.equal(plan(undefined, current).wire, true)
})

test('green Rust totals cannot replace a missing or skipped comparison', () => {
  const names = ['original_wire_bytes', 'floating_point_loses_a_revision', 'bounded_variants', 'original_major_spelling_and_unique_fields']
  const output = names.map(name => 'test ' + name + ' ... ok').join('\n')
    + '\ntest result: ok. 4 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out;'
  checkWireReport(output)
  assert.throws(() => checkWireReport(output.replace('4 passed', '0 passed')), /Incomplete/)
  assert.throws(() => checkWireReport(output + '\n' + output), /Incomplete/)
  for (const name of names) assert.throws(() => checkWireReport(output.replace(name, 'another_test')), /Incomplete/)
  for (const count of ['ignored', 'filtered out']) {
    assert.throws(() => checkWireReport(output.replace('0 ' + count, '1 ' + count)), /Incomplete/)
  }
})

test('the Rust check refuses missing or linked caches and inherited settings before invoking Cargo', () => {
  const root = mkdtempSync(resolve(tmpdir(), 'wire-test-')), old = process.env.TMPDIR
  try {
    process.env.TMPDIR = root
    assert.throws(() => checkWire(false), /Missing Rust wire/)
    mkdirSync(resolve(root, 'registry'))
    symlinkSync(resolve(root, 'registry/absent'), resolve(root, 'registry/cache'), 'dir')
    assert.throws(() => checkWire(false, root), /regular files/)
    mkdirSync(resolve(root, '.cargo'))
    writeFileSync(resolve(root, '.cargo/config.toml'), '# local settings')
    assert.throws(() => checkWire(false), /Cargo configuration/)
    assert.deepEqual(readdirSync(root).sort(), ['.cargo', 'registry'])
  } finally {
    if (old === undefined) delete process.env.TMPDIR
    else process.env.TMPDIR = old
    rmSync(root, { recursive: true, force: true })
  }
})

test('a damaged archive in a populated Rust cache fails before Cargo starts', () => {
  const root = mkdtempSync(resolve(tmpdir(), 'wire-damaged-')), path = process.env.PATH
  try {
    const registry = 'index.crates.io-1949cf8c6b5b557f'
    const cache = resolve(root, 'registry/cache', registry)
    mkdirSync(cache, { recursive: true })
    mkdirSync(resolve(root, 'registry/index', registry), { recursive: true })
    // No compiler on PATH. Refusal has to come from staging, even on a Node-only run.
    process.env.PATH = root
    writeFileSync(resolve(cache, 'itoa-1.0.19.crate'), 'x')
    assert.throws(() => checkWire(false, root), /Checksum mismatch.*itoa/)
    writeFileSync(resolve(cache, 'unplanned-1.crate'), 'x')
    assert.throws(() => checkWire(false, root), /Unexpected Rust archive/)
  } finally {
    if (path === undefined) delete process.env.PATH
    else process.env.PATH = path
    rmSync(root, { recursive: true, force: true })
  }
})

test('a removed repository case is visible as a full review of the remaining coverage', () => {
  const old = new Map(current)
  const file = 'checks/retiring.test.mjs'
  old.set(file, { oid: 'old', code: '' })
  const p = plan(old, current, [file])
  assert.match(p.full ?? '', /removed repository test/)
  assert.ok(!p.checks.includes(file))
  assert.ok(p.checks.includes('checks/plan.test.mjs'))
})

test('pack the changed owner and installed callers without reaching into unrelated packages', () => {
  const page = select(verify('src/page.ts'))
  assert.deepEqual(page.packages, ['verify'])
  assert.deepEqual(select(verify('src/page.css')).packages, ['verify'])
  assert.deepEqual(select(verify('test/page.test.ts')).packages, [])
  assert.deepEqual(select(verify('tools/check.mts')).packages, [])
  const assessed = ['group-testing', 'verify']
  assert.deepEqual(select(owner('group-testing', 'src/assess.ts')).packages, assessed)
  assert.deepEqual(select(owner('group-testing', 'package.json')).packages, assessed)
  const widget = select(owner('request','request-widget/card.ts'))
  assert.deepEqual(widget.packages, ['dashboard','request-widget'])
  assert.deepEqual(select(owner('dashboard','src/build-ticket-request.ts')).packages, ['dashboard'])
  const service = select(owner('request','request-service/package.json'))
  const waits = ['attention-inbox', 'message-delivery', 'request-service']
  assert.deepEqual(select('scripts/packages/cases/standing-decisions.handoff.test.mjs').packages, waits)
  assert.deepEqual(select(owner('request','request-service/waits.ts')).packages, waits)
  assert.deepEqual(service.packages, [...new Set([...operator, ...workflowInputs, ...waits])].sort())
  assert.ok(tests(service, owner('group-workflow', 'review.test.ts')))
  assert.deepEqual(select(owner('group-workflow', 'review.ts')).packages, workflowInputs)
  assert.deepEqual(select('scripts/packages/cases/decision.test.mjs').packages, ['cli', 'request-service'])
  assert.deepEqual(select(owner('cli', 'output.ts')).packages, cliHosts)
  assert.ok(tests(service, owner('request','request-widget/card.test.ts')))
  for (const change of [widget, service]) assert.ok(tests(change, owner('dashboard','build-ticket-request.test.ts')))
  assert.ok(!select(owner('request','request-widget/card.ts')).tests.some(path => path.includes('/request-service/')))
  assert.deepEqual(select('scripts/packages/cases/claims.test.mjs').packages, ['group-runner','work-claims'])
  const publication = ['group-intake','group-tickets','repository-mirror','work-claims']
  assert.deepEqual(select('scripts/packages/cases/repository-cap.handoff.test.mjs').packages, publication)
  // Packing Tickets already includes its optional Work Claims peer for the branch entry.
  assert.deepEqual(select(owner('group-tickets','src/publication.ts')).packages,
    ['group-intake','group-tickets','repository-mirror'])
  assert.deepEqual(select(owner('group-tickets','src/branch.ts')).packages, ['group-tickets'])
  assert.deepEqual(select('scripts/packages/cases/ticket-branch.handoff.test.mjs').packages, ['group-tickets','work-claims'])
  assert.deepEqual(select('components/work-claims/src/claim.ts').packages, [...publication,'attention-inbox','group-runner','group-tracker','incident-alerts'].sort())
  assert.deepEqual(select(runner('src/session.ts')).packages, reviewingSession)
  const entry = select(runner('src/public-session.ts'))
  assert.deepEqual(entry.packages, [...session, 'group-intake', 'group-tickets', 'work-claims'].sort())
  assert.deepEqual(entry.tests, [
    owner('group-providers','test/admission.test.ts'), runner('examples/delegate.test.mts'), runner('examples/native.test.mts'),
    runner('examples/recover-report.test.mts'), runner('src/agentProgress.test.ts'), runner('src/codex.test.ts'),
    runner('src/funded.test.ts'), runner('src/session-deadline.test.ts'), runner('src/store.test.ts'),
  ])
  assert.deepEqual(select('scripts/packages/cases/page.test.mjs').packages, ['verify'])
})

test('a selected command exercises its installed owners without taking the whole CLI catalog', () => {
  assert.deepEqual(select('scripts/packages/cases/operator.handoff.test.mjs').packages, operator)
  assert.deepEqual(select('scripts/packages/cases/subscription.handoff.test.mjs').packages, subscription)
  assert.deepEqual(select(owner('event-journal','subscriptions.ts')).packages, subscription)
  assert.deepEqual(select(owner('cli','process.ts')).packages, cliHosts)
  for (const source of ['request/request-service/cli',
    'group-build-order/planner/orderShow']) {
    assert.deepEqual(select('components/' + source + '.ts').packages, operator)
  }
  assert.deepEqual(select(owner('cli', 'process.test.ts')).packages, [])
})

test('workflow reviews select only the installed readers even alongside selector assertions', () => {
  const file = 'scripts/packages/cases/workflow-reviews.handoff.test.mjs'
  const selector = 'scripts/ci/plan.test.mts'
  assert.deepEqual(select(file).packages, workflowReviews)
  const prior = new Map(current)
  prior.delete(file)
  const added = plan(prior, current, [file, selector])
  assert.equal(added.full, undefined)
  assert.deepEqual(added.packages, workflowReviews)
  assert.deepEqual(added.checks, ['checks/runtime-plan.test.mjs', 'checks/source.test.mjs', selector])
  assert.deepEqual(added.types, [selector])
  assert.deepEqual(added.tests, [])
  assert.deepEqual(added.models, [])
})

test('usage attribution selects the installed ledger and tracker only where needed', () => {
  const accounting = ['group-runner','group-tracker','group-usage']
  const history = ['github-access','group-tracker']
  assert.deepEqual(select('scripts/packages/cases/tracker-recovery.handoff.test.mjs').packages, history)
  assert.deepEqual(select(owner('group-tracker', 'src/linear.ts')).packages, history)
  assert.deepEqual(select(owner('group-tracker', 'src/recovery.ts')).packages, ['github-access', ...admission])
  assert.deepEqual(select(owner('group-tracker', 'src/submission.ts')).packages, ['attention-inbox','group-intake','group-runner','group-tickets','group-tracker','incident-alerts','work-claims'])
  assert.deepEqual(select('scripts/packages/cases/accounting.test.mjs').packages, accounting)
  assert.deepEqual(select(owner('group-tracker', 'src/tracker.ts')).packages,
    [...new Set([...accounting, ...admission, ...history])].sort())
  assert.deepEqual(select(owner('group-usage', 'events.ts')).packages, accounting)
  const attribution = select(runner('src/usage.ts'))
  assert.deepEqual(attribution.packages, ['group-runner','group-usage'])
  assert.deepEqual(attribution.tests, [runner('src/usage.test.ts')])
})

test('installed handoffs follow their public inputs without installing the other scenario', () => {
  const setup = ['configuration','group-skills','project-setup']
  const access = ['project-setup','repository-mirror','web-api-host']
  const placement = ['group-build-order','group-scheduler','group-tickets']
  assert.deepEqual(select('scripts/packages/cases/setup.test.mjs').packages, setup)
  assert.deepEqual(select('scripts/packages/cases/access.handoff.test.mjs').packages, access)
  assert.deepEqual(select(owner('project-setup', 'src/access.ts')).packages, access)
  assert.deepEqual(select(owner('repository-mirror', 'comment.ts')).packages, ['event-journal','github-access', ...access])
  const dispatch = select(owner('web-api-host', 'dispatch.ts'))
  const endpoint = ['project-runtime','shared-contracts','web-api-host']
  assert.deepEqual(select('scripts/packages/cases/local-endpoint.handoff.test.mjs').packages, endpoint)
  assert.deepEqual(select(owner('project-runtime','src/endpoint.ts')).packages, endpoint)
  assert.deepEqual(select(owner('shared-contracts','src/declaration.ts')).packages,
    [...new Set([...cliHosts, ...endpoint, ...workflowReviews])].sort())
  assert.deepEqual(dispatch.packages, [...new Set([...workflowInputs, ...access, ...endpoint])].sort())
  assert.ok(tests(dispatch, owner('group-workflow', 'review-http.test.ts')))
  assert.deepEqual(select(owner('group-workflow', 'review-http.ts')).packages, workflowInputs)
  assert.deepEqual(select(owner('project-setup', 'src/access.test.ts')).packages, [])
  assert.deepEqual(select('scripts/packages/cases/placement.test.mjs').packages, placement)
  assert.deepEqual(select('scripts/packages/cases/dependency.handoff.test.mjs').packages, admission)
  assert.deepEqual(select(owner('project-setup', 'src/apply.ts')).packages, setup)
  assert.deepEqual(select(owner('group-build-order', 'planner/readOrder.ts')).packages,
    [...new Set([...admission, ...operator])].sort())
  assert.deepEqual(select(owner('group-scheduler', 'src/pace.ts')).packages, ['group-scheduler'])
  assert.deepEqual(select(owner('project-setup', 'src/apply.test.ts')).packages, [])
})

test('review and landing install together only for the affected handoff', () => {
  assert.deepEqual(select('scripts/packages/cases/landing.test.mjs').packages, landing)
  assert.deepEqual(select('scripts/packages/cases/review-family.handoff.test.mjs').packages, family)
  const recovery = ['group-delivery','group-tickets', ...landing]
  assert.deepEqual(select('scripts/packages/cases/queue-recovery.handoff.test.mjs').packages, recovery)
  assert.deepEqual(select(owner('review-policy', 'policy.ts')).packages, [...new Set([...family, ...recovery, ...reviewCycle])].sort())
  const description = ['group-tickets','merge-queue','pr-evidence-check']
  assert.deepEqual(select('scripts/packages/cases/description.handoff.test.mjs').packages, description)
  assert.deepEqual(select(owner('merge-queue', 'src/enqueue.ts')).packages,
    [...new Set([...family, ...description, ...recovery])].sort())
  const batch = ['group-delivery','merge-queue']
  assert.deepEqual(select('scripts/packages/cases/batch-arrivals.handoff.test.mjs').packages, batch)
  assert.deepEqual(select(owner('group-delivery','src/landing.ts')).packages, batch)
  assert.deepEqual(select(owner('merge-queue', 'src/observe-landing.ts')).packages, recovery)
  assert.deepEqual(select(owner('merge-queue', 'src/enqueue.test.ts')).packages, [])
})

test('recovery cases install only callers of the affected public entry', () => {
  const example = (entry: string) => 'scripts/packages/cases/' + entry + '.test.mjs'
  const expectRoots = (roots: string[], ...paths: string[]) => {
    for (const path of paths) assert.deepEqual(select(path).packages, roots, path)
  }
  const union = (...groups: string[][]) => [...new Set(groups.flat())].sort()
  const recovery = ['event-journal', 'github-access', 'repository-mirror']
  expectRoots(['workspace-manager'], example('workspace'), owner('workspace-manager', 'recovery.ts'))
  expectRoots(recovery, example('hook-recovery.handoff'), owner('repository-mirror', 'recovery.ts'))
  expectRoots(['event-journal','repository-mirror'], example('replay'))
  expectRoots(['group-queue','group-runner','group-tickets','group-workflow'], example('resume'))
  expectRoots(['group-tickets','message-delivery'], example('interrupted-promises.handoff'))
  expectRoots(union(recovery, admission, reviewCycle, ['project-setup','web-api-host']), owner('repository-mirror', 'sweep.ts'))
  expectRoots(union(recovery, workflowReviews), owner('event-journal', 'retained.ts'))
  expectRoots(reviewCycle, example('review-cycle.handoff'))
  // Triggers packs its Tickets and Workflow peers when it owns the change.
  const reviewRoots = ['group-runner','group-triggers','message-delivery','repository-mirror','review-policy']
  expectRoots(reviewRoots, owner('group-triggers', 'review.ts'))
  expectRoots(['group-queue', ...reviewCycle], owner('group-workflow', 'instance.ts'))
  expectRoots(union(reviewRoots, admission, landing, ['group-queue','group-delivery','pr-evidence-check']),
    owner('group-tickets', 'src/reconcile.ts'))
  expectRoots(progress, example('progress'), owner('run-snapshots', 'src/snapshot.ts'))
  expectRoots(reviewingSession, runner('src/progress.ts'))
  expectRoots(restart, example('restart-peers.handoff'), owner('project-runtime','src/launch.ts'))
  expectRoots(['group-runner','spend-limits'], example('nonstart.handoff'), owner('spend-limits','settle.ts'))
  expectRoots(union(running, reviewCycle, ['spend-limits']), runner('src/recovery.ts'))
  expectRoots(['group-runner', ...landing], runner('src/funded.ts'))
  expectRoots(['group-providers','group-runner'], example('funded.handoff'))
  expectRoots(family, owner('group-providers', 'health.ts'))
  expectRoots(union(progress, landing), owner('group-providers', 'choose.ts'))
  expectRoots(['group-delivery', ...progress], owner('group-telemetry', 'src/observe.ts'))
  expectRoots(union(reviewCycle, running, ['spend-limits','work-claims']), runner('src/attempt.ts'))
  expectRoots([], owner('workspace-manager', 'test/worktree.test.ts'),
    owner('event-journal', 'cursor.test.ts'), owner('group-workflow', 'instance.test.ts'))
})

test('a combined build cannot supply a missing type-only peer or a private module', () => {
  function fixture(slug: string): Owner {
    return {
      slug, dir: resolve(slug), inputs: new Map(),
      manifest: {
        name: '@aiur/' + slug, version: '0.0.0-local', private: true, files: [],
        exports: { './read': { types: './dist/read.d.ts', import: './dist/read.js' } },
      },
    }
  }
  const panel = fixture('panel'), data = fixture('data')
  const source = resolve(panel.dir, 'view.ts')
  const origins = new Map([[source, panel], [resolve(data.dir, 'read.ts'), data], [resolve(data.dir, 'private.ts'), data]])
  const check = (text: string) => checkSourceReferences(ts.createSourceFile(source, text, ts.ScriptTarget.Latest), origins)
  const erased = "import type { Counts } from '../data/read.ts'\ntype Local = Counts"
  assert.throws(() => check(erased), /Undeclared dependency @aiur\/data/)
  assert.throws(() => check("type Local = import('../data/read.js').Counts"), /Undeclared dependency/)
  assert.throws(() => check("/// <reference path='../data/read.ts' />"), /Undeclared dependency/)
  assert.throws(() => check("const tick = /`/\ntype Local = import('../data/read.ts').Counts"), /Undeclared dependency/)
  assert.throws(() => check("export type { Counts } from '../data/read.ts'"), /Undeclared dependency/)
  assert.throws(() => check("import data = require('../data/read.ts')"), /Undeclared dependency/)
  assert.throws(() => check("void import('../data/read.ts')"), /Undeclared dependency/)
  check('// ' + erased)
  const peer = data.manifest.name
  panel.manifest.peerDependencies = { [peer]: data.manifest.version }
  panel.manifest.peerDependenciesMeta = { [peer]: { optional: true } }
  check(erased)
  assert.throws(() => check(erased.replace('read.ts', 'private.ts')), /Private dependency/)
  assert.throws(() => check(erased.replace('read.ts', 'missing.ts')), /No package owns/)
  panel.manifest.peerDependencies[peer] = '9.0.0'
  assert.throws(() => check(erased), /Undeclared dependency/)
})

function packClients(files: typeof current) {
  const clients: string[] = []
  for (const [path, { code }] of files) {
    if (!componentCase.test(path) || !code.includes('packages/pack.mts')) continue
    const { importedFiles } = ts.preProcessFile(code, true, true)
    if (importedFiles.some(ref => ref.fileName.endsWith('/scripts/packages/pack.mts'))) clients.push(path)
  }
  return clients.sort()
}

test('an isolated packer test does not need to register itself here', () => {
  const head = new Map(current)
  const direct = owner('fixture', 'test/static.test.mts')
  const dynamic = owner('fixture', 'test/dynamic.test.ts')
  const text = owner('fixture', 'test/guide.spec.ts')
  const pack = '../../../scripts/packages/pack.mts'
  for (const [path, code] of [
    [direct, "import { npm } from '" + pack + "'"],
    [dynamic, "const { pack } = await import('" + pack + "')"],
    [text, "const docs = \"import('" + pack + "')\""],
  ]) head.set(path, { oid: path, code })
  const check = () => plan(head, head, ['scripts/packages/pack.mts']).tests
  const expected = packClients(current)
  assert.deepEqual(packClients(head), [...expected, direct, dynamic].sort())
  assert.deepEqual(check(), packClients(head))
  head.delete(dynamic)
  assert.deepEqual(check(), [...expected, direct].sort())
})

test('a shared packer change checks all packages without starting unrelated suites', () => {
  const p = select('scripts/packages/pack.mts')
  assert.equal(p.full, undefined)
  assert.ok(p.tests.includes(sdk) && p.tests.includes(outside))
  assert.deepEqual(p.tests, packClients(current))
  assert.equal(p.wire, false)
  assert.deepEqual(p.models, [])
  assert.ok(p.types.includes('scripts/packages/pack.mts'))
  const owners = [...current.keys()].filter(path => /^components\/.*\/package\.json$/.test(path))
  assert.deepEqual(p.packages, owners.map(path => path.split('/').at(-2)).sort())
  assert.deepEqual(select('NOTICE').packages, p.packages)
  assert.deepEqual(select('scripts/api-docs.mts').packages, p.packages)
  const entries = select('scripts/packages/consumer-types.mts')
  assert.ok(entries.checks.includes('checks/package-types.test.mjs'))
  assert.deepEqual(entries.packages, p.packages)
  assert.deepEqual(entries.tests, [])
  assert.equal(entries.wire, false)
  assert.ok(!select(verify('src/page.ts')).checks.includes('checks/package-types.test.mjs'))
})

test('cold install scheduling checks follow their sources without widening other edits', () => {
  const check = 'checks/packages-parallel.test.mjs'
  const other = select('scripts/packages/consumer-types.mts')
  assert.ok(!other.checks.includes(check))
  for (const name of ['installs', 'isolated', 'pack', 'check']) {
    const input = 'scripts/packages/' + name + '.mts'
    const result = select(input)
    assert.equal(result.full, undefined, input)
    assert.ok(result.checks.includes(check), input)
    assert.deepEqual(result.packages, other.packages, input)
  }
  const alone = select(check)
  assert.ok(alone.checks.includes(check))
  assert.deepEqual([alone.packages, alone.models, alone.tests], [[], [], []])
  assert.ok(!select(verify('test/page.test.ts')).checks.includes(check))
})

test('the disconnect exercise follows the Runner tarball and its installed entries', () => {
  const delegate = runner('examples/delegate.test.mts')
  assert.deepEqual(select('scripts/packages/isolated.mts').tests, [sdk, delegate, runner('examples/native.test.mts')])
  for (const input of ['LICENSE', 'NOTICE', 'scripts/packages/compile.mts', 'scripts/packages/pack.mts',
    runner('package.json'), runner('examples/delegate.mts'), runner('src/attempt.ts'),
    runner('src/public-session.ts'), runner('src/recovery.ts')]) {
    assert.ok(tests(select(input), delegate), input)
  }
  for (const other of ['scripts/packages/check.mts', runner('examples/peer.mts'), runner('src/usage.ts')])
    assert.ok(!tests(select(other), delegate), other)
})

test('the independent SDK reader follows exactly the entries used by its installed clients', () => {
  for (const entry of ['aiur-sdk/bind', 'aiur-sdk/native', 'aiur-sdk/http', 'cli/invoke',
    'request/request-service/open', 'request/request-service/respond', 'shared-contracts/src/declaration']) {
    assert.ok(select('components/' + entry + '.ts').tests.includes(sdk), entry)
  }
  assert.ok(!select('components/incident-alerts/src/open.ts').tests.includes(sdk))
})

test('removing a source still checks the installed entries of its surviving owner', () => {
  const file = owner('group-runner','src/public-session.ts')
  const next = new Map(current)
  next.delete(file)
  const p = plan(current, next, [file])
  assert.ok(p.packages.includes('group-runner'))
  assert.ok(!p.packages.includes('verify'))
})

test('removing the manifest cannot drop the package check while its source stays', () => {
  const file = verify('package.json')
  const next = new Map(current)
  next.delete(file)
  assert.throws(() => plan(current, next, [file]), /Missing package manifest/)
})

test('a sibling service cannot replace the last test of the widget package', () => {
  const file = owner('request','request-widget/card.test.ts')
  const next = new Map(current)
  next.delete(file)
  assert.throws(() => plan(current, next, [file]), /last test under components\/request\/request-widget\//)
})

const handoff = 'scripts/packages/cases/guide.handoff.test.mjs'
const guide = "import '@aiur/documentation-site/catalog'\nimport '@aiur/group-discovery/catalog'"

function withCase(code: string, path = handoff) {
  return new Map(current).set(path, { code, oid: code })
}

test('import reuse retains only the last successful parse per file and parser', () => {
  const reads: string[] = []
  const parse = (path: string, code: string) => {
    reads.push(path + code)
    if (code === '?') throw Error('invalid')
    return [code]
  }
  const read = reuseImports(parse)
  const first = read('a', '1')
  assert.ok(Object.isFrozen(first))
  read('b', '1')
  assert.equal(read('a', '1'), first)
  assert.throws(() => read('a', '?'), /invalid/)
  assert.throws(() => read('a', '?'), /invalid/)
  assert.equal(read('a', '1'), first)
  assert.deepEqual(read('a', '2'), ['2'])
  read('a', '1')
  reuseImports(parse)('a', '1')
  assert.deepEqual(reads, ['a1', 'b1', 'a?', 'a?', 'a2', 'a1', 'a1'])
})

test('import reuse observes changed imports and invalid edits in a reused tree', () => {
  const task = owner('unit', 'task.ts'), check = owner('unit', 'check.test.ts')
  const inputs = ['earlier', 'later'].map(name => owner('unit', name + '.ts'))
  const tree = new Map([[check, { oid: 'test', code: "import './task.ts'" }]])
  const callers = (source: typeof tree) => inputs.map(input => affectedBy(source)([input]).has(check))
  tree.set(task, { oid: 'work', code: "import './earlier.ts'" })
  assert.deepEqual(callers(tree), [true, false])
  tree.set(task, { oid: 'work', code: "export * from './later.ts'" })
  assert.deepEqual(callers(new Map(tree)), [false, true])
  assert.deepEqual(callers(tree), [false, true])
  tree.set(task, { oid: 'work', code: 'require(name)' })
  assert.throws(() => callers(tree), /computed import/)
  tree.set(task, { oid: 'work', code: "import('./later.ts')" })
  assert.deepEqual(callers(tree), [false, true])
})

test('import reuse resolves an unchanged importer against the current files and package owner', () => {
  const check = owner('unit', 'check.test.ts'), impl = owner('unit', 'value.ts')
  const manifest = owner('unit', 'package.json')
  const tree = new Map([[check, { oid: 'test', code: "import './value.js'" }]])
  const selected = (path: string) => affectedBy(tree)([path]).has(check)
  assert.equal(selected(impl), false)
  tree.set(impl, { oid: 'source', code: '' })
  assert.equal(selected(impl), true)
  assert.equal(selected(manifest), false)
  tree.set(manifest, { oid: 'package', code: '{}' })
  assert.equal(selected(manifest), true)
  tree.delete(impl)
  assert.equal(selected(impl), false)
  assert.equal(selected(manifest), false)
})

test('import reuse resolves once per snapshot inside a plan and again in the next plan', () => {
  let reads = 0
  const check = owner('fixture', 'read.test.ts')
  const head = new Map(current).set(check, { oid: 'test', get code() {
    reads++
    return "import './one.ts'"
  } })
  head.set(owner('fixture', 'other.test.ts'), { oid: 'other', code: "import './one.ts'" })
  const edits = ['one.ts', 'two.ts', 'three.ts'].map(p => owner('fixture', p))
  for (const p of edits) head.set(p, { oid: p, code: '' })
  assert.ok(tests(plan(head, head, edits), check))
  assert.equal(reads, 1)
  head.set(check, { oid: 'changed', code: "import './two.ts'" })
  assert.ok(tests(plan(head, head, [edits[1]]), check))
  assert.ok(!tests(plan(head, head, [edits[0]]), check))
})

test('import reuse isolates prior handoffs and revalidates the current exports', () => {
  const before = withCase(guide)
  const head = withCase("import '@aiur/cli/output'\nimport '@aiur/request-service/open'")
  const select = (base: typeof head) => packagesFor(head, new Set([handoff]), [], false, base).packages
  assert.deepEqual(select(before), ['cli', 'documentation-site', 'group-discovery', 'request-service'])
  assert.deepEqual(select(head), ['cli', 'request-service'])
  const path = owner('cli', 'package.json')
  const manifest = JSON.parse(head.get(path)!.code)
  delete manifest.exports['./output']
  head.set(path, { oid: 'changed', code: JSON.stringify(manifest) })
  assert.throws(() => select(head), /Unknown installed entry @aiur\/cli\/output/)
})

test('a new handoff selects its imported owners and follows either entry without editing the package tools', () => {
  const head = withCase(guide + "\nimport '@aiur/documentation-site/routes'")
  const pair = ['documentation-site', 'group-discovery']
  const selection = plan(current, head, compare(current, head))
  assert.equal(selection.full, undefined)
  assert.deepEqual(selection.packages, pair)
  assert.deepEqual(selection.tests, [])
  for (const file of [owner('documentation-site', 'src/routes.ts'), owner('group-discovery', 'package.json')]) {
    const baseline = select(file).packages
    assert.deepEqual(plan(head, head, [file]).packages, [...new Set([...baseline, ...pair])].sort())
  }
  assert.deepEqual(plan(head, head, [owner('group-testing', 'src/assess.ts')]).packages, ['group-testing', 'verify'])
})

test('a handoff follows the required dependency or integration used by its entry', () => {
  const head = withCase("import '@aiur/group-delivery/checks'\nimport '@aiur/documentation-site/routes'")
  const add = (name: string, code: string) => head.set('scripts/packages/cases/' + name + '.handoff.test.mjs', { oid: code, code })
  add('snapshots', "import '@aiur/run-snapshots/snapshot'\nimport '@aiur/group-discovery/catalog'")
  add('unrelated', "import '@aiur/group-delivery/measure'\nimport '@aiur/cli/output'")
  for (const file of ['src/observe.ts', 'package.json']) {
    const input = owner('group-telemetry', file)
    const expected = new Set([...select(input).packages, 'documentation-site', 'group-discovery'])
    assert.deepEqual(plan(head, head, [input]).packages, [...expected].sort())
  }
})

test('replacing imports checks both pairs, while retiring a handoff preserves the full package audit', () => {
  const before = withCase(guide)
  const head = withCase("import '@aiur/cli/output'\nimport '@aiur/request-service/open'")
  assert.deepEqual(plan(before, head, compare(before, head)).packages, ['cli', 'documentation-site', 'group-discovery', 'request-service'])
  const all = select('scripts/packages/check.mts').packages
  assert.deepEqual(plan(before, current, compare(before, current)).packages, all)
  assert.deepEqual(plan(undefined, head).packages, all)
})

test('invalid or ambiguous handoffs cannot disappear from the installed checks', () => {
  const inspect = (head: typeof current) => packagesFor(head, new Set(compare(current, head)), [], false, current)
  for (const invalid of ['runner.handoff.test.mjs', 'page.handoff.test.mjs', 'level/other.handoff.test.mjs', 'other.hybrid.test.mjs']) {
    const head = withCase(guide, 'scripts/packages/cases/' + invalid)
    assert.throws(() => inspect(head), /Register the installed case/)
  }
  for (const code of ['', '// ' + guide.replace('\n', '\n// '), "import '@aiur/cli/output'", guide + '\nawait import(name)', guide + '\nrequire(id)',
    guide + "\nimport './other.mjs'", guide + "\nexport * from '@aiur/cli/output'",
    guide + "\nimport '@aiur/not-present/path'", guide + "\nimport '@aiur/documentation-site/private'"]) {
    assert.throws(() => inspect(withCase(code)), /installed|handoff/)
  }
  const pair = new Set(['documentation-site', 'group-discovery'])
  assert.throws(() => requireCase(handoff, guide, pair, new Set(), false), /Installed case did not run/)
})

test('an unregistered installed caller cannot silently pass a targeted run', () => {
  const file = 'scripts/packages/cases/extra.test.mjs'
  const next = new Map(current)
  next.set(file, { oid: 'added', code: "import '@aiur/verify/page'; throw Error('must run')" })
  assert.throws(() => plan(current, next, [file]), /Register the installed case/)
})

test('a registered case must execute when its packages are under test', () => {
  const code = "import '@aiur/x/compute'\nimport '@aiur/y/report'"
  const both = new Set(['x', 'y'])
  assert.throws(() => requireCase('read', code, both, new Set(), false), /Installed case did not run/)
  assert.throws(() => requireCase('read', code, new Set(['x']), new Set(), true), /Installed case did not run/)
  requireCase('read', code, both, new Set(['read']), false)
  requireCase('read', code, new Set(['x']), new Set(), false)
})

test('changing an existing package cannot quietly withdraw or redirect a public entry', () => {
  const service = owner('request','request-service/package.json')
  for (const [path, key] of [[verify('package.json'),'./page.css'], [service,'./respond']]) {
    const next = new Map(current)
    const manifest = JSON.parse(current.get(path)!.code)
    if (key === './respond') manifest.exports[key] = manifest.exports['./open']
    else delete manifest.exports[key]
    next.set(path, { oid: 'modified', code: JSON.stringify(manifest) })
    assert.throws(() => plan(current, next, [path]), /Changed public entry/)
  }
})

test('private example styles keep Dashboard checks without claiming public files', () => {
  const demo = owner('dashboard', 'examples/build/operator.css')
  const shipped = owner('dashboard', 'styles/build.css')
  for (const path of [demo, shipped]) {
    const p = select(path)
    assert.ok(tests(p, owner('dashboard', 'build-board.test.ts')))
    assert.ok(p.packages.includes('dashboard'))
    assert.deepEqual(p.unpacked, [])
  }

  const tree = new Map(current)
  const alias = owner('dashboard', 'examples/build/build.css')
  const pending = owner('dashboard', 'src/next.css')
  for (const path of [alias, pending]) tree.set(path, { oid: 'added', code: '' })
  const examples = packagesFor(tree, new Set([demo, alias, pending]), [], false, current)
  assert.deepEqual(examples.packages, [])
  assert.deepEqual(examples.unpacked, [pending])
  assert.deepEqual(packagesFor(tree, new Set([shipped]), [], false, current).packages, ['dashboard'])
})

test('a product style cannot borrow the name of a packaged file from another directory', () => {
  const tree = new Map(current)
  const nested = owner('dashboard', 'styles/nested/build.css')
  tree.set(nested, { oid: 'added', code: '' })
  const p = packagesFor(tree, new Set([nested]), [], false, current)
  assert.deepEqual(p.unpacked, [nested])
  assert.deepEqual(p.packages, [])
})

test('private example styles are relative to the nearest package manifest', () => {
  const tree = new Map(current)
  const root = 'dashboard/examples/panel'
  const style = owner(root, 'styles/panel.css')
  const pending = owner(root, 'styles/other.css')
  const manifest = { name: '@aiur/panel', files: ['dist/panel.css'], exports: { './panel.css': './dist/panel.css' } }
  tree.set(owner(root, 'package.json'), { oid: 'added', code: JSON.stringify(manifest) })
  for (const path of [style, pending]) tree.set(path, { oid: 'added', code: '' })
  const selected = packagesFor(tree, new Set([style, pending]), [], false, current)
  assert.deepEqual(selected.packages, ['panel'])
  assert.deepEqual(selected.unpacked, [pending])
})

test('a missing public stylesheet still selects its owner for a package check', () => {
  const file = owner('dashboard', 'styles/build.css')
  const tree = new Map(current)
  assert.ok(tree.delete(file))
  assert.deepEqual(packagesFor(tree, new Set([file]), [], false, current).packages, ['dashboard'])
})

test('a new ticket can add a source before a maintainer packs it', () => {
  const after = new Map(current)
  const added = [owner('new-service','src/show.ts'), owner('group-tickets','src/additional.ts')]
  for (const path of added) after.set(path, { oid: 'pending', code: 'export const newFeature = 1' })
  const p = packagesFor(after, new Set(added), added, false, current)
  assert.deepEqual(p.unpacked, added.sort())
  assert.deepEqual(p.packages, [])
  const source = owner('group-tickets', 'src/decide.ts')
  const q = packagesFor(after, new Set([source]), [source], false, current)
  assert.deepEqual(q.unpacked, [])
  assert.deepEqual(q.packages, admission)
})

test('a shared tooling type reaches only its actual component consumers', () => {
  for (const input of ['scripts/api-docs/inspect.mts','scripts/packages/index.mts']) {
    const p = select(input)
    assert.deepEqual(p.tests, input.endsWith('inspect.mts') ? [sdk] : [])
    assert.ok(p.types.includes('scripts/ci/packages.mts'))
    assert.ok(p.types.includes('scripts/packages/check.mts'))
  }
})

test('one crate change selects its tests and model without unrelated Node, Bash or package suites', () => {
  const dir = 'components/fleet-view/'
  const crate = dir + 'Cargo.toml'
  const inputs = [crate, dir + 'Cargo.lock', dir + 'src/lib.rs', dir + 'tests/consumer.rs', dir + 'NOTICE']
  const tree = new Map(inputs.map(file => [file, { oid: 'head', code: '' }]))
  for (const input of inputs) {
    const p = plan(tree, tree, [input])
    assert.equal(p.full, undefined)
    assert.deepEqual(p.crates, [crate])
    assert.ok(p.models.includes('BO-39'))
    for (const suite of [p.types, p.bash, p.tests, p.packages]) assert.deepEqual(suite, [])
  }
  assert.deepEqual(plan(tree, tree, ['README.md']).crates, [])
  assert.deepEqual(plan(tree, tree, ['LICENSE']).crates, [crate])

  assert.deepEqual(plan(undefined, tree).crates, [crate])
  const unlocked = new Map(tree)
  unlocked.delete(dir + 'Cargo.lock')
  assert.throws(() => plan(tree, unlocked, [dir + 'Cargo.lock']), /Cargo.lock/)
  assert.throws(() => plan(tree, tree, ['components/new/src/other.rs']), /Cargo.toml/)
})

test('retiring a crate tests surviving Rust consumers, including moves, and rejects stranded sources', () => {
  const files = (dir: string) => ['Cargo.toml', 'Cargo.lock', 'src/lib.rs'].map(name => owner(dir, name))
  const tree = (...dirs: string[]) => new Map(dirs.flatMap(files).map(path => [path, { oid: 'head', code: '' }]))
  const change = (from: string[], to: string[]) => {
    const before = tree(...from), head = tree(...to)
    return plan(before, head, compare(before, head))
  }
  assert.deepEqual(change(['retired'], []).crates, [])
  const removed = change(['retired', 'caller'], ['caller'])
  assert.deepEqual(removed.crates, [files('caller')[0]])
  assert.equal(removed.full, undefined)
  assert.deepEqual(removed.tests, [])
  assert.deepEqual(change(['old'], ['new']).crates, [files('new')[0]])
  const old = tree('retired'), loose = tree('retired')
  loose.delete(files('retired')[0])
  assert.throws(() => plan(old, loose, compare(old, loose)), /Cargo.toml/)
})

test('changes reach Rust consumers transitively, and unknown edges widen only the Rust selection', () => {
  const [a, b, c, other] = ['alpha','beta','gamma','unrelated'].map(dir => owner(dir, 'Cargo.toml'))
  const paths = [a, b, c, other].flatMap(name => [name, name.replace('.toml', '.lock')])
  const tree = new Map(paths.map(path => [path, { oid: 'head', code: '' }]))
  const deps = (crate: string) => crate === c ? [b] : crate === b ? [a] : []
  assert.deepEqual(cratesFor(tree, [a], deps), [a,b,c])
  assert.deepEqual(cratesFor(tree, [b], deps), [b,c])
  assert.deepEqual(cratesFor(tree, [c], deps), [c])
  assert.deepEqual(cratesFor(tree, [owner('alpha','tests/client.rs')], deps), [a])
  assert.deepEqual(cratesFor(tree, [other], deps), [other])
  assert.deepEqual(cratesFor(tree, [a], () => ['unknown']), [a,b,c,other])
  assert.deepEqual(cratesFor(tree, ['README.md'], () => assert.fail('invoked Cargo')), [])
})
