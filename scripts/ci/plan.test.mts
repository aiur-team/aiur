import assert from 'node:assert/strict'
import { test } from 'node:test'
import { files } from '../../docs/formal/catalog.mts'
import { componentCase } from './consumers.mts'
import { validateInputs } from './inputs.mts'
import { requireCase } from '../packages/index.mts'
import { packagesFor } from './packages.mts'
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
    assert.deepEqual(p.tests, [...current.keys()].filter(path => componentCase.test(path) && !path.endsWith('.mjs')).sort())
    assert.deepEqual(p.models, [...files.keys()].sort())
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
  const p = select('V1.md')
  assert.equal(p.full, undefined)
  assert.ok(p.checks.includes('checks/plan.test.mjs'))
  assert.deepEqual(p.tests, [])
  assert.deepEqual(p.packages, [])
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

test('pack the changed owner and installed callers without reaching into unrelated packages', () => {
  const page = select(verify('src/page.ts'))
  assert.deepEqual(page.packages, ['verify'])
  assert.deepEqual(select(verify('src/page.css')).packages, ['verify'])
  assert.deepEqual(select(verify('test/page.test.ts')).packages, [])
  assert.deepEqual(select(verify('tools/check.mts')).packages, [])
  const assessed = ['group-testing', 'verify']
  assert.deepEqual(select(owner('group-testing', 'src/assess.ts')).packages, assessed)
  assert.deepEqual(select(owner('group-testing', 'package.json')).packages, assessed)
  assert.deepEqual(select(owner('request','request-widget/card.ts')).packages, ['request-widget'])
  const service = select(owner('request','request-service/package.json'))
  assert.deepEqual(service.packages, ['request-service'])
  // The card case calls the service. Only the service tarball changes.
  assert.ok(tests(service, owner('request','request-widget/card.test.ts')))
  assert.ok(!select(owner('request','request-widget/card.ts')).tests.some(path => path.includes('/request-service/')))
  assert.deepEqual(select('scripts/packages/cases/claims.test.mjs').packages, ['group-runner','work-claims'])
  assert.deepEqual(select('components/work-claims/src/claim.ts').packages, ['group-runner','work-claims'])
  assert.deepEqual(select(runner('src/session.ts')).packages, ['group-runner'])
  const entry = select(runner('src/public-session.ts'))
  assert.deepEqual(entry.packages, ['group-runner'])
  assert.deepEqual(entry.tests, [runner('examples/delegate.test.mts')])
  assert.deepEqual(select('scripts/packages/cases/page.test.mjs').packages, ['verify'])
})

test('a shared packer change checks all packages without starting unrelated suites', () => {
  const p = select('scripts/packages/pack.mts')
  assert.equal(p.full, undefined)
  assert.deepEqual(p.tests, [])
  assert.deepEqual(p.models, [])
  assert.ok(p.types.includes('scripts/packages/pack.mts'))
  const owners = [...current.keys()].filter(path => /^components\/.*\/package\.json$/.test(path))
  assert.deepEqual(p.packages, owners.map(path => path.split('/').at(-2)).sort())
  assert.deepEqual(select('NOTICE').packages, p.packages)
  assert.deepEqual(select('scripts/api-docs.mts').packages, p.packages)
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
  assert.deepEqual(q.packages, ['group-tickets'])
})

test('a shared tooling type reaches its callers without running component suites', () => {
  for (const input of ['scripts/api-docs/inspect.mts','scripts/packages/index.mts']) {
    const p = select(input)
    assert.deepEqual(p.tests, [])
    assert.ok(p.types.includes('scripts/ci/packages.mts'))
    assert.ok(p.types.includes('scripts/packages/check.mts'))
  }
})
