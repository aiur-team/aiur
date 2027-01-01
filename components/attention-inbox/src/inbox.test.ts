import assert from 'node:assert/strict'
import test from 'node:test'
import { isDeepStrictEqual } from 'node:util'
import { request, type Authority, type Project } from '../../request/request-service/open.ts'
import { request as responses, type ResponseAuthority } from '../../request/request-service/respond.ts'
import { recordSignal, type Signal, type Incidents } from '../../incident-alerts/src/signal.ts'
import { inbox, type CaseLink, type CasePage } from './inbox.ts'

type Item = CasePage['items'][number]
const query = { projects: ['P'], sources: ['requests', 'incidents'], nowMs: 100, limit: 10 } as const
const R = { project: 'P', source: 'requests', object: 'R', revision: 3 } as const
const open = { ...R, open: true, createdMs: 10 }
const page = (...items: Item[]): CasePage => ({ items, complete: true })

test('A creator sees R once, the missing incident list is a gap and empty scope is denied', () => {
  const readers = { requests: () => page(open, { ...open }) }
  assert.deepEqual(inbox(query, readers), {
    rows: [{ link: R, ageMs: 90 }],
    gaps: [{ kind: 'source', project: 'P', source: 'incidents' }],
  })
  assert.equal(inbox({ ...query, projects: [] }, readers), 'denied')
})

const requests = { ...query, sources: ['requests'] } as const
const incidents = { ...query, sources: ['incidents'] } as const
const I = { ...R, source: 'incidents', object: 'I' } as const
const incident = { ...I, open: true, createdMs: 10 }
const sourceGap = { kind: 'source', project: 'P', source: 'incidents' }

test('Scope, limit and clock are checked before calling a reader', () => {
  let calls = 0
  for (const change of [
    { projects: [] }, { sources: [] }, { projects: [' '] }, { sources: ['unknown'] }, { order: 'age-guess' },
    ...[0, -1, 1.5, Infinity, NaN, 2 ** 53].map(limit => ({ limit })), { nowMs: NaN }, { nowMs: -1 },
  ]) {
    assert.equal(inbox({ ...requests, ...change } as Parameters<typeof inbox>[0], {
      requests: () => { calls++; return page(open) },
    }), 'denied')
  }
  assert.equal(calls, 0)
})

test('Scope and owner visibility are fresh on each read, including forwarded copies and counts', () => {
  let granted = true, reads = 0
  const read = () => inbox({ ...query, projects: ['P', 'P'], sources: ['incidents', 'requests', 'requests'] }, {
    requests: () => {
      reads++
      return granted ? page(open, { ...open, project: 'Q', object: 'private' }) : 'forbidden'
    },
    incidents: () => page(incident, { ...open, proven: true }),
  })
  assert.deepEqual(read(), { rows: [{ link: I, ageMs: 90 }, { link: R, ageMs: 90 }], gaps: [] })
  granted = false
  assert.deepEqual(read(), { rows: [{ link: I, ageMs: 90 }], gaps: [] })
  assert.equal(reads, 2)
  assert.equal(inbox(requests, { requests: () => 'forbidden' }), 'denied')
  assert.deepEqual(inbox(incidents, { incidents: () => page({ ...open, proven: true }) }), { rows: [], gaps: [] })
})

test('Attested copies can supply an older creation time. Unproven copies cannot change age or state', () => {
  const read = (copy: Item) => inbox(query, { requests: () => page(open), incidents: () => page(copy) })
  const copy = { ...open, createdMs: 5, question: 'private', link: 'untrusted', handler: 'other' }
  assert.deepEqual(read({ ...copy, proven: true }), { rows: [{ link: R, ageMs: 95 }], gaps: [] })
  assert.deepEqual(read(copy), { rows: [{ link: R, ageMs: 90 }], gaps: [sourceGap] })
  assert.deepEqual(read({ ...copy, open: false, revision: 4 }), { rows: [{ link: R, ageMs: 90 }], gaps: [] })
})

test('Unknown creation time sorts last. Same-time R1 precedes R2 before either page is cut', () => {
  const a = { ...open, object: 'R1' }, b = { ...open, object: 'R2' }
  const unknown = { ...open, object: 'A', createdMs: null }
  const future = { ...open, object: 'B', createdMs: 101 }
  const recent = { ...open, object: 'C', createdMs: 100 }
  for (const items of [[unknown, b, a, future, recent], [recent, future, a, b, unknown]]) {
    const readers = { requests: () => page(...items) }
    const rows = ['R1', 'R2', 'C', 'A', 'B'].map((object, i) => ({
      link: { ...R, object }, ageMs: [90, 90, 0, null, null][i],
    }))
    assert.deepEqual(inbox({ ...requests, limit: 1 }, readers), { rows: [rows[0]], gaps: [{ kind: 'more' }] })
    assert.deepEqual(inbox({ ...requests, limit: 5 }, readers), { rows, gaps: [] })
  }
})

test('One slot shows the oldest case unless the owner confirms a blocking decision and the caller opts in', () => {
  const one = { ...query, limit: 1 }
  const first = { ...one, order: 'blocking-first' } as const
  const decision = { ...open, blocking: true, createdMs: 80 }
  const older = { rows: [{ link: I, ageMs: 90 }], gaps: [{ kind: 'more' }] }
  const blocker = { rows: [{ link: R, ageMs: 20 }], gaps: [{ kind: 'more' }] }
  const copy = { ...decision, proven: true, blocking: false }
  const readers = { requests: () => page(decision, decision), incidents: () => page(copy, incident) }
  assert.deepEqual(inbox(one, readers), older)
  assert.deepEqual(inbox(first, readers), blocker)
  assert.deepEqual(inbox({ ...one, order: 'oldest-first' }, readers), older)
  assert.deepEqual(inbox(first, { requests: () => page(), incidents: () => page(incident, { ...copy, blocking: true }) }), older)
  assert.deepEqual(inbox(first, {
    requests: () => page({ ...decision, blocking: undefined }), incidents: () => page(incident, decision),
  }), { ...older, gaps: [sourceGap, ...older.gaps] })
})

test('Disputed or superseded blockers keep their conflict gap even below the limit', () => {
  const decision = { ...open, blocking: true, createdMs: 80 }
  const newer = { ...decision, revision: 4, blocking: false }
  const rows = [{ link: I, ageMs: 90 }]
  const gaps = [{ kind: 'conflict', link: R }, { kind: 'more' }]
  for (const other of [
    { ...decision, open: false }, { ...decision, blocking: false }, newer, { ...newer, open: false },
  ]) {
    for (const items of [[decision, other], [other, decision]]) {
      const readers = { requests: () => page(...items), incidents: () => page(incident) }
      assert.deepEqual(inbox({ ...query, order: 'blocking-first', limit: 1 }, readers), { rows, gaps })
    }
  }
  const readers = { requests: () => page(decision, { ...decision, blocking: false }), incidents: () => page(incident) }
  assert.deepEqual(inbox({ ...query, limit: 1 }, readers), { rows, gaps: [{ kind: 'more' }] })
})

test('A partial or damaged owner page cannot confirm priority, even when the damage follows a blocker', () => {
  const decision = { ...open, blocking: true, createdMs: 80 }
  const bad = { ...decision, object: '' }
  const malformed = { ...decision, blocking: 'yes' } as unknown as Item
  for (const owner of [{ ...page(decision), complete: false }, page(decision, bad), page(bad, decision), page(decision, malformed)]) {
    assert.deepEqual(inbox({ ...query, order: 'blocking-first' }, { requests: () => owner, incidents: () => page(incident) }), {
      rows: [{ link: I, ageMs: 90 }, { link: R, ageMs: 20 }],
      gaps: [{ kind: 'source', project: 'P', source: 'requests' }],
    })
  }
})

test('Blocking cases keep oldest, tied and unknown ages in the same order across input permutations', () => {
  const a = { ...open, object: 'A', blocking: true, createdMs: 60 }
  const b = { ...a, object: 'B' }, c = { ...a, object: 'C', createdMs: null }
  const d = { ...a, object: 'D', createdMs: 101 }, e = { ...a, object: 'E', createdMs: 50 }
  const rows = ['E', 'A', 'B', 'C', 'D', 'R'].map((object, i) =>
    ({ link: { ...R, object }, ageMs: [50, 40, 40, null, null, 90][i] }))
  for (const items of [[open, d, b, e, c, a], [a, c, e, b, d, open]]) {
    const readers = { requests: () => page(...items) }
    assert.deepEqual(inbox({ ...requests, order: 'blocking-first' }, readers), { rows, gaps: [] })
    assert.deepEqual(inbox({ ...requests, order: 'blocking-first', limit: 1 }, readers),
      { rows: [rows[0]], gaps: [{ kind: 'more' }] })
  }
})

test('A revoked game loses its priority, row and count, including a forwarded copy of the same ID', () => {
  const one = { ...query, projects: ['Q', 'P'], limit: 1, order: 'blocking-first' } as const
  const decision = { ...open, blocking: true, createdMs: 80 }
  const read = (allowed: boolean) => inbox(one, {
    requests: project => project === 'Q' ? page({ ...open, project }) : allowed ? page(decision) : 'forbidden',
    incidents: project => project === 'Q' ? page() : page({ ...decision, proven: true }),
  })
  assert.deepEqual(read(true), { rows: [{ link: R, ageMs: 20 }], gaps: [{ kind: 'more' }] })
  assert.deepEqual(read(false), { rows: [{ link: { ...R, project: 'Q' }, ageMs: 90 }], gaps: [] })
  assert.equal(inbox({ ...one, sources: ['requests'] }, { requests: () => 'forbidden' }), 'denied')
})

test('A changed answer comes only from its own reader and cannot be forwarded in either direction', () => {
  const C = { ...R, source: 'changes', object: 'answer' } as const
  const changed = { ...C, open: true, createdMs: null }
  const both = { ...query, sources: ['changes', 'requests'] } as const
  const gap = (source: 'changes' | 'requests') => ({ kind: 'source', project: 'P', source })
  assert.deepEqual(inbox(both, { changes: () => page(changed, { ...changed }), requests: () => page(open) }),
    { rows: [{ link: R, ageMs: 90 }, { link: C, ageMs: null }], gaps: [] })
  assert.deepEqual(inbox(both, { changes: () => page({ ...open, proven: true }), requests: () => page({ ...changed, proven: true }) }),
    { rows: [], gaps: [gap('changes'), gap('requests')] })
  assert.deepEqual(inbox(both, { requests: () => page() }), { rows: [], gaps: [gap('changes')] })
  assert.deepEqual(inbox(both, { changes: () => 'forbidden', requests: () => page() }), { rows: [], gaps: [] })
})

test('A malformed open origin, an incomplete page or a failed read leaves one scoped gap', () => {
  const bad = ['project', 'source', 'object', 'revision'].map(field => ({ ...incident, [field]: null }))
  const invalid = [...bad, { ...incident, revision: 0 }, { ...incident, object: ' ' }, { ...incident, revision: 1.5 }]
  for (const item of invalid) {
    assert.deepEqual(inbox(incidents, { incidents: () => page(item, item, incident) }),
      { rows: [{ link: I, ageMs: 90 }], gaps: [sourceGap] })
  }
  const irrelevant = [{ ...invalid[0], open: false }, { ...invalid[1], project: 'Q' }]
  assert.deepEqual(inbox(incidents, { incidents: () => page(...irrelevant) }), { rows: [], gaps: [] })
  const read = (complete: boolean) => inbox(incidents, { incidents: () => ({ ...page(incident), complete }) })
  assert.deepEqual(read(false), { rows: [{ link: I, ageMs: 90 }], gaps: [sourceGap] })
  assert.deepEqual(read(true), { rows: [{ link: I, ageMs: 90 }], gaps: [] })
  for (const offline of [() => 'unavailable' as const, (): never => { throw Error('private failure') }]) {
    assert.deepEqual(inbox(query, { requests: () => page(open), incidents: offline }),
      { rows: [{ link: R, ageMs: 90 }], gaps: [sourceGap] })
  }
})

test('LIFE-20: contradictory reports keep open rows flagged. Closing an old revision cannot retire the new one', () => {
  const next = { ...incident, revision: 4, createdMs: 40 }
  const closed = { ...incident, open: false }
  const oldRow = { link: I, ageMs: 90 }, newRow = { link: { ...I, revision: 4 }, ageMs: 60 }
  const gaps = [{ kind: 'conflict', link: I }]
  const read = (...items: Item[]) => inbox(incidents, { incidents: () => page(...items) })
  assert.deepEqual(read(incident, closed), { rows: [oldRow], gaps })
  assert.deepEqual(read(next, incident), { rows: [oldRow, newRow], gaps })
  assert.deepEqual(read(incident, { ...next, open: false }), { rows: [oldRow], gaps })
  assert.deepEqual(read(closed, next), { rows: [newRow], gaps: [] })
  assert.deepEqual(read({ ...next, open: false }), { rows: [], gaps: [] })
})

test('INT-23 and LAND-02: Request survives parent closure and restart until its exact revision is answered', () => {
  // Simulated project store, creator login and parent. No Executor or notification delivery.
  let state: Project = { history: new Map(), receipts: new Map(), notifications: new Map(), gaps: [] }
  let authorized = true
  const caller: Authority = { transact: (_, decide) => authorized ? decide(state, 'creator', 30) : 'forbidden' }
  const responder: ResponseAuthority = { transact: (_, decide) => decide(state, { kind: 'user', id: 'creator' }) }
  const ask = (request_id: string, revision: number) => request.open(caller, {
    request_id, revision, key: request_id + revision, question: 'Review private evidence?',
    options: ['approve', 'revise'], evidenceHash: 'same-bytes', responder: { user: 'creator' },
    blocking: true, requiredEffect: { step: 'landing', reason: 'protected head' },
  })
  const answer = (request_id: string, revision: number) =>
    responses.respond(responder, { request_id, revision, key: 'approve-' + request_id + revision, choice: 'approve' })
  const parent = { closed: true, draft: true, previousEnqueueReceipt: 'obsolete' }
  const view = (limit = 5) => inbox(requests, {
    requests(project) {
      const result = request.list(caller, { unresolved: true, limit })
      if (typeof result === 'string') return result === 'forbidden' ? result : 'unavailable'
      return {
        complete: result.coverage.complete && !result.next,
        items: result.items.map(({ request_id, revision, createdMs }) =>
          ({ project, source: 'requests', object: request_id, revision, createdMs, open: true, parent })),
      }
    },
  })
  assert.equal(typeof ask('A', 1), 'object')
  assert.equal(typeof ask('B', 1), 'object')
  const direct = request.list(caller, { limit: 2 })
  assert.ok(typeof direct === 'object')
  assert.deepEqual(direct.items.map(item => item.request_id), ['A', 'B'])
  const row = (object: string, revision: number) => ({ link: { ...R, object, revision }, ageMs: 70 })
  assert.deepEqual(view(1), { rows: [row('A', 1)], gaps: [{ kind: 'source', project: 'P', source: 'requests' }] })
  assert.equal(typeof answer('A', 1), 'object')
  assert.deepEqual(view(), { rows: [row('B', 1)], gaps: [] })
  state = structuredClone(state)
  assert.equal(typeof ask('B', 2), 'object')
  assert.equal(answer('B', 1), 'stale')
  const before = structuredClone(state)
  const restored = view()
  assert.deepEqual(restored, { rows: [row('B', 2)], gaps: [] })
  assert.deepEqual(state, before)
  const { link } = restored.rows[0]
  const owner = request.read(caller, link.object, link.revision)
  assert.ok(typeof owner === 'object' && !owner.command)
  assert.equal(owner.question, 'Review private evidence?')
  const slot = inbox({ ...query, order: 'blocking-first', limit: 1 }, {
    requests: () => page({ ...link, open: true, createdMs: 30, blocking: owner.blocking }),
    incidents: () => page(incident),
  })
  assert.deepEqual(slot, { rows: [row('B', 2)], gaps: [{ kind: 'more' }] })
  assert.deepEqual(state, before)
  authorized = false
  assert.equal(view(), 'denied')
  assert.equal(request.read(caller, link.object, link.revision), 'forbidden')
  authorized = true
  assert.equal(typeof answer('B', 2), 'object')
  assert.deepEqual(view(), { rows: [], gaps: [] })
})

test('INT-10: 1,388 repeated wakes leave two projects distinct and a lost reader visible', () => {
  // Simulated owner replays. Reading exposes no consume, notification or assignment operation.
  const scope = { ...incidents, projects: ['Q', 'P'] }
  const q = { ...I, project: 'Q' }
  const copies = Array.from({ length: 1388 }, () => ({ ...incident }))
  const pRow = { link: I, ageMs: 90 }
  const read = (online: boolean) => inbox(scope, {
    incidents: project => project === 'P' ? page(...copies)
      : online ? page({ ...incident, project }) : 'unavailable',
  })
  const expected = { rows: [pRow, { link: q, ageMs: 90 }], gaps: [] }
  assert.deepEqual(read(true), expected)
  assert.deepEqual(read(false), { rows: [pRow], gaps: [{ ...sourceGap, project: 'Q' }] })
  assert.deepEqual(read(true), expected)
  assert.deepEqual(inbox(scope, {}), { rows: [], gaps: [sourceGap, { ...sourceGap, project: 'Q' }] })
})

const queue: Signal = {
  kind: 'failure', project: 'P', resource: 'pool', code: 'congested', origin: 'ci', topic: 'alerts',
  streamGeneration: 'g', sequence: 1, eventId: 'event', run: 'run', owner: 'maintainer',
  nextAction: 'check pool', evidenceRef: 'private',
}

// BO-35 groups real signals. Simulate only the authorized episode listing and its creation clock.
function episodes() {
  const state: Incidents = { seen: new Map(), episodes: new Map() }
  const byProject = new Map<string, Item[]>()
  const record = (change: Partial<Signal>) => {
    const signal = { ...queue, ...change }
    const result = recordSignal(signal, state)
    assert.ok(typeof result === 'object')
    if (result.noticeKey) {
      const project = signal.project, items = byProject.get(project) ?? []
      items.push({ project, source: 'incidents', object: result.episode, revision: 1, open: result.active, createdMs: 0 })
      byProject.set(project, items)
    }
    return result
  }
  const list = (project: string) => page(...byProject.get(project) ?? [])
  return { state, record, list }
}

test('LAND-13: 2,891 warnings plus retries retain one pool episode, another project and a real check failure', () => {
  const { state, record, list } = episodes()
  const pool = record({ eventId: '1', run: 'run1' })
  for (let sequence = 1; sequence <= 2891; sequence++) {
    const warning = { sequence, eventId: String(sequence), run: 'run' + sequence }
    if (sequence > 1) record(warning)
    assert.equal(record(warning).duplicate, true)
  }
  const other = record({ project: 'Q', eventId: '1' })
  const failure = record({ eventId: 'check', code: 'failed check' })
  assert.equal(state.episodes.get(pool.incident)![0].runs.size, 2891)
  const ageMs = 4 * 86400000
  const view = inbox({ ...incidents, projects: ['Q', 'P'], nowMs: ageMs }, { incidents: list })
  const row = (project: string, object: string) => ({ link: { project, source: 'incidents', object, revision: 1 }, ageMs })
  assert.deepEqual(view, { rows: [row('P', pool.episode), row('P', failure.episode), row('Q', other.episode)], gaps: [] })
})

test('OPS-09 and LAND-14: missing watcher evidence leaves one unresolved wait, its source age and a gap', () => {
  const { state, record, list } = episodes()
  const first = record({ code: 'no matching check', run: 'run0' })
  for (let sequence = 2; sequence <= 200; sequence++) {
    record({ code: 'no matching check', run: 'run' + sequence % 4, sequence, eventId: String(sequence) })
  }
  assert.equal(state.episodes.get(first.incident)![0].runs.size, 4)
  const before = structuredClone(state)
  for (const hours of [4, 69]) {
    const ageMs = hours * 3600000
    const view = inbox({ ...incidents, nowMs: ageMs }, { incidents: p => ({ ...list(p), complete: false }) })
    assert.deepEqual(view, { rows: [{ link: { ...I, object: first.episode, revision: 1 }, ageMs }], gaps: [sourceGap] })
  }
  assert.deepEqual(state, before)
})

test('OPS-13: 30 observations needing independent review produce one case and one owner notice key', () => {
  const { record, list } = episodes()
  const notices = []
  for (let sequence = 1; sequence <= 30; sequence++) {
    const { noticeKey } = record({ resource: 'protected head', code: 'author only', eventId: String(sequence), sequence })
    if (noticeKey) notices.push(noticeKey)
  }
  assert.equal(notices.length, 1)
  const expected = { rows: [{ link: { ...I, object: notices[0], revision: 1 }, ageMs: 100 }], gaps: [] }
  for (let n = 0; n < 2; n++) assert.deepEqual(inbox(incidents, { incidents: list }), expected)
})

test('LIFE-10: simulated owner closes only a consumed wait, independent of transport receipt retries', () => {
  const other = { ...I, object: 'another turn' }
  const queued = { ...incident, transportReceipt: 'sent' }
  const read = (consumed: boolean) => inbox(incidents, {
    incidents: () => page({ ...queued, open: !consumed }, { ...incident, ...other }),
  })
  const wait = { link: other, ageMs: 90 }
  assert.deepEqual(read(false), { rows: [{ link: I, ageMs: 90 }, wait], gaps: [] })
  for (let i = 0; i < 2; i++) assert.deepEqual(read(true), { rows: [wait], gaps: [] })
})

test('Bounded: every pair of 16 scoped origins in both page sizes, with an object-only negative control', () => {
  // Enumerate in the required tie order independently of the production key and comparator.
  const links: CaseLink[] = []
  for (const project of ['P', 'Q']) for (const source of ['incidents', 'requests'] as const) {
    for (const object of ['R1', 'R2']) for (const revision of [3, 4]) links.push({ project, source, object, revision })
  }
  let checked = 0, missed = 0
  for (const a of links) for (const b of links) for (const limit of [1, 2]) {
    const pair = [a, b]
    const read = (input: CaseLink[]) => {
      const reader = (source: Item['source']) => (project: string) => page(...input
        .filter(link => link.project === project && link.source === source)
        .map(link => ({ ...link, open: true, createdMs: 10 })))
      const scope = { ...query, projects: ['Q', 'P'], limit }
      return inbox(scope, { requests: reader('requests'), incidents: reader('incidents') })
    }
    const ordered = links.filter(link => pair.includes(link))
    const rows = ordered.slice(0, limit).map(link => ({ link, ageMs: 90 }))
    const gaps = []
    if (a !== b && a.project === b.project && a.source === b.source && a.object === b.object)
      gaps.push({ kind: 'conflict', link: ordered[0] })
    if (ordered.length > limit) gaps.push({ kind: 'more' })
    const expected = { rows, gaps }
    assert.deepEqual(read(pair), expected)
    checked++
    // A projection keyed by object alone agrees on repeats but collapses different owners and revisions.
    const broken = read(a.object === b.object ? [a] : pair)
    if (!isDeepStrictEqual(broken, expected)) missed++
  }
  assert.equal(checked, 512)
  assert.equal(missed, 224)
})
