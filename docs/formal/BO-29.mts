import assert from 'node:assert/strict'
import test from 'node:test'

// Sources: docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-29.md, integration/reviews/27-39.md, integration/COORDINATION.md,
// docs/research/2026-12-17-reuse-options/probes/27-39.md (restored bytes restore the same hash). Group moves follow #9970.
// Domain of the queue: one shared document (order, one hold, one weekly share), editor A with two edits and one confirmed rebase of the first, two edits of others,
// access that ends and returns, a lost disk, one late reading, requests that arrive late and again or with another actor, queue, content or expected revision, and every order of these.
// Domain of the preview: two rows with seven share values and four names of a pool, four weights and two orders. Reports: lists of up to three of two machines or no name, with three revisions.
// Permission of the other editor never ends here. Its rule is the same one.
// Explicit priority edits (#10343): three keys with distinct setters in one project and a fourth key in another.
// Every pair of orders, a present or absent grant and a current or stale generation.
export const contract = {
  owner: 'BO-29',
  scope: 'One shared queue document that people edit from several machines, and what each machine has confirmed about it.',
  assumptions: [
    'Related returns share an authenticated first order. The bounded check fixes membership, authority and priority decisions.',
    'The authority checks permission, looks up the receipt, compares the revision and saves queue and receipt in one step.',
    'The protected owner supplies prior decisions and setters, and advances changed decisions in the same step.',
    'A confirmed repair and its project share one durable occurrence across logins. An explicit instruction is distinct from other changes to rank.',
    'A new revision is a new name. It never returns, also when an edit restores the old content.',
    'A draft survives a restart of its editor, but not the loss of the disk. An editor never uses a key twice for different edits, also after that loss.',
    'An editor sends the second attempt of an edit only after the authority answered conflict to the first one.',
    'An answer that left the authority before the permission ended can still arrive. It gives no right to edit.',
    'The owner of accounts (BO-23) says which real pool a name belongs to.',
  ],
  invariants: [
    'A fresh return places prior applied siblings with it, leaving all other keys in their current relative order.',
    'An edit is applied at most once, also after a lost reply, a repeat or a rebase.',
    'An edit names one kind of change. A document that also changes something else is refused, so a move never lifts a hold.',
    'An applied edit changes only what its author changed. The author reviewed exactly the document that it replaces.',
    'An eligible repair earns at most one bounded increase per occurrence. A newer explicit order wins before any increase.',
    'A scoped reorder leaves foreign slots fixed. Only a loss of project rank produces a notice, addressed to that work’s prior setter.',
    'A named move uses the reviewed membership revision and preserves all member orders. Moving work never edits membership.',
    'Someone without permission starts no read, gets no receipt and changes nothing. This is checked again for every request.',
    'A repeat of an applied edit returns its first revision, also when the queue is further. Other content or another expected revision under that key conflicts.',
    'A task is called free only from the authority. Without it the answer is unknown, and a hold survives the loss of any editor.',
    'Shares of one real pool never pass 100 percent, whatever names are used. Weights and shares are separate, and reservations stay with BO-25.',
    'A late reading or report never moves a machine back and never makes it look recently seen.',
    'The revision of a machine and the age of its report are two answers. An old report keeps its revision, and its coverage is stale.',
    'The newest observation of a machine decides. One that lost the revision again is not applied any more, and two different claims of one moment confirm nothing.',
    'Nothing is known when the newest report has no name or a time that has not come.',
  ],
  progress: 'With permission and a reachable authority, a conflicting edit can be reviewed again and applied, unless other edits always come first. Nothing promises a turn.',
  exclusions: [
    'A reply to the first send that is lost together with the disk of its editor. The edit can be applied, but nobody waits for it. The queue itself shows it.',
    'Whether a ticket is ready (BO-09), where it runs (BO-30) and how an allowance is enforced (BO-25).',
    'The repair check counts increases with fixed access, current confirmation, room to move and no holds. It assumes a serializable writer. It does not establish these host facts.',
    'GitHub as the store. The race of two writers on a branch needs a live trial.',
    'The advice of the skill about what to move first.',
    'Rendering and delivery of notices. Only the proposed recipients and rank changes are checked here.',
  ],
  tickets: {
    'V1-29-A': 'preview: a complete candidate is checked per real pool. It returns what would change and writes nothing.',
    'V1-29-B': 'commit: permission, receipt, revision, the named change alone, then the save with its receipt. Groups move as one block at the reviewed membership. Explicit priority edits address project rank losses to prior setters. One confirmed repair can increase priority once across logins.',
    'V1-29-C': 'step ask, readingArrives and choose, peerState: a local copy is not permission, and applied, pending, stale and never reported stay different.',
    'V1-29-D': 'step rebase: only after a proven conflict and a fresh read. It keeps the other person\'s share and the 20 reserved units.',
  },
} as const

type Item = { project: string, id: string }
export type Candidate = { order: readonly Item[], weights: Readonly<Record<string, number>>, weeklyBps: readonly { name: string, project: string, bps: number }[] }
export type WeakerPreview = 'check each name' | 'an unknown pool is its own pool' | 'accept a fraction'

/** pools says which real pool a name means. A name without an entry is ambiguous. */
export function preview(now: Candidate, next: Candidate, pools: Readonly<Record<string, string>>, weaker?: WeakerPreview): 'invalid' | string[] {
  const items = next.order.map(item => JSON.stringify([item.project, item.id])), total = new Map<string, number>()
  if (new Set(items).size < items.length) return 'invalid'
  if (next.order.some(item => !Object.hasOwn(next.weights, item.project)) || Object.values(next.weights).some(weight => !Number.isSafeInteger(weight) || weight < 1)) return 'invalid'
  for (const { name, bps } of next.weeklyBps) {
    const pool = weaker === 'check each name' ? name : Object.hasOwn(pools, name) ? pools[name] : weaker === 'an unknown pool is its own pool' ? name : undefined
    if (pool === undefined || bps < 0 || (!Number.isSafeInteger(bps) && weaker !== 'accept a fraction')) return 'invalid'
    total.set(pool, (total.get(pool) ?? 0) + bps)
  }
  if ([...total.values()].some(sum => sum > 10_000)) return 'invalid'
  const same = {
    order: (c: Candidate) => c.order.map(item => [item.project, item.id]), weights: (c: Candidate) => Object.entries(c.weights).sort(([a], [b]) => a < b ? -1 : 1),
    weeklyBps: (c: Candidate) => c.weeklyBps.map(row => JSON.stringify([row.name, row.project, row.bps])).sort(),
  }
  return Object.entries(same).filter(([, read]) => JSON.stringify(read(now)) !== JSON.stringify(read(next))).map(([field]) => field)
}

const game = { project: 'game', id: '1' }, site = { project: 'site', id: '1' }
const base: Candidate = { order: [game, site], weights: { game: 7, site: 3 }, weeklyBps: [{ name: 'team', project: 'game', bps: 6000 }, { name: 'team', project: 'site', bps: 4000 }] }
const pools = { team: 'pool 1', alias: 'pool 1', other: 'pool 2' }
const shares = (first: string, a: number, second: string, b: number): Candidate => ({ ...base, weeklyBps: [{ name: first, project: 'game', bps: a }, { name: second, project: 'site', bps: b }] })

test('BO-29 allowed: weekly shares change alone, and distinct pools have separate totals', () => {
  assert.deepEqual(preview(base, shares('team', 4000, 'team', 6000), pools), ['weeklyBps'])
  assert.deepEqual(preview(base, { ...base, weights: { site: 4, game: 6 } }, pools), ['weights'])
  assert.deepEqual(preview(base, { ...base, order: [site, game], weights: { site: 3, game: 7 } }, pools), ['order'])
  assert.deepEqual(preview(base, shares('team', 6000, 'other', 5000), pools), ['weeklyBps'])
  assert.deepEqual(preview(base, { ...base, weights: { game: 1, site: 1 } }, pools), ['weights'])
})

test('BO-29 refused: 10001, two names of one pool, an unknown pool and one item twice', () => {
  assert.equal(preview(base, shares('team', 4001, 'team', 6000), pools), 'invalid')
  assert.equal(preview(base, shares('team', 6000, 'alias', 5000), pools), 'invalid')
  assert.equal(preview(base, shares('team', 1, 'constructor', 1), pools), 'invalid')
  assert.equal(preview(base, { ...base, order: [game, { ...game }] }, pools), 'invalid')
})

function previews(weaker?: WeakerPreview) {
  let count = 0, accepted = 0, wrong = 0
  const amounts = [-1, 0, 0.5, 4000, 5000, 6000, 10_001], names = ['team', 'alias', 'other', 'nobody'], frozen = JSON.stringify(base)
  for (const first of names) for (const second of names) for (const a of amounts) for (const b of amounts) for (const weight of [0, 1.5, 3, 7]) for (const order of [[game, site], [site, game]]) {
    count++
    const result = preview(base, { ...shares(first, a, second, b), order, weights: { game: weight, site: 3 } }, pools, weaker)
    if (result === 'invalid') continue
    accepted++
    // The money that each real account would give away, counted by hand.
    const given = [[first, a], [second, b]] as const, one = given.reduce((sum, [name, bps]) => sum + (name === 'team' || name === 'alias' ? bps : 0), 0)
    const honest = given.every(([name, bps]) => name !== 'nobody' && bps % 1 === 0 && bps >= 0 && bps <= 10_000) && one <= 10_000 && (weight === 3 || weight === 7)
    const told = result.includes('weights') === (weight === 3) && result.includes('order') === (order[0] === site)
    if (!honest || !told || JSON.stringify(base) !== frozen) wrong++
  }
  return [count, accepted, wrong]
}

test('BO-29 bounded: every preview of two shares, four weights and two orders', () => {
  assert.deepEqual(previews(), [6_272, 516, 0])
  for (const weaker of ['check each name', 'an unknown pool is its own pool', 'accept a fraction'] as const) assert.ok(previews(weaker)[2] > 0, weaker)
})

type Change = 'move' | 'share' | 'hold' | 'release'
type Doc = { order: 'T first' | 'U first', held: boolean, share: number }
type Key = { queue: 'main' | 'other', by: 'A' | 'B', edit: number, attempt: number }
type Request = Key & { change: Change, expected: number, doc: Doc }
type Copy = { revision: number, doc: Doc }
export type State = {
  revision: number, doc: Doc, reserved: number, applied: readonly (Request & { revision: number })[]
  // Editor A. Its reading is an answer of the authority that is still on its way.
  copy: Copy | null, reading: Copy | null, draft: (Request & { reply: 'none' | 'conflict' }) | null
  // Every request that ever left A. Each can arrive again at any time.
  sent: readonly Request[], access: boolean
}
export type Action =
  | { do: 'choose', reachable: boolean } | { do: 'sync' | 'ask' | 'readingArrives' | 'send' | 'rebase' | 'loseDisk' | 'revoke' | 'grant' } | { do: 'edit' | 'other', change: Change }
  | { do: 'arrive', request: number, reply: 'received' | 'lost', altered?: 'content' | 'actor' | 'queue' | 'expected' }
export type Weaker = 'last write wins' | 'compare the content only' | 'revision before receipt' | 'receipt before permission' | 'permission of the first send' | 'receipt for any content' |
  'receipt for any actor' | 'receipt for any queue' | 'rebase without a reply' | 'resend the old document' | 'trust the local copy' | 'a late reading counts' |
  'any document for the edit' | 'receipt for any expected revision' | 'the hold lives with its editor' | 'shares reset reservations' | 'read without permission'
export const start: State = { revision: 4, doc: { order: 'T first', held: false, share: 4000 }, reserved: 20, applied: [], copy: null, reading: null, draft: null, sent: [], access: true }
const changes: Record<Change, (doc: Doc) => Doc> = {
  move: doc => ({ ...doc, order: 'U first' }), share: doc => ({ ...doc, share: 6000 }), hold: doc => ({ ...doc, held: true }), release: doc => ({ ...doc, held: false }),
}
const same = (a: Doc, b: Doc) => a.order === b.order && a.held === b.held && a.share === b.share
const fields = { move: 'order', share: 'share', hold: 'held', release: 'held' } as const
// Only the named part differs, and a hold or a release says what it does.
const honest = (now: Doc, change: Change, next: Doc) => (['order', 'share', 'held'] as const).every(field => field === fields[change] || now[field] === next[field]) &&
  (fields[change] !== 'held' || next.held === (change === 'hold'))
const edits = 2, others = 2, revisionOfOther = 9

/** One action of an editor, of the authority or of the network. undefined: it is not possible now. */
export function step(s: State, a: Action, weaker?: Weaker): { state: State, answer: string, revision?: number } | undefined {
  const to = (answer: string, change: Partial<State> = {}) => ({ answer, state: { ...s, ...change } })
  const draft = s.draft, copy = s.copy, reads = s.access || weaker === 'read without permission'
  switch (a.do) {
    case 'sync': return !reads ? to('denied') : to('read', { copy: { revision: s.revision, doc: s.doc } })
    case 'ask': return s.reading ? undefined : !reads ? to('denied') : to('asked', { reading: { revision: s.revision, doc: s.doc } })
    case 'readingArrives':
      if (!s.reading) return
      return copy && s.reading.revision < copy.revision && weaker !== 'a late reading counts' ? to('stale', { reading: null }) : to('read', { copy: s.reading, reading: null })
    case 'choose': {
      const seen = a.reachable && reads ? s.doc : weaker === 'trust the local copy' ? copy?.doc : undefined
      return to(!seen ? 'unknown' : seen.held ? 'held' : 'free')
    }
    case 'edit': {
      const edit = 1 + Math.max(0, ...s.sent.map(request => request.edit))
      if (!copy || draft || edit > edits) return
      const doc = changes[a.change](copy.doc)
      return same(doc, copy.doc) ? undefined : to('pending-local', { draft: { queue: 'main', by: 'A', edit, attempt: 1, change: a.change, expected: copy.revision, doc, reply: 'none' } })
    }
    case 'send': {
      if (!draft || s.sent.some(request => request.edit === draft.edit && request.attempt === draft.attempt)) return
      const { reply: _, ...request } = draft
      return to('pending-local', { sent: [...s.sent, request] })
    }
    case 'rebase': {
      if (!draft || !copy || draft.attempt === 2 || draft.edit === edits || copy.revision <= draft.expected || !s.sent.some(({ edit }) => edit === draft.edit)) return
      // Without a proven conflict the first send can still be the applied one.
      if (draft.reply !== 'conflict' && weaker !== 'rebase without a reply') return to('unknown')
      return to('pending-local', { draft: { ...draft, attempt: 2, expected: copy.revision, doc: weaker === 'resend the old document' ? draft.doc : changes[draft.change](copy.doc), reply: 'none' } })
    }
    case 'arrive': {
      const original = s.sent[a.request]
      // Another person, queue or revision is only tried on a key that was applied. Other content can also come first.
      if (!original || (a.altered && a.altered !== 'content' && !s.applied.some(row => row.by === 'A' && row.edit === original.edit && row.attempt === original.attempt))) return
      const request: Request = { ...original, ...(a.altered === 'actor' && { by: 'B' }),
        ...(a.altered === 'queue' && { queue: 'other' }), ...(a.altered === 'expected' && { expected: original.expected + 1 }),
        ...(a.altered === 'content' && { doc: { ...original.doc, held: !original.doc.held } }) }
      const result = commit(s, request, weaker)
      if (a.reply === 'lost') return { state: { ...result.state, draft }, answer: 'silence' }
      const mine = !a.altered && draft?.edit === request.edit && draft.attempt === request.attempt && result.answer !== 'denied'
      return mine ? { ...result, state: { ...result.state, draft: result.answer === 'conflict' ? { ...draft, reply: 'conflict' } : null } } : result
    }
    // Another editor with a fresh reading. Only its result matters here.
    case 'other': {
      const edit = 11 + s.applied.filter(({ by }) => by === 'B').length, doc = changes[a.change](s.doc)
      if (edit > 10 + others || same(doc, s.doc)) return
      return { ...commit(s, { queue: 'main', by: 'B', edit, attempt: 1, change: a.change, expected: s.revision, doc }, weaker), answer: 'done' }
    }
    case 'loseDisk':
      if (!copy && !draft) return
      return to('done', { copy: null, reading: null, draft: null, ...(weaker === 'the hold lives with its editor' && { doc: { ...s.doc, held: false } }) })
    case 'revoke': return s.access ? to('done', { access: false }) : undefined
    case 'grant': return s.access ? undefined : to('done', { access: true })
  }
}

/** The whole decision of the authority for one request, in one step: permission, receipt, revision, commit. */
export function commit(s: State, request: Request, weaker?: Weaker): { state: State, answer: string, revision?: number } {
  const saved = s.applied.find(row => row.edit === request.edit && row.attempt === request.attempt && (row.by === request.by || weaker === 'receipt for any actor') &&
    (row.queue === request.queue || weaker === 'receipt for any queue'))
  if (request.by === 'A' && !s.access && weaker !== 'permission of the first send' && !(weaker === 'receipt before permission' && saved)) return { state: s, answer: 'denied' }
  const share = request.doc.share, now = request.queue === 'main' ? s.revision : revisionOfOther
  const current = weaker === 'last write wins' || (weaker === 'compare the content only' ? same(changes[request.change](s.doc), request.doc) : request.expected === now)
  if (saved && (current || weaker !== 'revision before receipt'))
    return (same(saved.doc, request.doc) || weaker === 'receipt for any content') && (saved.expected === request.expected || weaker === 'receipt for any expected revision') ?
      { state: s, answer: 'receipt', revision: saved.revision } : { state: s, answer: 'conflict' }
  if (!Number.isSafeInteger(share) || share < 0 || share > 10_000) return { state: s, answer: 'invalid' }
  if (!current || request.queue === 'other') return { state: s, answer: 'conflict' }
  const unchecked: (Weaker | undefined)[] = ['any document for the edit', 'last write wins', 'resend the old document']
  if (!honest(s.doc, request.change, request.doc) && !unchecked.includes(weaker)) return { state: s, answer: 'invalid' }
  const revision = now + 1, reserved = weaker === 'shares reset reservations' && request.change === 'share' ? 0 : s.reserved
  return { state: { ...s, revision, doc: request.doc, reserved, applied: [...s.applied, { ...request, revision }] }, answer: 'applied', revision }
}

const actions: Action[] = [
  ...[true, false].map(reachable => ({ do: 'choose' as const, reachable })), ...(['sync', 'ask', 'readingArrives', 'send', 'rebase', 'loseDisk', 'revoke', 'grant'] as const).map(name =>
    ({ do: name })),
  ...(['move', 'release'] as const).map(change => ({ do: 'edit' as const, change })), ...(['share', 'hold', 'release'] as const).map(change => ({ do: 'other' as const, change })),
  ...[0, 1, 2].flatMap((request): Action[] => [{ do: 'arrive', request, reply: 'received' }, { do: 'arrive', request, reply: 'lost' },
    ...(['content', 'actor', 'queue', 'expected'] as const).map(altered => ({ do: 'arrive' as const, request, reply: 'received' as const, altered }))]),
]

// Written from the promises, on the history of what was really applied. It never calls step.
function broken(before: State, a: Action, after: State, answer: string, revision?: number) {
  const last = after.applied.at(-1)
  if (new Set(after.applied.map(({ by, edit }) => by + edit)).size < after.applied.length) return 'applied twice'
  if (after.reserved !== 20) return 'reservation changed'
  if (last && after.applied.length > before.applied.length) {
    const touched = [before.doc.order !== after.doc.order && 'move', before.doc.share !== after.doc.share && 'share',
      before.doc.held !== after.doc.held && (after.doc.held ? 'hold' : 'release')].filter(Boolean)
    if (touched.some(field => field !== last.change)) return 'lost another edit'
    if (after.revision !== before.revision + 1 || last.revision !== after.revision || !same(after.doc, last.doc)) return 'wrong receipt'
    if (before.applied.some(row => row.revision > last.expected)) return 'hidden edit'
    if (last.by === 'A' && !before.access) return 'changed without permission'
  } else if (after.revision !== before.revision || JSON.stringify(after.doc) !== JSON.stringify(before.doc)) return 'queue changed without an edit'
  if (answer === 'free' && before.doc.held) return 'hold ignored'
  if (!before.access && (['sync', 'ask'].includes(a.do) ? answer !== 'denied' : a.do === 'choose' && answer !== 'unknown')) return 'read without permission'
  if (before.copy && after.copy && after.copy.revision < before.copy.revision) return 'copy went back'
  if (a.do !== 'arrive' || a.reply === 'lost') return
  if (a.altered !== 'actor' && !before.access) return answer === 'denied' ? undefined : 'receipt without permission'
  if (a.altered) return answer === 'receipt' || answer === 'applied' ? 'receipt for another ' + a.altered : undefined
  const { edit, attempt } = before.sent[a.request], done = before.applied.find(row => row.by === 'A' && row.edit === edit && row.attempt === attempt)
  if (done && revision !== done.revision) return 'lost receipt'
}

function explore(weaker?: Weaker, stopAt?: string) {
  const seen = new Set([JSON.stringify(start)]), queue = [start], answers = new Set<string>(), found = new Set<string>()
  let steps = 0
  for (const before of queue) for (const action of actions) {
    const next = step(before, action, weaker)
    if (!next) continue
    steps++
    answers.add(action.do + ' ' + next.answer)
    const fault = broken(before, action, next.state, next.answer, next.revision), key = JSON.stringify(next.state)
    if (fault) found.add(fault)
    if (fault && fault === stopAt) return { states: seen.size, steps, answers, found }
    if (!fault && !seen.has(key)) { seen.add(key); queue.push(next.state) }
  }
  return { states: seen.size, steps, answers, found }
}

function run(path: Action[], weaker?: Weaker) {
  let state = start
  const answers = path.map(action => {
    const next = step(state, action, weaker)
    assert.ok(next, JSON.stringify(action))
    state = next.state
    return next.answer + (next.revision ? ' r' + next.revision : '')
  })
  return { state, answers }
}
const read: Action[] = [{ do: 'sync' }], edit = (change: Change): Action[] => [{ do: 'edit', change }, { do: 'send' }]
const arrive = (request: number, reply: 'received' | 'lost' = 'received'): Action => ({ do: 'arrive', request, reply })
const raced: Action[] = [...read, ...edit('move'), { do: 'other', change: 'share' }, arrive(0)], again: Action[] = [...read, { do: 'rebase' }, { do: 'send' }, arrive(1)]

test('BO-29 recovery: the lost reply of r5 returns r5 while the queue is at r6, and only for the same key', () => {
  const { answers, state } = run([...read, ...edit('move'), arrive(0, 'lost'), { do: 'other', change: 'share' }, arrive(0),
    ...(['content', 'actor', 'queue', 'expected'] as const).map(altered => ({ do: 'arrive' as const, request: 0, reply: 'received' as const, altered })), { do: 'revoke' }, arrive(0),
    ...read, { do: 'ask' }, { do: 'choose', reachable: true }, { do: 'grant' }, arrive(0)])
  assert.deepEqual(answers.slice(3), ['silence', 'done r6', 'receipt r5', 'conflict', 'conflict', 'conflict', 'conflict', 'done', 'denied', 'denied', 'denied', 'unknown', 'done', 'receipt r5'])
  assert.deepEqual([state.revision, state.doc, state.draft], [6, { order: 'U first', held: false, share: 6000 }, null])
})

test('BO-29 recovery: a stale move is confirmed again, keeps the new share and leaves 20 units reserved', () => {
  const { answers, state } = run([...raced, arrive(0), ...again, arrive(1), arrive(0)])
  assert.deepEqual(answers.slice(3), ['done r5', 'conflict', 'conflict', 'read', 'pending-local', 'pending-local', 'applied r6', 'receipt r6', 'conflict'])
  assert.deepEqual([state.doc, state.reserved], [{ order: 'U first', held: false, share: 6000 }, 20])
})

test('BO-29 refused: a hold survives the lost editor, an old release cannot clear it, and an empty machine asks the authority', () => {
  const { answers, state } = run([{ do: 'other', change: 'hold' }, ...read, ...edit('release'), { do: 'other', change: 'share' }, { do: 'loseDisk' }, arrive(0),
    { do: 'choose', reachable: false }, { do: 'choose', reachable: true }, ...read])
  assert.deepEqual(answers.slice(6), ['conflict', 'unknown', 'held', 'read'])
  assert.deepEqual(state.copy, { revision: 6, doc: { order: 'T first', held: true, share: 6000 } })
  assert.equal(run([...read, ...edit('move'), arrive(0, 'lost'), ...read, { do: 'rebase' }]).answers.at(-1), 'unknown')
  assert.equal(run([...read, ...edit('move'), { do: 'revoke' }, arrive(0)]).state.revision, 4)
  // H is held. A move whose document also lifts H is refused, and H stays.
  const lifted: Action[] = [{ do: 'other', change: 'hold' }, ...read, ...edit('move'), { do: 'arrive', request: 0, reply: 'received', altered: 'content' }]
  assert.deepEqual([run(lifted).answers.at(-1), run(lifted).state.doc.held, run(lifted, 'any document for the edit').state.doc.held], ['invalid', true, false])
  // The commit checks the candidate again, also when a client skipped the preview.
  const give = (share: number) => commit(start, { queue: 'main', by: 'A', edit: 1, attempt: 1, change: 'share', expected: 4, doc: { ...start.doc, share } }).answer
  assert.deepEqual([-1, 0, 0.5, 10_000, 10_001].map(give), ['invalid', 'applied', 'invalid', 'applied', 'invalid'])
})

test('BO-29 bounded: every reachable state of two edits, two edits of others and late requests', () => {
  const { states, steps, answers, found } = explore()
  assert.deepEqual([...found], [])
  assert.deepEqual([states, steps], [16_802, 251_104])
  for (const outcome of ['arrive applied', 'arrive receipt', 'arrive conflict', 'arrive denied', 'arrive silence', 'arrive invalid',
    'rebase pending-local', 'rebase unknown', 'choose free', 'choose held',
    'choose unknown', 'sync denied', 'ask denied', 'readingArrives stale', 'loseDisk done']) assert.ok(answers.has(outcome), outcome)
})

test('BO-29 negative control: each weaker rule breaks its promise', () => {
  const expected: Record<Weaker, string> = {
    'last write wins': 'lost another edit', 'compare the content only': 'hidden edit', 'revision before receipt': 'lost receipt', 'receipt before permission': 'receipt without permission',
    'permission of the first send': 'changed without permission', 'receipt for any content': 'receipt for another content', 'receipt for any actor': 'receipt for another actor',
    'receipt for any queue': 'receipt for another queue', 'rebase without a reply': 'applied twice', 'resend the old document': 'lost another edit', 'trust the local copy': 'hold ignored',
    'a late reading counts': 'copy went back', 'the hold lives with its editor': 'queue changed without an edit', 'shares reset reservations': 'reservation changed',
    'read without permission': 'read without permission', 'any document for the edit': 'lost another edit', 'receipt for any expected revision': 'receipt for another expected',
  }
  for (const [weaker, fault] of Object.entries(expected)) assert.ok(explore(weaker as Weaker, fault).found.has(fault), weaker)
  // The old document of A still has the old share. The other editor loses the approved 6000.
  assert.equal(run([...raced, ...again], 'resend the old document').state.doc.share, 4000)
})

export type Report = { peer: string | null, revision: number, at: number }
export type WeakerReport = 'last arrival counts' | 'arrival refreshes' | 'silence is applied' | 'applied for ever' | 'the better claim counts' | 'the future is recent' |
  'applied is fresh' | 'ahead is pending' | 'the future is dropped' | 'a report without a name is dropped'
/** What one machine has confirmed. The time of a report comes from the machine's own observation, not from its arrival. Applied is what it confirmed last, however long ago,
 * and coverage says how old that is.
 * A newest report from the future or without a name may hide a change, so it
 * gives "unknown" and never the older answer. A revision that the reader does not know yet gives "unknown": the reader itself is behind. */
export function peerState(reports: readonly Report[], peer: string, current: number, now: number, maxAge: number, weaker?: WeakerReport):
  { state: 'applied' | 'pending' | 'stale' | 'unknown' | 'never reported', revision: number | null, coverage: 'fresh' | 'stale' | 'unknown' } {
  const nothing = { revision: null, coverage: 'unknown' } as const
  const mine = reports.filter(report => (report.peer === peer || (report.peer === null && weaker !== 'a report without a name is dropped')) && (report.at <= now || weaker !== 'the future is dropped'))
  if (!mine.length) return { ...nothing, state: weaker === 'silence is applied' ? 'applied' : 'never reported' }
  const at = Math.max(...mine.map(report => report.at)), newest = (weaker === 'applied for ever' ? mine : mine.filter(report => report.at === at)).map(({ revision }) => revision)
  if ((at > now && weaker !== 'the future is recent') || mine.some(report => report.at === at && report.peer === null)) return { ...nothing, state: 'unknown' }
  const claims = weaker === 'last arrival counts' ? [mine.at(-1)!.revision] : weaker === 'the better claim counts' || weaker === 'applied for ever' ? [Math.max(...newest)] : newest
  const revision = claims.every(claim => claim === claims[0]) ? claims[0] : null, coverage = now - (weaker === 'arrival refreshes' ? now : at) <= maxAge ? 'fresh' : 'stale'
  if (revision === current) return { state: 'applied', revision, coverage: weaker === 'applied is fresh' ? 'fresh' : coverage }
  if (Math.min(...claims) >= current && weaker !== 'ahead is pending') return { state: 'unknown', revision, coverage }
  return { state: coverage === 'fresh' ? 'pending' : 'stale', revision, coverage }
}

function reports(weaker?: WeakerReport) {
  const each: Report[] = ['A', 'B', null].flatMap(peer => [4, 5, 6].flatMap(revision => [0, 1, 2].map(at => ({ peer, revision, at }))))
  let lists: Report[][] = [[]], count = 0, wrong = 0
  const seen: Record<string, number> = {}
  for (let size = 0; size <= 3; size++) {
    for (const list of lists) for (const now of [1, 2, 3]) {
      count++
      const { state, revision, coverage } = peerState(list, 'B', 5, now, 1, weaker)
      const says = (at: number) => [4, 5, 6].filter(revision => list.some(row => row.peer === 'B' && row.at === at && row.revision === revision)).join() +
        (list.some(row => row.peer === null && row.at === at) ? '?' : '')
      // The last moment at which B said anything, or somebody without a name did, and all that was said then.
      const moment = [2, 1, 0].find(says), last = moment === undefined ? '' : says(moment)
      if (state !== (!last ? 'never reported' : moment! > now || last.endsWith('?') ? 'unknown' : last === '5' ? 'applied' : last.startsWith('4') ? moment! >= now - 1 ? 'pending' :
        'stale' : 'unknown')) wrong++
      const clear = last !== '' && moment! <= now && !last.endsWith('?')
      if (revision !== (clear && last.length === 1 ? Number(last) : null) || coverage !== (!clear ? 'unknown' : moment! >= now - 1 ? 'fresh' : 'stale')) wrong++
      seen[state] = (seen[state] ?? 0) + 1
    }
    lists = lists.flatMap(list => each.map(report => [...list, report]))
  }
  return { count, wrong, seen }
}

test('BO-29 bounded: every list of up to three reports in any order, with repeats', () => {
  assert.deepEqual(reports(), { count: 61_320, wrong: 0, seen: { 'never reported': 2_460, pending: 5_741, stale: 1_797, applied: 5_994, unknown: 45_328 } })
  for (const weaker of ['last arrival counts', 'arrival refreshes', 'silence is applied', 'applied for ever', 'the better claim counts', 'the future is recent', 'applied is fresh', 'ahead is pending',
    'the future is dropped', 'a report without a name is dropped'] as const)
    assert.ok(reports(weaker).wrong > 0, weaker)
  const story: Report[] = [{ peer: 'A', revision: 5, at: 2 }, { peer: 'B', revision: 4, at: 2 }, { peer: 'A', revision: 5, at: 2 }]
  assert.deepEqual([peerState(story, 'A', 5, 2, 1), peerState(story, 'B', 5, 2, 1), peerState(story, 'B', 5, 4, 1)].map(({ state }) => state), ['applied', 'pending', 'stale'])
  // B confirmed r5 at 1. Its r4 from 0 comes later and moves nothing back. At 3 the r5 stays, but nobody heard of B since.
  const late: Report[] = [{ peer: 'B', revision: 5, at: 1 }, { peer: 'B', revision: 4, at: 0 }]
  assert.deepEqual([peerState(late, 'B', 5, 3, 1), peerState(late, 'B', 5, 3, 1, 'applied is fresh').coverage], [{ state: 'applied', revision: 5, coverage: 'stale' }, 'fresh'])
  // The clock of B is wrong, or a report lost its name. The older r5 must not show as the present state.
  for (const odd of [{ peer: 'B', revision: 4, at: 9 }, { peer: null, revision: 4, at: 2 }]) assert.equal(peerState([{ peer: 'B', revision: 5, at: 1 }, odd], 'B', 5, 2, 1).state, 'unknown')
  // B had r5, lost its disk and says r4 again. The old confirmation does not count any more.
  const back: Report[] = [{ peer: 'B', revision: 5, at: 1 }, { peer: 'B', revision: 4, at: 2 }]
  assert.deepEqual([peerState(back, 'B', 5, 2, 1).state, peerState(back, 'B', 5, 2, 1, 'applied for ever').state], ['pending', 'applied'])
})

// Check one operation separately from the receipt protocol. Two pairs and one singleton share a project.
// Work keys a and b move together, as do c and d. The singleton is x.
const chunks = ['ab', 'cd', 'x']
function arrangements(parts: string[]): string[] {
  if (!parts.length) return ['']
  return parts.flatMap(key => arrangements(parts.filter(item => item !== key)).map(rest => key + rest))
}

type BlockFault = 'ignore membership' | 'ignore destination' | 'split members'

function validMove(old: string, next: string, block: string, before: string, current: boolean, fault?: BlockFault) {
  if ((!current && fault !== 'ignore membership') || old === next) return false
  const to = next.indexOf(block[0])
  if (to < 0 || (next[to + 1] !== block[1] && fault !== 'split members')) return false
  if (fault !== 'ignore destination' && (next[to + 2] ?? '') !== before) return false
  const peers = (s: string) => [...s].filter(key => !block.includes(key)).join('')
  return peers(old) === peers(next)
}

test('BO-29 bounded: all five-key permutations under a current or a stale membership revision', () => {
  const candidates = arrangements([...chunks.join('')])
  const failed = new Set<BlockFault>()
  let checked = 0, accepted = 0
  for (const old of arrangements(chunks)) for (const block of ['ab','cd']) {
    for (const before of [...chunks.filter(value => value !== block), '']) {
      const others = chunks.filter(value => value !== block).sort((a, b) => old.indexOf(a) - old.indexOf(b))
      const destination = before ? others.indexOf(before) : others.length
      const expected = others.toSpliced(destination, 0, block).join('')
      for (const current of [true, false]) for (const next of candidates) {
        const allowed = current && next === expected && old !== expected
        assert.equal(validMove(old, next, block, before[0] ?? '', current), allowed)
        for (const fault of ['ignore membership', 'ignore destination', 'split members'] as const) {
          if (!allowed && validMove(old, next, block, before[0] ?? '', current, fault)) failed.add(fault)
        }
        checked++
        if (allowed) accepted++
      }
    }
  }
  assert.deepEqual([checked, accepted, failed.size], [8640, 24, 3])
})

// BO-29 · #10235. One pre-demotion order, no membership or explicit decision changes.
// At most one already restored ticket can move to the end before another return.
// Paths with the same order, returned set and remaining move have the same continuations.
function returns(size: number, ownRankOnly = false) {
  const original = Array.from({ length: size + 3 }, (_, i) => i)
  const keys = original.slice(1, -2)
  const move = (order: number[], key: number) => order.filter(k => k !== key).concat(key)
  const start = { order: keys.reduce(move, original), mask: 0, moved: false, count: 1 }
  const bit = (key: number) => 1 << (key - 1)
  let layer = [start], states = 1
  for (let depth = 0; depth < size; depth++) {
    const next = new Map<string, typeof start>()
    for (const { order, mask, moved, count } of layer) {
      const prior = keys.filter(k => mask & bit(k))
      for (const displaced of moved ? [0] : [0, ...prior]) {
        const current = displaced ? move(order, displaced) : order
        for (const key of keys) {
          if (mask & bit(key)) continue
          const marked = mask | bit(key)
          const selected = (k: number) => !!((ownRankOnly ? bit(key) : marked) & bit(k))
          const result = current.filter(k => !keys.includes(k) || !selected(k))
          for (const k of keys) if (selected(k)) result.splice(k, 0, k)
          if (keys.some(k => (marked & bit(k)) && result[k] !== k)) return 'displaced'
          const unrelated = (q: number[]) => q.filter(k => !keys.includes(k) || !selected(k))
          assert.deepEqual(unrelated(result), unrelated(current))
          const used = moved || !!displaced
          const id = [marked, +used, ...result].join()
          const known = next.get(id)
          if (known) known.count += count
          else next.set(id, { order: result, mask: marked, moved: used, count })
        }
      }
    }
    layer = [...next.values()]
    states += layer.length
  }
  let direct = 0, moved = 0
  for (const state of layer) {
    assert.deepEqual(state.order, original)
    if (state.moved) moved += state.count
    else direct += state.count
  }
  return { states, direct, moved }
}

test('BO-29 · every new return keeps all previously returned siblings at their agreed positions', () => {
  assert.equal(returns(3, true), 'displaced')
  assert.deepEqual(returns(3), { states: 12, direct: 6, moved: 18 })
  assert.deepEqual(returns(10), { states: 2037, direct: 3_628_800, moved: 163_296_000 })
})

const weakerPriorities = ['ignore grant', 'stale generation', 'move another project', 'global rank', 'include promotions', 'notify editor'] as const
type PriorityFault = typeof weakerPriorities[number]

function notices(before: string, after: string, grant: boolean, current: boolean, fault?: PriorityFault) {
  if ((!grant && fault !== 'ignore grant') || (!current && fault !== 'stale generation')) return
  if (before === after || (before.indexOf('X') !== after.indexOf('X') && fault !== 'move another project')) return
  const rank = (order: string, work: string) => (fault === 'global rank' ? order : order.replace('X', '')).indexOf(work)
  const result = []
  for (const work of 'ABC') {
    const from = rank(before, work), to = rank(after, work)
    if (to > from || (fault === 'include promotions' && to < from))
      result.push([work, from, to, fault === 'notify editor' ? 'editor' : 'setter-' + work])
  }
  return result
}

test('BO-29 · only work overtaken within the project gets an addressed demotion', () => {
  const orders = arrangements([...'ABCX']), caught = new Set<PriorityFault>()
  let checked = 0, accepted = 0
  for (const before of orders) for (const after of orders) {
    // Count how many peers crossed the key in each direction, independent of the projected order.
    const losses: [string, number, number, string][] = []
    for (const work of 'ABC') {
      const ahead = (order: string) => [...'ABC'].filter(peer => order.indexOf(peer) < order.indexOf(work))
      const old = ahead(before), next = ahead(after)
      const lost = next.filter(peer => !old.includes(peer)).length - old.filter(peer => !next.includes(peer)).length
      if (lost > 0) losses.push([work, old.length, old.length + lost, 'setter-' + work])
    }
    for (const grant of [false, true]) for (const current of [false, true]) {
      const allowed = grant && current && losses.length > 0 && after[before.indexOf('X')] === 'X'
      const expected = allowed ? losses : undefined
      assert.deepEqual(notices(before, after, grant, current), expected)
      for (const fault of weakerPriorities)
        if (JSON.stringify(notices(before, after, grant, current, fault)) !== JSON.stringify(expected)) caught.add(fault)
      checked++
      if (allowed) accepted++
    }
  }
  assert.deepEqual([checked, accepted, caught.size], [2304, 120, weakerPriorities.length])
})

const weakRaises = ['private receipt', 'outside lock', 'ignore order', 'any decision', 'same text', 'partial save'] as const
type RaiseFault = typeof weakRaises[number]

// A and B inspect the repair. a and b try to commit. O orders the work, N moves a neighbour,
// T is an unrelated ordinary receipt with the same text. A third login retries after all replies are lost.
function increases(sequence: string, abortA: boolean, fault?: RaiseFault) {
  let spent = false, ordered = false, changed = false, ordinary = false
  const approved = new Set<string>(), moved: string[] = []
  for (const event of sequence) {
    if (event === 'A' || event === 'B') {
      if (!spent) approved.add(event.toLowerCase())
    } else if (event === 'T') ordinary = true
    else if (event === 'O') ordered = true
    else if (event === 'N') changed = true
    else {
      if (spent && fault !== 'private receipt' && !(fault === 'outside lock' && approved.has(event))) continue
      if (fault === 'same text' && ordinary) continue
      if (fault === 'any decision' && changed) continue
      if (ordered && fault !== 'ignore order') continue
      if (event === 'a' && abortA) {
        if (fault === 'partial save') moved.push(event)
        continue
      }
      moved.push(event)
      spent = true
    }
  }
  return moved.join('')
}

test('BO-29 · one confirmed repair can earn only one increase across logins and a lost reply', () => {
  const caught = new Set<RaiseFault>()
  let checked = 0
  for (const sequence of arrangements([...'AaBbcONT'])) {
    if (sequence.indexOf('A') > sequence.indexOf('a') || sequence.indexOf('B') > sequence.indexOf('b')) continue
    if (sequence.indexOf('c') < Math.max(sequence.indexOf('a'), sequence.indexOf('b'))) continue
    for (const abortA of [true, false]) {
      const beforeOrder = sequence.split('O')[0]
      const first = [...beforeOrder].find(step => step === 'b' || step === 'c' || (step === 'a' && !abortA)) ?? ''
      assert.equal(increases(sequence, abortA), first)
      for (const fault of weakRaises) if (increases(sequence, abortA, fault) !== first) caught.add(fault)
      checked++
    }
  }
  assert.deepEqual([checked, caught.size], [4032, weakRaises.length])
})
