// Real: Git history, CI's dependency graph, the queue reader and one Work Claims desk. Simulated: people, time, the page and
// what each worker reports about its checkout, its agreement and its checks. Nothing here records real reads.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { createDesk, openDesk, type Assignment } from '../../work-claims/examples/desk.mts'
import { type Checks, type Confirmed, continueWork, narrow, type Observed, workDigest } from './continuation.mts'
import type { QueuePage } from './queue.mts'

const home = process.cwd(), hour = 3_600_000, repoId = '1', evidence = 'e'.repeat(64), packetDigest = 'a'.repeat(64)
const target = 'components/a/src/target.ts', input = 'components/b/src/input.ts', deep = 'components/b/src/deep.ts'
const caller = 'components/c/caller.ts', other = 'components/d/x.ts', guide = 'components/donate/SKILL.md'
const text = "import '../../b/src/input.ts'\n"

/** One Git history and one desk. The first ticket is confirmed for a project worker or a contributor. */
function setup(t: TestContext, { holder = 'project-worker', files = [target], confirm = true, procedure = [] as string[], extra = {} as Record<string, string> } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'aiur-continue-')), repo = join(dir, 'repo')
  t.after(() => { process.chdir(home); rmSync(dir, { recursive: true, force: true }) })
  mkdirSync(repo)
  const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=F', '-c', 'user.email=f@example.org', ...args], { cwd: repo, encoding: 'utf8', stdio: 'pipe' }).trim()
  function land(change: Record<string, string>) {
    for (const [name, code] of Object.entries(change)) { mkdirSync(dirname(join(repo, name)), { recursive: true }); writeFileSync(join(repo, name), code) }
    git('add', '.')
    git('commit', '-qm', 'landed', '--allow-empty')
    return git('rev-parse', 'HEAD')
  }
  git('init', '-q')
  const base = land({ [target]: text, [input]: "import './deep.ts'\n", [deep]: 'export {}\n', [caller]: "import '../a/src/target.ts'\n", [other]: 'export {}\n',
    [guide]: 'guide\n', 'components/donate/plan.mjs': 'export {}\n', 'components/donate/project.json': '{}\n', 'scripts/one.mts': "import './two.mts'\n", 'scripts/two.mts': "import { join } from 'node:path'\n", 'scripts/reads.mts': "import { readFileSync } from 'node:fs'\n", ...extra })
  process.chdir(repo)
  const location = createDesk(join(dir, 'desk.sqlite'), repoId)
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
  function own(change: Partial<Local> & { reads?: string[], gaps?: string[] } = {}): Local {
    const { reads = files, gaps = [], ...rest } = change, work = rest.work ?? Object.fromEntries(files.map(file => [file, file === target ? text : null]))
    return { stage: 'verify', checkout: 'first', work, checks: { ran: true, checkout: 'first', command: 'node --test', work: workDigest(work), reads, gaps }, ...rest }
  }
  const facts = (tip: string, change: Partial<Observed> = {}): Observed => ({ tip, page: page(tip), packetDigest, landings: 'unrelated', returned: false, local: own(), ...change })
  /** Ask, and check that the question itself changed nothing. */
  async function ask(tip: string, change: Partial<Observed> = {}, again: Partial<Observed> = change, known: Confirmed | undefined = confirmed) {
    const before = JSON.stringify(desk().snapshot().outstanding), status = git('status', '--porcelain')
    let looks = 0
    const answer = await continueWork('op-1', known, desk(), async () => facts(tip, looks++ ? again : change))
    assert.deepEqual([JSON.stringify(desk().snapshot().outstanding), git('status', '--porcelain')], [before, status])
    return answer
  }
  /** Land one change directly on the first base. */
  const only = (change: Record<string, string>) => { git('checkout', '-q', base); return land(change) }
  return { dir, repo, git, land, only, base, desk, reserve, assignment, confirmed, page, own, ask, wait: (ms: number) => { now += ms } }
}
const changed = (file: string) => ({ decision: 'fresh', reason: 'V1 changed ' + file })
const held = (reason: string) => ({ decision: 'hold', reason })

test('project workers and contributors get the same answer for the same landing', async t => {
  for (const [holder, procedure] of [['project-worker', []], ['github-57', [guide]]] as [string, string[]][]) {
    const w = setup(t, { holder, procedure }), docs = w.only({ 'components/d/README.md': 'text' })
    assert.deepEqual(await w.ask(w.base), { decision: 'continue', op: 'op-1', tip: w.base, inputs: [] })
    const went = await w.ask(docs)
    assert.deepEqual(went, { decision: 'continue', op: 'op-1', tip: docs, inputs: [...new Set([deep, input, ...w.confirmed.procedure])].sort() })
    // A higher rank for another ticket orders new work only.
    assert.deepEqual(await w.ask(docs, { page: w.page(docs, { order: ['2', '3', '1'], priorities: { 2: 1, 3: 1, 1: 3 } }) }), went)
    for (const file of [target, input, deep, caller, 'components/a/package.json', 'AGENTS.md', 'CLAUDE.md', 'CONTRIBUTING.md', 'TESTING.md', '.agents/skills/x/SKILL.md'])
      assert.deepEqual(await w.ask(w.only({ [file]: '// changed\n' })), changed(file))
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

test('code outside components holds, because nobody follows its imports', async t => {
  const script = 'scripts/one.mts', reason = 'inputs that nobody declared or recorded', uncovered = [script]
  const w = setup(t), docs = w.only({ 'docs/new.md': 'x' })
  assert.deepEqual(await w.ask(docs, { local: w.own({ work: { [target]: "import '../../../scripts/one.mts'\n" } }) }), { decision: 'hold', reason, uncovered })
  // The second script only imports a part of Node that opens no file, so following it would show nothing more. Its own change still counts.
  const leaf = { [target]: "import '../../../scripts/two.mts'\n" }
  assert.equal((await w.ask(docs, { local: w.own({ work: leaf }) })).decision, 'continue')
  assert.deepEqual(await w.ask(docs, { local: w.own({ work: { [target]: "import '../../../scripts/reads.mts'\n" } }) }), { decision: 'hold', reason, uncovered: ['scripts/reads.mts'] })
  assert.deepEqual(await w.ask(w.only({ 'scripts/two.mts': '// changed\n' }), { local: w.own({ work: leaf }) }), changed('scripts/two.mts'))
  // Each other way to a file holds, also beside a harmless import.
  const pure = "import { join } from 'node:path'\n"
  for (const code of ["export * from './two.mts'\n", "require('./two.mts')\n", "process.binding('fs')\n", "process.getBuiltinModule('fs')\n", 'eval(code)\n', '/// <reference path="./two.mts" />\n',
    "type T = import('./two.mts').T\n", "globalThis['pro' + 'cess']\n", pure + "import fs from 'node:fs'\n", 'import(`./two.mts`)\n' + pure]) {
    const u = setup(t, { extra: { 'scripts/two.mts': code } })
    assert.deepEqual(await u.ask(u.only({ 'docs/new.md': 'x' }), { local: u.own({ work: leaf }) }), { decision: 'hold', reason, uncovered: ['scripts/two.mts'] }, code)
  }
  // A new file without text stands for its component, which uses a script that nobody follows.
  const n = setup(t, { files: ['components/a/new.mts'], extra: { 'components/a/user.mts': "import '../../scripts/one.mts'\n" } })
  assert.deepEqual(await n.ask(n.only({ 'docs/new.md': 'x' })), { decision: 'hold', reason, uncovered })
  // An assigned script can import more than it did at the first base.
  const s = setup(t, { files: ['scripts/two.mts'] })
  assert.deepEqual(await s.ask(s.only({ 'docs/new.md': 'x' }), { local: s.own({ work: { 'scripts/two.mts': "import './one.mts'\n" } }) }), { decision: 'hold', reason, uncovered: ['scripts/two.mts'] })
  const v = setup(t, { files: [script] })
  for (const local of [v.own(), 'elsewhere' as const]) assert.deepEqual(await v.ask(v.only({ 'docs/new.md': 'x' }), { local }), { decision: 'hold', reason, uncovered })
  const u = setup(t, { procedure: [script] })
  assert.deepEqual(await u.ask(u.only({ 'docs/new.md': 'x' })), { decision: 'hold', reason, uncovered })
  const lost = setup(t, { procedure: ['./' + guide] })
  assert.deepEqual(await lost.ask(lost.only({ [guide]: 'new\n' })), { decision: 'hold', reason: 'the first base has no such procedure', uncovered: ['./' + guide] })
})

test('only a start may go on before the first check, and a record counts for one checkout, command and text', async t => {
  const w = setup(t), docs = w.only({ 'docs/new.md': 'x' }), none: Checks = { ran: false, unaccounted: [] }, run = w.own().checks as Extract<Checks, { ran: true }>
  assert.equal((await w.ask(docs, { local: w.own({ stage: 'start', checks: none }) })).decision, 'continue')
  assert.deepEqual(await w.ask(docs, { local: w.own({ stage: 'start', checks: { ran: false, unaccounted: ['an earlier session'] } }) }),
    { decision: 'hold', reason: 'inputs that nobody declared or recorded', uncovered: ['an earlier session'] })
  // Nobody can see what such a text opens before a check has recorded it.
  for (const code of ["import '@aiur/b/input'\n", "import { readFileSync } from 'node:fs'\n"]) {
    const work = { [target]: code }
    assert.deepEqual(await w.ask(docs, { local: w.own({ stage: 'start', work, checks: none }) }), { decision: 'hold', reason: 'inputs that nobody declared or recorded', uncovered: [target] })
    assert.equal((await w.ask(docs, { local: w.own({ stage: 'start', work }) })).decision, 'continue')
  }
  const harmless = { [target]: "// from a process, import nothing\nimport test from 'node:test'\nimport '../../b/src/input.ts'\nprocess.env.X\n" }
  assert.equal((await w.ask(docs, { local: w.own({ stage: 'start', work: harmless, checks: none }) })).decision, 'continue')
  for (const stage of ['start', 'verify', 'ready'] as const) {
    assert.deepEqual(await w.ask(docs, { local: w.own({ stage, checks: undefined }) }), held('no record of the checks'))
    if (stage !== 'start') assert.deepEqual(await w.ask(docs, { local: w.own({ stage, checks: none }) }), held('no check has run yet'))
    for (const change of [{ checkout: 'second' }, { command: 'node --test other' }, { work: workDigest({ [target]: 'older text' }) }])
      assert.deepEqual(await w.ask(docs, { local: w.own({ stage, checks: { ...run, ...change } }) }), held('the checks ran on other work'))
  }
  // Without a landing nothing can have reached the work, so no record is needed.
  assert.equal((await w.ask(w.base, { local: w.own({ checks: undefined }) })).decision, 'continue')
})

test('the local answer can only narrow what the lead said about the same commit', async t => {
  const w = setup(t), docs = w.only({ 'docs/new.md': 'x' }), lead = await w.ask(docs, { local: 'elsewhere' }), local = await w.ask(docs)
  assert.deepEqual([lead.decision, local.decision], ['allowed', 'continue'])
  assert.deepEqual(narrow(lead, local), local)
  const gap = await w.ask(docs, { local: w.own({ gaps: ['program git'] }) })
  assert.deepEqual(narrow(lead, gap), gap)
  // Neither answer stands alone, and no local answer lifts the lead's.
  assert.deepEqual(narrow(local, local), held('the lead has no local evidence'))
  assert.deepEqual(narrow(lead, lead), held('cannot read local'))
  const stopped = await w.ask(w.only({ [target]: '// changed\n' }), { local: 'elsewhere' }), stale = await w.ask(docs, { local: 'elsewhere', page: w.page(w.base) })
  assert.deepEqual([narrow(stopped, local), narrow(stale, local)], [changed(target), held('refresh queue')])
  // V1 moved between the two questions.
  assert.deepEqual(narrow(lead, await w.ask(w.only({ 'docs/next.md': 'x' }))), held('both answers name another operation or V1 commit'))
  assert.deepEqual(narrow({ ...lead, op: 'op-2' } as typeof lead, local), held('both answers name another operation or V1 commit'))
  // The landed text uses this input. Whether the work still does is for the worker to say.
  const used = w.only({ [input]: '// changed\n' }), asked = await w.ask(used, { local: 'elsewhere' })
  assert.deepEqual([asked.decision, 'reached' in asked && asked.reached], ['allowed', input])
  assert.deepEqual(narrow(asked, await w.ask(used)), changed(input))
  assert.equal(narrow(asked, await w.ask(used, { local: w.own({ work: { [target]: 'export {}\n' } }) })).decision, 'continue')
  // The landed text imports a script that nobody follows. The work no longer does.
  const v = setup(t, { extra: { [target]: "import '../../../scripts/one.mts'\n" } }), notes = v.only({ 'docs/new.md': 'x' })
  assert.equal(narrow(await v.ask(notes, { local: 'elsewhere' }), await v.ask(notes)).decision, 'continue')
  process.chdir(w.repo)
  // Only the worker sees the import that it just added.
  const landed = w.only({ [other]: '// changed\n' })
  assert.deepEqual(narrow(await w.ask(landed, { local: 'elsewhere' }), await w.ask(landed, { local: w.own({ work: { [target]: "import '../../d/x.ts'\n" } }) })), changed(other))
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
  process.chdir(join(w.repo, 'components/b'))
  assert.deepEqual(await w.ask(reached), held('cannot read the evidence: run from the root of the clone'))

  // A shallow clone cannot tell whether V1 contains the first base.
  const clone = join(w.dir, 'shallow')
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
  assert.deepEqual(await w.ask(w.base, {}, { returned: true }), moved)
  // The change that would end the work was taken back before the second look.
  assert.deepEqual(await w.ask(w.only({ [input]: '// changed\n' }), {}, { tip: docs, page: w.page(docs) }), moved)
  let looks = 0
  const facts: Observed = { tip: docs, page: w.page(docs), packetDigest, landings: 'unrelated', returned: false, local: w.own() }
  assert.deepEqual(await continueWork('op-1', w.confirmed, w.desk(), async () => { if (looks++) w.desk().returnEvidence(w.assignment, evidence); return facts }), moved)
  assert.deepEqual(await w.ask(docs), held('already returned'))
  const v = setup(t), still: Observed = { ...facts, tip: v.base, page: v.page(v.base) }
  let seen = 0
  assert.deepEqual(await continueWork('op-1', v.confirmed, v.desk(), async () => { if (seen++) v.desk().returnEvidence(v.assignment, evidence); return still }), moved)
})

test('a claim that is not confirmed or has expired gives no permission, and every answer leaves the return open', async t => {
  const open = setup(t, { confirm: false })
  assert.deepEqual(await open.ask(open.base), held('delivery is not confirmed'))
  const none = { decision: 'unconfirmed', reason: 'select from the current page' }
  const observe = async () => ({})
  assert.deepEqual(await continueWork('asked', undefined, open.desk(), observe), none)
  assert.deepEqual(await continueWork('asked', open.confirmed, open.desk(), observe), held('the desk and the caller disagree about this operation'))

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
