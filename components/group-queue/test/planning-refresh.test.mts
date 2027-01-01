// A planning page must not go out if an issue, a pull request, V1, its branch or the desk changed after it was built.
// Real: the Scheduler's selection, its queue reader and a temporary Work Claims desk. Simulated: GitHub, the page's branch, its publisher and the lock.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { planTeam } from '../../group-scheduler/examples/maintainers.mts'
import { readQueue, type QueuePage } from '../../group-scheduler/examples/queue.mts'
import { createDesk, openDesk } from '../../work-claims/examples/desk.mts'
import { observePlanning, publishPlanning, type Heads, type Inputs, type Issue, type Page, type PlanningHost, type Pull, type Seen } from '../examples/planning-refresh.mts'

const base = 'a'.repeat(40), ready = 'components/group-build-order/test/ready-work.test.ts'
/** The seven free tickets of this fixture. #10458 is the one of snapshot .77 whose file a pull request took. */
const scopes: Record<number, string> = { 10451: 'a.ts', 10452: 'b.ts', 10453: 'c.ts', 10458: ready, 10461: 'd.ts', 10462: 'e.ts', 10463: 'f.ts' }
const numbers = Object.keys(scopes).map(Number), digest = (text: string) => createHash('sha256').update(text).digest('hex')
const modified = (...names: string[]) => names.map(filename => ({ filename, status: 'modified' }))
type Built = Page & { selected: number[], page: QueuePage }
const write = <T,>(list: { rows: readonly T[] }, edit: (rows: T[]) => unknown) => { const rows = [...list.rows]; edit(rows); list.rows = rows }

function project(t: TestContext) {
  const home = mkdtempSync(join(tmpdir(), 'planning-'))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  const inputs: Inputs = {
    issues: { complete: true, rows: numbers.map((number): Issue => ({ number, revision: 'r1', needs: [{ number: 9168, open: false }, { number: 10344, open: false }] })) },
    pulls: { complete: true, rows: [{ number: 7, head: 'H1', changed: 2, files: modified('x.ts', 'y.ts') }, { number: 8, head: 'H1', changed: 1, files: modified('z.ts') }] },
  }
  const w = {
    time: 1, inputs, heads: { base, branch: 'p1', mode: 'planning' } as Heads, there: { revision: '.76', digest: 'old' } as Page | null, name: () => '.77',
    calls: { inputs: 0, publish: 0, acknowledge: 0 }, on: {} as Partial<Record<string, () => unknown>>, locked: false,
    take(workKey: string, scopes: string[], ttlMs = 100) {
      const claim = desk.reserve({ repoId: 'repo', workKey, holder: 'other', op: 'op-' + workKey, expectedGeneration: '0', action: 'acquire', scopes, ttlMs, base, packetDigest: digest('') })
      assert(typeof claim === 'object')
    },
  }
  const desk = openDesk(createDesk(join(home, 'desk.sqlite'), 'repo'), () => w.time)
  /** Like the lead's `publicationGaps`: each ticket that the page offers although the desk holds it, its file or its partner. */
  function deskGaps({ page }: Built) {
    assert(w.locked, 'the desk is compared without its lock')
    const rows = desk.snapshot().outstanding, ticket = (key: string) => /^[1-9]\d*$/.test(key)
    const view = readQueue({ ...page, claims: rows.filter(row => ticket(row.workKey)).map(row => ({ issue: Number(row.workKey), files: row.scopes })) }, page.base)
    assert(view, 'check the queue')
    return view.order.filter(n => view.busy(n, [scopes[n]], 'code') || rows.some(row => !ticket(row.workKey) && row.scopes.includes(scopes[n])))
  }
  const host: PlanningHost<Built> = {
    async heads() { const heads = { ...w.heads }; await w.on.heads?.(); return heads },
    async inputs() { w.calls.inputs++; await w.on['inputs ' + w.calls.inputs]?.(); return structuredClone(w.inputs) },
    async build({ heads, inputs: { issues, pulls } }) {
      const order = issues.rows.map(row => row.number).sort(), needs = (n: number) => issues.rows.find(row => row.number === n)!.needs
      const page: QueuePage = { queue: 'aiur/v1', project: 'aiur', base: heads.base, revision: w.name(), order: order.map(String), holds: [], conflicts: [], claims: [],
        priorities: Object.fromEntries(order.map(n => [n, 1])), dependencies: {} }
      const keys = order.map(number => ({ number, id: 'i' + number, updated: '1' })), workers = order.map(n => 'w' + n)
      const plan = planTeam({
        revision: heads.base, observedMs: 1, validUntilMs: 2, newWork: order.length, queue: page,
        checked: issues.rows.flatMap(row => row.needs.filter(need => !need.open).map(need => need.number)),
        claimed: pulls.rows.flatMap(row => row.files.flatMap(file => [file.filename, file.previous_filename ?? file.filename])),
        issues: keys.map(key => ({ ...key, open: true, clear: true, pull: null })),
        jobs: keys.map(key => ({ ...key, original: null, operation: 'code', workers, needs: needs(key.number).map(need => need.number), scopes: [scopes[key.number]] })),
        offers: workers.map(optionId => ({ gateway: 'local', optionId, budget: optionId, sampleId: 's', slots: 1, observedMs: 1, validUntilMs: 2, capabilities: ['code'],
          binding: { service: 'peer', tenantRef: 't', projectRef: 'aiur', connectionRevision: heads.base } })),
      }, [], 1)
      assert.equal(plan.problem, undefined)
      const selected = plan.choices.map(row => row.number)
      await w.on.build?.()
      return { revision: page.revision, digest: digest(JSON.stringify([page, selected])), selected, page }
    },
    async exclusive(decide) { w.locked = true; try { return await decide() } finally { w.locked = false } },
    deskGaps: async page => deskGaps(page),
    async publish(page, over) {
      assert(w.locked)
      w.calls.publish++
      await w.on.publish?.()
      if (w.heads.branch !== over) return 'refused'
      w.there = { revision: page.revision, digest: page.digest }
      w.heads.branch = 'p2'
      await w.on.sent?.()
      return 'sent'
    },
    async readback() { await w.on['readback ' + w.calls.publish]?.(); return structuredClone(w.there) },
    async acknowledge(page) { assert.deepEqual(w.there, { revision: page.revision, digest: page.digest }); await w.on.acknowledge?.(); w.calls.acknowledge++ },
  }
  async function run() {
    Object.assign(w.calls, { inputs: 0, publish: 0, acknowledge: 0 })
    const { status, reasons, lostReply } = await publishPlanning(await observePlanning(host), host)
    return [status + (lostReply ? ' after a lost reply' : ''), reasons, w.calls.publish, w.calls.acknowledge]
  }
  return Object.assign(w, { host, run, deskGaps })
}
type World = ReturnType<typeof project>
const fail = () => { throw Error('no answer') }
const pulls = (w: World, edit: (rows: Pull[]) => unknown) => write(w.inputs.pulls, edit), issues = (w: World, edit: (rows: Issue[]) => unknown) => write(w.inputs.issues, edit)
/** A new file in an open pull request, with its new head. */
const grow = (w: World, file: string) => pulls(w, rows => { rows[0] = { number: 7, head: 'H2', changed: 3, files: [...rows[0].files, ...modified(file)] } })

test('unchanged inputs are published and acknowledged once, also in another order', async t => {
  const w = project(t)
  w.on['inputs 2'] = () => {
    issues(w, rows => { rows.reverse(); rows.forEach((row, i) => { rows[i] = { ...row, needs: row.needs.toReversed() } }) })
    pulls(w, rows => { rows.reverse(); rows.forEach((row, i) => { rows[i] = { ...row, files: row.files.toReversed() } }) })
  }
  assert.deepEqual(await w.run(), ['published', [], 1, 1])
  // The next pass finds exactly this page. It closes the request without another write.
  assert.deepEqual(await w.run(), ['current', [], 0, 1])
})

test('control: at one base a pull request takes the file of #10458, and the desk check alone sees nothing', async t => {
  const w = project(t), seen = await observePlanning(w.host), old = await w.host.build(seen)
  grow(w, ready)
  const fresh = await w.host.build(await observePlanning(w.host))
  assert.deepEqual([old.selected, fresh.selected], [numbers, numbers.filter(n => n !== 10458)])
  const gaps = (page: Built) => w.host.exclusive(async () => w.deskGaps(page))
  assert.deepEqual(await gaps(old), [])
  // Without the second project read the old page goes out.
  const blind = { ...w.host, inputs: async () => seen.inputs }
  assert.equal((await publishPlanning(seen, blind)).status, 'published')
  w.take('cleanup', [ready])
  assert.deepEqual(await gaps(old), [10458])
})

test('each change after the first read withholds the page and is named', async t => {
  const changes: [string[], (w: World) => unknown][] = [
    [['pull #7'], w => grow(w, ready)],
    [['pull #7'], w => pulls(w, rows => { rows[0] = { ...rows[0], head: 'H2' } })],
    [['pull #8'], w => pulls(w, rows => { rows[1] = { ...rows[1], files: [{ filename: 'z.ts', status: 'removed' }] } })],
    [['pull #8'], w => pulls(w, rows => { rows[1] = { ...rows[1], files: [{ filename: 'z.ts', status: 'renamed', previous_filename: ready }] } })],
    [['pull #9'], w => pulls(w, rows => rows.push({ number: 9, head: 'H1', changed: 0, files: [] }))],
    [['pull #8'], w => pulls(w, rows => rows.pop())],
    [['issue #10451'], w => issues(w, rows => { rows[0] = { ...rows[0], revision: 'r2' } })],
    [['issue #10451'], w => issues(w, rows => { rows[0] = { ...rows[0], needs: [{ number: 9168, open: true }, rows[0].needs[1]] } })],
    [['issue #10451'], w => issues(w, rows => { rows[0] = { ...rows[0], needs: rows[0].needs.slice(1) } })],
    [['issue #10463'], w => issues(w, rows => rows.pop())],
    [['base'], w => { w.heads.base = 'b'.repeat(40) }],
    [['branch'], w => { w.heads.branch = 'p9' }],
    [['desk #10458'], w => w.take('cleanup', [ready])],
    [['desk #10452'], w => w.take('10452', ['elsewhere.ts'])],
    [['desk #10452'], w => { w.take('10452', ['elsewhere.ts'], 5); w.time = 50 }],
  ]
  for (const [reasons, change] of changes) {
    const w = project(t)
    w.on.build = () => { w.on = {}; change(w) }
    assert.deepEqual(await w.run(), ['withheld', reasons, 0, 0], String(change))
  }
})

test('a rename from another old name is a change', async t => {
  const w = project(t), rename = (previous_filename: string) => pulls(w, rows => { rows[1] = { ...rows[1], files: [{ filename: 'z.ts', status: 'renamed', previous_filename }] } })
  rename('old.ts')
  w.on.build = () => rename(ready)
  assert.deepEqual(await w.run(), ['withheld', ['pull #8'], 0, 0])
})

test('V1, the branch or the mode that moves during the long second read is still seen', async t => {
  for (const [change, answer] of [[{ base: 'b'.repeat(40) }, ['withheld', ['base'], 0, 0]], [{ branch: 'p9' }, ['withheld', ['branch'], 0, 0]], [{ mode: 'pickup' }, ['held', ['mode is pickup'], 0, 0]]] as const) {
    const w = project(t)
    w.on['inputs 2'] = () => Object.assign(w.heads, change)
    assert.deepEqual(await w.run(), answer)
  }
})

test('a landing during the first lists is seen, also if the second read is the same', async t => {
  const w = project(t)
  w.on['inputs 1'] = () => { w.heads.base = 'b'.repeat(40) }
  assert.deepEqual(await w.run(), ['withheld', ['base'], 0, 0])
})

test('a list or a file list with a part missing withholds the page, before and after the build', async t => {
  const broken: [string, (w: World) => unknown][] = [
    ['issue', w => { w.inputs.issues.complete = false }],
    ['issue', w => issues(w, rows => { rows[0] = { number: 1, revision: 'r1' } as Issue })],
    ['issue', w => issues(w, rows => { rows[0] = { ...rows[0], revision: '' } })],
    ['issue', w => issues(w, rows => { rows[0] = { ...rows[0], needs: [{ number: 9168 } as Issue['needs'][number]] } })],
    ['issue', w => issues(w, rows => rows.push(rows[0]))],
    ['issue', w => issues(w, rows => { rows[0] = { ...rows[0], needs: [rows[0].needs[0], rows[0].needs[0]] } })],
    ['issue', w => issues(w, rows => { rows[0] = { ...rows[0], needs: [...rows[0].needs, { number: 9168, open: true }] } })],
    ['pull', w => { w.inputs.pulls.complete = false }],
    ['pull', w => { w.inputs.pulls.rows = null as never }],
    ['pull', w => pulls(w, rows => { rows[0] = { ...rows[0], changed: 3 } })],
    ['pull', w => pulls(w, rows => { rows[0] = { ...rows[0], head: '' } })],
    ['pull', w => pulls(w, rows => { rows[0] = { ...rows[0], files: [...modified('x.ts'), { filename: 'x.ts', status: 'renamed', previous_filename: 'y.ts' }] } })],
    ['pull', w => pulls(w, rows => { rows[1] = { ...rows[1], files: [{ filename: 'z.ts', status: 'renamed' }] } })],
    ['pull', w => pulls(w, rows => { rows[1] = { ...rows[1], files: [{ filename: '', status: 'added' }] } })],
    ['pull', w => pulls(w, rows => { rows[1] = { ...rows[1], files: [{ filename: 'z.ts', status: 'RENAMED' }] } })],
    ['pull', w => pulls(w, rows => { rows[1] = { ...rows[1], files: [{ filename: 'z.ts', status: 'moved', previous_filename: 'old.ts' }] } })],
  ]
  for (const [kind, damage] of broken) for (const read of [1, 2]) {
    const w = project(t)
    w.on['inputs ' + read] = () => damage(w)
    assert.deepEqual(await w.run(), ['withheld', ['incomplete ' + kind + ' list'], 0, 0], read + String(damage))
    assert.equal(w.calls.inputs, read)
  }
})

test('a file row that is listed twice hides another file, so the page is withheld', async t => {
  const files = (w: World, ...names: string[]) => pulls(w, rows => { rows[0] = { ...rows[0], files: modified(...names) } })
  const offers = async (...names: string[]) => { const w = project(t); files(w, ...names); return (await w.host.build(await observePlanning(w.host))).selected.includes(10452) }
  // Both lists have the two files that GitHub counts. The damaged one offers the ticket whose file is taken.
  assert.deepEqual([await offers('a.ts', 'b.ts'), await offers('a.ts', 'a.ts')], [false, true])
  for (const read of [1, 2]) {
    const w = project(t)
    files(w, 'a.ts', 'b.ts')
    // Damage in the first read stays, so both reads are the same.
    w.on['inputs ' + read] = () => files(w, 'a.ts', 'a.ts')
    assert.deepEqual(await w.run(), ['withheld', ['incomplete pull list'], 0, 0])
  }
})

test('two pull requests may share a file, and a new file may take the old name of a moved one', async t => {
  const w = project(t)
  pulls(w, rows => {
    rows[0] = { ...rows[0], files: [{ filename: 'y.ts', status: 'renamed', previous_filename: 'x.ts' }, { filename: 'x.ts', status: 'added' }] }
    rows[1] = { ...rows[1], files: modified('x.ts') }
  })
  assert.deepEqual(await w.run(), ['published', [], 1, 1])
})

test('each file status of the REST API is accepted, and a copy needs no old name', async t => {
  const w = project(t), files = ['added', 'removed', 'modified', 'copied', 'changed', 'unchanged'].map(status => ({ filename: status + '.ts', status }))
  pulls(w, rows => { rows[0] = { ...rows[0], changed: 7, files: [...files, { filename: 'new.ts', status: 'renamed', previous_filename: 'old.ts' }] } })
  assert.deepEqual(await w.run(), ['published', [], 1, 1])
})

test('pickup or an unknown mode stops before the build', async t => {
  for (const mode of ['pickup', 'other']) {
    const w = project(t)
    w.heads.mode = mode
    w.on.build = () => assert.fail('built')
    assert.deepEqual(await w.run(), ['held', ['mode is ' + mode], 0, 0])
  }
})

test('a read, a build or a desk check without an answer writes nothing', async t => {
  for (const name of ['build', 'inputs 2', 'readback 0', 'deskGaps', 'exclusive', 'second heads'] as const) {
    const w = project(t)
    if (name === 'second heads') w.on.build = () => { w.on.heads = fail }
    else if (name === 'deskGaps' || name === 'exclusive') w.host[name] = fail
    else w.on[name] = fail
    assert.deepEqual(await w.run(), ['withheld', ['no answer'], 0, 0], name)
  }
  const w = project(t), { build } = w.host
  for (const field of ['revision', 'digest']) {
    w.host.build = async seen => ({ ...await build(seen), [field]: '' })
    assert.deepEqual(await w.run(), ['withheld', ['built page'], 0, 0])
  }
})

test('a refusal is no lost reply: nothing was written, and the next pass can publish', async t => {
  const w = project(t)
  w.on.publish = () => { w.heads.branch = 'p9' }
  assert.deepEqual(await w.run(), ['refused', ['publisher'], 1, 0])
  w.on = {}
  assert.deepEqual(await w.run(), ['published', [], 1, 1])
  // The branch moves just after the last look at it. The write is only for the commit of the first look.
  w.there = null
  w.on.build = () => { w.on.heads = () => { w.heads.branch = 'p8' } }
  assert.deepEqual(await w.run(), ['refused', ['publisher'], 1, 0])
})

test('after a lost reply only this exact page counts', async t => {
  const arrived = project(t)
  arrived.on.sent = fail
  assert.deepEqual(await arrived.run(), ['published after a lost reply', [], 1, 1])
  const never = project(t)
  never.on.publish = fail
  assert.deepEqual(await never.run(), ['unconfirmed', ['no reply, and another page is there'], 1, 0])
  // The same revision name with other bytes, or the same bytes under another name.
  for (const other of [{ digest: 'other' }, { revision: '.78' }]) for (const lost of [false, true]) {
    const w = project(t)
    w.on.sent = () => { w.there = { ...w.there!, ...other }; if (lost) fail() }
    assert.deepEqual(await w.run(), ['unconfirmed', [(lost ? 'no reply, and ' : '') + 'another page is there'], 1, 0])
  }
})

test('an unread or unacknowledged page stays open, and the next pass closes it without a second write', async t => {
  for (const name of ['readback 1', 'acknowledge']) {
    const w = project(t)
    w.there = null
    w.on[name] = fail
    assert.deepEqual(await w.run(), ['unconfirmed', ['no answer'], 1, 0], name)
    w.on = {}
    assert.deepEqual(await w.run(), ['current', [], 0, 1], name)
  }
})

test('a page that counts its revisions is written twice after a lost reply, and a stable name only once', async t => {
  for (const counted of [true, false]) {
    const w = project(t)
    let count = 76
    if (counted) w.name = () => '.' + ++count
    // The write arrives. Neither its reply nor the readback does.
    w.on = { sent: fail, 'readback 1': fail }
    const first = await w.run()
    w.on = {}
    const next = await w.run()
    assert.deepEqual([first, next], [['unconfirmed', ['no answer'], 1, 0], counted ? ['published', [], 1, 1] : ['current', [], 0, 1]])
  }
})

test('each call reaches the host as its own method', async t => {
  /** A host with private state. A method that is taken off its object fails. */
  class Owner implements PlanningHost<Built> {
    #own: PlanningHost<Built>
    constructor(own: PlanningHost<Built>) { this.#own = own }
    heads() { return this.#own.heads() }
    inputs() { return this.#own.inputs() }
    build(seen: Seen) { return this.#own.build(seen) }
    exclusive<T>(decide: () => Promise<T>) { return this.#own.exclusive(decide) }
    deskGaps(page: Built) { return this.#own.deskGaps(page) }
    publish(page: Built, over: string) { return this.#own.publish(page, over) }
    readback() { return this.#own.readback() }
    acknowledge(page: Built, seen: Seen) { return this.#own.acknowledge(page, seen) }
  }
  const w = project(t), owner = new Owner(w.host)
  assert.deepEqual(await publishPlanning(await observePlanning(owner), owner), { status: 'published', reasons: [] })
})

test('what moves after the last read is published, and the next pass corrects it', async t => {
  const w = project(t)
  w.on.publish = () => grow(w, ready)
  assert.deepEqual(await w.run(), ['published', [], 1, 1])
  w.on = {}
  assert.deepEqual(await w.run(), ['published', [], 1, 1])
})

test('a caller or a builder that changes the observation cannot change the comparison', async t => {
  const w = project(t), seen: Seen = await observePlanning(w.host), { build } = w.host
  w.host.build = async given => {
    const page = await build(given)
    grow(w, ready)
    seen.inputs.pulls.rows = given.inputs.pulls.rows = structuredClone(w.inputs.pulls.rows)
    return page
  }
  assert.deepEqual(await publishPlanning(seen, w.host), { status: 'withheld', reasons: ['pull #7'] })
})
