import assert from 'node:assert/strict'
import test from 'node:test'
import { deserialize, serialize } from 'node:v8'
import { step, start, type Action, type State } from '../../../docs/formal/BO-36/case.mts'
import { request, type Authority, type Project } from '../../request/request-service/open.ts'
import { request as commands, type ResponseAuthority } from '../../request/request-service/respond.ts'
import { recordSignal } from '../../incident-alerts/src/signal.ts'
import { applyRecovery, type RecoveryState } from '../../incident-alerts/src/recovery.ts'
import { readOpen } from '../../incident-alerts/src/open.ts'
import { inbox, type CaseLink, type CasePage } from '../src/inbox.ts'
import { takeCase, type Assignment } from '../src/assignment.ts'
import { previewUnread } from '../src/preview.ts'

const project = 'studio'
const limit = 512
const requestLink = (object: string, revision = 1): CaseLink => ({ project, source: 'requests', object, revision })
const key = (link: CaseLink) => JSON.stringify([link.project, link.source, link.object, link.revision])
type Listing = Exclude<ReturnType<typeof inbox>, 'denied'>
type Row = Listing['rows'][number] & { handler: string | null }
type View = { rows: Row[], gaps: Listing['gaps'], at: number, chat: ReturnType<typeof previewUnread>, decisions: string[] }

// One authorized project. These three stores survive a machine loss. Grants, the clock,
// batch listings and immediate revocation notices are simulated. No Executor runs.
function records() {
  const questions: Project = { history: new Map(), receipts: new Map(), notifications: new Map(), gaps: [] }
  const incidents: RecoveryState = { episodes: new Map(), seen: new Map(), deployments: new Map() }
  return { questions, incidents, assignments: new Map<string, Assignment>() }
}

function machine(saved = records(), status = { now: 100, online: true, alerts: true, visible: true, channel: true, pageSize: limit }) {
  const reads = { requests: 0, incidents: 0, assignments: 0, chat: 0 }
  const grants = new Set<() => void>()
  const spool: string[] = []
  const authority: Authority = {
    transact(permission, decide) {
      if (!status.visible) return 'forbidden'
      if (permission === 'request:read') reads.requests++
      if (!status.online) return 'unavailable'
      return decide(saved.questions, 'person', status.now, { kind: 'user', id: 'person' })
    },
  }
  function open(object: string, revision = 1) {
    const result = request.open(authority, {
      request_id: object, key: 'ask-' + object + '-' + revision, revision, responder: { user: 'person' },
      question: 'private question', options: ['approve', 'decline'], evidenceHash: 'mock-' + revision,
      blocking: true, requiredEffect: { step: 'design', reason: 'reserved choice' },
    })
    assert.ok(typeof result === 'object')
  }
  function respond(object: string, revision = 1, actor = 'person') {
    const writer: ResponseAuthority = {
      transact(_, decide) {
        if (!status.visible) return 'forbidden'
        if (!status.online) return 'unavailable'
        return decide(saved.questions, { kind: 'user', id: actor })
      },
    }
    return commands.respond(writer, { request_id: object, revision, choice: 'approve', key: 'reply-' + object + '-' + revision })
  }
  function assign(link: CaseLink, actor = 'person') {
    return takeCase({ link, key: 'take' }, {
      notify: notice => spool.push(notice.receipt),
      transact(_, decide) {
        const current = request.read(authority, link.object)
        if (typeof current === 'string') return 'unavailable'
        return decide(saved.assignments, { actor, allowed: id => id === actor,
          current: { ...requestLink(current.request_id, current.revision), open: !current.command } })
      },
    })
  }
  function revoke(kind: 'project' | 'chat') {
    if (kind === 'project') status.visible = false
    else status.channel = false
    for (const drop of grants) drop()
  }
  return { saved, status, authority, reads, grants, spool, open, respond, assign, revoke }
}
type Machine = ReturnType<typeof machine>

// Simulate a single authorized owner read. Project only matching decision references
// for the previous panel, never the choice, question, private evidence or retry key.
function requestPage(host: Machine, previous: Row[], confirmed: Map<string, string>): CasePage | 'forbidden' {
  const page = request.list({
    transact(permission, decide) {
      return host.authority.transact(permission, (owner, ...session) => {
        if (!owner.gaps.length) for (const { link } of previous) {
          if (link.source !== 'requests' || link.project !== project) continue
          const entry = owner.history.get(link.object)?.[link.revision - 1]
          if (entry?.input.request_id === link.object && entry.input.revision === link.revision &&
              entry.command?.command_id) confirmed.set(key(link), entry.command.command_id)
        }
        return decide(owner, ...session)
      })
    },
  }, { limit: host.status.pageSize })
  if (page === 'forbidden') return page
  if (typeof page === 'string') return { complete: false, items: [] }
  return { complete: page.coverage.complete && !page.next, items: page.items.map(item => ({
    ...requestLink(item.request_id, item.revision), createdMs: item.createdMs, open: true,
  })) }
}

// An episode opens once. Only retained owner evidence of its closure retires an old card.
function incidentPage(host: Machine, previous: Row[]): CasePage | 'forbidden' {
  const items: CasePage['items'][number][] = []
  const page = readOpen({ projects: [project], after: null, limit: Math.min(host.status.pageSize, 200) }, {
    allowed: id => id === project && host.status.visible,
    read(select) {
      host.reads.incidents++
      if (!host.status.alerts) throw Error('unavailable')
      const owner = host.saved.incidents
      for (const { link } of previous) {
        if (link.source !== 'incidents' || link.project !== project) continue
        const episode = owner.seen.get(link.object)?.episode
        if (episode?.id === link.object && !episode.active) items.push({ ...link, open: false, createdMs: null })
      }
      return select(owner)
    },
  })
  if (page === 'denied') return 'forbidden'
  if (typeof page === 'string') return { complete: false, items: [] }
  for (const row of page.rows) items.push({
    project: row.project, source: 'incidents', object: row.episode, revision: 1, createdMs: null, open: true,
  })
  return { complete: page.next === null, items }
}

// Simulate one batch read of current routing receipts for this authorized page.
function handlers(host: Machine, rows: Listing['rows']) {
  const result = new Map<string, string>()
  host.reads.assignments++
  for (const { link } of rows) {
    const saved = host.saved.assignments.get(key(link))
    if (saved?.receipt && key(saved.link) === key(link)) result.set(key(link), saved.handler)
  }
  return result
}

/** Render a bounded, non-consuming snapshot under the current grant. Silence cannot close a case. */
export function restoreCases(host: Machine, before?: View): View | undefined {
  const { status, reads } = host
  if (!status.visible) return
  const confirmed = new Map<string, string>()
  const previous = before?.rows ?? []
  function retain(source: CaseLink['source'], page: CasePage | 'forbidden'): CasePage | 'forbidden' {
    if (page === 'forbidden') return page
    const seen = new Set(page.items.map(key))
    const items = [...page.items]
    for (const { link, ageMs } of previous) {
      if (link.source !== source || seen.has(key(link)) || confirmed.has(key(link))) continue
      items.push({ ...link, open: true, createdMs: ageMs === null ? null : before!.at - ageMs })
    }
    return { items, complete: page.complete && items.length === page.items.length }
  }
  const cases = inbox({ projects: [project], sources: ['requests','incidents'], nowMs: status.now, limit }, {
    requests: () => retain('requests', requestPage(host, previous, confirmed)),
    incidents: () => retain('incidents', incidentPage(host, previous)),
  })
  if (cases === 'denied' || !status.visible) return
  const chat = previewUnread({ projects: [project], sources: { private: {
    allowed: () => status.visible && status.channel, requiresAck: false,
    preview() {
      reads.chat++
      const linked = cases.rows.some(row => key(row.link) === key(requestLink('R')))
      return { complete: true, items: linked ? [{ project, source: 'private', object: 'thread:R', revision: 1 }] : [] }
    },
  } } })
  const routes = handlers(host, cases.rows)
  const rows = cases.rows.map(row => ({ ...row, handler: routes.get(key(row.link)) ?? null }))
  return permitted(host, { rows, gaps: cases.gaps, chat, at: status.now, decisions: [...confirmed.values()] })
}

// A revocation can arrive during the last owner read, before its snapshot replaces the old one.
function permitted(host: Machine, view?: View) {
  if (!host.status.visible) return
  if (view && !host.status.channel) view.chat = { count: 0, rows: [], gaps: [] }
  return view
}

function panel(host: Machine) {
  let view: View | undefined
  function drop() { view = permitted(host, view) }
  host.grants.add(drop)
  return {
    refresh() {
      if (!host.grants.has(drop)) return
      const next = restoreCases(host, view)
      if (!host.grants.has(drop)) return
      view = next
      return structuredClone(view)
    },
    paint() { return structuredClone(view) },
    answer(link: CaseLink) {
      if (link.source !== 'requests' || !view?.rows.some(row => key(row.link) === key(link))) return 'forbidden'
      return host.respond(link.object, link.revision)
    },
    close() { host.grants.delete(drop); view = undefined },
  }
}

function restart(host: Machine) {
  assert.equal(host.grants.size, 0)
  host.spool.length = 0
  // A fresh machine still consults the same simulated grant and availability service.
  return machine(deserialize(serialize(host.saved)), host.status)
}

test('a clean panel discovers the current handler and a lost list keeps the unanswered request', () => {
  const a = machine()
  const first = panel(a)
  a.open('R')
  const assigned = a.assign(requestLink('R'), 'triage')
  assert.ok(typeof assigned === 'object')
  assert.equal(a.respond('R', 1, 'triage'), 'forbidden')
  assert.equal(first.refresh()?.rows.length, 1)
  first.close()
  assert.equal(a.spool.length, 1)
  const b = restart(a)
  const second = panel(b)
  assert.equal(second.paint(), undefined)
  assert.equal(second.refresh()?.rows[0].handler, 'triage')
  assert.equal(b.spool.length, 0)
  b.status.online = false
  const offline = second.refresh()
  assert.deepEqual(offline?.rows.map(row => row.link), [requestLink('R')])
  assert.deepEqual(offline?.gaps, [{ kind: 'source', project, source: 'requests' }])
  assert.equal(second.answer(requestLink('R')), 'unavailable')
  assert.equal(second.paint()?.rows.length, 1)
  second.close()
})

test('both panels drop revoked private links immediately. Viewing or submitting never settles a card locally', () => {
  const host = machine()
  const clients = [panel(host), panel(host)]
  host.open('R')
  const before = structuredClone(host.saved)
  for (const client of clients) {
    const view = client.refresh()
    assert.equal(view?.chat.count, 1)
    assert.equal(view?.chat.rows[0].link.object, 'thread:R')
    assert.deepEqual(view?.rows.map(row => row.link), [requestLink('R')])
    assert.deepEqual(client.refresh(), view)
    assert.equal(client.answer({ ...requestLink('R'), project: 'neighbor' }), 'forbidden')
  }
  assert.deepEqual(host.saved, before)
  assert.deepEqual(host.spool, [])
  const visitor = machine(host.saved)
  const other = panel(visitor)
  assert.equal(other.refresh()?.rows.length, 1)
  visitor.revoke('project')
  assert.equal(other.paint(), undefined)
  assert.equal(other.refresh(), undefined)
  assert.equal(other.answer(requestLink('R')), 'forbidden')
  other.close()
  assert.equal(clients[0].paint()?.rows.length, 1)
  const reads = { ...host.reads }
  host.revoke('chat')
  for (const client of clients) {
    assert.deepEqual(client.paint()?.chat, { count: 0, rows: [], gaps: [] })
    assert.equal(client.paint()?.rows.length, 1)
  }
  assert.deepEqual(host.reads, reads)
  const command = clients[0].answer(requestLink('R'))
  assert.ok(typeof command === 'object')
  assert.deepEqual(clients[1].answer(requestLink('R')), command)
  host.saved.questions.gaps.push('partial history')
  for (const client of clients) {
    assert.equal(client.paint()?.rows.length, 1)
    const partial = client.refresh()
    assert.equal(partial?.rows.length, 1)
    assert.deepEqual(partial?.gaps, [{ kind: 'source', project, source: 'requests' }])
  }
  host.saved.questions.gaps.length = 0
  for (const client of clients) {
    const settled = client.refresh()
    assert.deepEqual(settled?.decisions, [command.command_id])
    assert.deepEqual(settled?.rows, [])
    assert.deepEqual(client.refresh()?.decisions, [])
    client.close()
  }
})

for (const scope of ['project', 'chat'] as const) for (const when of ['restart', 'assignment read']) {
  test(`a ${scope} revocation survives the ${when}`, () => {
    let host = machine()
    host.open('R')
    let client = panel(host)
    assert.equal(client.refresh()?.chat.count, 1)
    if (when === 'restart') {
      client.close()
      host.revoke(scope)
      host = restart(host)
      client = panel(host)
    } else {
      const lookup = host.saved.assignments.get.bind(host.saved.assignments)
      host.saved.assignments.get = id => { host.revoke(scope); return lookup(id) }
    }
    const next = client.refresh()
    const reads = { ...host.reads }
    assert.deepEqual(client.paint(), next)
    assert.deepEqual(host.reads, reads)
    if (scope === 'project') {
      assert.equal(next, undefined)
      assert.equal(client.answer(requestLink('R')), 'forbidden')
    } else {
      assert.deepEqual(next?.chat, { count: 0, rows: [], gaps: [] })
      assert.deepEqual(next?.rows.map(row => row.link), [requestLink('R')])
      assert.equal(typeof client.answer(requestLink('R')), 'object')
    }
    client.close()
  })
}

for (const when of ['before', 'during']) test(`a panel closed ${when} refresh remains detached`, () => {
  const host = machine(), client = panel(host)
  host.open('R')
  assert.equal(client.refresh()?.chat.count, 1)
  if (when === 'before') client.close()
  else host.saved.assignments.get = () => { client.close(); return undefined }
  const reads = { ...host.reads }
  assert.equal(client.refresh(), undefined)
  host.revoke('project')
  assert.equal(client.paint(), undefined)
  if (when === 'before') assert.deepEqual(host.reads, reads)
})

const stream = { project, resource: 'workers', origin: 'monitor', topic: 'health', streamGeneration: 'one' }

function failure(host: Machine, id: string, resource = stream.resource, scope = project) {
  const result = recordSignal({ ...stream, project: scope, resource, kind: 'failure', code: 'offline', sequence: 1, eventId: id,
    run: null, owner: 'operations', nextAction: 'inspect', evidenceRef: 'private evidence' }, host.saved.incidents)
  assert.ok(typeof result === 'object')
  return result.episode
}

test('clean discovery reports both page cuts. Only the incident owner closes an episode', () => {
  const old = machine()
  old.open('A')
  old.open('B')
  const episode = failure(old, 'outage')
  assert.equal(failure(old, 'outage'), episode)
  const other = failure(old, 'service', 'gateway')
  failure(old, 'hidden', 'pool', 'neighbor')
  const host = restart(old)
  const client = panel(host)
  host.status.pageSize = 1
  const partial = client.refresh()
  assert.deepEqual(partial?.gaps, [
    { kind: 'source', project, source: 'incidents' },
    { kind: 'source', project, source: 'requests' },
  ])
  assert.equal(partial?.rows.length, 2)
  host.status.pageSize = limit
  const all = client.refresh()
  assert.deepEqual(all?.gaps, [])
  assert.deepEqual(new Set(all?.rows.map(row => row.link.object)), new Set(['A', 'B', episode, other]))
  host.status.alerts = false
  const offline = client.refresh()
  assert.deepEqual(offline?.gaps, [{ kind: 'source', project, source: 'incidents' }])
  assert.deepEqual(offline?.rows, all?.rows)
  host.status.alerts = true
  host.status.pageSize = 1
  assert.equal(client.refresh()?.rows.length, 4)
  host.status.pageSize = limit
  const event = { ...stream, kind: 'recovered', episode, code: 'offline', sequence: 2,
    eventId: 'back', evidenceRef: 'private recovery' } as const
  const review = { ...stream, authorized: true, from: 1, through: 2 }
  assert.equal(applyRecovery(event, host.saved.incidents, { ...review, authorized: false }), 'denied')
  assert.equal(client.refresh()?.rows.length, 4)
  assert.equal(typeof applyRecovery(event, host.saved.incidents, review), 'object')
  const open = client.refresh()
  assert.deepEqual(new Set(open?.rows.map(row => row.link.object)), new Set(['A', 'B', other]))
  assert.ok(!JSON.stringify(open).includes('private evidence'))
  host.revoke('project')
  assert.equal(client.paint(), undefined)
  assert.equal(client.refresh(), undefined)
  client.close()
})

test('25 answers reach both full panels once across a restart without retiring a newer revision', () => {
  const id = (n: number) => n === 4 ? 'R' : 'R' + String(n).padStart(3, '0')
  const ids = Array.from({ length: limit }, (_, i) => id(i))
  const a = machine()
  for (const object of ids) a.open(object)
  a.open('R', 2)
  a.open('R', 3)
  const first = [panel(a), panel(a)]
  for (const client of first) assert.equal(client.refresh()?.rows.length, 512)
  assert.deepEqual(a.reads, { requests: 2, incidents: 2, assignments: 2, chat: 2 })

  function batch(host: Machine, clients: typeof first, names: string[]) {
    const acceptedAt = host.status.now
    const references = new Set<string>()
    for (const object of names) {
      const result = clients[0].answer(requestLink(object, object === 'R' ? 3 : 1))
      assert.ok(typeof result === 'object')
      references.add(result.command_id)
    }
    if (names.includes('R')) host.open('R', 4)
    // One simulated refresh tick. This exercises projection latency, not a real delivery timer.
    host.status.now += 30_000
    for (const client of clients) {
      const view = client.refresh()!
      assert.ok(view.at - acceptedAt < 60_000)
      assert.equal(view.decisions.length, names.length)
      assert.deepEqual(new Set(view.decisions), references)
      assert.equal(view.rows.length, new Set(view.rows.map(row => key(row.link))).size)
      assert.deepEqual(view.gaps, [])
      const reads = { ...host.reads }
      for (let i = 0; i < 3; i++) assert.deepEqual(client.paint(), view)
      assert.deepEqual(host.reads, reads)
      assert.deepEqual(client.refresh()?.decisions, [])
    }
  }

  batch(a, first, ids.slice(0, 4))
  for (const client of first) client.close()
  const b = restart(a)
  const second = [panel(b), panel(b)]
  for (const client of second) {
    const list = client.refresh()!
    assert.equal(list.rows.length, 508)
    assert.ok(list.rows.every(row => !ids.slice(0, 4).includes(row.link.object)))
  }
  assert.equal(typeof b.assign(requestLink('R', 3), 'triage'), 'object')
  batch(b, second, ids.slice(4, 25))
  for (const client of second) client.close()
  const c = restart(b)
  const reconnected = [panel(c), panel(c)]
  for (const client of reconnected) client.refresh()
  const replay = c.respond('R', 3)
  assert.ok(typeof replay === 'object')
  const current = request.read(c.authority, 'R')
  assert.ok(typeof current === 'object' && current.revision === 4 && !current.command)
  const direct = request.list(c.authority, { limit })
  assert.ok(typeof direct === 'object')
  const expected = new Set(direct.items.map(row => key(requestLink(row.request_id, row.revision))))
  assert.equal(expected.size, 488)
  assert.ok(expected.has(key(requestLink('R', 4))))
  for (const client of reconnected) {
    const view = client.refresh()!
    assert.equal(view.decisions.length, 0)
    assert.deepEqual(new Set(view.rows.map(row => key(row.link))), expected)
    assert.equal(view.rows.find(row => row.link.object === 'R')?.handler, null)
    assert.equal(client.answer(requestLink('R', 3)), 'forbidden')
    client.close()
  }
})

test('the panel follows BO-36 through a silent owner, restart, late reply and lost access', () => {
  let model: State = start
  let host = machine()
  for (const rev of [1, 2, 3]) host.open('R', rev)
  let client = panel(host)
  function advance(action: Action) {
    const next = step(model, action)
    assert.ok(next)
    model = next.state
    return next.answer
  }
  function compare(view: View | undefined) {
    const row = view?.rows[0]
    assert.deepEqual(view ? {
      row: row ? { revision: row.link.revision, handler: row.handler } : null, gap: view.gaps.length > 0,
    } : null, model.panels.person)
  }
  const list = { do: 'list', by: 'person' } as const
  function refresh() {
    const before = host.reads.requests
    const expected = advance(list).reads
    compare(client.refresh())
    assert.equal(host.reads.requests - before, expected)
  }
  assert.equal(typeof host.assign(requestLink('R', 3)), 'object')
  advance({ do: 'take', by: 'person', revision: 3, key: 'take', saved: true })
  refresh()
  host.status.online = false
  advance({ do: 'down' })
  assert.equal(step(model, list, 'silence clears the list')?.state.panels.person?.row, null)
  refresh()
  assert.ok(client.paint()?.rows.length)
  advance({ do: 'restart', by: 'person' })
  client.close()
  host = restart(host)
  client = panel(host)
  compare(client.paint())
  refresh()
  host.status.online = true
  advance({ do: 'up' })
  refresh()
  const answer = client.answer(requestLink('R', 3))
  assert.ok(typeof answer === 'object')
  advance({ do: 'answer', by: 'person', revision: 3 })
  host.open('R', 4)
  advance({ do: 'edit' })
  refresh()
  assert.deepEqual(host.respond('R', 3), answer)
  const late = { do: 'answer arrives', by: 'person', revision: 3 } as const
  assert.equal(step(model, late, 'any answer clears the row')?.answer.is, 'removed')
  assert.equal(advance(late).is, 'other revision')
  refresh()
  host.revoke('project')
  advance({ do: 'end access' })
  compare(client.paint())
  client.close()
})
