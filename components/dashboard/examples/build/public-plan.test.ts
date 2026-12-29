import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { mountBuild } from '../../src/build.ts'
import type { BuildHost } from '../../src/build.ts'
import { ticketPlan } from '../../src/build-board.ts'
import { simulatedDOM } from '../../test/simulated-dom.ts'
import { publicPlan } from './public-plan.ts'
import type { PublicRow } from './public-plan.ts'

const checked = Date.parse('2026-12-29T18:39:26.542Z')
const revision = '46fe07c221714c0acd4ed9c712ef09ebc47973ad'
const runner = { name: 'Agent Runner', area: 'Execution', state: 'done', alsoPaused: false }
const rows = [
  { ...runner, n: 9061, title: 'Reserve an attempt before launch', rank: 1, wave: 1, need: [],
    closedAt: '2026-12-26T00:45:33Z' },
  { ...runner, n: 9062, title: 'Bind the active role to a session', rank: 2, wave: 2, need: [9061],
    closedAt: '2026-12-26T01:03:37Z' },
  { ...runner, n: 9063, title: 'Recover an interrupted attempt by cursor', rank: 3, wave: 2, need: [9061],
    closedAt: '2026-12-26T01:50:23Z', time: '2026-12-26T01:50:24Z' },
  { ...runner, n: 9064, title: 'Delegate from an isolated Node caller', rank: 4, wave: 3, need: [9062, 9063],
    state: 'blocked', closedAt: undefined, landed: [{ number: 9501, merged: true, draft: false }] },
]

test('the original Runner order keeps its rank, dependencies and reported completion beside a merged PR', () => {
  const page = publicPlan(rows, checked, revision)
  const board = page.read({})?.result
  assert.equal(board?.kind, 'ready')
  assert.deepEqual(board.sections.hist.map(row => row.id), ['9063', '9062', '9061'])
  assert.equal(board.sections.hist[0].end, Date.parse('2026-12-26T01:50:23Z'))
  const [held] = board.sections.plan
  assert.deepEqual([held.id, held.qpos, held.wave, held.lane], ['9064', 4, 3, 'Execution'])
  assert.deepEqual(held.deps, ['9062', '9063'])
  assert.equal(held.blocked, true)
  assert.equal(held.pickup, false)
  assert.equal(board.sections.now.length, 0)
})

test('filtering hides edges, keeps their holds and never renumbers the next issue', () => {
  const plan = [...rows.slice(0, 2),
    { ...rows[2], state: 'closed', area: 'Work' },
    { ...rows[3], alsoPaused: true },
    { ...runner, n: 9095, rank: 5, title: 'Later', area: 'Work', wave: 4, need: [9064], state: 'deferred' },
  ]
  const page = publicPlan(plan, checked, revision)
  assert.deepEqual(page.order.order.holds, [
    { ticket: '9064', kind: 'check', on: '9063' },
    { ticket: '9095', kind: 'check', on: '9064' },
  ])
  const filtered = page.read({ paused: true, blocked: true })?.result
  assert.equal(filtered?.kind, 'ready')
  assert.deepEqual(filtered.sections.plan.map(row => [row.id, row.qpos, row.planning?.position, row.deps, row.dependency]),
    [['9064', 4, 4, [], 'unmet']])
  assert.deepEqual(ticketPlan(filtered.sections.plan[0], filtered.ageMs).snapshot?.rows, [
    ['Paused', 'GitHub label'], ['Blocked', 'GitHub label'], ['Dependency', 'Waiting for other work'],
  ])
  const deferred = page.read({ queueHeld: true })?.result
  assert.equal(deferred?.kind, 'ready')
  assert.deepEqual(deferred.sections.plan.map(row => [row.id, row.qpos, row.queueHeld]), [['9095', 5, true]])
  const board = page.read({})?.result
  assert.equal(board?.kind, 'ready')
  assert.deepEqual(board.sections.hist.map(row => row.id), ['9063', '9062', '9061'])
  assert.deepEqual(board.sections.plan[0].deps, ['9062', '9063'])
})

test('an unmet prerequisite does not reopen completed work or make a linked PR a completion', () => {
  const first = { ...rows[0], state: 'landed', closedAt: undefined, percent: 100,
    landed: [{ number: 9443, merged: true, draft: false }] }
  const plan = publicPlan([first, rows[1]], checked, revision)
  const board = plan.read({})?.result
  assert.equal(board?.kind, 'ready')
  assert.deepEqual(board.sections.plan.map(row => row.id), ['9061'])
  assert.deepEqual(board.sections.hist.map(row => [row.id, row.dependency]), [['9062', 'unmet']])
  assert.deepEqual(plan.order.order.holds, [{ ticket: '9062', kind: 'check', on: '9061' }])
})

test('an open PR and a working label supply no worker evidence or pickup right', () => {
  const open = { ...rows[0], state: 'review', closedAt: undefined, prs: [{ number: 9443, merged: false, draft: false }] }
  const working = { ...rows[1], state: 'working', closedAt: undefined }
  const board = publicPlan([open, working], checked, revision).read({})?.result
  assert.equal(board?.kind, 'ready')
  assert.deepEqual(board.sections.now, [])
  assert.deepEqual(board.sections.hist, [])
  assert.deepEqual(board.sections.plan.map(t => [t.id, t.provider, t.stalled, t.pickup]),
    [['9061', null, null, false], ['9062', null, null, false]])
})

test('malformed reads cannot produce a partial board or infer a closure from updated time', () => {
  const first = rows[0]
  for (const invalid of [
    { state: 'unknown', closedAt: undefined }, { state: 'other', closedAt: undefined },
    { state: 'available' }, { closedAt: undefined, time: first.closedAt }, { closedAt: '2030-01-01T00:00:00Z' },
    { rank: 2 }, { n: -1 }, { area: ' ' }, { name: '' }, { title: '' }, { wave: 2 }, { alsoPaused: true },
  ]) {
    assert.throws(() => publicPlan([{ ...first, ...invalid }], checked, revision), TypeError, JSON.stringify(invalid))
  }
  for (const invalid of [[], [first, first], [rows[1]], [{ ...first, need: [9061] }],
    [first, { ...rows[1], need: [9061, 9061] }]]) {
    assert.throws(() => publicPlan(invalid, checked, revision), TypeError)
  }
  assert.throws(() => publicPlan(rows, NaN, revision), TypeError)
  assert.throws(() => publicPlan(rows, checked, ' '), TypeError)
  const page = publicPlan(rows, checked, revision)
  assert.equal(page.read({ feature: 'another-build' }), null)
  const foreign = { lane: 'Execution', grant: 'other' }
  assert.equal(page.read(foreign), null)
  assert.equal(page.read({})?.result.kind, 'ready')
})

test('the mounted Dashboard opens the exact dependency and retires its controls when scope changes', t => {
  const root = simulatedDOM(t)
  const page = publicPlan(rows, checked, revision)
  let current = page.stamp
  const opened: Parameters<NonNullable<BuildHost['ticket']>>[0][] = []
  const mounted = mountBuild(root as unknown as HTMLElement, {
    ...page, path: '/', current: () => current, signal: new AbortController().signal, ticket: context => opened.push(context),
  })
  if (mounted === 'invalidRoute') assert.fail('Public Dashboard did not mount')
  t.after(mounted.dispose)
  const card = root.all().find(item => item.dataset.id === '9064')
  assert(card)
  card.dispatchEvent(new Event('click'))
  assert.deepEqual(opened[0].plan.snapshot?.rows, [['Blocked', 'GitHub label']])
  assert.deepEqual(opened[0].neighbors.dependsOn.map(row => row.id), ['9062', '9063'])
  const open = opened[0].neighbors.dependsOn[1].open
  open()
  assert.deepEqual(opened[1].key, {
    project: 'Aiur V1', repository: 'aiur-team/aiur', ticket: '9063', generation: 'public-9063',
  })
  assert.equal(opened[1].plan.qpos, 3)
  assert.equal(opened[1].current(), true)
  current = { ...page.stamp, project: 'Changed' }
  assert.equal(mounted.refresh(), false)
  assert.equal(opened[1].current(), false)
  open()
  card.dispatchEvent(new Event('click'))
  assert.equal(opened.length, 2)
  assert.equal(root.all().some(item => item.dataset.id === '9064'), false)
  const remount = publicPlan(rows, checked, revision)
  assert.notEqual(remount.stamp.epoch, page.stamp.epoch)
  assert.deepEqual(remount.order.bindings, page.order.bindings)
})

test('all V1 dependencies and every lane agree with the original 285-ticket, 383-edge order', () => {
  const graph = new URL('../../../../docs/research/2026-12-15-aiur-v1-component-review/implementation/graph.json', import.meta.url)
  const order = new URL('../../../../docs/research/2026-12-15-aiur-v1-component-review/implementation/launch/order.json', import.meta.url)
  const stages: { tickets: string[] }[] = JSON.parse(readFileSync(order, 'utf8'))
  const source: { id: string, tracker: number, title: string, lane: string, phase: number, depends_on: string[] }[] =
    JSON.parse(readFileSync(graph, 'utf8')).tickets
  const byId = new Map(source.map(ticket => [ticket.id, ticket]))
  // The graph and order are real. Only the four sample observations above are supplied.
  const data: PublicRow[] = stages.flatMap(stage => stage.tickets).map((id, i) => {
    const ticket = byId.get(id)!
    const [name, ...action] = ticket.title.split(' — ')
    const sample = rows.find(row => row.n === ticket.tracker)
    return { name, title: action.join(' — '), n: ticket.tracker, rank: i + 1, area: ticket.lane, wave: ticket.phase,
      need: ticket.depends_on.map(key => byId.get(key)!.tracker), state: sample?.state ?? 'planned',
      alsoPaused: false, closedAt: sample?.closedAt }
  })
  const page = publicPlan(data, checked, revision)
  assert.equal(page.now(), checked)
  assert.equal(page.order.order.tickets.length, 285)
  assert.equal(page.order.order.links.length, 383)
  assert.equal(page.order.feature, '9343')
  assert.deepEqual(page.order.order.links, data.flatMap(t => t.need.map(n => ({
    from: String(t.n), to: String(n), kind: 'depends_on',
  }))))
  for (const lane of [undefined, ...new Set(data.map(t => t.area))]) {
    const input = lane ? data.filter(row => row.area === lane) : data
    const visible = new Set(input.map(row => row.n))
    const result = page.read(lane ? { lane } : {})?.result
    assert.equal(result?.kind, 'ready')
    const output = Object.values(result.sections).flat()
    assert.equal(output.length, input.length)
    const tickets = new Map(output.map(row => [row.id, row]))
    for (const { n, rank, wave, area, need } of input) {
      const row = tickets.get(String(n))!
      assert.deepEqual([row.qpos, row.wave, row.lane, row.identity.generation], [rank, wave, area, 'public-' + n])
      assert.deepEqual(row.deps, need.filter(key => visible.has(key)).map(String))
    }
  }
})
