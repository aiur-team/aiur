import assert from 'node:assert/strict'
import { test } from 'node:test'
import { validateInputs } from './inputs.mts'
import { plan } from './plan.mts'
import { compare, snapshot } from './revisions.mts'

const current = snapshot('HEAD')
const select = (...paths: string[]) => plan(current, current, paths)
const owner = (slug: string, entry: string) => 'components/' + slug + '/' + entry
const runner = (path: string) => owner('group-runner', path)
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
  const before = tree('from', 'old')
  const after = tree('to', 'new')
  after.set(path('old.test.ts'), { oid: 'kept', code: 'export {}' })
  const p = plan(before, after, [path('from.ts'), path('to.ts')])
  assert.deepEqual(p.tests, [path('new.test.ts'), path('old.test.ts')])
  assert.ok(!p.types.includes(path('from.ts')))
  assert.ok(p.types.includes(path('bridge.ts')))
  const changed = compare(before, after)
  for (const file of ['from.ts','to.ts','old.test.ts','new.test.ts']) assert.ok(changed.includes(path(file)))
})

test('no guessed success for infrastructure, an unknown path or a missing Git base', () => {
  for (const input of [undefined, ['scripts/ci/plan.mts'], ['.github/workflows/v1.yml'], ['new-engine/future.data']]) {
    const p = plan(current, current, input)
    assert.ok(p.full)
    assert.ok(p.tests.length >= 91)
    assert.equal(p.models.length,84)
    assert.ok(p.checks.includes('checks/donate.test.mjs'))
    assert.ok(!p.tests.some(f => f.endsWith('.mjs')))
  }
  assert.throws(() => snapshot('--work-tree=/tmp'), /revision/)
})

test('removing the last case cannot pass as an unrelated docs change', () => {
  const head = new Map(current)
  const path = 'components/review-policy/src/missing.test.ts'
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
  assert.ok(select('V1.md').checks.includes('checks/plan.test.mjs'))
})

test('a renamed fixture or its reader needs a new declaration', () => {
  validateInputs(current)
  for (const path of ['components/group-skills/features.test.mts', '.agents/skills/aiur-tdd/SKILL.md']) {
    const moved = new Map(current)
    moved.delete(path)
    assert.throws(() => validateInputs(moved), /Missing declared/)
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
