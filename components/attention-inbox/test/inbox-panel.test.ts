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
  // A whole review is bound to its project, so Request reads and saves one only for the named project.
  const authority: Authority = {
    project,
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
  /** A creator review of two cards. It has no option to choose. */
  function openReview(object: string, revision = 1) {
    const result = request.open(authority, {
      request_id: object, key: 'ask-' + object + '-' + revision, revision, responder: { user: 'person' },
      question: 'private question', options: [], evidenceHash: 'mock-' + revision, blocking: true,
      requiredEffect: { step: 'design', reason: 'reserved choice' },
      review: { mode: 'multiple', cards: [{ id: 'short', label: 'Short' }, { id: 'long', label: 'Long' }] },
    })
    assert.ok(typeof result === 'object')
  }
  const writer = (actor: string): ResponseAuthority => ({
    project,
    transact(_, decide) {
      if (!status.visible) return 'forbidden'
      if (!status.online) return 'unavailable'
      return decide(saved.questions, { kind: 'user', id: actor })
    },
  })
  function respond(object: string, revision = 1, actor = 'person') {
    return commands.respond(writer(actor), { request_id: object, revision, choice: 'approve', key: 'reply-' + object + '-' + revision })
  }
  /** Answer exactly the review that this person sees. */
  function review(object: string, revision = 1) {
    const shown = request.read(authority, object, revision)
    if (typeof shown === 'string') return shown
    return commands.review(writer('person'), { request_id: object, revision, key: 'reply-' + object + '-' + revision, optionsHash: shown.optionsHash,
      review: { likes: [{ id: 'long' }], dislikes: [], reviewAgain: false, verdict: 'approve', primary: 'long' } })
  }
  function assign(link: CaseLink, actor = 'person') {
    return takeCase({ link, key: 'take' }, {
      notify: notice => spool.push(notice.receipt),
      transact(_, decide) {
        const current = request.read(authority, link.object)
        if (typeof current === 'string') return 'unavailable'
        return decide(saved.assignments, { actor, allowed: id => id === actor,
          current: { ...requestLink(current.request_id, current.revision), open: !current.command && !current.reviewCommand } })
      },
    })
  }
  function revoke(kind: 'project' | 'chat') {
    if (kind === 'project') status.visible = false
    else status.channel = false
    for (const drop of grants) drop()
  }
  return { saved, status, authority, reads, grants, spool, open, openReview, respond, review, assign, revoke }
}
type Machine = ReturnType<typeof machine>

// Simulate a single authorized owner read. Project only matching decision references
// for the previous panel, never the choice, question, private evidence or retry key.
// `retired` has the command of each decision, and null for a card that was replaced without one.
function requestPage(host: Machine, previous: Row[], retired: Map<string, string | null>): CasePage | 'forbidden' {
  const replaced: [old: string, current: string][] = []
  const page = request.list({
    project,
    transact(permission, decide) {
      return host.authority.transact(permission, (owner, ...session) => {
        // Request reads both revisions from this same snapshot. It answers nothing for a damaged or lost decision.
        const snapshot: Authority = { project, transact: (_, read) => read(owner, ...session) }
        for (const { link } of previous) {
          if (link.source !== 'requests' || link.project !== project) continue
          const exact = request.read(snapshot, link.object, link.revision)
          if (typeof exact === 'string' || exact.request_id !== link.object || exact.revision !== link.revision) continue
          const decision = exact.command ?? exact.reviewCommand
          if (decision?.command_id) retired.set(key(link), decision.command_id)
          if (decision) continue
          const current = request.read(snapshot, link.object)
          if (typeof current === 'string' || current.request_id !== link.object || current.revision <= link.revision) continue
          // Nobody can answer the old revision any more. An answer to the current one is not an answer to it.
          if (current.command ?? current.reviewCommand) retired.set(key(link), null)
          else replaced.push([key(link), key(requestLink(link.object, current.revision))])
        }
        return decide(owner, ...session)
      })
    },
  }, { limit: host.status.pageSize })
  if (page === 'forbidden') return page
  if (typeof page === 'string') return { complete: false, items: [] }
  const items = page.items.map(item => ({ ...requestLink(item.request_id, item.revision), createdMs: item.createdMs, open: true }))
  // A cut page can miss the current revision. The old card then still stands for the open request.
  const listed = new Set(items.map(key))
  for (const [old, current] of replaced) if (listed.has(current)) retired.set(old, null)
  return { complete: page.coverage.complete && !page.next, items }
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
  const retired = new Map<string, string | null>()
  const previous = before?.rows ?? []
  function retain(source: CaseLink['source'], page: CasePage | 'forbidden'): CasePage | 'forbidden' {
    if (page === 'forbidden') return page
    const seen = new Set(page.items.map(key))
    const items = [...page.items]
    for (const { link, ageMs } of previous) {
      if (link.source !== source || seen.has(key(link)) || retired.has(key(link))) continue
      items.push({ ...link, open: true, createdMs: ageMs === null ? null : before!.at - ageMs })
    }
    return { items, complete: page.complete && items.length === page.items.length }
  }
  const cases = inbox({ projects: [project], sources: ['requests','incidents'], nowMs: status.now, limit }, {
    requests: () => retain('requests', requestPage(host, previous, retired)),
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
  return permitted(host, { rows, gaps: cases.gaps, chat, at: status.now, decisions: [...retired.values()].flatMap(command => command ?? []) })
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
    review(link: CaseLink) {
      if (link.source !== 'requests' || !view?.rows.some(row => key(row.link) === key(link))) return 'forbidden'
      return host.review(link.object, link.revision)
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

const objects = (view?: View) => view?.rows.filter(({ link }) => link.source === 'requests').map(({ link }) => link.object + '@' + link.revision).sort()
const gap = (source: CaseLink['source']) => ({ kind: 'source', project, source })
/** What a person can still act on. Only the panel that was open before also reports the decisions. */
const shown = (view?: View) => view && { rows: view.rows, gaps: view.gaps, chat: view.chat }

for (const cut of ['unavailable', 'longer than a page']) test(`an answered review retires with an ordinary answer while the incident list is ${cut}`, () => {
  const a = machine()
  // An incident page has 200 rows, so this list ends with a next page although every request fits.
  if (cut !== 'unavailable') for (let i = 0; i < 201; i++) failure(a, 'outage ' + i, 'worker ' + i)
  a.open('A')
  a.openReview('B')
  a.open('C')
  a.openReview('D')
  const clients = [panel(a), panel(a)], late = panel(a)
  for (const client of [...clients, late]) assert.deepEqual(objects(client.refresh()), ['A@1', 'B@1', 'C@1', 'D@1'])
  const answer = clients[0].answer(requestLink('A')), review = clients[0].review(requestLink('B'))
  assert.ok(typeof answer === 'object' && typeof review === 'object')
  assert.deepEqual(clients[1].review(requestLink('B')), review)
  assert.equal(clients[0].answer(requestLink('D')), 'invalid')
  // An answered review needs no handler any more.
  assert.deepEqual([a.assign(requestLink('B')), typeof a.assign(requestLink('D'))], ['stale', 'object'])
  a.status.alerts = cut !== 'unavailable'
  for (const client of clients) {
    const partial = client.refresh()
    assert.deepEqual([objects(partial), partial?.gaps], [['C@1', 'D@1'], [gap('incidents')]])
    assert.deepEqual(new Set(partial?.decisions), new Set([answer.command_id, review.command_id]))
    // Each decision is reported once, and its private content never.
    assert.equal(partial?.decisions.length, 2)
    assert.ok(!/private|approve|likes|reply-|Long/.test(JSON.stringify(partial)))
    for (let i = 0; i < 2; i++) assert.deepEqual([objects(client.refresh()), client.paint()?.decisions], [['C@1', 'D@1'], []])
    assert.equal(client.review(requestLink('B')), 'forbidden')
  }

  // The next revision replaces nothing that is still open. A panel that was away during all this finds the same.
  a.openReview('B', 2)
  for (const owed of [2, 0]) {
    const fresh = panel(a), expected = fresh.refresh()
    assert.deepEqual(objects(expected), ['B@2', 'C@1', 'D@1'])
    for (const client of clients) assert.deepEqual(shown(client.refresh()), shown(expected))
    const caught = late.refresh()
    assert.deepEqual([shown(caught), caught?.decisions.length], [shown(expected), owed])
    fresh.close()
    a.status.alerts = true
  }
  for (const client of [...clients, late]) client.close()

  // The stores are closed and opened again.
  const b = restart(a), recovered = panel(b), view = recovered.refresh()
  assert.deepEqual([objects(view), view?.decisions], [['B@2', 'C@1', 'D@1'], []])
  const second = recovered.review(requestLink('B', 2))
  assert.ok(typeof second === 'object' && second.command_id !== review.command_id)
  assert.deepEqual([objects(recovered.refresh()), recovered.paint()?.decisions], [['C@1', 'D@1'], [second.command_id]])
  const last = panel(b)
  assert.deepEqual(shown(last.refresh()), shown(recovered.refresh()))
  for (const client of [recovered, last]) client.close()
})

test('a decision that Request cannot read back retires nothing', () => {
  type Entry = NonNullable<ReturnType<Project['history']['get']>>[number]
  const damage: [string, (owner: Project, ordinary: Entry, review: Entry) => void, kept: string[], gaps: string[]][] = [
    ['nothing is missing', () => {}, [], []],
    ['a gap in the history', owner => { owner.gaps.push('partial history') }, ['A@1', 'B@1'], ['requests']],
    ['both commands are lost, and their receipts remain', (_, ordinary, review) => { delete ordinary.command; delete review.reviewCommand }, ['A@1', 'B@1'], []],
    ['both histories are lost', owner => { owner.history.clear() }, ['A@1', 'B@1'], ['requests']],
    ['neither command has an identity', (_, ordinary, review) => { ordinary.command!.command_id = ''; review.reviewCommand!.command_id = '' }, ['A@1', 'B@1'], ['requests']],
    ['the review is no longer the one that was answered', (_, __, review) => { review.input.evidenceHash = 'other' }, ['B@1'], []],
    ['another person is in the review', (_, __, review) => { review.reviewCommand!.responder = 'stranger' }, ['B@1'], []],
  ]
  for (const [name, act, kept, gaps] of damage) for (const alerts of [true, false]) {
    const host = machine(), client = panel(host), owner = host.saved.questions
    host.open('A')
    host.openReview('B')
    client.refresh()
    assert.ok(typeof client.answer(requestLink('A')) === 'object' && typeof client.review(requestLink('B')) === 'object')
    const saved = structuredClone(owner)
    act(owner, owner.history.get('A')![0], owner.history.get('B')![0])
    host.status.alerts = alerts
    const all = [...alerts ? [] : [gap('incidents')], ...gaps.map(source => gap(source as CaseLink['source']))]
    for (let i = 0; i < 2; i++) {
      const view = client.refresh()
      assert.deepEqual([objects(view), view?.gaps], [kept, all], name)
      assert.equal(view?.decisions.length, i ? 0 : 2 - kept.length, name)
    }
    // With the fact back, the rest retires once.
    host.saved.questions = saved
    const view = client.refresh()
    assert.deepEqual([objects(view), view?.decisions.length], [[], kept.length], name)
    assert.deepEqual(client.refresh()?.decisions, [])
    client.close()
  }

  // An incident with the same name as an answered request is another case.
  const named = machine(), twin = { ...requestLink('A'), source: 'incidents' as const }
  named.open('A')
  assert.ok(typeof named.respond('A') === 'object')
  named.status.alerts = false
  const before: View = { rows: [{ link: twin, ageMs: null, handler: null }], gaps: [], at: 100, chat: { count: 0, rows: [], gaps: [] }, decisions: [] }
  const after = restoreCases(named, before)
  assert.deepEqual([after?.rows.map(({ link }) => link), after?.decisions], [[twin], []])

  // An answer to one revision says nothing about another one, and a row in the wrong place confirms neither.
  for (const wrong of ['nothing', 'the next revision', 'another request']) {
    const host = machine(), client = panel(host)
    host.openReview('B')
    host.open('A')
    client.refresh()
    host.openReview('B', 2)
    host.open('A', 2)
    assert.ok(typeof host.review('B', 2) === 'object' && typeof host.respond('A', 2) === 'object')
    host.open('X')
    host.openReview('Y')
    assert.ok(typeof host.respond('X') === 'object' && typeof host.review('Y') === 'object')
    const { history } = host.saved.questions
    for (const [object, other] of [['A', 'X'], ['B', 'Y']]) {
      const rows = history.get(object)!
      if (wrong !== 'nothing') rows[0] = wrong === 'another request' ? history.get(other)![0] : rows[1]
    }
    const view = client.refresh(), replaced = wrong === 'nothing'
    assert.deepEqual([objects(view), view?.gaps, view?.decisions], [replaced ? [] : ['A@1', 'B@1'], replaced ? [] : [gap('requests')], []], wrong)
    client.close()
  }
})

test('a request replaced without an answer leaves an open panel, which then shows what a fresh one does', () => {
  let host = machine(), client = panel(host)
  for (const object of ['A', 'C', 'E']) host.open(object)
  for (const object of ['B', 'D', 'F']) host.openReview(object)
  const late = panel(host)
  for (const open of [client, late]) assert.equal(objects(open.refresh())?.length, 6)
  // A and B are replaced. C and D get their answer first. E and F are replaced twice, and only the last revision is answered.
  const answers = [host.respond('C'), host.review('D')].map(answer => typeof answer === 'object' && answer.command_id)
  for (const object of ['A', 'C', 'E']) host.open(object, 2)
  for (const object of ['B', 'D', 'F']) host.openReview(object, 2)
  host.open('E', 3)
  host.openReview('F', 3)
  assert.ok(typeof host.respond('E', 3) === 'object' && typeof host.review('F', 3) === 'object')
  assert.deepEqual([host.respond('A'), host.review('B'), host.respond('E', 2), host.review('F', 2)], ['stale', 'stale', 'stale', 'stale'])

  const fresh = panel(host), expected = fresh.refresh(), view = client.refresh()
  assert.deepEqual([objects(expected), expected?.gaps], [['A@2', 'B@2', 'C@2', 'D@2'], []])
  assert.deepEqual(shown(view), shown(expected))
  // Only the real answers are reported, and only once. Nobody answered A, B, E or F at the revision that this panel had.
  assert.deepEqual([new Set(view?.decisions), view?.decisions.length], [new Set(answers), 2])
  assert.deepEqual([shown(client.refresh()), client.paint()?.decisions], [shown(expected), []])
  host.status.alerts = false
  const partial = late.refresh()
  assert.deepEqual([objects(partial), partial?.gaps, partial?.decisions.length], [objects(expected), [gap('incidents')], 2])
  host.status.alerts = true
  for (const open of [client, late, fresh]) open.close()
  host = restart(host)
  client = panel(host)
  assert.deepEqual(shown(client.refresh()), shown(expected))
  client.close()
})

test('two snapshots can miss an answer between them. The panel reads both revisions from one', () => {
  const host = machine(), client = panel(host)
  host.open('A')
  host.openReview('B')
  client.refresh()
  const before = ['A', 'B'].map(object => request.read(host.authority, object, 1))
  const answers = [host.respond('A'), host.review('B')].map(answer => typeof answer === 'object' && answer.command_id)
  host.open('A', 2)
  host.openReview('B', 2)
  const after = ['A', 'B'].map(object => request.read(host.authority, object))
  // Together these reads look like a replacement without an answer.
  assert.ok(before.every(row => typeof row === 'object' && !row.command && !row.reviewCommand))
  assert.ok(after.every(row => typeof row === 'object' && row.revision === 2))
  const reads = host.reads.requests, view = client.refresh()
  assert.deepEqual([objects(view), view?.gaps, new Set(view?.decisions)], [['A@2', 'B@2'], [], new Set(answers)])
  assert.equal(host.reads.requests - reads, 1)
  client.close()
})

test('the old card stays while Request cannot prove that it was replaced without an answer', () => {
  /** Lose what was saved for the answer to revision 1. Its opening stays. */
  const lose = (owner: Project, ...stores: ('receipts' | 'notifications')[]) => {
    for (const object of ['A', 'B']) {
      const entry = owner.history.get(object)![0]
      delete entry.command
      delete entry.reviewCommand
      for (const store of stores) for (const [id, row] of owner[store])
        if (row.request_id === object && row.revision === 1 && row.receipt !== entry.receipt.receipt) owner[store].delete(id)
    }
  }
  const old = ['A@1', 'B@1'], both = ['A@1', 'A@2', 'B@1', 'B@2']
  type Doubt = [string, answered: boolean, (host: Machine) => void, rows: string[]]
  const doubts: Doubt[] = [
    ['a gap in the history', false, host => { host.saved.questions.gaps.push('partial history') }, both],
    ['no answer from Request', false, host => { host.status.online = false }, old],
    ['a cut page without the current revisions', false, host => { host.open('0'); host.status.pageSize = 1 }, ['0@1', ...old]],
    ['a lost answer with its receipt and notice', true, host => lose(host.saved.questions), both],
    ['a lost answer with its receipt', true, host => lose(host.saved.questions, 'notifications'), both],
    ['a lost answer with its notice', true, host => lose(host.saved.questions, 'receipts'), both],
    ['an answer without an identity', true, host => {
      const { history } = host.saved.questions
      history.get('A')![0].command!.command_id = ''
      history.get('B')![0].reviewCommand!.command_id = ''
    }, both],
    ['lost histories', false, host => { host.saved.questions.history.clear() }, old],
    ['a lost answer to the current revision', false, host => {
      assert.ok(typeof host.respond('A', 2) === 'object' && typeof host.review('B', 2) === 'object')
      for (const object of ['A', 'B']) { const entry = host.saved.questions.history.get(object)![1]; delete entry.command; delete entry.reviewCommand }
    }, both],
    ...[false, true].map((settled): Doubt => [`another ${settled ? 'answered' : 'open'} request in the place of the current one`, false, host => {
      host.open('X')
      host.open('X', 2)
      host.openReview('Y')
      host.openReview('Y', 2)
      if (settled) assert.ok(typeof host.respond('X', 2) === 'object' && typeof host.review('Y', 2) === 'object')
      const { history } = host.saved.questions
      for (const [object, other] of [['A', 'X'], ['B', 'Y']]) history.get(object)![1] = history.get(other)![1]
    }, old]),
  ]
  for (const [name, answered, act, rows] of doubts) {
    const host = machine(), client = panel(host)
    host.open('A')
    host.openReview('B')
    client.refresh()
    if (answered) assert.ok(typeof host.respond('A') === 'object' && typeof host.review('B') === 'object')
    host.open('A', 2)
    host.openReview('B', 2)
    act(host)
    for (let i = 0; i < 2; i++) {
      const view = client.refresh()
      assert.deepEqual([objects(view), view?.decisions], [rows, []], name)
      assert.ok(view?.gaps.some(row => row.kind === 'source' && row.source === 'requests'), name)
    }
    client.close()
  }

  // An older answered revision in the place of the current one proves no newer one.
  const mixed = machine(), seen = panel(mixed)
  mixed.open('A')
  assert.ok(typeof mixed.respond('A') === 'object')
  mixed.open('A', 2)
  assert.deepEqual(objects(seen.refresh()), ['A@2'])
  mixed.open('A', 3)
  const saved = mixed.saved.questions.history.get('A')!
  saved[2] = saved[0]
  const doubtful = seen.refresh()
  assert.deepEqual([objects(doubtful), doubtful?.gaps, doubtful?.decisions], [['A@2'], [gap('requests')], []])
  seen.close()

  // An answered copy of the same revision in that place is no newer one either. Its receipt and its notice are gone.
  const same = machine(), watching = panel(same)
  same.open('A')
  watching.refresh()
  const { history, receipts, notifications } = same.saved.questions
  const unanswered = structuredClone(history.get('A')![0])
  assert.ok(typeof same.respond('A') === 'object')
  history.set('A', [unanswered, history.get('A')![0]])
  for (const store of [receipts, notifications]) for (const [id, row] of store)
    if (row.receipt !== unanswered.receipt.receipt) store.delete(id)
  const copied = watching.refresh()
  assert.deepEqual([objects(copied), copied?.gaps, copied?.decisions], [['A@1'], [gap('requests')], []])
  watching.close()

  // The name of a request says nothing about its project. Only the cards of this one are compared.
  const other = machine(), far = { ...requestLink('A'), project: 'neighbor' }
  other.open('A')
  other.open('A', 2)
  const view = restoreCases(other, { rows: [{ link: far, ageMs: null, handler: null }], gaps: [], at: 100, chat: { count: 0, rows: [], gaps: [] }, decisions: [] })
  assert.deepEqual([objects(view), view?.gaps, view?.decisions], [['A@2'], [gap('requests')], []])

  // Known limit: if the answer, its receipt and its notice are all gone without a gap, nothing is left that could raise a doubt.
  const host = machine(), client = panel(host)
  host.open('A')
  host.openReview('B')
  client.refresh()
  assert.ok(typeof host.respond('A') === 'object' && typeof host.review('B') === 'object')
  host.open('A', 2)
  host.openReview('B', 2)
  lose(host.saved.questions, 'receipts', 'notifications')
  const blind = client.refresh()
  assert.deepEqual([objects(blind), blind?.gaps, blind?.decisions], [['A@2', 'B@2'], [], []])
  client.close()
})

// Unlike a cut page, Request lists the current revision here. Only the panel's own limit hides it, and no stale card fills the view.
for (const kind of ['open', 'openReview'] as const) test(`a full panel drops a replaced card and shows its new revision once there is space (${kind})`, () => {
  const host = machine(), client = panel(host)
  const rest = Array.from({ length: limit - 1 }, (_, i) => 'R' + String(i + 1).padStart(3, '0'))
  host[kind]('R000')
  for (const object of rest) host.open(object)
  assert.deepEqual([client.refresh()?.rows.length, client.paint()?.gaps], [limit, []])
  // A new request comes first on Request's page, so the page cuts off R511. The panel keeps that card and has one row too many.
  host.status.now++
  host.open('A')
  host.status.now++
  host[kind]('R000', 2)
  const page = request.list(host.authority, { limit })
  assert.ok(typeof page === 'object' && page.next && page.items.some(row => row.request_id === 'R000' && row.revision === 2))
  for (let i = 0; i < 2; i++) {
    const full = client.refresh()
    assert.deepEqual(objects(full), ['A', ...rest].map(object => object + '@1'))
    assert.deepEqual([full?.gaps, full?.decisions], [[gap('requests'), { kind: 'more' }], []])
  }

  const answer = client.answer(requestLink('R001'))
  assert.ok(typeof answer === 'object')
  const next = client.refresh()
  assert.deepEqual(objects(next), ['A@1', 'R000@2', ...rest.slice(1).map(object => object + '@1')])
  // The only decision is the answer that made the space.
  assert.deepEqual([next?.gaps, next?.decisions], [[], [answer.command_id]])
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
