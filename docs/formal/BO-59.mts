// Ticket Details. components/BO-59.md#interfaces and #v1-59-a…c,
// integration/reviews/53-65.md, FRESHNESS.md and launch/DELEGATION.md#ticket-conversation.
// V0 be8676b3 packages/aiur-ticket-detail/src/controller.mjs checks request identity.
// Its appendEarlier trusts the page, and version checks only cover finished loads.
import assert from 'node:assert/strict'
import test from 'node:test'

export const contract = {
  owner: 'BO-59',
  scope: 'A ticket dialog with three selection epochs, two repositories sharing a number, one reopening, two head revisions and two independent history sources.',
  assumptions: [
    'The host stamps each new selection, replacement subscription or renewed detail grant with a fresh increasing epoch. Callbacks retain their original request even after abort.',
    'Ordered owner revisions bind the authorized held snapshot and its attempt. Reveal only permitted history. A later version replaces earlier evidence. Claim validity comes from Work Claims.',
    'Board and detail permissions differ. The host signals loss before further display and rechecks a separately granted reply target at the effect. The original row is still focusable unless marked removed.',
  ],
  invariants: [
    'Only the current request may replace detail. An earlier page can extend its own source once. Missing, stale or unavailable history leaves a gap in that source alone. Denial clears the dialog.',
    'Older claims, attempts and review history confer no control. A transferred reply stays bound to the original worker.',
    'Revocation clears all content and actions. Missing coverage, media or time remains explicit. Viewer events cannot request a GitHub read or start an agent.',
  ],
  progress: 'Given an authorized answer, a fresh selection can load despite an ignored abort. A repeated version starts at most one held read per epoch.',
  exclusions: [
    'One page per source and one current load per version in this bound. The host owns draft storage, permissions and any eventual mutation.',
    'Packed dialog focus, oversized payload rejection, reader isolation, request counts and real transport cancellation need browser and adapter checks.',
  ],
  tickets: {
    'V1-59-A': 'Display lifecycle, holds, claim time, attempt, coverage and review without promoting history to current authority.',
    'V1-59-B': 'Coalesce notifications and match each response to selection, request, source and revision.',
    'V1-59-C': 'Clear denied details, gate replies separately and restore the authorized return target on Escape.',
  },
} as const

type Key = 'A/4/4' | 'B/4/4' | 'B/4/5'
type Epoch = 1 | 2 | 3
type Revision = 8 | 9
type Worker = 'first' | 'second'
type Source = 'review' | 'chat'
type Scope = { key: Key, epoch: Epoch, head: Revision }
type Read = Scope & { source: 'detail' | Source }
type Document = {
  key: Key, revision: Revision, worker: Worker | null, review: 'current' | 'historical'
  owner: Worker | 'unknown', age: 1 | 'unknown', claim: 'expired' | 'valid' | 'historical'
  lifecycle: 'Active' | 'Open', paused: boolean, blocked: boolean, check: 'failed' | 'unknown'
  media: 'placeholder', observed: 10, replies: 'available' | 'unknown'
}
type Status = 'loading' | 'ready' | 'denied' | 'missing' | 'unavailable' | 'stale' | 'closed'
type State = Readonly<{
  scope: Scope, status: Status, pending?: Read, card?: Document
  history?: Partial<Record<Source, 'page 5' | 'gap'>>
}>
type Target = Scope & { worker: Worker }
type Event =
  | { type: 'open' | 'notice', scope: Scope }
  | { type: 'earlier', source: Source }
  | { type: 'result', request: Read, key: Key, revision: Revision | 5, source: Read['source'], gap?: boolean }
  | { type: 'failure', request: Read, reason: 'missing' | 'unavailable' | 'denied' | 'stale' }
  | { type: 'expire', epoch: Epoch }
  | { type: 'escape', row: boolean }
  | { type: 'reply', draft: Target, grant: Target | null }
type Output = { state: State, read?: Read, focus?: Key | 'board', appended?: true, delegate?: Target }
const A: Scope = { key: 'A/4/4', epoch: 1, head: 8 }
const B: Scope = { key: 'B/4/4', epoch: 2, head: 8 }
const reopened: Scope = { key: 'B/4/5', epoch: 3, head: 9 }
const load = (scope: Scope) => ({ type: 'open', scope } as const)
const result = (scope: Scope, source: Read['source'] = 'detail') => ({
  type: 'result', request: { ...scope, source }, key: scope.key,
  revision: source === 'detail' ? scope.head : 5, source,
} as const)
const run = (...events: Event[]) => events.reduce<State | undefined>((s, e) => step(s, e).state, undefined)!

test('a failed run, expired claim and missing image do not rewrite lifecycle', () => {
  const active = run(load(A), load(B), result(B), result(A))
  assert.deepEqual(active.card, { key: B.key, revision: 8, lifecycle: 'Active', worker: 'first', check: 'failed',
    owner: 'unknown', age: 'unknown', claim: 'expired', observed: 10, review: 'current',
    paused: false, blocked: false, media: 'placeholder', replies: 'unknown' })
  const moved = run(load(B), result(B), load(reopened), result(reopened))
  assert.deepEqual(moved.card, { key: reopened.key, revision: 9, lifecycle: 'Open', worker: null, check: 'unknown',
    owner: 'unknown', age: 'unknown', claim: 'historical', observed: 10, review: 'historical',
    paused: true, blocked: true, media: 'placeholder', replies: 'unknown' })
})

test('two history sources may not replace a current head or erase a gap', () => {
  const earlier = { type: 'earlier', source: 'review' } as const
  const waiting = run(load(B), result(B), earlier)
  const ok = step(waiting, result(B, 'review'))
  assert.equal(ok.appended, true)
  assert.equal(ok.state.card?.revision, 8)
  assert.equal(step(ok.state, earlier).read, undefined)
  assert.equal(step(ok.state, result(B, 'review')).appended, undefined)
  const next = step(ok.state, { ...earlier, source: 'chat' })
  assert.equal(next.read?.source, 'chat')
  const gap = step(next.state, { ...result(B, 'chat'), gap: true })
  assert.equal(gap.appended, undefined)
  assert.deepEqual(gap.state.history, { review: 'page 5', chat: 'gap' })
  assert.equal(gap.state.card, waiting.card)
  const other = run(load(B), result(B), earlier, load(reopened), result(B, 'review'))
  assert.equal(other.status, 'loading')
  assert.equal(other.card, undefined)
  const unavailable = step(waiting, { type: 'failure', request: waiting.pending!, reason: 'unavailable' })
  assert.equal(unavailable.state.card, waiting.card)
  assert.equal(unavailable.state.history?.review, 'gap')
  const denied = step(waiting, { type: 'failure', request: waiting.pending!, reason: 'denied' })
  assert.deepEqual(denied.state, { scope: B, status: 'denied' })
})

function checkMissingHistory(reduce: typeof step) {
  const current = { ...B, head: 9 } as const
  for (const source of ['chat', 'review'] as const) {
    const other = source === 'chat' ? 'review' : 'chat'
    const waiting = run(load(current), result(current), { type: 'earlier', source: other },
      result(current, other), { type: 'earlier', source })
    assert.equal(waiting.card?.revision, 9)
    assert.equal(waiting.history?.[other], 'page 5')
    const request = waiting.pending!
    for (const reason of ['missing', 'stale', 'unavailable', 'denied'] as const) {
      const failed = { type: 'failure', request, reason } as const
      assert.deepEqual(reduce(waiting, { ...failed, request: { ...B, source } }), { state: waiting })
      const out = reduce(waiting, failed)
      if (reason === 'denied') {
        assert.deepEqual(out, { state: { scope: current, status: 'denied' } }, 'denial retained content')
      } else {
        const history = { [other]: 'page 5', [source]: 'gap' }
        assert.deepEqual(out, { state: { ...waiting, pending: undefined, history } }, 'history failure replaced detail')
      }
      assert.deepEqual(reduce(out.state, result(current, source)), { state: out.state })
    }
  }
}

test('failure of an earlier page preserves the head and sibling history unless access is denied', () => {
  checkMissingHistory(step)
  assert.throws(() => checkMissingHistory((s, e) => step(s, e.type === 'failure' && e.reason === 'missing'
    ? { ...e, reason: 'denied' } : e)), /history failure replaced detail/)
  assert.throws(() => checkMissingHistory((s, e) => step(s, e.type === 'failure' && e.reason === 'denied'
    ? { ...e, reason: 'stale' } : e)), /denial retained content/)
})

test('ten notifications cost one held read, including a cold miss or a stale response', () => {
  for (const reason of ['missing', 'unavailable', 'denied', 'stale'] as const) {
    const opened = step(undefined, load(A))
    let current = opened.state, reads = Number(!!opened.read)
    for (let i = 0; i < 10; i++) {
      const out = step(current, { type: 'notice', scope: A })
      reads += Number(!!out.read)
      current = out.state
      if (i === 5) current = step(current, { type: 'failure', reason, request: opened.read! }).state
    }
    assert.equal(reads, 1)
    assert.equal(current.status, reason)
    assert.equal(step(current, result(A)).state, current)
    assert.equal(step(current, load(B)).read?.key, B.key)
  }
})

test('expire during earlier read, keep draft target through transfer and restore the original row', () => {
  const current = run(load(B), result(B))
  const next: Scope = { ...B, head: 9 }
  const refreshed = step(current, { type: 'notice', scope: next })
  const obsolete = result(B)
  assert.equal(step(refreshed.state, obsolete).state, refreshed.state)
  assert.equal(step(refreshed.state, { type: 'notice', scope: next }).read, undefined)
  const changed = step(refreshed.state, result(next)).state
  assert.deepEqual([changed.card?.owner, changed.card?.age], ['second', 1])
  const draft: Target = { ...B, worker: 'first' }
  const grant: Target = { ...next, worker: 'second' }
  assert.equal(step(changed, { type: 'reply', draft, grant }).delegate, undefined)
  assert.equal(step(changed, { type: 'reply', draft: grant, grant: null }).delegate, undefined)
  assert.equal(step(changed, { type: 'reply', draft: { ...grant, worker: 'first' }, grant }).delegate, undefined)
  assert.equal(step(changed, { type: 'reply', draft: grant, grant }).delegate, grant)
  const pending = step(changed, { type: 'earlier', source: 'chat' }).state
  const expired = step(pending, { type: 'expire', epoch: B.epoch }).state
  assert.deepEqual(expired, { scope: next, status: 'denied' })
  assert.equal(step(expired, result(next, 'chat')).state, expired)
  assert.equal(step(expired, { type: 'reply', draft: grant, grant }).delegate, undefined)
  assert.equal(step(expired, { type: 'escape', row: true }).focus, B.key)
  assert.equal(step(expired, { type: 'escape', row: false }).focus, 'board')
})

function checkReplies(reduce: typeof step) {
  const current: Scope = { ...B, head: 9 }
  const ready = run(load(current), result(current))
  const target: Target = { ...current, worker: 'second' }
  const reply = { type: 'reply', grant: { ...target }, draft: { ...target } } as const
  assert.deepEqual(reduce(ready, reply).delegate, target)
  for (const old of [{ head: 8 }, { epoch: 1 }, { key: A.key }, { worker: 'first' }] as const)
    for (const part of ['draft', 'grant'] as const) {
      const event = { ...reply, [part]: { ...target, ...old } }
      assert.deepEqual(reduce(ready, event), { state: ready }, 'stale ' + part)
    }
  const waiting = step(ready, { type: 'earlier', source: 'chat' }).state
  assert.deepEqual(reduce(waiting, { type: 'expire', epoch: 1 }), { state: waiting }, 'expired a newer selection')
  assert.deepEqual(reduce(waiting, { type: 'expire', epoch: 2 }).state, { scope: current, status: 'denied' })
}

test('each reply input must target the live worker, ticket, epoch and head independently', () => {
  checkReplies(step)
  assert.throws(() => checkReplies((s, e) => step(s, e.type === 'reply'
    ? { ...e, draft: { ...e.draft, head: 9 } } : e)), /stale draft/)
  assert.throws(() => checkReplies((s, e) => step(s, e.type === 'reply' && e.grant
    ? { ...e, grant: { ...e.grant, epoch: 2 } } : e)), /stale grant/)
  assert.throws(() => checkReplies((s, e) => step(s, e.type === 'expire'
    ? { ...e, epoch: 2 } : e)), /expired a newer selection/)
})

type Claim = { key: Key, worker: Worker, valid: boolean, checked?: 9 }
function project(scope: Scope, claim: Claim, review: Key): Document {
  // The reopened fixture is Open and held. Revision 8 in the earlier life
  // has a failed run. Revision 9 records its transfer, independent of claim age.
  const opened = scope.key === 'B/4/5'
  const valid = claim.key === scope.key && claim.valid
  const worker = opened ? null : scope.head === 8 ? 'first' : 'second'
  return {
    key: scope.key, revision: scope.head, observed: 10, lifecycle: opened ? 'Open' : 'Active',
    paused: opened, blocked: opened, check: !opened && scope.head === 8 ? 'failed' : 'unknown',
    media: 'placeholder', worker, owner: valid ? claim.worker : 'unknown',
    age: claim.key === scope.key && claim.checked !== undefined ? 1 : 'unknown',
    claim: claim.key !== scope.key ? 'historical' : valid ? 'valid' : 'expired',
    review: review === scope.key ? 'current' : 'historical',
    replies: valid && claim.worker === worker ? 'available' : 'unknown',
  }
}

function held(scope: Scope) {
  const key = scope.key === 'B/4/5' ? 'B/4/4' : scope.key
  const claim: Claim = scope.head === 8 ? { key, worker: 'first', valid: false }
    : { key, worker: 'second', valid: true, checked: 9 }
  return project(scope, claim, key)
}

const bound = (x: Scope, y: Scope) => x.key === y.key && x.epoch === y.epoch && x.head === y.head
const request = (scope: Scope): Output => {
  const read = { ...scope, source: 'detail' } as const
  return { state: { scope, status: 'loading', pending: read }, read }
}

export function step(s: State | undefined, e: Event): Output {
  if (e.type === 'open' && (!s || s.scope.epoch < e.scope.epoch)) return request(e.scope)
  if (!s) throw new Error('load first')
  const same = { state: s }
  const { scope, status, pending } = s
  if (status === 'closed') return same
  if (e.type === 'escape') return { state: { scope, status: 'closed' }, focus: e.row ? scope.key : 'board' }
  if (status === 'denied') return same
  if (e.type === 'expire' && e.epoch === scope.epoch) return { state: { scope, status: 'denied' } }
  if (e.type === 'notice') return e.scope.key === scope.key && e.scope.epoch === scope.epoch && e.scope.head > scope.head
    ? request(e.scope) : same
  if (e.type === 'reply') {
    const worker = s.card?.worker
    if (!worker || s.card?.replies !== 'available' || !e.grant || !bound(e.grant, scope) || !bound(e.draft, scope)
        || e.grant.worker !== worker || e.draft.worker !== worker) return same
    return { state: s, delegate: e.grant }
  }
  if (e.type === 'earlier' && status === 'ready' && !pending && !s.history?.[e.source]) {
    const read = { ...scope, source: e.source }
    return { state: { ...s, pending: read }, read }
  }
  if (e.type !== 'result' && e.type !== 'failure') return same
  if (!pending || !bound(e.request, pending) || pending.source !== e.request.source) return same
  if (e.type === 'failure') {
    if (pending.source !== 'detail' && e.reason !== 'denied')
      return { state: { ...s, pending: undefined, history: { ...s.history, [pending.source]: 'gap' } } }
    return { state: { scope, status: e.reason } }
  }
  const matches = e.key === scope.key && e.source === pending.source
  if (pending.source === 'detail') {
    if (!matches || e.revision !== scope.head || e.gap) return { state: { scope, status: 'stale' } }
    return { state: { scope, status: 'ready', card: held(scope) } }
  }
  // Each source has its own single issued cursor in this domain. A missing
  // page leaves explicit uncertainty. Only an append returns true.
  const append = matches && e.revision === 5 && !e.gap
  const history = { ...s.history, [pending.source]: append ? 'page 5' : 'gap' }
  const state = { ...s, pending: undefined, history }
  return append ? { state, appended: true } : { state }
}

test('claims and reviews vary independently by lifecycle and review permissions', () => {
  for (const owner of [A, B, reopened]) for (const review of [A, B, reopened])
    for (const worker of ['first', 'second'] as const) for (const valid of [false, true])
      for (const checked of [undefined, 9] as const) {
        const card = project(B, { key: owner.key, worker, valid, checked }, review.key)
        assert.equal(card.owner, owner === B && valid ? worker : 'unknown')
        assert.equal(card.age, owner === B && checked ? 1 : 'unknown')
        assert.equal(card.review, review === B ? 'current' : 'historical')
        assert.equal(card.claim, owner !== B ? 'historical' : valid ? 'valid' : 'expired')
        const draft = { ...B, worker }
        const out = step({ scope: B, status: 'ready', card }, { type: 'reply', draft, grant: null })
        assert.equal(out.delegate, undefined)
      }
})

// The same network request can receive a bad body. Vary callback provenance
// independently of returned metadata. Only (B,2,8) owns this dialog.
function challenge(reduce: typeof step) {
  let cells = 0
  for (const source of ['detail', 'review', 'chat'] as const) {
    const s = source === 'detail' ? run(load(B))
      : run(load(B), result(B), { type: 'earlier', source })
    for (const key of [A.key, B.key, reopened.key]) for (const epoch of [1, 2, 3] as const)
      for (const head of [8, 9] as const) for (const channel of ['detail', 'review', 'chat'] as const) {
        const request = { key, epoch, head, source: channel }
        const live = key === B.key && epoch === 2 && head === 8 && channel === source
        for (const body of [A.key, B.key, reopened.key]) for (const revision of [5, 8, 9] as const)
          for (const origin of ['detail', 'review', 'chat'] as const) for (const gap of [false, true]) {
            const out = reduce(s, { type: 'result', request, key: body, revision, source: origin, gap })
            const expected = live && body === B.key && origin === source && !gap
              && (source === 'detail' ? revision === 8 : revision === 5)
            if (!live) assert.equal(out.state, s, 'superseded read')
            assert.equal(out.state.scope, B)
            assert.equal(out.read, undefined)
            assert.equal(!!out.appended, expected && source !== 'detail', 'false append')
            if (source === 'detail') assert.equal(!!out.state.card, expected, 'wrong detail')
            else {
              assert.equal(out.state.card, s.card, 'history replaced head')
              if (expected) assert.equal(out.state.history?.[source], 'page 5')
              else assert.ok(!Object.values(out.state.history ?? {}).includes('page 5'), 'false history')
            }
            cells++
          }
      }
  }
  return cells
}

test('every request identity against every returned key, source, revision and gap', () => {
  assert.equal(challenge(step), 8748)
  assert.throws(() => challenge((s, e) => step(s, e.type === 'result'
    ? { ...e, request: { ...e.request, epoch: 2 } } : e)), /superseded read/)
  assert.throws(() => challenge((s, e) => step(s, e.type === 'result' ? { ...e, key: B.key } : e)),
    /wrong detail/)
  assert.throws(() => challenge((s, e) => step(s, e.type === 'result' && e.source !== 'detail'
    ? { ...e, gap: false } : e)), /false append/)
  assert.throws(() => challenge((s, e) => {
    const out = step(s, e)
    return out.appended ? { ...out, state: { ...out.state, card: undefined } } : out
  }), /history replaced head/)
})
