// Real: Git history, CI's dependency graph, the queue reader and one Work Claims desk. Simulated: people, time, the page and
// what each worker reports about its checkout, its agreement and its checks. Nothing here records real reads.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join as path } from 'node:path'
import test, { type TestContext } from 'node:test'
import { createDesk, openDesk, type Assignment } from '../../work-claims/examples/desk.mts'
import { type Checks, type Confirmed, type Continuation, continueWork, join, type Observed, workDigest } from './continuation.mts'
import type { QueuePage } from './queue.mts'
import { snapshot } from '../../../scripts/ci/revisions.mts'

const home = process.cwd(), hour = 3_600_000, repoId = '1', evidence = 'e'.repeat(64), packetDigest = 'a'.repeat(64)
const target = 'components/a/src/target.ts', input = 'components/b/src/input.ts', deep = 'components/b/src/deep.ts'
const caller = 'components/c/caller.ts', other = 'components/d/x.ts', guide = 'components/donate/SKILL.md'
const text = "import '../../b/src/input.ts'\n"

/** One Git history and one desk. The first ticket is confirmed for a project worker or a contributor. */
function setup(t: TestContext, { holder = 'project-worker', files = [target], confirm = true, procedure = [] as string[], extra = {} as Record<string, string> } = {}) {
  const dir = mkdtempSync(path(tmpdir(), 'aiur-continue-')), repo = path(dir, 'repo')
  t.after(() => { process.chdir(home); rmSync(dir, { recursive: true, force: true }) })
  mkdirSync(repo)
  const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=F', '-c', 'user.email=f@example.org', ...args], { cwd: repo, encoding: 'utf8', stdio: 'pipe' }).trim()
  function land(change: Record<string, string>) {
    for (const [name, code] of Object.entries(change)) { mkdirSync(dirname(path(repo, name)), { recursive: true }); writeFileSync(path(repo, name), code) }
    git('add', '.')
    git('commit', '-qm', 'landed', '--allow-empty')
    return git('rev-parse', 'HEAD')
  }
  git('init', '-q')
  const base = land({ [target]: text, [input]: "import './deep.ts'\n", [deep]: 'export {}\n', [caller]: "import '../a/src/target.ts'\n", [other]: 'export {}\n',
    [guide]: 'guide\n', 'components/donate/plan.mjs': 'export {}\n', 'components/donate/project.json': '{}\n', 'scripts/one.mts': "import './two.mts'\n", 'scripts/two.mts': "import { join } from 'node:path'\n", 'scripts/reads.mts': "import { readFileSync } from 'node:fs'\n", ...extra })
  process.chdir(repo)
  const location = createDesk(path(dir, 'desk.sqlite'), repoId)
  let now = 1000
  const desk = () => openDesk(location, () => now)
  const reserve = (issue: number, scopes: string[], op = 'op-' + issue) => desk().reserve({ action: 'acquire', repoId, workKey: String(issue), holder, op, scopes, base,
    packetDigest, expectedGeneration: '0', ttlMs: hour })
  const assignment = reserve(1, files) as Assignment
  if (confirm) assert(desk().acknowledge(assignment))
  const confirmed: Confirmed = { assignment, queue: { queue: 'aiur/v1', project: 'aiur' }, checkout: 'first', command: 'node --test', procedure }
  const page = (tip: string, patch: Partial<QueuePage> = {}): QueuePage => ({ queue: 'aiur/v1', project: 'aiur', base: tip, revision: 'r', order: ['1', '2', '3'], holds: [],
    priorities: { 1: 1, 2: 1, 3: 2 }, dependencies: {}, conflicts: [], claims: desk().snapshot().outstanding.map(row => ({ issue: Number(row.workKey), files: row.scopes })), ...patch })
  type Local = Exclude<NonNullable<Observed['local']>, string>
  /** A complete check run on exactly this work, unless the test says otherwise. */
  function own(change: Partial<Local> & { reads?: string[], gaps?: string[], selection?: string[], from?: string } = {}): Local {
    const { reads = files, gaps = [], selection = [], from = base, ...rest } = change, work = rest.work ?? Object.fromEntries(files.map(file => [file, file === target ? text : null]))
    return { stage: 'verify', checkout: 'first', work, checks: { ran: true, checkout: 'first', command: 'node --test', work: workDigest(work), reads, gaps, selection, revision: { base: from } }, ...rest }
  }
  const facts = (tip: string, change: Partial<Observed> = {}): Observed => ({ tip, page: page(tip), packetDigest, landings: 'unrelated', returned: false, local: own(), ...change })
  /** Ask, and check that the question itself changed nothing. */
  async function ask(tip: string, change: Partial<Observed> = {}, again: Partial<Observed> = change, known: Confirmed | undefined = confirmed) {
    const before = JSON.stringify(desk().snapshot().outstanding), status = git('status', '--porcelain')
    let looks = 0
    const answer = await continueWork('op-1', known, desk(), async () => facts(tip, looks++ ? again : change))
    assert.deepEqual([JSON.stringify(desk().snapshot().outstanding), git('status', '--porcelain')], [before, status])
    const { op, tip: at, ...rest } = answer
    assert.equal(op, 'op-1')
    if (at) assert.equal(at, change.tip ?? tip)
    return rest
  }
  /** The complete answer, for the join. */
  const full = async (tip: string, change: Partial<Observed> = {}) => ({ op: 'op-1', tip, ...await ask(tip, change) })
  /** Land one change directly on the first base. */
  const only = (change: Record<string, string>) => { git('checkout', '-q', base); return land(change) }
  return { dir, repo, git, land, only, base, desk, reserve, assignment, confirmed, page, own, ask, full, wait: (ms: number) => { now += ms } }
}
const changed = (file: string) => ({ decision: 'fresh', reason: 'V1 changed ' + file })
/** The answer without the operation and commit that it names. */
const bare = ({ op, tip, ...rest }: Continuation) => rest
const held = (reason: string) => ({ decision: 'hold', reason })

test('project workers and contributors get the same answer for the same landing', async t => {
  for (const [holder, procedure] of [['project-worker', []], ['github-57', [guide]]] as [string, string[]][]) {
    const w = setup(t, { holder, procedure }), docs = w.only({ 'components/d/README.md': 'text' })
    assert.deepEqual(await w.ask(w.base), { decision: 'continue', inputs: [] })
    const went = await w.ask(docs)
    assert.deepEqual(went, { decision: 'continue', inputs: [...new Set([deep, input, ...w.confirmed.procedure])].sort() })
    // A higher rank for another ticket orders new work only.
    assert.deepEqual(await w.ask(docs, { page: w.page(docs, { order: ['2', '3', '1'], priorities: { 2: 1, 3: 1, 1: 3 } }) }), went)
    for (const file of [target, input, deep, caller, 'components/a/package.json', 'AGENTS.md', 'CLAUDE.md', 'CONTRIBUTING.md', 'TESTING.md', '.agents/skills/x/SKILL.md'])
      assert.deepEqual(await w.ask(w.only({ [file]: '// changed\n' })), changed(file))
    // A folder's own instructions count for the work below it only.
    for (const name of ['AGENTS.md', 'CLAUDE.md']) for (const folder of ['components/a/', 'components/a/src/']) assert.deepEqual(await w.ask(w.only({ [folder + name]: 'x\n' }), { local: 'elsewhere' }), changed(folder + name))
    assert.equal((await w.ask(w.only({ 'components/b/AGENTS.md': 'x\n' }))).decision, 'continue')
    // Only the contributor agreed to this guide.
    const guided = await w.ask(w.only({ [guide]: 'new\n' }))
    if (holder === 'github-57') assert.deepEqual(guided, changed(guide))
    else assert.equal(guided.decision, 'continue')
    // A moved or deleted input counts as well.
    for (const how of [['mv', input, 'components/b/src/moved.ts'], ['rm', '-q', input]]) {
      w.git('checkout', '-q', w.base)
      w.git(...how)
      assert.deepEqual(await w.ask(w.land({})), changed(input))
    }
    // A change that was taken back leaves the same inputs.
    w.only({ [input]: '// changed\n' })
    assert.equal((await w.ask(w.land({ [input]: "import './deep.ts'\n" }))).decision, 'continue')
  }
})

test('imports that only the work has, new files and declared reads count', async t => {
  const w = setup(t), landed = w.only({ [other]: '// changed\n' })
  assert.equal((await w.ask(landed)).decision, 'continue')
  assert.deepEqual(await w.ask(landed, { local: w.own({ work: { [target]: text + "import '../../d/x.ts'\n" } }) }), changed(other))

  // The file does not exist yet, so its component stands for it, with what the component uses.
  const fresh = 'components/a/test/new.test.ts', v = setup(t, { files: [fresh] })
  assert.equal((await v.ask(v.only({ [other]: '// changed\n' }))).decision, 'continue')
  for (const file of ['components/a/src/more.ts', input]) assert.deepEqual(await v.ask(v.only({ [file]: '// changed\n' })), changed(file))
  v.git('checkout', '-q', v.base)
  v.git('rm', '-q', target)
  assert.deepEqual(await v.ask(v.land({})), changed(target))
  assert.deepEqual(await v.ask(v.only({ [other]: '// changed\n' }), { local: v.own({ work: { [fresh]: "import '../../d/x.ts'\n" } }) }), changed(other))

  // CI declares that this helper opens a data file. No import says so.
  const plan = 'components/donate/plan.mjs', data = 'components/donate/project.json', u = setup(t, { files: [plan] })
  assert.deepEqual(await u.ask(u.only({ [data]: '{"a":1}\n' }), { local: u.own({ work: { [plan]: 'export {}\n' } }) }), changed(data))
  const manifest = 'components/donate/package.json'
  assert.deepEqual(await u.ask(u.only({ [manifest]: '{}\n' }), { local: u.own({ work: { [plan]: 'export {}\n' } }) }), changed(manifest))
  // A landing that puts a manifest between an input and its root changes how Node loads that input.
  const inner = 'components/b/src/package.json', x = setup(t)
  assert.deepEqual(await x.ask(x.only({ [inner]: '{}\n' })), changed(inner))
  assert.equal((await x.ask(x.only({ 'components/d/package.json': '{}\n' }))).decision, 'continue')
  assert.deepEqual(await x.ask(x.only({ 'components/a/src/package.json': '{}\n' }), { local: 'elsewhere' }), changed('components/a/src/package.json'))
  assert.deepEqual(await x.ask(x.only({ 'package.json': '{}\n' })), changed('package.json'))
  const z = setup(t, { procedure: [guide] })
  assert.deepEqual(await z.ask(z.only({ [manifest]: '{}\n' }), { local: 'elsewhere' }), changed(manifest))
  // CI's own graph knows manifests for .ts files only.
  const y = setup(t, { extra: { [input]: "import './more.mts'\n", 'components/b/src/more.mts': "import '../lib/last.mts'\n", 'components/b/lib/last.mts': 'export {}\n' } })
  assert.deepEqual(await y.ask(y.only({ 'components/b/lib/package.json': '{}\n' })), changed('components/b/lib/package.json'))
})

test('an import by package name stands for that package, also if no run opens it', async t => {
  const manifest = (name: string) => JSON.stringify({ name }) + '\n', source = 'components/b/other.ts', far = 'components/c/far.ts'
  const w = setup(t, { extra: { 'components/b/package.json': manifest('@aiur/named-b'), [source]: "import type { X } from '@aiur/c/far'\n", 'components/c/package.json': manifest('@aiur/c'),
    [far]: 'export type X = 1\n', 'components/d/package.json': manifest('@aiur/d'), 'components/c/test/far.test.ts': 'export {}\n' } })
  const works = ["import type { X } from '@aiur/named-b/other'\n", "type T = import('@aiur/named-b/other').X\n", "export const later = () => import('@aiur/named-b')\n", "import '@aiur/named-b'\n",
    "export type { X } from '@aiur/named-b/other'\n", "export * from '@aiur/named-b/other'\n"]
  for (const code of works) {
    const local = w.own({ work: { [target]: code } })
    assert.equal((await w.ask(w.only({ [other]: '// another package\n', 'components/c/test/far.test.ts': '// changed\n' }), { local })).decision, 'continue')
    // The package itself, and a package that it names in turn.
    for (const file of [source, far]) assert.deepEqual(await w.ask(w.only({ [file]: '// changed\n' }), { local }), changed(file))
  }
  // Three packages in a row, each in a folder before the one that names it.
  const chain = (name: string) => `import '@aiur/${name}'\n`, l = setup(t, { extra: { 'components/h/package.json': manifest('@aiur/h'), 'components/h/h.ts': chain('g'), 'components/g/package.json': manifest('@aiur/g'),
    'components/g/g.ts': chain('f'), 'components/f/package.json': manifest('@aiur/f'), 'components/f/f.ts': 'export {}\n' } })
  assert.deepEqual(await l.ask(l.only({ 'components/f/f.ts': '// changed\n' }), { local: l.own({ work: { [target]: chain('h') } }) }), changed('components/f/f.ts'))
  // The same through a file that the work imports, and in the procedure.
  const v = setup(t, { extra: { [deep]: works[0], 'components/b/package.json': manifest('@aiur/b'), 'components/e/package.json': manifest('@aiur/named-b'), 'components/e/y.ts': 'export {}\n' } })
  assert.deepEqual(await v.ask(v.only({ 'components/e/y.ts': '// changed\n' })), changed('components/e/y.ts'))
  const u = setup(t, { procedure: ['components/d/tool.ts'], extra: { 'components/d/tool.ts': works[0], 'components/e/package.json': manifest('@aiur/named-b'), 'components/e/y.ts': 'export {}\n' } })
  assert.deepEqual(await u.ask(u.only({ 'components/e/y.ts': '// changed\n' }), { local: 'elsewhere' }), changed('components/e/y.ts'))
  // A new file without text stands for its component, which names the package.
  const s = setup(t, { files: ['components/d/new.ts'], extra: { 'components/d/tool.ts': works[0], 'components/e/package.json': manifest('@aiur/named-b'), 'components/e/y.ts': 'export {}\n' } })
  assert.deepEqual(await s.ask(s.only({ 'components/e/y.ts': '// changed\n' })), changed('components/e/y.ts'))
  // A package that V1 does not have, in the work and in the procedure.
  const unknown = (file: string) => ({ decision: 'hold', reason: 'inputs that nobody declared or recorded', uncovered: [file + ' imports @aiur/named-b'] })
  const n = setup(t), docs = n.only({ 'docs/new.md': 'x', 'components/d/package.json': 'not JSON' })
  assert.deepEqual(await n.ask(docs, { local: n.own({ work: { [target]: works[0] } }) }), unknown(target))
  assert.equal((await n.ask(docs, { local: 'elsewhere' })).decision, 'allowed')
  const m = setup(t, { procedure: ['components/d/tool.ts'], extra: { 'components/d/tool.ts': works[0] } })
  assert.deepEqual(await m.ask(m.only({ 'docs/new.md': 'x' }), { local: 'elsewhere' }), unknown('components/d/tool.ts'))
  const o = setup(t, { extra: { [target]: works[0] } })
  assert.equal((await o.ask(o.only({ 'docs/new.md': 'x' }), { local: 'elsewhere' })).decision, 'allowed', 'the work may no longer import it')
})

test('a file that uses the work by its package name is a caller for both sides, and so is what uses that file', async t => {
  const manifest = (name: string) => JSON.stringify({ name }) + '\n', near = 'components/e/near.ts', next = 'components/e/next.ts', far = 'components/h/far.mjs'
  const w = setup(t, { extra: { 'components/a/package.json': manifest('@aiur/work'), 'components/e/package.json': manifest('@aiur/e'), [near]: "import { x } from '@aiur/work/target'\n", [next]: "import './near.ts'\n",
    [far]: "import '@aiur/e/next'\n", 'components/h/other.ts': "import '@aiur/workshop'\n" } })
  for (const local of ['elsewhere' as const, w.own()]) {
    for (const file of [near, next, far]) assert.deepEqual(await w.ask(w.only({ [file]: '// changed\n' }), { local }), changed(file))
    // A caller that only this landing brings, and a file that names another package.
    assert.deepEqual(await w.ask(w.only({ 'components/h/new.ts': "type T = import('@aiur/work').T\n" }), { local }), changed('components/h/new.ts'))
    assert.notEqual((await w.ask(w.only({ 'components/h/other.ts': '// changed\n' }), { local })).decision, 'fresh')
  }
  // Nobody imports a test by the name of its package.
  const check = 'components/a/test/own.test.ts', v = setup(t, { files: [check], extra: { 'components/a/package.json': manifest('@aiur/work'), [check]: 'export {}\n', [near]: "import '@aiur/work/target'\n" } })
  assert.equal((await v.ask(v.only({ [near]: '// changed\n' }), { local: 'elsewhere' })).decision, 'allowed')
})

test('a gap in the record of the checks holds and is named', async t => {
  const w = setup(t), docs = w.only({ 'docs/new.md': 'x' }), data = 'components/d/data.json', reason = 'inputs that nobody declared or recorded'
  assert.equal((await w.ask(docs, { local: w.own({ reads: [target, input, deep] }) })).decision, 'continue')
  assert.deepEqual(await w.ask(docs, { local: w.own({ reads: [target, input, data, other] }) }), { decision: 'hold', reason, uncovered: [data, other] })
  assert.deepEqual(await w.ask(docs, { local: w.own({ gaps: ['program git', 'folder components/d'] }) }), { decision: 'hold', reason, uncovered: ['folder components/d', 'program git'] })
  assert.deepEqual(await w.ask(w.only({ [data]: '{}\n' }), { local: w.own({ reads: [target, data] }) }), changed(data))
  assert.deepEqual(await w.ask(docs, { local: w.own({ reads: [] }) }), { decision: 'hold', reason, uncovered: [target + ' was not opened'] })
  for (const path of ['.agents/skills/../../docs/new.md', './' + input, '/' + input, '../x.ts'])
    assert.deepEqual(await w.ask(docs, { local: w.own({ reads: [target, path] }) }), { decision: 'hold', reason, uncovered: [path] })
  // CI refuses an import that it cannot follow.
  const unclear = await w.ask(docs, { local: w.own({ work: { [target]: 'const name = "./x.ts"\nawait import(name)\n' } }) })
  assert.match(JSON.stringify(unclear), /"hold".*Declare the inputs of the computed import in components\/a\/src\/target\.ts/)
})

test('a file outside components that uses the assigned file is a caller for both sides', async t => {
  const standalone = 'docs/standalone.mts', model = 'docs/formal/model.mts', far = 'scripts/far.mts', plain = 'checks/plain.test.mjs', built = 'checks/built.mjs'
  const w = setup(t, { extra: { [standalone]: "import { x } from '../components/a/src/target.ts'\n", [model]: "export * from '../../components/a/src/target.ts'\n", [far]: "import '../docs/formal/model.mts'\n",
    [plain]: "await import('../components/a/src/target.ts')\n", [built]: "import '../components/a/src/target.js'\n", 'checks/inside.mjs': "import '../components/c/caller.ts'\n" } })
  for (const file of [standalone, model, far, plain, built, 'checks/inside.mjs']) for (const local of [w.own(), 'elsewhere' as const])
    assert.deepEqual(await w.ask(w.only({ [file]: '// changed\n' }), { local }), changed(file))
  // A caller that V1 has only just added counts too, also through another new file.
  for (const local of [w.own(), 'elsewhere' as const]) {
    assert.deepEqual(await w.ask(w.only({ 'scripts/new.mjs': "import '../components/a/src/target.ts'\n" }), { local }), changed('scripts/new.mjs'))
    assert.deepEqual(await w.ask(w.only({ 'scripts/z.mts': "import './far.mts'\n" }), { local }), changed('scripts/z.mts'))
  }
})

test('each kind of caller outside components counts when a landing adds, changes or ends it', async t => {
  const name = 'components/a/package.json', lib = { [name]: '{"name":"@aiur/a"}\n' }
  const places = ['docs/u.mts', 'scripts/deep/u.mjs', 'checks/u.cjs', '.github/u.js', 'u.mts'], up = (file: string) => '../'.repeat(file.split('/').length - 1) || './'
  const forms = ["import '~'\n", "export * from '~'\n", "import type { T } from '~'\n", "type T = import('~').T\n", "await import('~')\n", "require('~')\n", "import o = require('~')\n", "new URL('~', import.meta.url)\n", "import.meta.resolve('~')\n",
    "const load = createRequire(import.meta.url)\nload('~')\n", "require.resolve('~')\n", "/** @type {import('~').T} */\nlet x\n", "import '~?x'\n", "import '~#x'\n", "readFileSync('" + target + "')\n", "import '@aiur/a'\n", "import('@aiur/a/target')\n", "/** @type {import('@aiur/a/target').T} */\nlet x\n", "/** @import { T } from '@aiur/a/target' */\n"]
  const w = setup(t, { extra: lib })
  async function counts(before: Record<string, string>, after: Record<string, string>, file: string, gone?: string) {
    const first = w.only({ ...before })
    w.git('tag', '-f', 'kept', first)
    // The worker started with the caller in place, or the landing brings it.
    for (const at of Object.keys(before).length ? [first] : [w.base]) {
      w.git('checkout', '-q', at)
      if (gone) w.git('rm', '-q', gone)
      const tip = w.land(after), moved = { ...w.confirmed, assignment: { ...w.assignment, base: at } }
      for (const local of [w.own({ from: at }), 'elsewhere' as const]) {
        const row = { assignment: moved.assignment, status: 'acknowledged', live: true } as unknown as ReturnType<ReturnType<typeof w.desk>['lookup']>
        const answer = await continueWork('op-1', moved, { lookup: () => row }, async () => ({ tip, page: w.page(tip), packetDigest, landings: 'unrelated', returned: false, local }))
        assert.deepEqual(bare(answer), changed(file), JSON.stringify([before, after, gone]))
      }
    }
  }
  for (const file of places) await counts({}, { [file]: `import '${up(file)}${target}'\n` }, file)
  for (const form of forms) {
    const code = form.replace('~', '../' + target)
    await counts({}, { 'docs/u.mts': code }, 'docs/u.mts')
    await counts({ 'docs/u.mts': code }, { 'docs/u.mts': 'export {}\n' }, 'docs/u.mts')
  }
  const code = `import '../${target}'\n`
  await counts({ 'docs/u.mts': code }, {}, 'docs/u.mts', 'docs/u.mts')
  await counts({ 'docs/u.mts': code }, { 'docs/z.mts': code }, 'docs/u.mts', 'docs/u.mts')
  await counts({ 'docs/u.mts': code + '/*' + 'x'.repeat(2_500_000) + '*/\n' }, { 'docs/u.mts': code }, 'docs/u.mts')
  // Through three other files, and from a component that only meets the work outside.
  const chain = { 'docs/1.mts': code, 'docs/2.mts': "import './1.mts'\n", 'docs/3.mts': "import './2.mts'\nimport './4.mts'\n", 'docs/4.mts': "import './3.mts'\n" }
  for (const file of ['docs/3.mts', 'docs/4.mts']) await counts(chain, { [file]: chain[file as keyof typeof chain] + '// changed\n' }, file)
  await counts({ ...chain, 'components/e/y.ts': "import '../../docs/3.mts'\n" }, { 'components/e/y.ts': "import '../../docs/3.mts' // changed\n" }, 'components/e/y.ts')
})

test('a component that opens an assigned file outside components by its path is a caller', async t => {
  const model = 'docs/formal/X/s.mts', user = 'components/e/z.ts', w = setup(t, { files: [model], extra: { [model]: 'export {}\n' } }), local = w.own({ work: { [model]: 'export {}\n' } })
  for (const [file, code] of [[user, `readFileSync('${model}')\n`], [user, `join(import.meta.dirname, '../../${model}')\n`], [user, `import.meta.resolve('../../${model}')\n`],
    [user, `const load = createRequire(import.meta.url)\nload('../../${model}')\n`], ['components/e/z.mjs', `/** @type {import('../../${model}').T} */\nlet x\n`]])
    for (const side of [local, 'elsewhere' as const]) assert.deepEqual(await w.ask(w.only({ [file]: code }), { local: side }), changed(file), code)
  assert.equal((await w.ask(w.only({ [user]: "readFileSync('docs/formal/X/other.mts')\n" }), { local })).decision, 'continue')
  // The landing can also end that use. In components, CI's graph alone says who uses a component.
  const old = setup(t, { files: [model], extra: { [model]: 'export {}\n', [user]: `readFileSync('${model}')\n` } }), ended = { local: old.own({ work: { [model]: 'export {}\n' } }) }
  for (const side of [ended, { local: 'elsewhere' as const }]) assert.deepEqual(await old.ask(old.only({ [user]: 'export {}\n' }), side), changed(user))
  const c = setup(t)
  assert.equal((await c.ask(c.only({ [user]: `// ${target}\n` }))).decision, 'continue')
})

test('a file that opens the work through another file outside components is a caller, also a workflow or a list', async t => {
  const model = 'docs/formal/X/s.mts', via = 'docs/o.mts', user = 'components/e/z.ts', own = { [model]: 'export {}\n' }
  const w = setup(t, { files: [model], extra: { ...own, [via]: "import './formal/X/s.mts'\n", 'scripts/start.mts': `spawnSync('node', ['${via}'])\n`, 'docs/free.mts': 'export {}\n' } }), sides = [w.own({ work: own }), 'elsewhere' as const]
  for (const [file, code] of [[user, `spawnSync('node', ['${via}'])\n`], [user, `import '../../${via}'\n`], [user, `const load = createRequire(import.meta.url)\nload('../../${via}')\n`], [user, "spawnSync('node', ['scripts/start.mts'])\n"],
    ...[model, via].flatMap(name => [['.github/workflows/w.yml', `run: node ${name}\n`], ['scripts/w.sh', `node ${name}\n`], ['docs/list.json', `["${name}"]\n`]])])
    for (const local of sides) assert.deepEqual(await w.ask(w.only({ [file]: code }), { local }), changed(file), code)
  for (const change of [{ [user]: "spawnSync('node', ['docs/free.mts'])\n" }, { '.github/workflows/w.yml': 'run: node docs/free.mts\n' }, { 'docs/list.json': '["docs/free.mts"]\n' }] as Record<string, string>[])
    for (const local of sides) assert.equal((await w.ask(w.only(change), { local })).decision, local === 'elsewhere' ? 'allowed' : 'continue')
  // The landing can also end that use.
  const old = setup(t, { files: [model], extra: { ...own, [via]: "import './formal/X/s.mts'\n", 'scripts/w.sh': `node ${via}\n` } })
  for (const local of [old.own({ work: own }), 'elsewhere' as const]) assert.deepEqual(await old.ask(old.only({ 'scripts/w.sh': 'true\n' }), { local }), changed('scripts/w.sh'))
})

test('a landed script that can open an assigned file outside components by a part of its path holds', async t => {
  const model = 'docs/formal/X/s.mts', user = 'components/e/z.ts', own = { [model]: 'export {}\n' }, fs = "import { readFileSync, readdirSync } from 'node:fs'\n"
  const w = setup(t, { files: [model], extra: own }), sides = [w.own({ work: own }), 'elsewhere' as const]
  for (const code of [fs + "readFileSync(join('docs', 'formal', name))\n", fs + "readFileSync('docs/formal/' + name)\n", fs + 'readFileSync(`docs/formal/${name}/x`)\n', fs + "readdirSync('docs')\n", fs + "readFileSync(folder + '/s.mts')\n",
    "import { execFileSync } from 'node:child_process'\nexecFileSync('git', ['ls-files'])\n"]) for (const file of [user, 'scripts/z.mjs']) for (const local of sides)
    assert.deepEqual(await w.ask(w.only({ [file]: code }), { local }), { decision: 'hold', reason: 'inputs that nobody declared or recorded', uncovered: [`${file} can open ${model}`] }, code)
  for (const code of [fs + "readFileSync('docs/other/x.json')\n", fs + "readdirSync('scripts')\n", "const folder = 'docs/formal/'\n"]) for (const local of sides)
    assert.equal((await w.ask(w.only({ [user]: code }), { local })).decision, local === 'elsewhere' ? 'allowed' : 'continue', code)
  // CI's graph says who uses a component.
  const c = setup(t)
  assert.equal((await c.ask(c.only({ [user]: fs + "readdirSync('components')\n" }))).decision, 'continue')
})

test('a landed file outside components with a computed import can use the work, so it holds', async t => {
  const open = 'checks/open.mjs', user = 'checks/user.mjs', answer = { decision: 'hold', reason: 'inputs that nobody declared or recorded', uncovered: [open + ' has a computed import or path'] }
  const w = setup(t, { extra: { [open]: 'await import(name)\n', [user]: "import './open.mjs'\n", 'checks/gone.mjs': "import './none.mjs'\n" } })
  for (const local of [w.own(), 'elsewhere' as const]) {
    for (const code of ["import 'file:///x.mts'\n", "import '/x.mts'\n", "import '#x'\n", 'import.meta.resolve(name)\n', 'require.resolve(name)\n'])
      assert.equal((await w.ask(w.only({ 'checks/new.mjs': code }), { local })).decision, 'hold', code)
    // An npm package cannot be the work.
    assert.notEqual((await w.ask(w.only({ 'checks/new.mjs': "import 'preact'\n" }), { local })).decision, 'hold')
    for (const change of [{ [open]: 'await import(other)\n' }, { [open]: '// no import\n' }, { [user]: "import './open.mjs' // changed\n" }] as Record<string, string>[]) assert.deepEqual(await w.ask(w.only(change), { local }), answer)
    // The same files say nothing about a landing elsewhere. A missing file cannot be the work.
    for (const change of [{ 'docs/new.md': 'x' }, { 'checks/gone.mjs': "import './none.mjs' // changed\n" }] as Record<string, string>[]) assert.equal((await w.ask(w.only(change), { local })).decision, local === 'elsewhere' ? 'allowed' : 'continue')
  }
})

test('a text that nobody loaded is read, one that Git cannot give holds, and an empty file is complete', async t => {
  const model = 'docs/formal/model.mts', link = 'docs/formal/link.mts', empty = 'docs/formal/empty.mts', work = { [target]: "import '../../../docs/formal/link.mts'\n" }
  const w = setup(t, { extra: { [link]: "import './model.mts'\n", [model]: "import '../../scripts/two.mts'\n", [empty]: '' } }), docs = w.only({ 'docs/new.md': 'x' }), local = w.own({ work })
  assert.deepEqual(await w.ask(docs, { local }), { decision: 'continue', inputs: [link, model, 'scripts/two.mts'] })
  // CI loads neither text, so both look the same there. One uses a script and the other uses nothing.
  const tree = snapshot(w.base), leaf = w.only({ 'scripts/two.mts': '// changed\n' })
  assert.deepEqual([model, empty].map(file => tree.get(file)!.code), ['', ''])
  const s = (file: string) => setup(t, { files: [file], extra: { [model]: "import '../../scripts/two.mts'\n", [empty]: '' } })
  for (const [file, code, decision] of [[model, "import '../../scripts/two.mts'\n", 'fresh'], [empty, '', 'continue']]) {
    const u = s(file), tip = u.only({ 'scripts/two.mts': '// changed\n' }), lead = await u.ask(tip, { local: 'elsewhere' }) as { decision: string, reached?: string }
    assert.equal((await u.ask(tip, { local: u.own({ work: { [file]: code } }) })).decision, decision)
    assert.deepEqual([lead.decision, lead.reached], ['allowed', file === model ? 'scripts/two.mts' : undefined])
  }
  process.chdir(w.repo)
  assert.deepEqual(await w.ask(leaf, { local }), changed('scripts/two.mts'))
  const edited = w.only({ [model]: '// landed\n' }), object = (at: string) => { const id = w.git('rev-parse', at + ':' + model); return path(w.repo, '.git/objects', id.slice(0, 2), id.slice(2)) }
  // The text can be missing at either commit. Nobody knows then what the file uses, so it also holds for work that does not import it.
  for (const at of [edited, w.base]) {
    const saved = readFileSync(object(at)), tip = at === w.base ? docs : edited
    rmSync(object(at))
    for (const side of [local, w.own(), 'elsewhere' as const]) assert.deepEqual(await w.ask(tip, { local: side }), held('cannot read the evidence: Incomplete source ' + model))
    writeFileSync(object(at), saved)
  }
  assert.equal((await w.ask(docs, { local })).decision, 'continue')
})

test('an installed case counts with its packages, its files and their manifests, assigned or only selected', async t => {
  const item = 'scripts/packages/cases/pair.handoff.test.mjs', helper = 'scripts/packages/cases/help.mjs', base = 'scripts/packages/base.mjs', manifest = 'components/b/package.json', entry = 'components/b/src/index.ts'
  const code = "import { b } from '@aiur/b'\nimport './help.mjs'\n", extra = { [item]: code, [helper]: "import '../base.mjs'\n", [base]: 'export {}\n', [manifest]: '{"name":"@aiur/b"}\n', [entry]: "import './input.ts'\n",
    'components/d/package.json': '{"name":"@aiur/d"}\n' }
  const missing = 'inputs that nobody declared or recorded'
  async function follows(w: ReturnType<typeof setup>, facts: Partial<Observed>) {
    for (const change of [{ 'docs/new.md': 'x' }, { [other]: '// changed\n' }] as Record<string, string>[]) assert.equal((await w.ask(w.only(change), facts)).decision, 'continue')
    for (const file of [helper, base, entry, input, deep, manifest]) assert.deepEqual(await w.ask(w.only({ [file]: file === manifest ? '{"name":"@aiur/b","x":1}\n' : '// changed\n' }), facts), changed(file))
  }
  // Selected only: the worker ran it. The lead cannot know that, so its `allowed` still needs the worker's own answer.
  const selected = setup(t, { extra }), ran = { local: selected.own({ selection: [item], reads: [target, item] }) }, landed = selected.only({ [base]: '// changed\n' })
  await follows(selected, ran)
  const lead = await selected.full(landed, { local: 'elsewhere' }), worker = await selected.full(landed, ran)
  assert.deepEqual([lead.decision, bare(join('op-1', landed, lead as Continuation, worker as Continuation))], ['allowed', changed(base)])
  const assigned = setup(t, { files: [item], extra }), own = (text = code) => ({ local: assigned.own({ work: { [item]: text }, selection: [item] }) })
  await follows(assigned, own())
  // The lead does not see the work or the selection. It allows an unrelated landing and names an input of the landed text.
  assert.equal((await assigned.ask(assigned.only({ 'docs/new.md': 'x' }), { local: 'elsewhere' })).decision, 'allowed')
  assert.equal((await assigned.ask(assigned.only({ [base]: '// changed\n' }), { local: 'elsewhere' }) as { reached?: string }).reached, base)
  // The worker moves the case from one package to another.
  const moved = own(code.replaceAll('/b', '/d'))
  assert.deepEqual(await assigned.ask(assigned.only({ [other]: '// changed\n' }), moved), changed(other))
  assert.equal((await assigned.ask(assigned.only({ [entry]: '// changed\n' }), moved)).decision, 'continue')
  // A package that V1 does not have and a gap of the recorder stay.
  const docs = assigned.only({ 'docs/new.md': 'x' })
  assert.deepEqual(await assigned.ask(docs, own(code + "import '@aiur/none'\n")), { decision: 'hold', reason: missing, uncovered: [item + ' imports @aiur/none'] })
  assert.deepEqual(await assigned.ask(docs, { local: assigned.own({ work: { [item]: code }, selection: [item], gaps: ['another program'] }) }), { decision: 'hold', reason: missing, uncovered: ['another program'] })
})

test('code outside components counts with what it imports', async t => {
  const script = 'scripts/one.mts', leaf = 'scripts/two.mts', work = { [target]: "import '../../../scripts/one.mts'\n" }
  const w = setup(t), docs = w.only({ 'docs/new.md': 'x' })
  assert.deepEqual(await w.ask(docs, { local: w.own({ work }) }), { decision: 'continue', inputs: [script, leaf] })
  // A new import in the work counts with everything behind it. Without that import the same change has nothing to do with the work.
  for (const file of [script, leaf]) {
    const tip = w.only({ [file]: '// changed\n' })
    assert.deepEqual(await w.ask(tip, { local: w.own({ work }) }), changed(file))
    assert.equal((await w.ask(tip)).decision, 'continue')
  }
  // An assigned script and a procedure outside components follow the same rule. The lead names an input that the work may have dropped.
  const v = setup(t, { files: [script] }), own = { local: v.own({ work: { [script]: "import './two.mts'\n" } }) }, tip = v.only({ [leaf]: '// changed\n' })
  assert.equal((await v.ask(v.only({ 'docs/new.md': 'x' }), own)).decision, 'continue')
  assert.deepEqual(await v.ask(tip, own), changed(leaf))
  assert.deepEqual(await v.ask(tip, { local: 'elsewhere' }), { decision: 'allowed', inputs: [leaf], reached: leaf })
  const u = setup(t, { procedure: [script] })
  for (const local of [u.own(), 'elsewhere' as const]) assert.deepEqual(await u.ask(u.only({ [leaf]: '// changed\n' }), { local }), changed(leaf))
  // No check records what a procedure opens, so one that can open a file holds, also behind another file.
  for (const procedure of ['scripts/reads.mts', 'scripts/uses.mts']) {
    const x = setup(t, { procedure: [procedure], extra: { 'scripts/uses.mts': "import './reads.mts'\n" } })
    for (const local of [x.own(), 'elsewhere' as const]) assert.deepEqual(await x.ask(x.only({ 'docs/new.md': 'x' }), { local }), { decision: 'hold', reason: 'inputs that nobody declared or recorded', uncovered: ['scripts/reads.mts'] })
  }
  const lost = setup(t, { procedure: ['./' + guide] })
  assert.deepEqual(await lost.ask(lost.only({ [guide]: 'new\n' })), { decision: 'hold', reason: 'the first base has no such procedure', uncovered: ['./' + guide] })
})

test('each way to import a file outside components counts, and one that nobody can follow holds', async t => {
  const leaf = 'scripts/two.mts', work = { [target]: "import '../../../scripts/two.mts'\n" }
  for (const code of ["export * from './x.mts'\n", "require('./x.mts')\n", "import('./x.mts')\n", 'import(`./x.mts`)\n', "import o = require('./x.mts')\n", "type T = import('./x.mts').T\n", "new URL('./x.mts', import.meta.url)\n", "new URL('x.mts', import.meta.url)\n",
    '/// <reference path="./x.mts" />\n', "/** @import { T } from './x.mts' */\n", "join(import.meta.dirname, 'x.mts')\n", '/// <reference path="x.mts" />\n']) {
    const w = setup(t, { extra: { [leaf]: code, 'scripts/x.mts': 'export {}\n' } }), local = w.own({ work })
    assert.equal((await w.ask(w.only({ 'docs/new.md': 'x' }), { local })).decision, 'continue', code)
    assert.deepEqual(await w.ask(w.only({ 'scripts/x.mts': '// changed\n' }), { local }), changed('scripts/x.mts'), code)
  }
  // Each of these can be the file, so its change counts. Node can also find another file or none, so the rest holds.
  for (const name of ['./x.mjs', './x', './x.mts?y', './%78.mts', './x.mts#y']) {
    const w = setup(t, { extra: { [leaf]: `import '${name}'\n`, 'scripts/x.mts': 'export {}\n' } }), local = w.own({ work })
    assert.deepEqual(await w.ask(w.only({ 'scripts/x.mts': '// changed\n' }), { local }), changed('scripts/x.mts'), name)
    assert.deepEqual(await w.ask(w.only({ 'docs/new.md': 'x' }), { local }), { decision: 'hold', reason: 'inputs that nobody declared or recorded', uncovered: [leaf + ' imports scripts/' + name.slice(2)] }, name)
  }
  // The run can miss a part that opens a file later. Its path in the text is enough.
  for (const code of ["export const f = () => readFileSync('docs/formal/X/d.json')\n", "export const f = () => readFileSync(join(import.meta.dirname, '../docs/formal/X/d.json'))\n"]) {
    const late = setup(t, { extra: { [leaf]: code, 'docs/formal/X/d.json': '{}\n' } })
    assert.deepEqual(await late.ask(late.only({ 'docs/formal/X/d.json': '{"a":1}\n' }), { local: late.own({ work }) }), changed('docs/formal/X/d.json'), code)
    assert.equal((await late.ask(late.only({ 'docs/new.md': 'x' }), { local: late.own({ work }) })).decision, 'continue')
  }
  // The landing brings the file that was missing, and an import cycle ends.
  const bring = setup(t, { extra: { [leaf]: "import './gone.mts'\n" } })
  assert.deepEqual(await bring.ask(bring.only({ 'scripts/gone.mts': 'export {}\n' }), { local: bring.own({ work }) }), changed('scripts/gone.mts'))
  const ring = setup(t, { extra: { [leaf]: "import './x.mts'\n", 'scripts/x.mts': "import './two.mts'\n" } })
  assert.deepEqual(await ring.ask(ring.only({ 'docs/new.md': 'x' }), { local: ring.own({ work }) }), { decision: 'continue', inputs: [leaf, 'scripts/x.mts'] })
  const gone = leaf + ' imports scripts/gone.mts', hidden = leaf + ' has a computed import or path'
  for (const [code, why] of [["import './gone.mts'\n", gone], ["type T = import('./gone.mts').T\n", gone], ["export * from './gone.mts'\n", gone], ["import o = require('./gone.mts')\n", gone],
    ["/** @type {import('./gone.mts').T} */\nlet x\n", gone], ["/** @import { T } from './gone.mts' */\n", gone], ['import(name)\n', hidden], ["require('./' + name)\n", hidden], ['import()\n', hidden], ["import './one.mts'\nimport(name)\n", hidden], ['new URL(name, import.meta.url)\n', hidden],
    ["import 'preact'\n", leaf + ' imports preact'], ["import '@aiur/none'\n", leaf + ' imports @aiur/none']]) {
    const answer = { decision: 'hold', reason: 'inputs that nobody declared or recorded', uncovered: [why] }, w = setup(t, { extra: { [leaf]: code } }), docs = w.only({ 'docs/new.md': 'x' })
    assert.deepEqual(await w.ask(docs, { local: w.own({ work }) }), answer, code)
    // It is no concern of work that does not import it.
    assert.equal((await w.ask(docs)).decision, 'continue', code)
    const u = setup(t, { procedure: [leaf], extra: { [leaf]: code } })
    for (const local of [u.own(), 'elsewhere' as const]) {
      // Some of these can also open a file by themselves, so the procedure is named for that too.
      const { uncovered, ...rest } = await u.ask(u.only({ 'docs/new.md': 'x' }), { local }) as { uncovered?: string[] }
      assert.deepEqual([rest, uncovered?.filter(file => file !== leaf)], [held(answer.reason), [why]], code)
    }
    // The worker's own text can bring or remove it. Only the worker can say.
    const s = setup(t, { files: [leaf], extra: { [leaf]: code } }), notes = s.only({ 'docs/new.md': 'x' })
    assert.deepEqual(await s.ask(notes, { local: s.own({ work: { [leaf]: code } }) }), answer, code)
    assert.equal((await s.ask(notes, { local: s.own({ work: { [leaf]: 'export {}\n' } }) })).decision, 'continue', code)
    assert.equal((await s.ask(notes, { local: 'elsewhere' })).decision, 'allowed', code)
  }
})

test('a start outside components holds while its text can open a file that nobody follows', async t => {
  const leaf = 'scripts/two.mts', work = { [target]: "import '../../../scripts/two.mts'\n" }, none: Checks = { ran: false, unaccounted: [] }
  const pure = "import { join } from 'node:path'\n"
  for (const code of ["process.binding('fs')\n", "process.getBuiltinModule('fs')\n", 'eval(code)\n', "global['process']\n", "module['require']('./one.mts')\n", "(() => {}).constructor('x')()\n",
    "import * as t from 'node:test'\n", "import runner from 'node:test'\n", "import { run } from 'node:test'\n", "import test from 'node:test'\ntest.run({})\n", "import test from 'node:test'\ntest('x', t => t.assert.snapshot(1))\n", "import test from 'node:test'\ntest('x', t => t.assert.fileSnapshot(1, 'x'))\n",
    "globalThis['pro' + 'cess']\n", pure + "import fs from 'node:fs'\n"]) {
    const u = setup(t, { extra: { [leaf]: code } }), docs = u.only({ 'docs/new.md': 'x' })
    assert.deepEqual(await u.ask(docs, { local: u.own({ stage: 'start', work, checks: none }) }), { decision: 'hold', reason: 'inputs that nobody declared or recorded', uncovered: [leaf] }, code)
    // A recorded run has shown what it opens.
    assert.equal((await u.ask(docs, { local: u.own({ work }) })).decision, 'continue', code)
  }
  const w = setup(t), docs = w.only({ 'docs/new.md': 'x' })
  assert.equal((await w.ask(docs, { local: w.own({ stage: 'start', work, checks: none }) })).decision, 'continue')
})

test('a test that is not assigned counts with what it uses, and its run belongs to the first base', async t => {
  const check = 'components/a/test/target.test.ts', helper = 'components/d/helper.ts', w = setup(t, { extra: { [check]: "import '../src/target.ts'\nimport '../../d/helper.ts'\n", [helper]: 'export {}\n' } })
  const docs = w.only({ 'docs/new.md': 'x' }), reads = [check, target, input, deep, helper], reason = 'inputs that nobody declared or recorded'
  assert.equal((await w.ask(docs, { local: w.own({ reads, selection: [check] }) })).decision, 'continue')
  // The same reads without the test that explains them, a test that did not run, and one that V1 does not have.
  assert.deepEqual(await w.ask(docs, { local: w.own({ reads }) }), { decision: 'hold', reason, uncovered: [check, helper] })
  assert.deepEqual(await w.ask(docs, { local: w.own({ selection: [check] }) }), { decision: 'hold', reason, uncovered: [check + ' was not opened'] })
  assert.deepEqual(await w.ask(docs, { local: w.own({ reads: [target, 'components/a/test/none.test.ts', helper], selection: ['components/a/test/none.test.ts'] }) }),
    { decision: 'hold', reason, uncovered: ['components/a/test/none.test.ts is not on the first base', helper] })
  for (const file of [check, helper]) assert.deepEqual(await w.ask(w.only({ [file]: '// changed\n' }), { local: w.own({ selection: [check], reads: [check, target] }) }), changed(file))
  const run = w.own().checks as Extract<Checks, { ran: true }>
  for (const name of ['reads', 'gaps', 'selection', 'revision']) assert.deepEqual(await w.ask(docs, { local: w.own({ checks: { ...run, [name]: undefined } }) }), held('incomplete record of the checks'))
  // The checkout moved to a newer V1 before its checks ran.
  assert.deepEqual(await w.ask(docs, { local: w.own({ from: docs }) }), held('the checks ran on another base'))
})

test('a helper that only joins answers depends on nothing else', async t => {
  const folder = 'components/group-scheduler/examples/', real = (name: string) => readFileSync(new URL(name, import.meta.url), 'utf8')
  const extra = (from: string) => ({ 'components/donate/donate.mjs': "import './pickup.ts'\n", 'components/donate/pickup.ts': `import { join } from '../group-scheduler/examples/${from}'\n`,
    [folder + 'continuation.mts']: real('continuation.mts'), [folder + 'continuation-join.mts']: real('continuation-join.mts'), 'scripts/ci/consumers.mts': "import './inputs.mts'\n", 'scripts/ci/revisions.mts': "import 'node:child_process'\n" })
  for (const from of ['continuation-join.mts', 'continuation.mts']) {
    const w = setup(t, { procedure: ['components/donate/donate.mjs'], extra: extra(from) }), docs = w.only({ 'docs/note.md': 'x' })
    for (const local of ['elsewhere' as const, w.own()]) {
      const answer = await w.ask(docs, { local })
      if (from === 'continuation-join.mts') assert.equal(answer.decision, local === 'elsewhere' ? 'allowed' : 'continue')
      else assert.deepEqual(answer, { decision: 'hold', reason: 'inputs that nobody declared or recorded', uncovered: ['scripts/ci/consumers.mts imports scripts/ci/inputs.mts', 'scripts/ci/revisions.mts'] })
    }
    assert.deepEqual(await w.ask(w.only({ [folder + 'continuation-join.mts']: '// changed\n' })), changed(folder + 'continuation-join.mts'))
  }
  assert.equal((await import('./continuation.mts')).join, (await import('./continuation-join.mts')).join)
})

test('only a start may go on before the first check, and a record counts for one checkout, command and text', async t => {
  const w = setup(t), docs = w.only({ 'docs/new.md': 'x' }), none: Checks = { ran: false, unaccounted: [] }, run = w.own().checks as Extract<Checks, { ran: true }>
  assert.equal((await w.ask(docs, { local: w.own({ stage: 'start', checks: none }) })).decision, 'continue')
  assert.deepEqual(await w.ask(docs, { local: w.own({ stage: 'start', checks: { ran: false, unaccounted: ['an earlier session'] } }) }),
    { decision: 'hold', reason: 'inputs that nobody declared or recorded', uncovered: ['an earlier session'] })
  // Nobody can see what such a text opens before a check has recorded it.
  for (const code of ["import 'preact'\n", "import { readFileSync } from 'node:fs'\n"]) {
    const work = { [target]: code }
    assert.deepEqual(await w.ask(docs, { local: w.own({ stage: 'start', work, checks: none }) }), { decision: 'hold', reason: 'inputs that nobody declared or recorded', uncovered: [target] })
    assert.equal((await w.ask(docs, { local: w.own({ stage: 'start', work }) })).decision, 'continue')
  }
  // The same for a file that it imports, until a check has recorded it. A new file without text has used nothing yet.
  for (const code of ["import 'preact'\n", "import { readFileSync } from 'node:fs'\n"]) {
    const v = setup(t, { extra: { [deep]: code } }), notes = v.only({ 'docs/new.md': 'x' })
    assert.deepEqual(await v.ask(notes, { local: v.own({ stage: 'start', checks: none }) }), { decision: 'hold', reason: 'inputs that nobody declared or recorded', uncovered: [deep] })
    assert.equal((await v.ask(notes, { local: v.own({ stage: 'start' }) })).decision, 'continue')
    const n = setup(t, { files: ['components/a/new.mts'], extra: { [deep]: code } })
    assert.equal((await n.ask(n.only({ 'docs/new.md': 'x' }), { local: n.own({ stage: 'start', checks: none }) })).decision, 'continue')
  }
  process.chdir(w.repo)
  const harmless = { [target]: "// from a process, import nothing\nimport test from 'node:test'\nimport '../../b/src/input.ts'\nprocess.env.X\n" }
  assert.equal((await w.ask(docs, { local: w.own({ stage: 'start', work: harmless, checks: none }) })).decision, 'continue')
  for (const stage of ['start', 'verify', 'ready'] as const) {
    assert.deepEqual(await w.ask(docs, { local: w.own({ stage, checks: undefined }) }), held('no record of the checks'))
    if (stage !== 'start') assert.deepEqual(await w.ask(docs, { local: w.own({ stage, checks: none }) }), held('no check has run yet'))
    for (const change of [{ checkout: 'second' }, { command: 'node --test other' }, { work: workDigest({ [target]: 'older text' }) }])
      assert.deepEqual(await w.ask(docs, { local: w.own({ stage, checks: { ...run, ...change } }) }), held('the checks ran on other work'))
  }
  // Without a landing nothing can have reached the work, so no record is needed. Everything else still counts.
  for (const [change, reason] of [[{ returned: true }, 'a return waits for the desk'], [{ local: w.own({ checkout: 'second' }) }, 'another checkout'], [{ page: w.page(docs) }, 'refresh queue']] as const)
    assert.deepEqual(await w.ask(w.base, change), held(reason))
  assert.equal((await w.ask(w.base, { local: w.own({ checks: undefined }) })).decision, 'continue')
})

test('only the project and the worker together let the work go on', async t => {
  const w = setup(t), docs = w.only({ 'docs/new.md': 'x' }), project = await w.full(docs, { local: 'elsewhere' }), local = await w.full(docs)
  const both = (a?: Continuation, b?: Continuation, tip = docs) => { const answer = join('op-1', tip, a, b); assert.deepEqual([answer.op, answer.tip], ['op-1', tip]); return bare(answer) }
  assert.deepEqual([project.decision, local.decision], ['allowed', 'continue'])
  assert.deepEqual(join('op-1', docs, project, local), local)
  // No single answer is enough, whoever sends it.
  assert.deepEqual(both(project, project), held('the local answer has no local evidence'))
  assert.deepEqual(both(local, local), held('the project answer is not the project part'))
  assert.deepEqual([both(undefined, local), both(project, undefined)], [held('no current project answer'), held('no current local answer')])
  // Yes here and no there, in both directions. An end comes before a hold.
  const ends = await w.full(docs, { landings: 'none' }), waits = await w.full(docs, { local: w.own({ gaps: ['program git'] }) }), unread = await w.full(docs, { local: undefined })
  const over = bare(ends), wait = bare(waits)
  assert.deepEqual([both(project, ends), both(ends, local), both(project, waits)], [over, over, wait])
  assert.deepEqual([both(ends, waits), both(waits, ends), both(unread, ends)], [over, over, over])
  assert.deepEqual(both(unread, local), held('cannot read local'))
  assert.deepEqual(both({ op: 'op-1', decision: 'hold', reason: 'lease ended' }, local), held('lease ended'))
  // The agreement can be private to the worker. The lead then allows at most, and only the worker's own yes counts.
  const unaware = await w.full(docs, { local: 'elsewhere', landings: 'elsewhere' })
  assert.equal(unaware.decision, 'allowed')
  assert.deepEqual(both(unaware, local), bare(local))
  assert.deepEqual(both(unaware, ends), over)
  for (const tip of [docs, w.base]) assert.deepEqual(await w.ask(tip, { landings: 'elsewhere' }), held('the worker has to show its own agreement'))
  assert.deepEqual(await w.ask(docs, { local: 'elsewhere', landings: 'none' }), over)
  assert.deepEqual(await w.ask(docs, { local: 'elsewhere', landings: undefined }), held('cannot read landings'))
  for (const tip of [docs, w.base]) for (const local of ['elsewhere' as const, w.own()]) assert.deepEqual(await w.ask(tip, { local, landings: 'all' as 'none' }), held('unknown landings all'))
  // The lead knows neither the checkout nor the command. The worker needs both.
  const { checkout, command, ...shared } = w.confirmed
  assert.equal((await w.ask(docs, { local: 'elsewhere' }, undefined, shared)).decision, 'allowed')
  for (const part of [{ checkout }, { command }]) assert.deepEqual(await w.ask(docs, {}, undefined, { ...shared, ...part }), held('no saved checkout or command'))
  // Another commit or another request of the same worker needs its own answers, also if the old one ended the work.
  const next = w.only({ 'docs/next.md': 'x' }), later = await w.full(next)
  assert.deepEqual([both(project, later, next), both(ends, later, next), both(project, later)], [held('no current project answer'), held('no current project answer'), held('no current local answer')])
  assert.deepEqual(both({ ...project, op: 'op-2' }, local), held('no current project answer'))
  assert.deepEqual(both({ ...ends, tip: undefined }, local), held('no current project answer'))
  // Two answers that name no operation or no commit agree on nothing, also if one of them ends the work.
  for (const none of ['', ' ', '\n', undefined, null] as string[]) for (const first of [project, ends]) {
    const a = { ...first, tip: none }, b = { ...local, tip: none }, c = { ...first, op: none }, d = { ...local, op: none }
    assert.deepEqual([bare(join('op-1', none, a, b)), bare(join(none, docs, c, d))], [held('no V1 commit'), held('no operation')])
  }

  // The landed text uses this input. Whether the work still does is for the worker to say.
  const used = w.only({ [input]: '// changed\n' }), asked = await w.full(used, { local: 'elsewhere' })
  assert.deepEqual([asked.decision, 'reached' in asked && asked.reached], ['allowed', input])
  assert.deepEqual(both(asked, await w.full(used), used), changed(input))
  assert.equal(both(asked, await w.full(used, { local: w.own({ work: { [target]: 'export {}\n' } }) }), used).decision, 'continue')
  // Only the worker sees the import that it just added.
  const landed = w.only({ [other]: '// changed\n' })
  assert.deepEqual(both(await w.full(landed, { local: 'elsewhere' }), await w.full(landed, { local: w.own({ work: { [target]: "import '../../d/x.ts'\n" } }) }), landed), changed(other))
  // The landed text imports a script that nobody follows. The work no longer does.
  const v = setup(t, { extra: { [target]: "import '../../../scripts/one.mts'\n" } }), notes = v.only({ 'docs/new.md': 'x' })
  assert.equal(both(await v.full(notes, { local: 'elsewhere' }), await v.full(notes), notes).decision, 'continue')
})

test('a helper without the compiler can join answers, and a landing then holds', async t => {
  const w = setup(t), docs = w.only({ 'docs/new.md': 'x' }), module = JSON.stringify(import.meta.resolve('./continuation.mts'))
  const facts = { tip: docs, page: w.page(docs), packetDigest, landings: 'unrelated', returned: false, local: 'elsewhere' }
  const code = `const { continueWork, join } = await import(${module}), facts = ${JSON.stringify(facts)}, confirmed = ${JSON.stringify(w.confirmed)}
    const ask = tip => continueWork('op-1', confirmed, { lookup: () => ({ assignment: confirmed.assignment, status: 'acknowledged', live: true }) }, async () => ({ ...facts, tip, page: { ...facts.page, base: tip } }))
    console.log(JSON.stringify([join('op-1', facts.tip), await ask(confirmed.assignment.base), await ask(facts.tip)]))`
  const [joined, still, landed] = JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', code], { encoding: 'utf8', env: { ...process.env, AIUR_TYPESCRIPT: '/missing.js' } }))
  assert.equal(joined.reason, 'no current project answer')
  assert.equal(still.decision, 'allowed')
  assert.match(landed.reason, /^cannot read the evidence: /)
})

test('a changed task, agreement, prerequisite or partner needs a fresh decision', async t => {
  const w = setup(t), docs = w.only({ 'docs/new.md': 'x' })
  assert.deepEqual(await w.ask(docs, { packetDigest: 'b'.repeat(64) }), { decision: 'fresh', reason: 'the task changed' })
  assert.deepEqual(await w.ask(docs, { landings: 'none' }), { decision: 'fresh', reason: 'the agreement covers only the first base' })
  assert.equal((await w.ask(w.base, { landings: 'none' })).decision, 'continue')
  assert.deepEqual(await w.ask(docs, { page: w.page(docs, { dependencies: { 1: [3] } }) }), { decision: 'fresh', reason: 'needs #3' })
  assert.equal((await w.ask(docs, { page: w.page(docs, { conflicts: [['1', '2']] }) })).decision, 'continue', 'a partner that nobody works on')
  assert.equal(typeof w.reserve(2, [other]), 'object')
  assert.equal((await w.ask(docs)).decision, 'continue')
  assert.deepEqual(await w.ask(docs, { page: w.page(docs, { conflicts: [['1', '2']] }) }), { decision: 'fresh', reason: 'must follow #2' })
  w.git('checkout', '-q', '--orphan', 'rewritten')
  assert.deepEqual(await w.ask(w.land({ 'docs/z.md': 'z' })), { decision: 'fresh', reason: 'V1 does not contain the first base' })
})

test('missing or contradicting facts hold', async t => {
  const w = setup(t), docs = w.only({ 'docs/new.md': 'x' })
  for (const name of ['tip', 'page', 'packetDigest', 'landings', 'returned', 'local'] as const)
    assert.deepEqual(await w.ask(docs, { [name]: undefined }), held('cannot read ' + name))
  // V1 moved and the page did not. The same question works after the refresh.
  assert.deepEqual(await w.ask(docs, { page: w.page(w.base) }), held('refresh queue'))
  assert.equal((await w.ask(docs)).decision, 'continue')
  assert.deepEqual(await w.ask('f'.repeat(40)), held('missing history'))
  assert.deepEqual(await w.ask(docs, { local: w.own({ checkout: 'second' }) }), held('another checkout'))
  assert.deepEqual(await w.ask(docs, { local: w.own({ work: { [other]: '' } }) }), held('the work does not name exactly the assigned files'))
  for (const claims of [[], [{ issue: 1, files: [other] }]]) assert.deepEqual(await w.ask(docs, { page: w.page(docs, { claims }) }), held('the page does not show this claim'))
  for (const change of [{ queue: 'other' }, { project: 'other' }]) assert.deepEqual(await w.ask(docs, { page: w.page(docs, change) }), held('another queue'))
  assert.equal((await w.ask(docs, { page: w.page(docs, { holds: ['1'] }) })).decision, 'continue', 'a hold stops new work only')
  assert.deepEqual(await w.ask(docs, { page: w.page(docs, { claims: [...w.page(docs).claims, { issue: 2, files: [target] }] }) }), held('overlapping work'))
  assert.deepEqual(await w.ask(docs, { page: w.page(docs, { order: ['2', '3'], priorities: { 2: 1, 3: 2 } }) }), held('no longer in the queue'))
  for (const change of [{ workKey: '2' }, { generation: '2' }, { base: docs }, { scopes: [other] }])
    assert.deepEqual(await w.ask(docs, {}, {}, { ...w.confirmed, assignment: { ...w.assignment, ...change } }), held('another assignment'))

  // From a folder of the clone, Git would not list the changed file.
  const reached = w.only({ [target]: '// changed\n' })
  process.chdir(path(w.repo, 'components/b'))
  assert.deepEqual(await w.ask(reached), held('cannot read the evidence: run from the root of the clone'))

  // A shallow clone cannot tell whether V1 contains the first base.
  const clone = path(w.dir, 'shallow')
  w.git('clone', '-q', '--depth', '1', 'file://' + w.repo, clone)
  w.git('-C', clone, 'fetch', '-q', '--depth', '1', 'origin', w.base, docs)
  process.chdir(clone)
  assert.deepEqual(await w.ask(docs), held('missing history'))
})

test('a page, a commit or a return that arrives during the check holds', async t => {
  const w = setup(t), docs = w.only({ 'docs/new.md': 'x' }), next = w.land({ 'docs/next.md': 'x' }), moved = held('something moved during the check')
  assert.deepEqual(await w.ask(docs, {}, { page: w.page(docs, { revision: 'r2' }) }), moved)
  assert.deepEqual(await w.ask(docs, {}, { tip: next, page: w.page(next) }), moved)
  assert.deepEqual(await w.ask(docs, {}, { returned: true }), moved)
  assert.deepEqual(await w.ask(docs, { returned: true }), held('a return waits for the desk'))
  for (const returned of [0, '', 'no']) assert.deepEqual(await w.ask(docs, { returned: returned as unknown as boolean }), held('unknown returned'))
  assert.deepEqual(await w.ask(w.base, {}, { returned: true }), moved)
  // The change that would end the work was taken back before the second look.
  assert.deepEqual(await w.ask(w.only({ [input]: '// changed\n' }), {}, { tip: docs, page: w.page(docs) }), moved)
  let looks = 0
  const facts: Observed = { tip: docs, page: w.page(docs), packetDigest, landings: 'unrelated', returned: false, local: w.own() }
  assert.deepEqual(bare(await continueWork('op-1', w.confirmed, w.desk(), async () => { if (looks++) w.desk().returnEvidence(w.assignment, evidence); return facts })), moved)
  assert.deepEqual(await w.ask(docs), held('already returned'))
  const v = setup(t), still: Observed = { ...facts, tip: v.base, page: v.page(v.base) }
  let seen = 0
  assert.deepEqual(bare(await continueWork('op-1', v.confirmed, v.desk(), async () => { if (seen++) v.desk().returnEvidence(v.assignment, evidence); return still })), moved)
})

test('a claim that is not confirmed or has expired gives no permission, and every answer leaves the return open', async t => {
  const open = setup(t, { confirm: false })
  assert.deepEqual(await open.ask(open.base), held('delivery is not confirmed'))
  const none = { decision: 'unconfirmed', reason: 'select from the current page' }
  const observe = async () => ({})
  assert.deepEqual(bare(await continueWork('asked', undefined, open.desk(), observe)), none)
  assert.deepEqual(bare(await continueWork('asked', open.confirmed, open.desk(), observe)), held('the desk and the caller disagree about this operation'))

  const w = setup(t)
  assert.deepEqual(await w.ask(w.only({ [input]: '// changed\n' }), { page: w.page(w.base) }), held('refresh queue'))
  assert.deepEqual(await w.ask(w.only({ [input]: '// changed\n' })), changed(input))
  assert(w.desk().returnEvidence(w.assignment, evidence) && w.desk().release(w.assignment, evidence))

  const late = setup(t), docs = late.only({ 'docs/new.md': 'x' })
  late.wait(hour)
  assert.deepEqual(await late.ask(docs), held('lease ended'))
  assert.equal(late.reserve(1, [target], 'rival'), 'blocked')
  assert(late.desk().reconcile(late.assignment, { workerStopped: true, checkoutChecked: true, digest: evidence }))
})
