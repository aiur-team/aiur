// #9246. Run with Node 24 and Chromium. For the installed check, pack the owners below,
// install them together in a clean directory, then set AIUR_DASHBOARD_CONSUMER to that directory
// and run node --conditions=import --test components/dashboard/test/dashboard.spec.ts.
// Owners: dashboard ui-kit build-activity-board group-build-order group-queue group-delivery
// group-tickets request-service request-widget cli shared-contracts.
// See ../design/slots.md and ../examples/build/README.md. Set AIUR_DASHBOARD_CAPTURES to an
// empty folder for List and Kanban pairs at /build before (r12) and after (r13) removing
// the manual pause. The simulated Request cannot grant visual approval.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { createRequire, stripTypeScriptTypes } from 'node:module'
import { join, resolve } from 'node:path'
import test, { after } from 'node:test'
import { deserialize, serialize } from 'node:v8'
import { address, openPage, startBrowser, type Browser } from '../../ui-kit/test/browser.ts'
import type { Route } from '../shell.ts'
import type { NavigationContext } from '../navigation.ts'
import type { ActivityInput } from '../../build-activity-board/src/views.ts'
import type { Snapshot } from '../../group-tickets/src/decide.ts'
import type { OrderReview } from '../../group-build-order/renderer/review.ts'
import type { Preview } from '../../request/request-widget/card.ts'
import type { Authority, Project } from '../../request/request-service/open.ts'
import type { Response } from '../../request/request-service/respond.ts'
import type { QueueCommit, QueueReceipt } from '../../group-queue/src/commit.ts'
import type { QueueAuthority, QueueReplica, ReplicaState } from '../../group-queue/src/replica.ts'

const cold = process.env.AIUR_DASHBOARD_CONSUMER
const installed = cold ? createRequire(resolve(cold, 'package.json')) : undefined
const { projectPlanning }: typeof import('../../build-activity-board/src/planning.ts') =
  installed ? installed('@aiur/build-activity-board/planning') : await import('../../build-activity-board/src/planning.ts')
const { decide }: typeof import('../../group-tickets/src/decide.ts') =
  installed ? installed('@aiur/group-tickets/decide') : await import('../../group-tickets/src/decide.ts')
const { invokeCommand }: typeof import('../../cli/invoke.ts') =
  installed ? installed('@aiur/cli/invoke') : await import('../../cli/invoke.ts')
const { emitResult }: typeof import('../../cli/output.ts') =
  installed ? installed('@aiur/cli/output') : await import('../../cli/output.ts')
const { validateOperation }: typeof import('../../shared-contracts/src/declaration.ts') =
  installed ? installed('@aiur/shared-contracts/declaration') : await import('../../shared-contracts/src/declaration.ts')
const { analyzeOrder }: typeof import('../../group-build-order/planner/analyzeOrder.ts') =
  installed ? installed('@aiur/group-build-order/analyzeOrder') : await import('../../group-build-order/planner/analyzeOrder.ts')
const { projectScope }: typeof import('../../group-build-order/renderer/scope.ts') =
  installed ? installed('@aiur/group-build-order/scope') : await import('../../group-build-order/renderer/scope.ts')
const { request }: typeof import('../../request/request-service/open.ts') =
  installed ? installed('@aiur/request-service/open') : await import('../../request/request-service/open.ts')
const { request: answers }: typeof import('../../request/request-service/respond.ts') =
  installed ? installed('@aiur/request-service/respond') : await import('../../request/request-service/respond.ts')
const { commitQueue }: typeof import('../../group-queue/src/commit.ts') =
  installed ? installed('@aiur/group-queue/commit') : await import('../../group-queue/src/commit.ts')
const { syncQueue }: typeof import('../../group-queue/src/replica.ts') =
  installed ? installed('@aiur/group-queue/replica') : await import('../../group-queue/src/replica.ts')
const { pullFlow }: typeof import('../../group-delivery/src/pulls.ts') =
  installed ? installed('@aiur/group-delivery/pulls') : await import('../../group-delivery/src/pulls.ts')

const scope = { actor: 'owner', account: 'primary', project: 'art', repository: 'core', grantRevision: 'grant7' }
const nowMs = 3_600_000
const maxAgeMs = 30_000
function held(): Snapshot {
  return {
    ref: '42', generation: 'first', scope: scope.repository, revision: 'r12', atMs: nowMs - 12_000,
    evidence: {
      complete: true, closed: false, confirmedLaunch: true, attempt: 'running', owner: 'self',
      ready: true, automatic: true, granted: true, competingOffer: false, children: [], prs: [], proof: null,
      labels: ['aiur:paused', 'aiur:blocked'],
      steps: [{ id: 'review', prerequisiteCoverage: 'complete', prerequisites: [{ id: 'X', delivered: false }],
        requests: [{ id: 'Q', required: true, answered: false }] }],
    },
  }
}

// A simulated owner operation. The CLI dispatch, formatter and BO-09 decision run unchanged.
async function cli(snapshot: Snapshot) {
  const command = {
    owner: 'group-tickets', operation: 'tickets.show', major: 1, effect: 'read',
    inputSchema: { type: 'object' }, resultSchema: { type: 'object' }, errorCodes: ['invalid'],
    examples: [{ input: {}, error: 'invalid' }],
    cli: { path: ['tickets', 'show'], options: {}, help: 'Read saved work', example: 'aiur tickets show', entryRef: 'tickets/show' },
  }
  function invoke() {
    const { phase, pauses, blockers, eligible, coverage } = decide(snapshot)
    const ageMs = nowMs < snapshot.atMs ? null : nowMs - snapshot.atMs
    const fresh = ageMs !== null && ageMs < maxAgeMs && coverage.complete
    return { ok: true as const, value: { revision: snapshot.revision, ageMs, phase, pauses, blockers, eligible: fresh ? eligible : null } }
  }
  const result = await invokeCommand({
    selected: [command], validateOperation, argv: ['tickets', 'show', '--json'],
    scope: { project: scope.project, actor: scope.actor, grant: scope.grantRevision },
    lookup: () => ({ ...command, async load() { return { ...command, invoke } } }),
  })
  let json = ''
  const status = emitResult({ ...result, stdout: { write(s) { json += s } }, stderr: { write: assert.fail } })
  assert.equal(status, 0, json)
  const reply = JSON.parse(json)
  assert.equal(reply.ok, true)
  return reply.value as ReturnType<typeof invoke>['value']
}

test('lost host still has complete ticket reasons in CLI JSON', async () => {
  assert.deepEqual(await cli(held()), {
    revision: 'r12', phase: 'in_progress', ageMs: 12_000, pauses: [{ reason: 'aiur:paused' }],
    blockers: [{ reason: 'aiur:blocked' }, { reason: 'prerequisite:X', step: 'review' }, { reason: 'request:Q', step: 'review' }],
    eligible: false,
  })
})

function queueOwner() {
  const queue = 'main', { actor } = scope
  const weights = { art: 3, sound: 1 }, weeklyBps = { primary: { art: 7000, sound: 3000 } }
  let head: NonNullable<ReturnType<QueueAuthority['read']>> = {
    queue, revision: 'r4', order: ['art/42'], holds: [], projects: { 'art/42': 'art', 'sound/X': 'sound' },
    accounts: [{ alias: 'primary', provider: 'local', accountRef: 'pool' }], weights, weeklyBps,
  }
  const edit: QueueCommit = {
    queue, actor, key: 'add-X', expected: 'r4', preview: false, change: 'order',
    order: ['art/42', 'sound/X'], holds: [], weights, weeklyBps,
  }
  const staleTracker = { revision: head.revision, order: [...head.order] }
  const receipts = new Map<string, QueueReceipt>()
  const allowed = (id: string) => id === queue
  let lost = true
  const owner: QueueAuthority = {
    actor, allowed, read: () => head, compare: (a, b) => a.localeCompare(b),
    writer: { transact(_queue, decide) {
      const result = decide({
        actor, allowed, read: () => head, nextRevision: 'r5', receipt: key => receipts.get(key),
        save(key, next, receipt) { head = { ...head, ...next }; receipts.set(key, receipt) },
      })
      if (lost && typeof result === 'object') throw Error('Committed, reply dropped')
      return result
    } },
  }
  const writer = owner.writer!
  assert.equal(commitQueue(edit, writer), 'unavailable')
  lost = false
  assert.equal(head.revision, 'r5')
  assert.deepEqual(commitQueue(edit, writer), [...receipts.values()][0])
  assert.equal(commitQueue({ ...edit, order: [...edit.order].reverse(), key: 'stale' }, writer), 'conflict')
  assert.equal(receipts.size, 1)
  assert.deepEqual(staleTracker, { revision: 'r4', order: ['art/42'] })

  let saved: ReplicaState | undefined
  const replica: QueueReplica = { actor, allowed, read: () => saved, save(_id, state) { saved = structuredClone(state) } }
  function observe(time: number, revision: string, observedMs: number) {
    const result = syncQueue({
      queue, actor, work: 'art/42', peers: ['A', 'B'], nowMs: time, maxAgeMs: 5,
      reports: [{ queue, peer: 'A', revision: 'r5', observedMs: 9 }, { queue, peer: 'B', revision, observedMs }],
    }, replica, owner)
    assert.ok(typeof result === 'object' && result.head)
    assert.deepEqual(result.head.order, edit.order)
    assert.equal(result.peers[0].state, 'applied')
    return { revision: result.head.revision, order: result.head.order, state: result.peers[1].state, weights: result.head.weights,
      tracker: staleTracker }
  }
  const samples = [observe(10, 'r4', 9), observe(15, 'r4', 9), observe(16, 'r5', 16), observe(17, 'r4', 11)]
  assert.deepEqual(samples.map(row => row.state), ['pending', 'stale', 'applied', 'applied'])
  return samples
}

function analytics() {
  const history: Parameters<typeof pullFlow>[0] = {
    project: scope.project, count: 1, untilMs: nowMs,
    repositories: [{ scope: ['factory', scope.project, scope.repository], name: 'Core', spans: [{
      fromMs: 0, untilMs: nowMs, open: ['one'], events: [{ source: 'merge', pull: 'one', kind: 'merged', occurredMs: 500 }],
    }] }],
  }
  assert.equal(pullFlow(history, () => false), 'forbidden')
  const series = pullFlow(history, ([, project, repo]) => project === scope.project && repo === scope.repository)
  assert.ok(typeof series === 'object')
  assert.deepEqual(series.hours[0].merged, [1])
  return series
}

function graphs() {
  const ids = ['All', 'E', 'F', 'G', '42', 'X']
  const order = {
    revision: 'order6', gates: [],
    tickets: ids.map(id => ({ id, title: id === '42' ? 'Design review' : 'Work ' + id, url: address + id })),
    edges: [
      ...[['All', 'E'], ['E', 'F'], ['E', 'G'], ['F', '42'], ['G', '42']].map(([from, to]) =>
        ({ from, to, kind: 'contains' as const })),
      { from: '42', to: 'X', kind: 'depends_on' as const },
    ],
  }
  const analysis = analyzeOrder(order)
  assert.ok(analysis.ok)
  return ['All', 'E', 'F', 'X'].map((feature): OrderReview => {
    const projection = projectScope({ major: 1, order, analysis }, {
      revision: order.revision, feature, readable: { tickets: ids, gates: [] },
    })
    assert.ok(typeof projection === 'object')
    const { revision, complete, links, tickets } = projection
    return {
      repository: scope.repository, revision, feature, complete,
      tickets: tickets.map(({ id, title, wave }) => ({ id, title, wave, generation: 'first', state: id === '42' ? 'blocked' : 'open' })),
      links: links.flatMap(({ from, to, kind }) => kind === 'depends_on' ? [{ from, to, kind }] : []),
    }
  })
}

function questions(evidenceHash = '/boards/A/6/desktop') {
  let disk: Project = { history: new Map(), receipts: new Map(), notifications: new Map(), gaps: [] }
  const actor = { kind: 'user' as const, id: scope.actor }
  const port: Authority = { transact: (_, decide) => decide(disk, actor.id, nowMs, actor) }
  assert.equal(typeof request.open(port, {
    request_id: 'Q', revision: 1, key: 'layout', question: 'Approve the compact layout?', evidenceHash,
    options: ['Approve', 'Revise'], blocking: true, requiredEffect: { step: 'review', reason: 'Design choice' },
    responder: { user: actor.id },
  }), 'object')
  disk.notifications.clear()
  function preview(): Preview {
    const shown = request.read(port, 'Q')
    assert.ok(typeof shown === 'object')
    const { command } = shown
    return {
      ...shown, recommendation: 'Approve', tradeoff: 'More rows, less space.',
      previews: shown.options.map(choice => ({ choice, description: choice + ' the compact layout' })),
      command: command && { choice: command.choice, responder: command.responder, command_id: command.command_id },
    }
  }
  return {
    preview,
    commit(answer: Response) {
      const command = answers.respond({ transact: (_, decide) => decide(disk, actor) }, answer)
      assert.ok(typeof command === 'object', String(command))
      const committed = serialize(disk)
      return function reconnect() {
        disk = deserialize(committed)
        const check = (key: string) => request.read(port, answer.request_id, answer.revision, { key, choice: answer.choice })
        const other = check(answer.key + '-other'), read = check(answer.key)
        assert.ok(typeof other === 'object' && other.submission === 'unknown')
        assert.ok(typeof read === 'object' && read.submission === 'matched')
        assert.equal(read.command?.receipt, command.receipt)
        assert.deepEqual([...disk.notifications.keys()], [command.receipt])
        return preview()
      }
    },
  }
}

test('saved owner data is scoped and a delayed editor cannot remove the new work', () => {
  queueOwner()
  analytics()
  assert.equal(graphs()[1].tickets.filter(row => row.id === '42').length, 1)
  assert.equal(questions().preview().command, undefined)
})

function files() {
  const root = new URL('../../', import.meta.url)
  function module(source: string, entry: string, sibling = '') {
    if (installed) {
      const target = installed.resolve('@aiur/' + entry)
      return readFileSync(sibling ? resolve(target, '..', sibling) : target, 'utf8')
    }
    const text = readFileSync(new URL(source, root), 'utf8')
    return stripTypeScriptTypes(text).replaceAll(".ts'", ".js'")
  }
  const html = `<!doctype html><html lang="en"><meta charset="utf-8"><title>Dashboard · simulated hosts</title>
    <link rel="icon" href="data:,"><link rel="stylesheet" href="/review.css">
    <link rel="stylesheet" href="/controls.css">
    <link rel="stylesheet" href="/build-fonts.css"><link rel="stylesheet" href="/build.css">
    <link rel="stylesheet" href="/build-usage.css">
    <style>body{margin:0}button{font:inherit}
      #viewer [data-orders]{max-height:48vh}</style>
    <div id="viewer"></div>
    <script type="module">
      import {scopeControls} from './scope.js'
      import {bindNavigation} from './navigation.js'
      import {pullActivity} from './pulls.js'
      import {mountActivityViews} from './views.js'
      import {projectActivity} from './selection.js'
      import {renderRequest} from './card.js'
      import {reviewOrder} from './review.js'
      import {mountBuild} from './build.js'
      import {buildUsage} from './build-usage.js'
      globalThis.kit={mountBuild,buildUsage,scopeControls,bindNavigation,pullActivity,mountActivityViews,projectActivity,renderRequest,reviewOrder}
    </script></html>`
  return {
    [address]: html, [address + 'build']: html,
    [address + 'build.js']: module('dashboard/src/build.ts', 'dashboard/build'),
    [address + 'build-usage.js']: module('dashboard/src/build-usage.ts', 'dashboard/build-usage'),
    ...Object.fromEntries(['board', 'shell', 'controls', 'icons', 'readings', 'dom', 'panel', 'recovery'].map(part => {
      const base = 'build-' + part
      return [address + base + '.js', module('dashboard/src/' + base + '.ts', 'dashboard/build', base + '.js')]
    })),
    ...Object.fromEntries(['build.css', 'build-fonts.css', 'build-usage.css'].map(file => [address + file,
      readFileSync(installed ? installed.resolve('@aiur/dashboard/' + file) : new URL('../styles/' + file, import.meta.url), 'utf8')])),
    [address + 'scope.js']: module('ui-kit/scope.ts', 'ui-kit/scope'),
    [address + 'controls.css']: readFileSync(installed ? installed.resolve('@aiur/ui-kit/scoped-controls.css') :
      new URL('../../ui-kit/styles/scoped-controls.css', import.meta.url), 'utf8'),
    [address + 'navigation.js']: module('dashboard/navigation.ts', 'dashboard/navigation'),
    [address + 'shell.js']: module('dashboard/shell.ts', 'dashboard/shell'),
    [address + 'pulls.js']: module('dashboard/pulls.ts', 'dashboard/pulls'),
    [address + 'views.js']: module('build-activity-board/src/views.ts', 'build-activity-board/views'),
    [address + 'selection.js']: module('build-activity-board/src/selection.ts', 'build-activity-board/selection'),
    [address + 'card.js']: module('request/request-widget/card.ts', 'request-widget/card'),
    [address + 'review.js']: module('group-build-order/renderer/review.ts', 'group-build-order/review'),
    [address + 'review-graph.js']: module('group-build-order/renderer/review-graph.ts', 'group-build-order/review', 'review-graph.js'),
    [address + 'review.css']: readFileSync(installed ? installed.resolve('@aiur/group-build-order/review.css') :
      new URL('../../group-build-order/styles/review.css', import.meta.url), 'utf8'),
  }
}

type Page = Awaited<ReturnType<typeof openPage>>
type Bind = typeof import('../navigation.ts').bindNavigation
type Viewer = Exclude<ReturnType<Bind>, string>
declare const kit: {
  scopeControls: typeof import('../../ui-kit/scope.ts').scopeControls
  mountBuild: typeof import('../src/build.ts').mountBuild
  buildUsage: typeof import('../src/build-usage.ts').buildUsage
  rail(account?: string): Promise<{ width:number, value:string | null, meters:number, phone:number, writes:string[] }>
  paint: (frame: ReturnType<typeof planning> | null) => boolean
  bindNavigation: Bind
  pullActivity: typeof import('../pulls.ts').pullActivity
  renderRequest: typeof import('../../request/request-widget/card.ts').renderRequest
  mountActivityViews: typeof import('../../build-activity-board/src/views.ts').mountActivityViews
  projectActivity: typeof import('../../build-activity-board/src/selection.ts').projectActivity
  reviewOrder: typeof import('../../group-build-order/renderer/review.ts').reviewOrder
  clients: { root: HTMLElement, viewer: Viewer }[]
  viewer: Viewer, sent?: Response, refresh: (frame: Frame) => void, start: (host: HTMLElement) => Viewer
  lose: () => void, last: () => boolean, clock: (elapsed: number) => void
}

function ticketData(ticket: Snapshot) {
  const { phase, pauses, blockers, coverage, eligible } = decide(ticket)
  const key = { id: ticket.ref, generation: ticket.generation }
  const frame = { repository: ticket.scope, revision: ticket.revision, grant: scope.grantRevision }
  const board: ActivityInput = {
    // BO-58 accepts the last valid integer millisecond. The owner TTL itself is exclusive.
    access: [frame], asOfMs: nowMs, maxAgeMs: maxAgeMs - 1,
    snapshots: [{
      ...frame, observedMs: ticket.atMs, coverage: coverage.complete ? 'complete' : 'partial',
      tickets: [{ ...key, title: 'Design review', lifecycle: phase === 'in_progress' ? 'Active' : 'Open', pauses, blockers }],
      graph: [{ ...frame, ...key, dependency: blockers.some(c => c.reason === 'prerequisite:X') ? 'unmet' : 'clear' }],
      attempts: [], jobs: [],
    }],
  }
  return { board, eligible, scope, validatedAtMs: ticket.atMs, receivedMs: nowMs }
}
type Frame = ReturnType<typeof ticketData>
type Host = {
  frame: Frame, preview: Preview, charts: ReturnType<typeof analytics>, queue: ReturnType<typeof queueOwner>,
  orders: OrderReview[], design: string, connected: boolean
  allocation: { scope: typeof scope, balances: { alias: string, remaining: number | null }[] }
}

// All transports and grants are simulated. Run in the test page, without Node or provider access.
function mount(host: Host, attach = true) {
  const { frame, design, orders, preview, charts, queue } = host
  const { scope } = frame
  const selected = new WeakMap<HTMLElement, Parameters<typeof kit.mountActivityViews>[1]['state']>()
  const route: Route = { view: 'List', path: [], filter: 'open', scrollTop: 0, focus: '' }
  const slots = ['List', 'Kanban', 'Timeline', 'Build Order', 'Queue']
  let current = frame
  function page(context: NavigationContext) {
    const { root, route, signal, navigate, save, read } = context
    kit.last = () => context.present({ scope, designRevision: design }, target => target.append('stale'))
    function line(text: string) {
      const p = document.createElement('p')
      p.textContent = text
      root.append(p)
      return p
    }
    function button(text: string, action: () => void) {
      const b = document.createElement('button')
      b.textContent = text
      b.addEventListener('click', action, { signal })
      root.append(b)
    }
    if (route.view === 'Build Order') {
      const order = orders.find(candidate => candidate.feature === (route.path.at(-1) ?? 'All'))!
      const saved = () => ({ ...route, path: [], scrollTop: 0, focus: '' })
      button('Back', () => kit.viewer.back())
      button('Reset', () => navigate(saved()))
      line([order.feature, route.filter, order.revision].join(' · ')).id = 'trail'
      root.dataset.orders = order.feature
      const board = document.createElement('div')
      root.append(board)
      kit.reviewOrder(board, order, ({ id }, origin) => {
        if (!orders.some(row => row.feature === id)) return
        save({ ...route, scrollTop: root.scrollTop, focus: origin.dataset.focus! })
        navigate({ ...saved(), path: [...route.path, id] })
      })
      return () => board.replaceChildren()
    }
    if (route.view === 'Queue') {
      let index = 0
      const rows = document.createElement('ol')
      const status = line('')
      function show() {
        const snap = queue[index]
        const tracker = snap.tracker.revision === snap.revision ? 'Tracker verified' : 'Tracker unverified'
        status.textContent = snap.revision + ' · B ' + snap.state + ' · ' + tracker
        rows.replaceChildren(...snap.order.map(key => {
          const item = document.createElement('li')
          item.textContent = key
          return item
        }))
      }
      button('Next observation', () => { if (index + 1 < queue.length) { index++; show() } })
      root.append(rows)
      show()
      const { art, sound } = queue[0].weights
      line('Machine weights ' + art + ':' + sound)
      const allocation = read('allocation')
      if (allocation.state === 'ready') {
        const { balances } = allocation.value as Host['allocation']
        const amounts = balances.map(({ alias, remaining }) => alias + ' ' + (remaining === null ? 'unknown' : remaining + '%'))
        line('Weekly remaining · ' + amounts.join(' · '))
      }
      return () => {}
    }
    const snap = read('ticket')
    if (snap.state !== 'ready') {
      line('Unknown · ticket unavailable')
      return () => {}
    }
    const { board, eligible } = snap.value as Frame
    const source = kit.projectActivity(board).sources[0]
    const available = source.freshness === 'fresh' ? eligible : null
    const label = available === null ? 'Unknown' : available ? 'Eligible' : 'Held'
    line([source.revision, board.snapshots[0].tickets[0].lifecycle, label, ...source.reasons].join(' · ')).id = 'state'
    if (route.path.length) {
      button('Back', () => kit.viewer.back())
      const area = document.createElement('div')
      root.append(area)
      const card = kit.renderRequest(area, 'Q', {
        read: () => preview,
        submit: host.connected ? answer => new Promise<never>((_, reject) => {
          kit.sent = answer
          kit.lose = () => reject(Error('Reply lost after commit'))
        }) : undefined,
      })
      return () => card.dispose()
    }
    const area = document.createElement('div')
    root.append(area)
    const view = route.view === 'Timeline' ? 'timeline' : route.view === 'Kanban' ? 'kanban' : 'list'
    const shell = root.closest<HTMLElement>('[data-design]')!
    const activity = kit.mountActivityViews(area, {
      ...board, state: { ...selected.get(shell), view }, media() { throw Error('No saved thumbnail') },
      times: () => ({ startMs: 1200, endMs: null }),
      onState: state => selected.set(shell, state),
      onOpen(identity) {
        save({ ...route, focus: JSON.stringify([identity.id, identity.generation]) })
        navigate({ ...route, path: [identity.id], focus: '' })
      },
    })
    if (typeof activity === 'string') throw Error(activity)
    const row = area.querySelector<HTMLElement>('[aria-label^="#42 "]')
    if (row) row.dataset.focus = JSON.stringify(['42', 'first'])
    return () => activity.dispose()
  }
  function start(root: HTMLElement) {
    const controls = kit.scopeControls({ root, theme: 'dark' })
    if (typeof controls === 'string') throw Error(controls)
    root.dataset.design = design
    const viewer = kit.bindNavigation({
      root, scope, designRevision: design, route, current: host.connected, now: () => current.receivedMs,
      slots: [...slots.map(id => ({ id, slot: 'page' as const, version: '1', mount: page })), kit.pullActivity],
      allows: next => next.view === 'Build Order'
        ? ['', 'E', 'E/F', 'E/F/X'].includes(next.path.join('/'))
        : !next.path.length || next.path.join('/') === '42',
      read(section) {
        if (section === 'allocation' && host.allocation.scope.grantRevision === scope.grantRevision &&
            host.allocation.scope.project === scope.project)
          return { state: 'ready', value: host.allocation, validatedAtMs: current.validatedAtMs }
        if (section === 'pull-activity') return { state: 'ready', value: charts, validatedAtMs: charts.untilMs }
        if (section !== 'ticket' || (Object.keys(scope) as (keyof typeof scope)[]).some(k => current.scope[k] !== scope[k]))
          return { state: 'unavailable', reason: 'No matching grant' }
        return { state: 'ready', value: current, validatedAtMs: current.validatedAtMs }
      },
    })
    if (typeof viewer === 'string') throw Error(viewer)
    return { ...viewer, dispose() { viewer.dispose(); controls.dispose(); delete root.dataset.design } }
  }
  kit.start = start
  kit.clock = elapsed => {
    const time = frame.receivedMs + elapsed
    current = { ...frame, receivedMs: time, board: { ...frame.board, asOfMs: time } }
  }
  if (attach) kit.viewer = start(document.querySelector<HTMLElement>('#viewer')!)
  kit.refresh = next => { current = next; kit.viewer.navigate(route) }
}

async function enter(page: Page, target: string, selector = 'button') {
  const found = await page.run((label, css) => {
    const buttons = Array.from(document.querySelectorAll<HTMLElement>(css))
    const node = buttons.find(item => item.textContent === label || !label)
    node?.focus()
    return !!node && document.activeElement === node
  }, target, selector)
  if (!found) assert.fail('Missing keyboard target ' + (target || selector) + ' in ' + await page.run(() => document.body.innerText))
  await page.press('Enter')
}

async function compareTicket(page: Page, ticket: Snapshot) {
  const report = await cli(ticket)
  const shown = await page.run(() => {
    const pane = document.querySelector<HTMLElement>('main')!
    const rows = Array.from(pane.querySelectorAll<HTMLElement>('[aria-label^="#42 "]'))
    return {
      scheme: getComputedStyle(pane).colorScheme,
      total: rows.length, label: rows[0]?.getAttribute('aria-label'), text: rows[0]?.innerText,
      status: pane.querySelector('#state')?.textContent, age: pane.querySelector('.ad-age')?.textContent,
      fits: document.documentElement.scrollWidth <= innerWidth,
    }
  })
  assert.equal(shown.scheme, 'dark')
  assert.equal(shown.fits, true)
  assert.equal(shown.total, 1, JSON.stringify(shown))
  const state = report.phase === 'in_progress' ? 'Active' : 'Open'
  const action = report.eligible === null ? 'Unknown' : report.eligible ? 'Eligible' : 'Held'
  assert.ok(shown.status?.startsWith([report.revision, state, action].join(' · ')), JSON.stringify(shown))
  assert.ok(shown.label?.includes(state))
  assert.equal(shown.age, 'ticket · ' + Math.floor(report.ageMs! / 1000) + 's old at load')
  for (const [name, holds] of [['Paused', report.pauses], ['Blocked', report.blockers]] as const) {
    const reasons = holds.map(({ reason, step }) => name + ': ' + reason + (step ? ' (' + step + ')' : ''))
    for (const reason of reasons) {
      assert.ok(shown.label?.includes(reason), reason)
      assert.ok(shown.text?.includes(reason), JSON.stringify(shown))
    }
    assert.equal(shown.label?.split(name + ': ').length, reasons.length + 1)
  }
}

async function inspectGraph(page: Page) {
  await enter(page, 'Build Order')
  function shared() {
    return page.run(() => ({
      trail: document.querySelector('#trail')?.textContent,
      list: document.querySelectorAll('.aiur-bo-open[data-id="42"]').length,
      graph: document.querySelectorAll('.aiur-bo-hit[data-id="42"]').length,
      fits: document.documentElement.scrollWidth <= innerWidth,
    }))
  }
  for (const id of ['All', 'E', 'F']) {
    assert.deepEqual(await shared(), { trail: id + ' · open · order6', list: 1, graph: 1, fits: true })
    const next = id === 'All' ? 'E' : id === 'E' ? 'F' : 'X'
    if (id !== 'F') await enter(page, '', '.aiur-bo-hit[data-id="' + next + '"]')
    else {
      assert.equal(await page.run(() => {
        document.querySelector<HTMLElement>('.aiur-bo-hit[data-id="X"]')!.focus()
        const pane = document.querySelector<HTMLElement>('[data-orders="F"]')!
        pane.scrollTop = 240
        return pane.scrollTop
      }), 240)
      await page.press('Enter')
    }
  }
  assert.equal((await shared()).trail, 'X · open · order6')
  await enter(page, 'Back')
  assert.equal((await shared()).trail, 'F · open · order6')
  assert.equal(await page.run(() => document.activeElement?.getAttribute('data-id')), 'X')
  assert.equal(await page.run(() => document.querySelector('[data-orders="F"]')?.scrollTop), 240)
  await enter(page, 'Reset')
  assert.deepEqual(await shared(), { trail: 'All · open · order6', list: 1, graph: 1, fits: true })
}

async function inspectQueue(page: Page) {
  await enter(page, 'Queue')
  for (const [index, state] of ['pending', 'stale', 'applied', 'applied'].entries()) {
    if (index) await enter(page, 'Next observation')
    const list = await page.run(() => [...document.querySelectorAll('main ol li')].map(item => item.textContent))
    assert.deepEqual(list, ['art/42', 'sound/X'])
    const text = await page.run(() => document.body.innerText)
    assert.ok(text.includes('r5 · B ' + state + ' · Tracker unverified'))
    assert.ok(text.includes('Machine weights 3:1') && text.includes('primary 62% · backup unknown'))
    assert.match(text, /1 merged in/)
  }
}

function savedHost(width: number) {
  const design = width === 390 ? '/boards/B/6/phone' : '/boards/A/6/desktop'
  const service = questions(design)
  const initial = held()
  const host = {
    frame: ticketData(initial), preview: service.preview(), charts: analytics(), queue: queueOwner(),
    orders: graphs(), design, connected: true,
    allocation: { scope, balances: [{ alias: 'primary', remaining: 62 }, { alias: 'backup', remaining: null }] },
  }
  return { host, initial, service }
}

async function example(browser: Browser, width: number) {
  const { host, initial, service } = savedHost(width)
  const a = await openPage(browser, width, true, address + 'build')
  let reconnect: () => Preview
  try {
    const started = performance.now()
    await a.run(mount, host)
    await enter(a, 'Kanban')
    assert.equal(await a.run(() => document.querySelector('h1')?.textContent), 'Kanban')
    console.log(width + 'px · mount to first keyboard navigation ' + Math.round(performance.now() - started) + 'ms')
    await compareTicket(a, initial)
    await enter(a, '', '[aria-label^="#42 "]')
    await enter(a, 'Approve')
    await enter(a, 'Confirm choice')
    const answer = await a.run(() => kit.sent)
    assert.ok(answer)
    reconnect = service.commit(answer)
    await a.run(() => kit.lose())
    assert.match(await a.run(() => document.body.innerText), /Response unconfirmed/)
  } finally { await a.close() }

  const b = await openPage(browser, width, true, address + 'build')
  try {
    const preview = reconnect()
    assert.equal(preview.evidenceHash, host.design)
    await b.run(mount, { ...host, frame: ticketData(deserialize(serialize(initial))), preview, connected: false })
    await compareTicket(b, initial)
    await capture(b, width, host.design, initial.revision)
    await enter(b, '', '[aria-label^="#42 "]')
    assert.match(await b.run(() => document.body.innerText), /Recorded choice · Approve/)
    await enter(b, 'Back')
    assert.equal(await b.run(() => document.activeElement?.getAttribute('aria-current')), 'true')
    await enter(b, 'Kanban')
    assert.equal(await b.run(() => document.querySelectorAll('.bd-card[aria-current=true]').length), 1)
    await enter(b, 'Timeline')
    await compareTicket(b, initial)
    const resumed = held()
    resumed.revision = 'r13'
    resumed.evidence.labels = ['aiur:blocked']
    await b.run(frame => kit.refresh(frame), ticketData(resumed))
    await compareTicket(b, resumed)
    await capture(b, width, host.design, resumed.revision)
    await incomplete(b)
    await inspectGraph(b)
    await inspectQueue(b)
    await revoke(b)
    await compareBuild(b, width, host.design, initial, resumed)
  } finally { await b.close() }
}

// A single authorized feature, projected by the same owner as the V0-style Build surface.
function planning(ticket: Snapshot, generation: number) {
  const { board } = ticketData(ticket)
  const row = board.snapshots[0].tickets[0]
  const { id, title, lifecycle } = row
  const { ref, revision } = ticket
  const binding = { ...scope, grant: scope.grantRevision, executor: 'local', epoch: 'recovery' }
  const pin = { ...binding, revision, generation }
  const orderRevision = 'order6', queueRevision = 'local1', queue = 'art'
  const member = { id, generation: row.generation, ref, revision, work: null }
  const source = <T,>(data: T) => ({ ...pin, data, observedMs: ticket.atMs, coverage: 'complete' as const })
  const view = {
    revision: orderRevision, feature: id, complete: true,
    tickets: [{ id, title, url: address + id, external: false }, { id: 'X', title: 'Work X', url: address + 'X', external: true }],
    links: [{ kind: 'depends_on', from: id, to: 'X' }], holds: [{ ticket: id, kind: 'check', on: 'X' }],
  }
  const result = projectPlanning({
    current: { ...pin, orderRevision, queueRevision, queue, feature: id, members: [member] },
    asOfMs: board.asOfMs, maxAgeMs: board.maxAgeMs,
    activity: source({ tickets: [row], jobs: [], attempts: [] }),
    tracker: source([{ ...member, lifecycle, kind: 'ok' as const, values: { title, ready: true, launch: 'confirmed' },
      coverage: { history: 'complete', labels: 'complete', incarnation: 'complete' } }]),
    queue: source({ head: { queue, revision: queueRevision, order: [], holds: [] }, bindings: [] }),
    order: source({ view, bindings: [member] }),
  })
  assert.equal(result.kind, 'ready')
  return { result, stamp: { ...binding, orderRevision, queueRevision, generation, activityRevision: revision, expiresAtMs: ticket.atMs + maxAgeMs } }
}

// One shared local host. Read layout synchronously on remount, before a resize or another paint.
async function rememberRail(browser: Browser) {
  const page = await openPage(browser, 1440, true, address + 'build')
  try {
    await page.run((frame, now) => {
      const root = document.querySelector<HTMLElement>('#viewer')!
      const saved = new Map<string,boolean>(), writes: string[] = []
      let life = new AbortController(), epoch = 0
      const rail: NonNullable<Parameters<typeof kit.mountBuild>[1]['rail']> = ({ account }) => ({
        collapsed: saved.get(account),
        save(value) { saved.set(account,value); writes.push(account + '/' + value) },
      })
      const grip = () => root.querySelector<HTMLElement>('.aiur-shell__drag')!
      kit.rail = async account => {
        if (account) {
          const retired = grip()
          life.abort()
          life = new AbortController()
          const stamp = { ...frame.stamp, account, epoch: String(++epoch) }
          const result = { ...frame.result, epoch: stamp.epoch }
          const view = kit.mountBuild(root, {
            path:'/build', binding:stamp, signal:life.signal, rail,
            current:() => stamp, now:() => now, read:() => ({ stamp, result }),
            panels:{ usage:kit.buildUsage(() => ({ stamp, expiresAtMs:stamp.expiresAtMs, accounts:[] })) },
          })
          if (typeof view === 'string') throw Error(view)
          retired?.dispatchEvent(new KeyboardEvent('keydown', { key:'Enter' }))
          grip().focus()
        } else await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))
        const width = root.querySelector('.aiur-shell__sidebar')!.getBoundingClientRect().width
        const value = grip().getAttribute('aria-valuenow')
        // The authorized Usage panel resolves after the synchronous layout.
        await new Promise(done => requestAnimationFrame(done))
        return { width, value, writes,
          meters:root.querySelectorAll('.aiur-shell__meters .ax-usage .ax-uc').length,
          phone:root.querySelectorAll('.bd-root .ax-usage button[aria-expanded]').length }
      }
    }, planning(held(),1), nowMs)
    const writes: string[] = []
    const expect = async (width:number, account?:string) => {
      const phone = width === 390
      assert.deepEqual(await page.run(user => kit.rail(user), account), {
        width, value:String(phone ? 188 : width), meters:phone ? 0 : 2, phone:phone ? 2 : 0, writes,
      })
    }
    await expect(188, 'primary')
    await page.press('Enter')
    writes.push('primary/true')
    await expect(60, 'primary')
    await page.resize(390)
    await expect(390)
    await expect(390, 'primary')
    await page.resize(1440)
    await expect(60)
    await expect(188, 'backup')
    await expect(60, 'primary')
    await page.press('Enter')
    writes.push('primary/false')
    await expect(188, 'primary')
    await page.resize(390)
    await expect(390)
    await page.resize(1440)
    await expect(188)
  } finally { await page.close() }
}

async function compareBuild(page: Page, width: number, design: string, before: Snapshot, after: Snapshot) {
  await page.run((frame, design, now) => {
    const host = document.querySelector<HTMLElement>('#viewer')!
    host.dataset.design = design
    const build = kit.mountBuild(host, {
      path: '/build', binding: frame.stamp, now: () => now, signal: new AbortController().signal,
      current: () => frame.stamp,
      read() { host.dataset.activity = frame.stamp.activityRevision; return frame },
      ticket({ key, close }) { host.dataset.selection = key.ticket + '/' + key.generation; close() },
    })
    if (typeof build === 'string') throw Error(build)
    kit.paint = next => {
      if (!next) { build.dispose(); return true }
      frame = next
      return build.refresh()
    }
  }, planning(before, 1), design, nowMs)
  for (const ticket of [before, after]) {
    if (ticket === after) assert.equal(await page.run(frame => kit.paint(frame), planning(after, 2)), true)
    const report = await cli(ticket)
    const seen = await page.run(() => {
      const nav = document.querySelector('.aiur-build .aiur-shell__sidebar')
      const rows = document.querySelectorAll('.aiur-build .kb .bd-card[data-id="42"]')
      return {
        total: rows.length, label: rows[0]?.getAttribute('aria-label'), width: nav?.getBoundingClientRect().width,
        bottom: !!nav && getComputedStyle(nav).position === 'fixed' && nav.getBoundingClientRect().bottom === innerHeight,
        fits: document.documentElement.scrollWidth <= innerWidth,
      }
    })
    assert.equal(seen.total, 1, 'Expected one recovered ticket in Build')
    assert.equal(seen.width, width === 390 ? width : 188)
    assert.equal(seen.bottom, width === 390)
    assert.equal(seen.fits, true)
    assert.ok(seen.label && seen.label.includes('Design review'))
    assert.equal(seen.label.includes('Paused'), report.pauses.length > 0)
    assert.equal(seen.label.includes('Blocked'), report.blockers.length > 0)
    assert.equal(seen.label.includes('Active'), report.pauses.length === 0)
    await capture(page, width, design, report.revision, 'Kanban')
    await enter(page, '', '.kb .bd-card[data-id="42"]')
    assert.equal(await page.run(() => {
      const root = document.querySelector<HTMLElement>('#viewer')!
      const ticket = root.dataset.selection
      delete root.dataset.selection
      return ticket
    }), ticket.ref + '/' + ticket.generation)
  }
  assert.equal(await page.run(previous => kit.paint(previous), planning(before, 1)), false)
  assert.equal(await page.run(() => document.querySelectorAll('.kb .bd-card').length), 0)
  await page.run(() => kit.paint(null))
}

async function incomplete(page: Page) {
  const candidate = held()
  candidate.evidence = {
    ...candidate.evidence, labels: [], attempt: 'none', owner: 'free', confirmedLaunch: false,
    steps: [{ id: 'review', prerequisiteCoverage: 'complete', prerequisites: [] }],
  }
  async function refresh(revision: string, observedMs: number, complete: boolean) {
    candidate.revision = revision
    candidate.atMs = observedMs
    candidate.evidence.complete = complete
    await page.run(data => kit.refresh(data), ticketData(candidate))
  }
  await refresh('r14', nowMs, false)
  await compareTicket(page, candidate)
  assert.match(await page.run(() => document.body.innerText), /Unknown · partial coverage/)
  await refresh('r15', nowMs - maxAgeMs, true)
  await compareTicket(page, candidate)
  assert.match(await page.run(() => document.body.innerText), /Unknown · stale sample/)
  await refresh('r16', nowMs + 1, true)
  assert.equal((await cli(candidate)).ageMs, null)
  assert.equal((await cli(candidate)).eligible, null)
  assert.match(await page.run(() => document.body.innerText), /ticket · Unknown/)
  assert.doesNotMatch(await page.run(() => document.body.innerText), /Eligible/)
  await refresh('r17', nowMs, true)
  await compareTicket(page, candidate)
  assert.match(await page.run(() => document.body.innerText), /Eligible/)
  const wrong = ticketData(candidate)
  wrong.scope = { ...scope, project: 'foreign' }
  await page.run(frame => kit.refresh(frame), wrong)
  assert.doesNotMatch(await page.run(() => document.body.innerText), /Eligible|#42/)
  await page.run(frame => kit.refresh(frame), ticketData(held()))
}

async function passive(browser: Browser) {
  const { host } = savedHost(1440)
  const page = await openPage(browser, 1440)
  try {
    await page.run(mount, { ...host, connected: false }, false)
    assert.deepEqual(browser.refused, [])
    for (const count of [0, 1, 3, 10, 50]) {
      await page.run(() => { kit.clock(0); kit.clients = [] })
      // Bound each driver call. All viewers stay mounted together across the same clock jump.
      const batch = 5
      for (let index = 0; index < count; index += batch) {
        const size = Math.min(batch, count - index)
        assert.equal(await page.run(total => {
          for (let i = 0; i < total; i++) {
            const root = document.body.appendChild(document.createElement('div'))
            root.style.cssText = 'width:100vw;height:100vh;contain:strict'
            kit.clients.push({ root, viewer: kit.start(root) })
          }
          return kit.clients.slice(-total).filter(({ root }) => root.querySelector('main [aria-label^="#42 "]')).length
        }, size), size)
      }
      const loaded = await page.run(async () => {
        kit.clock(300_000)
        await fetch('/github/scheduled').catch(() => {})
        return kit.clients.filter(({ root }) => root.isConnected && root.querySelector('#state')?.textContent?.includes('Held')).length
      })
      assert.equal(loaded, count)
      for (let index = 0; index < count; index += batch) {
        await page.run((offset, size) => {
          for (const { root } of kit.clients.slice(offset, offset + size)) {
            root.querySelector('details')!.open = true
            Array.from(root.querySelectorAll('button')).find(button => button.textContent === 'Reload')!.click()
          }
        }, index, batch)
      }
      const result = await page.run(async () => {
        const reloaded = kit.clients.filter(({ root }) => root.querySelector('main [aria-label^="#42 "]') &&
          root.querySelector('#state')?.textContent?.includes('Unknown · stale sample')).length
        for (const { viewer } of kit.clients) viewer.dispose()
        const empty = kit.clients.every(({ root }) => root.childElementCount === 0)
        for (const { root } of kit.clients.splice(0)) root.remove()
        await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
        return { reloaded, empty }
      })
      assert.deepEqual(result, { reloaded: count, empty: true })
      assert.deepEqual(browser.refused.splice(0), [address + 'github/scheduled'])
    }
  } finally { await page.close() }
}

async function revoke(page: Page) {
  assert.deepEqual(await page.run(() => {
    const old = document.querySelector<HTMLElement>('#viewer')!
    kit.viewer.replaceScope({
      actor: 'visitor', account: 'backup', project: 'another', repository: 'unavailable', grantRevision: 'expired',
    })
    const revived = kit.viewer.back(), late = kit.last()
    kit.viewer.dispose()
    return [revived, late, old.innerText]
  }), [false, false, ''])
}

async function capture(page: Page, width: number, design: string, revision: string, view: 'List' | 'Kanban' = 'List') {
  const seen = await page.run(() => ({
    url: location.href, width: innerWidth, height: innerHeight, design: document.querySelector<HTMLElement>('#viewer')!.dataset.design,
    revision: document.querySelector<HTMLElement>('#viewer')?.dataset.activity ?? document.querySelector('#state')?.textContent?.split(' · ')[0],
    view: document.querySelector('.aiur-build [role=tabpanel]')?.getAttribute('aria-label') ?? document.querySelector('main h1')?.textContent,
  }))
  await page.run(() => document.fonts.ready.then(() => true))
  const png = Buffer.from(await page.picture(), 'base64')
  const sha256 = createHash('sha256').update(png).digest('hex')
  function matches(value: typeof seen) {
    return value.url === address + 'build' && value.width === width && value.view === view
      && value.design === design && value.revision === revision
  }
  assert.equal(matches(seen), true, JSON.stringify(seen))
  assert.equal(matches({ ...seen, url: address }), false)
  assert.equal(matches({ ...seen, design: design.replace('/6/', '/7/') }), false)
  assert.equal(matches({ ...seen, design: '/boards/B/6/desktop' }), false)
  assert.equal(matches({ ...seen, revision: 'old' }), false)
  const folder = process.env.AIUR_DASHBOARD_CAPTURES
  if (folder) {
    const name = join(folder, (view === 'List' ? 'build-' : 'kanban-') + width + '-' + revision)
    writeFileSync(name + '.png', png, { flag: 'wx' })
    const base = 'https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/docs/design/build-kanban/'
    const reference = view === 'Kanban' ? base + (width === 390 ? 'build-home-phone.png' : 'build-home.png') : undefined
    const record = { ...seen, reference, sha256, simulated: true, visualApproval: 'pending' }
    writeFileSync(name + '.json', JSON.stringify(record) + '\n', { flag: 'wx' })
  }
}

// Positive control. The same interceptor must notice an attempted read on the invented host.
async function probeReads(browser: Browser) {
  const probe = await openPage(browser, 390)
  try {
    await probe.run(async () => {
      await fetch('/github/pulls').catch(() => {})
      await fetch('/github/graphql', { method: 'POST' }).catch(() => {})
    })
    assert.deepEqual(browser.refused.splice(0), [address + 'github/pulls', address + 'github/graphql'])
  } finally { await probe.close() }
}

type Comparison = (browser: Browser) => Promise<void>
const comparisons: [string, Comparison][] = [
  ['saved rail follows the account across desktop and phone layouts', rememberRail],
  ['390px fresh host recovers a lost answer, matches the CLI and opens the graph by keyboard', browser => example(browser, 390)],
  ['1440px fresh host recovers a lost answer, matches the CLI and opens the graph by keyboard', browser => example(browser, 1440)],
  ['zero through 50 disconnected viewers add no GitHub reads on reload', passive],
  ['the dashboard interceptor blocks deliberate pulls and GraphQL requests', probeReads],
]

async function check(browser: Browser, compare: Comparison) {
  // Each comparison owns its pages and any unexpected reads, even on a failed assertion.
  try { await compare(browser) }
  finally { assert.deepEqual(browser.refused.splice(0), []) }
}

/** Compare local snapshots, CLI and browser controls in simulated, isolated hosts. This cannot certify a deployment. */
export async function compareDashboard() {
  const browser = await startBrowser(files())
  try {
    for (const [, compare] of comparisons) await check(browser, compare)
  } finally { await browser.close() }
}

// Start only for browser checks. A failed start cleans up itself and rejects every selected check.
let shared: Promise<Browser> | undefined
after(async () => {
  const browser = await shared?.catch(() => undefined)
  await browser?.close()
})
for (const [name, compare] of comparisons) test(name, async () => {
  shared ??= startBrowser(files())
  await check(await shared, compare)
})
