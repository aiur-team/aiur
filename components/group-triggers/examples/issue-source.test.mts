// Saved GitHub answers only. No case reads the network.
// Real: the list reader of pull-source.mts, the refresh request with its SQLite file, the comparison before a planning page goes out, and both readers of the published order.
// Simulated: GitHub, the page, its builder and its publisher.
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { pickupQueue } from '../../donate/queue.ts'
import { observePlanning, publishPlanning, type Inputs, type Issue, type Page as Built } from '../../group-queue/examples/planning-refresh.mts'
import { readQueue } from '../../group-scheduler/examples/queue.mts'
import { openInbox } from './feedback-inbox.mts'
import { readIssues } from './issue-source.mts'
import { refreshQueue, type Page, type RefreshInbox } from './queue-refresh.mts'

type Issues = Inputs['issues']
const root = 'repos/aiur-team/aiur/', openList = 'issues?state=open&sort=created&direction=asc', blockedBy = (number: number) => 'issues/' + number + '/dependencies/blocked_by'
const page = (path: string, n = 1) => root + path + (path.includes('?') ? '&' : '?') + 'per_page=100&page=' + n
const here = 'https://api.github.com/repos/aiur-team/aiur', other = 'https://api.github.com/repos/aiur-team/other'
const v1 = '2027-01-02T00:00:00Z', v2 = '2027-01-02T00:00:09Z', noBlockers = { issue_dependencies_summary: { total_blocked_by: 0, blocked_by: 0 } }

type Row = { id: number, number: number, state: string, updated_at: string, repository_url: string, [field: string]: unknown }
const row = (number: number, change: object = {}): Row => ({ id: 9000 + number, number, state: 'open', updated_at: v1, repository_url: here, ...change })
const free = (number: number, change: object = {}) => row(number, { ...noBlockers, ...change })
const pull = (number: number, change: object = {}) => free(number, { pull_request: { url: 'x' }, ...change })
const upTo = (last: number, from = 1) => Array.from({ length: last - from + 1 }, (_, i) => from + i)
/** What GitHub states: all blockers, and how many of them are open. */
const total = (total_blocked_by: unknown, blocked_by?: unknown) => ({ issue_dependencies_summary: { total_blocked_by, blocked_by } })

/** GitHub with these open rows. It cuts the list into pages at the moment of each read. `on` changes it just before the read with that number. */
function github(rows: Row[], blocked: Record<number, unknown> = {}, on: Record<number, () => unknown> = {}) {
  const log: string[] = [], world = { rows, log, on, async read(path: string): Promise<unknown> {
    log.push(path)
    const answer = world.on[log.length]?.()
    if (answer !== undefined) return answer
    const n = Number(/&page=(\d+)$/.exec(path)?.[1]), cut = (list: unknown) => Array.isArray(list) ? structuredClone(list.slice(100 * (n - 1), 100 * n)) : list
    if (path === page(openList, n)) return cut(world.rows)
    const number = Number(/issues\/(\d+)\/dep/.exec(path)?.[1])
    assert.ok(path === page(blockedBy(number), n) && number in blocked, 'unexpected read ' + path)
    return cut(blocked[number])
  } }
  return world
}
type World = ReturnType<typeof github>
const close = (w: World, ...gone: number[]) => { w.rows = w.rows.filter(({ number }) => !gone.includes(number)) }
const incomplete = async (w: World, reason: string, reads = w.log.length, limit?: number) => {
  const answer = await readIssues(w.read, limit)
  assert.deepEqual(answer, { complete: false, rows: [], reads: reads || w.log.length, reason })
  assert.equal(w.log.length, answer.reads)
}
const moved = 'the list changed during the read', notOnce = 'a list is not readable', refused = 'GitHub refused a read'

/** The queue page of a project that depends only on its issues. Each call is a checkpoint after a missed event. */
function queuePage(t: TestContext) {
  const home = mkdtempSync(join(tmpdir(), 'issues-'))
  const inbox = openInbox<RefreshInbox>(join(home, 'host.sqlite'), { findings: new Map(), ledger: { observations: new Map(), receipts: new Map() }, refresh: { open: new Map(), tick: null } })
  t.after(() => { inbox.close(); rmSync(home, { recursive: true, force: true }) })
  let ms = 0, page: Page = { revision: 'p1', evidence: null, held: false }
  const shown = { numbers: [] as number[] }
  const refresh = async (tick: string | undefined, source: () => Promise<Issues>) => (await refreshQueue(inbox, { repoId: '7', scope: 'game', visibility: 'private', base: 'refs/heads/v1', sources: ['issues'] }, {
    nowMs: () => ++ms,
    page: async () => page,
    async read() {
      const { complete, rows } = await source()
      const items = complete ? rows.map(row => ({ id: String(row.number), digest: JSON.stringify(row), by: 'owner' })) : null
      return { rows, seen: [], readings: [{ name: 'issues', project: 'game', readMs: ++ms, items }] }
    },
    async publish({ rows }, { evidence }) {
      shown.numbers = rows.map(row => row.number)
      return page = { ...page, evidence }
    },
  }, tick)).status
  return { shown, refresh }
}

test('an issue whose event was missed reaches the page at the next checkpoint, also from a later page', async t => {
  const { shown, refresh } = queuePage(t), w = github(upTo(101).map(number => free(number))), remembered = await readIssues(w.read)
  assert.equal(await refresh('first', () => readIssues(w.read)), 'published')
  w.rows.push(free(102))
  // The remembered list calls itself complete, so the page stays without #102.
  assert.equal(await refresh('second', async () => remembered), 'current')
  assert.deepEqual(shown.numbers, upTo(101))
  assert.equal(await refresh('third', () => readIssues(w.read)), 'published')
  assert.deepEqual(shown.numbers, upTo(102))
  assert.equal(await refresh('fourth', () => readIssues(w.read)), 'current')
})

test('an uncertain read leaves the page and the checkpoint as they are, and the next call repairs it', async t => {
  const { shown, refresh } = queuePage(t), w = github([free(1), free(2)])
  await refresh('first', () => readIssues(w.read))
  w.rows.push(free(3))
  w.log.length = 0
  w.on[2] = () => { throw Error('private words') }
  assert.equal(await refresh('second', () => readIssues(w.read)), 'incomplete')
  assert.deepEqual(shown.numbers, [1, 2])
  w.on = {}
  // No new checkpoint name: the open one is still there.
  assert.equal(await refresh(undefined, () => readIssues(w.read)), 'published')
  assert.deepEqual(shown.numbers, [1, 2, 3])
})

test('two pages with pull requests give every issue once, with its open and closed blockers', async () => {
  // The first page has 98 issues and 2 pull requests, so without these it would look like the last one.
  const rows = [pull(1), ...upTo(99, 2).map(number => free(number)), pull(100), row(101, total(2, 1)), pull(102), free(103, { updated_at: v2 })]
  const w = github(rows, { 101: [row(50), row(900, { state: 'closed' })] })
  assert.deepEqual(await readIssues(w.read), { complete: true, reads: 5, rows: [
    ...upTo(99, 2).map(number => ({ number, revision: v1, needs: [] })),
    { number: 101, revision: v1, needs: [{ number: 50, open: true }, { number: 900, open: false }] },
    { number: 103, revision: v2, needs: [] },
  ] })
  const list = [page(openList, 1), page(openList, 2)]
  assert.deepEqual(w.log, [...list, page(blockedBy(101)), ...list])
})

test('exactly 100 raw rows need one more page, and no open issue is a complete answer', async () => {
  const full = github([...upTo(60).map(number => free(number)), ...upTo(100, 61).map(number => pull(number))])
  assert.deepEqual(await readIssues(full.read), { complete: true, reads: 4, rows: upTo(60).map(number => ({ number, revision: v1, needs: [] })) })
  assert.deepEqual(await readIssues(github([]).read), { complete: true, reads: 2, rows: [] })
})

test('a list that moves between two pages or between its two reads is incomplete, and a quiet retry is complete', async t => {
  const rows = () => upTo(150).map(number => number === 4 ? pull(number) : free(number))
  // Reads 1 and 2 are the first list, 3 and 4 the second one.
  const cases: [string, Record<number, (w: World) => unknown>, string, number][] = [
    ['a closure hides #101, which did not change', { 2: w => close(w, 7) }, moved, 149],
    ['a pull request on another branch closes and hides #101', { 2: w => close(w, 4) }, moved, 149],
    ['one closes and one opens, so the count is the same', { 3: w => { close(w, 7); w.rows.push(free(151)) } }, moved, 150],
    ['the same swap between two pages', { 2: w => { close(w, 7); w.rows.push(free(151)) } }, moved, 150],
    ['an issue closes and opens again', { 3: w => { w.rows[6] = free(7, { updated_at: v2 }) } }, moved, 150],
    ['an old issue opens for the first list only', { 1: w => w.rows.unshift(free(151)), 3: w => close(w, 151) }, moved, 150],
    ['an old issue opens between two pages and repeats #100', { 2: w => w.rows.unshift(free(151)) }, notOnce, 151],
    ['an issue opens', { 4: w => w.rows.push(free(151)) }, moved, 151],
    ['a pull request changes', { 3: w => { w.rows[3] = pull(4, { updated_at: v2 }) } }, moved, 150],
    ['an issue turns into a pull request with the same version', { 3: w => { w.rows[6] = pull(7) } }, moved, 150],
    ['an issue gets its first blocker, a closed one', { 3: w => { w.rows[6] = row(7, total(1, 0)) } }, moved, 150],
  ]
  for (const [name, on, reason, count] of cases) await t.test(name, async () => {
    const w = github(rows())
    w.on = Object.fromEntries(Object.entries(on).map(([n, change]) => [n, () => { change(w) }]))
    await incomplete(w, reason)
    assert.equal(w.rows.length, count)
    w.on = {}
    if (name === 'an issue gets its first blocker, a closed one') w.rows[6] = free(7)
    const again = await readIssues(w.read)
    assert.equal(again.complete, true)
    assert.deepEqual(again.rows.map(({ number }) => number).sort((a, b) => a - b), w.rows.filter(row => !row.pull_request).map(({ number }) => number).sort((a, b) => a - b))
  })
  await t.test('an old issue opens and closes again between the two lists, which leaves the answer right', async () => {
    const w = github(rows())
    w.on = { 3: () => { w.rows.unshift(free(151)); close(w, 151) } }
    assert.deepEqual((await readIssues(w.read)).rows.map(({ number }) => number), upTo(150).filter(number => number !== 4))
  })
})

test('a missing page, a refusal or the limit ends the call without a further read', async () => {
  const two = () => github([...upTo(120).map(number => free(number)), row(121)], { 121: [] }), fail = () => { throw Error('private words') }
  for (const n of upTo(5)) {
    const w = two()
    w.on[n] = fail
    await incomplete(w, refused, n)
    await incomplete(two(), 'the limit of ' + (n - 1) + ' reads was reached', n - 1, n - 1)
  }
  assert.equal((await readIssues(two().read, 5)).complete, true)
  // The last page is empty the second time, or has no list.
  const cut = two(), none = two()
  cut.on[5] = () => []
  none.on[2] = () => null
  await incomplete(cut, moved, 5)
  await incomplete(none, notOnce, 2)
  await incomplete(github(upTo(1000).map(number => free(number))), 'a list is too long', 10)
})

test('a row that is repeated, closed, unreadable or from another repository makes the list incomplete', async () => {
  const bad = 'an issue is not readable'
  for (const [second, reason] of [
    [free(1), notOnce], [free(1, { id: 5 }), 'an issue is listed twice'], [null, notOnce],
    [free(2, { state: 'closed' }), bad], [free(2, { repository_url: other }), bad], [free(2, { repository_url: undefined }), bad], [free(2, { updated_at: null }), bad], [free(2, { updated_at: '' }), bad],
    [free(2, { number: '2' }), bad], [free(2, { id: undefined }), bad], [pull(2, { repository_url: other }), bad],
    [row(2, total(-1)), 'a number of blockers is not readable'], [row(2, total('0')), 'a number of blockers is not readable'],
    [row(2, total(0, -1)), 'a number of blockers is not readable'], [row(2, total(undefined, '0')), 'a number of blockers is not readable'],
    [row(2, total(0, 1)), 'the numbers of blockers contradict each other'], [row(2, total(2, 3)), 'the numbers of blockers contradict each other'],
  ] as [Row, string][]) await incomplete(github([free(1), second]), reason, 1)
})

test('only a stated zero saves the read of the blockers', async () => {
  const unknown = [{}, { issue_dependencies_summary: null }, { issue_dependencies_summary: {} }, total(null), total(undefined), total(undefined, 1)]
  for (const change of unknown) {
    const w = github([free(1), row(2, change)], { 2: [row(1)] })
    assert.deepEqual(await readIssues(w.read), { complete: true, reads: 3, rows: [{ number: 1, revision: v1, needs: [] }, { number: 2, revision: v1, needs: [{ number: 1, open: true }] }] })
  }
  // 20 issues, one of them with a blocker. Without the totals each issue costs one read.
  const needs = Object.fromEntries(upTo(20).map(number => [number, number === 20 ? [row(1)] : []]))
  const stated = await readIssues(github(upTo(20).map(number => row(number, total(number === 20 ? 1 : 0))), needs).read)
  const silent = await readIssues(github(upTo(20).map(number => row(number)), needs).read)
  assert.deepEqual([stated.reads, silent.reads], [3, 22])
  assert.deepEqual(stated.rows, silent.rows)
})

test('blockers are read to the last page, and doubtful ones make the answer incomplete', async () => {
  const many = upTo(1100, 1000).map(number => row(number, { state: 'closed' })), number = 'the blockers do not match their number', differ = 'a blocker does not match the list', bad = 'a blocker is not readable'
  const long = await readIssues(github([row(1, total(101))], { 1: many }).read)
  assert.deepEqual([long.complete, long.reads, long.rows[0].needs.length, long.rows[0].needs[100]], [true, 4, 101, { number: 1100, open: false }])
  const closed = (n: number, change: object = {}) => row(n, { state: 'closed', ...change })
  for (const [said, found, reason] of [
    [total(2), [closed(8)], number], [total(1), [], number], [total(1), [closed(8), closed(9)], number], [total(101), many.slice(0, 100), number],
    [total(1, 1), [closed(8)], number], [total(1, 0), [row(2)], number], [total(undefined, 0), [row(2)], number],
    [{}, [closed(8), closed(8, { id: 5 })], number], [{}, [closed(8), closed(8)], notOnce], [{}, null, notOnce],
    [{}, [row(8)], differ], [{}, [closed(2)], differ],
    [{}, [closed(8, { state: undefined })], bad], [{}, [closed(8, { number: undefined })], bad],
    [{}, [closed(8, { repository_url: other })], 'a blocker is in another repository'], [{}, [row(2, { repository_url: other })], 'a blocker is in another repository'],
  ] as [object, unknown, string][]) await incomplete(github([row(1, said), free(2)], { 1: found }), reason, 2 + Number(Array.isArray(found) && found.length === 100))
  // #3 closes after the first list, and only the stated number of open blockers shows it.
  const w: World = github([free(3), row(5, total(1, 1))], { 5: [row(3)] }, { 3: () => { w.rows[1] = row(5, total(1, 0)) } })
  await incomplete(w, moved, 3)
})

test('a planning page goes out only if its second complete read is equal, and both readers of the order see a new issue held', async () => {
  const base = 'a'.repeat(40), scoped = [1, 2]
  /** An issue without a reviewed scope stays visible and held. */
  const build = (issues: Issues) => {
    const order = issues.rows.map(({ number }) => String(number))
    return { queue: 'aiur/v1' as const, project: 'aiur' as const, mode: 'planning' as const, base, revision: '.1', order, holds: order.filter(key => !scoped.includes(Number(key))),
      priorities: Object.fromEntries(order.map(key => [key, 1])), dependencies: {}, conflicts: [], claims: [], donations: {} }
  }
  async function plan(w: World) {
    const sent: ReturnType<typeof build>[] = []
    let there: Built | null = null
    const host = {
      heads: async () => ({ base, branch: 'p1', mode: 'planning' }),
      inputs: async (): Promise<Inputs> => ({ issues: await readIssues(w.read), pulls: { complete: true, rows: [] } }),
      build: async ({ inputs }: { inputs: Inputs }) => ({ revision: '.1', digest: JSON.stringify(inputs), page: build(inputs.issues) }),
      exclusive: <T,>(decide: () => Promise<T>) => decide(), deskGaps: () => [], readback: async () => there, acknowledge: async () => {},
      async publish({ page, ...built }: Built & { page: ReturnType<typeof build> }) { sent.push(page); there = built; return 'sent' as const },
    }
    const { status, reasons } = await publishPlanning(await observePlanning(host), host)
    return { status, reasons, sent }
  }
  const start = (on: Record<number, () => unknown> = {}) => github([free(1), free(2), free(3)], {}, on)
  const { status, sent } = await plan(start())
  assert.equal(status, 'published')
  const inside = readQueue(sent[0], base), outside = pickupQueue(sent[0])
  assert.deepEqual(inside?.order, [1, 2, 3])
  assert.deepEqual(outside.issues, [1, 2, 3])
  assert.equal(inside?.stops(3, ['a.ts'], 'code'), 'held in the queue')
  // Reads 1 and 2 belong to the observation, 3 and 4 to the comparison before the page goes out.
  const changed: World = start({ 3: () => { changed.rows[1] = free(2, { updated_at: v2 }) } }), opened: World = start({ 3: () => { opened.rows.push(free(4)) } })
  assert.deepEqual(await plan(changed), { status: 'withheld', reasons: ['issue #2'], sent: [] })
  assert.deepEqual(await plan(opened), { status: 'withheld', reasons: ['issue #4'], sent: [] })
  for (const n of [1, 2, 3, 4]) assert.deepEqual(await plan(start({ [n]: () => { throw Error('private words') } })), { status: 'withheld', reasons: ['incomplete issue list'], sent: [] })
})
