// implementation/components/BO-49.md · integration/KHALA.md · components/group-chat/SKILL.md
// #9247–9250. Publication belongs to the channel. BO-50 owns worker receipts.
import assert from 'node:assert/strict'
import test from 'node:test'

export const contract = {
  owner: 'BO-49',
  scope: 'Open one thread, combine history and live messages, and submit one explicit post to a verified audience.',
  assumptions: [
    'Khala supplies stable server IDs, ordered messages, authenticated accounts and current membership. Rejoining changes the membership generation.',
    'A fixed audience requires atomic enforcement at publication and restricted history for later readers. A versioned roster alone is insufficient.',
    'The sending client persists intent by key before submission. An authenticated lookup binds the key, digest, exact audience and original scope to a server ID.',
    'On rejoin, current membership alone conveys no historical rights. A separate server grant is required to read that sender’s original receipt. This never grants old history or a new send.',
  ],
  invariants: [
    'Only messages for the current origin, account, room, thread and membership generation are visible. Losing access clears the roster and history.',
    'Overlapping pages render each ID once. A rename keeps the same identity. Presence supplies no read evidence.',
    'Discovery never posts. A changed audience, unapproved history policy or uncertain earlier post cannot trigger another send.',
  ],
  progress: 'An authorized reader with a compatible client can recover an overlap. An unknown send stays uncertain until a matching receipt is available at the original service.',
  exclusions: [
    'Three message IDs, two service identities in each mode and one post key. Real revocation signaling, client compatibility, encryption, UI cleanup and receipt persistence need independent checks.',
  ],
  tickets: {
    'V1-49-A': 'Select an approved local or hosted thread. Recheck explicit intent and direction before sharing.',
    'V1-49-B': 'Enforce the intended audience and recover a lost acknowledgement at the original service without repeating the post.',
    'V1-49-C': 'Deduplicate history and live updates. Clear the embed on revocation and display the effective listener lock.',
    'V1-49-D': 'Reopen with compatible bindings only. Reject stale cursors and preserve unresolved sends across account or host changes.',
  },
} as const

type Account = 'A' | 'B' | 'C'
type Scope = {
  origin: 'local' | 'hosted', connection: 'primary' | 'replacement', account: Account, room: 'design' | 'other'
  thread: 'T' | 'U', membership: 1 | 2
}
type Access = {
  scope: Scope, approved: boolean, signedIn: boolean, compatible: boolean
  roster: readonly Account[], listener: 'locked-async' | 'sync'
  post: boolean, reply: boolean, fixedHistory: boolean, lookup: boolean
  historicalReceipt?: Scope
}
const ids = ['m1', 'm2', 'm3'] as const
type Id = typeof ids[number]
type Page = { cursor: Scope, ids: readonly Id[], displayName: 'old' | 'new' }
type View = { scope: Scope, ids: Id[], roster: readonly Account[], listener: Access['listener'] }
const local: Scope = { origin: 'local', connection: 'primary', account: 'A', room: 'design', thread: 'T', membership: 1 }
const access: Access = {
  scope: local, approved: true, signedIn: false, compatible: true,
  roster: ['A', 'B'], listener: 'locked-async', post: true, reply: true, fixedHistory: true, lookup: true,
}
const history: Page = { cursor: local, ids: ['m1', 'm2'], displayName: 'old' }
const live: Page = { cursor: local, ids: ['m2', 'm3'], displayName: 'new' }

function same(a: Scope, b: Scope) {
  return a.origin === b.origin && a.connection === b.connection && a.account === b.account && a.room === b.room &&
    a.thread === b.thread && a.membership === b.membership
}
const canRead = (g: Access) => g.compatible && g.approved && g.roster.includes(g.scope.account) &&
  (g.scope.origin === 'local' || g.signedIn)

export function step(view: View | undefined, grant: Access, page?: Page): View | undefined {
  if (!canRead(grant)) return
  const { scope, roster, listener } = grant
  const merged = new Set(view && same(view.scope, scope) ? view.ids : [])
  if (page && same(page.cursor, scope)) for (const id of page.ids) merged.add(id)
  return { scope, roster, listener, ids: ids.filter(id => merged.has(id)) }
}

test('BO-49 · overlap, rename, revoke and discard a delayed page after rejoining', () => {
  const view = step(step(undefined, access, history), access, live)
  assert.deepEqual(view, { scope: local, ids: ['m1', 'm2', 'm3'], roster: ['A', 'B'], listener: 'locked-async' })
  assert.equal(step(view, { ...access, approved: false }, history), undefined)
  const next: Access = { ...access, scope: { ...local, membership: 2 } }
  assert.deepEqual(step(view, next, live)?.ids, [])
  assert.deepEqual(step(undefined, next, { ...live, cursor: next.scope })?.ids, ['m2', 'm3'])
})

type Post = {
  scope: Scope, key: 'k1', digest: 'first' | 'changed'
  audience: 'pair-AB' | 'live-room-including-future-readers' | 'private'
}
type Receipt = Post & { id: Id }
type Delivery = { submitted: Post, id?: Id }
type Decision = 'denied' | 'conflict' | 'unsupported' | 'uncertain' | 'accepted' | 'submit'
const intent: Post = { scope: local, key: 'k1', digest: 'first', audience: 'pair-AB' }
const matches = (a: Post, b: Post) =>
  same(a.scope, b.scope) && a.key === b.key && a.digest === b.digest && a.audience === b.audience

// This conversation requires a return route. Only 'submit' requests an effect.
// A request consumes the key before any network operation, including a lost reply.
type Rules = { exactPost: typeof matches, approvedPair: (readers: ReadonlySet<Account>) => boolean }
const verified: Rules = {
  exactPost: matches, approvedPair: readers => readers.size === 2 && readers.has('A') && readers.has('B'),
}

export function decide(grant: Access, post: Post, explicit: boolean, prior?: Delivery, receipt?: Receipt): Decision {
  return evaluate(verified, grant, post, explicit, prior, receipt)
}

function evaluate(rules: Rules, grant: Access, post: Post, explicit: boolean, prior?: Delivery, receipt?: Receipt): Decision {
  if (!canRead(grant)) return 'denied'
  const current = same(grant.scope, post.scope)
  if (!current) {
    // Submit and cursors always require the current epoch. A read-only recheck
    // keeps the original tuple including its historical membership generation.
    const historic = grant.historicalReceipt
    if (!prior || explicit || !grant.lookup || !historic || !same(historic, post.scope) ||
      grant.scope.membership <= post.scope.membership ||
      !same(grant.scope, { ...post.scope, membership: grant.scope.membership })) return 'denied'
  }
  if (prior) {
    if (!rules.exactPost(prior.submitted, post)) return 'conflict'
    if (prior.id) return 'accepted'
    return grant.lookup && receipt && rules.exactPost(receipt, post) ? 'accepted' : 'uncertain'
  }
  if (!explicit || !grant.post || post.audience === 'private') return 'denied'
  if (!grant.reply) return 'unsupported'
  if (post.audience === 'pair-AB') {
    if (!grant.fixedHistory) return 'unsupported'
    if (!rules.approvedPair(new Set(grant.roster))) return 'denied'
  }
  return 'submit'
}

test('BO-49 · discovery, invitation and unsupported features never authorize a room post', () => {
  const hosted = { ...local, origin: 'hosted' } as const
  const pending = { ...access, scope: hosted, signedIn: true, approved: false }
  assert.equal(step(undefined, pending), undefined)
  assert.equal(decide(pending, { ...intent, scope: hosted }, true), 'denied')
  assert.equal(step(undefined, { ...access, scope: hosted }), undefined)
  assert.equal(step(undefined, { ...access, compatible: false }), undefined)
  assert.equal(decide(access, intent, false), 'denied')
  assert.equal(decide(access, { ...intent, audience: 'private' }, true), 'denied')
  assert.equal(decide({ ...access, reply: false }, intent, true), 'unsupported')
  assert.equal(decide({ ...access, fixedHistory: false }, intent, true), 'unsupported')
  assert.equal(decide({ ...access, roster: ['A', 'B', 'C'] }, intent, true), 'denied')
  assert.equal(decide({ ...access, roster: ['A', 'B', 'C'], fixedHistory: false },
    { ...intent, audience: 'live-room-including-future-readers' }, true), 'submit')
})

test('BO-49 · lose the original host and recover one receipt without a hosted resend', () => {
  assert.equal(decide(access, intent, true), 'submit')
  const prior = { submitted: intent }
  const hosted: Access = { ...access, scope: { ...local, origin: 'hosted' }, signedIn: true }
  assert.equal(decide(hosted, intent, true, prior), 'denied')
  assert.equal(decide(hosted, { ...intent, scope: hosted.scope }, true, prior), 'conflict')
  assert.equal(decide(access, { ...intent, digest: 'changed' }, true, prior), 'conflict')
  assert.equal(decide(access, intent, true, prior, { ...intent, scope: hosted.scope, id: 'm1' }), 'uncertain')
  const receipt: Receipt = { ...intent, id: 'm1' }
  assert.equal(decide({ ...access, lookup: false }, intent, true, prior, receipt), 'uncertain')
  assert.equal(decide(access, intent, true, prior, receipt), 'accepted')
  assert.equal(decide(access, intent, true, { ...prior, id: 'm1' }), 'accepted')
})

test('BO-49 · exhaust two page subsets over six independently changing cursor fields and grant status', () => {
  const subset = (bits: number) => ids.filter((_, i) => bits & (1 << i))
  let n = 0
  for (let changed = 0; changed < 64; changed++) {
    const scope: Scope = {
      origin: changed & 1 ? 'hosted' : 'local', account: changed & 2 ? 'B' : 'A',
      room: changed & 4 ? 'other' : 'design', thread: changed & 8 ? 'U' : 'T',
      membership: changed & 16 ? 2 : 1, connection: changed & 32 ? 'replacement' : 'primary',
    }
    for (const approved of [false, true]) {
      const grant = { ...access, approved, scope, signedIn: true }
      for (let first = 0; first < 8; first++) for (let second = 0; second < 8; second++) {
        const old = step(undefined, access, { ...history, ids: subset(first) })
        const visible = step(old, grant, { ...live, cursor: scope, ids: subset(second) })
        const expected = changed === 0 ? first | second : second
        assert.deepEqual(visible?.ids, approved ? subset(expected) : undefined)
        // Replaying the old page can only repeat work that is already visible.
        assert.deepEqual(step(visible, grant, { ...history, ids: subset(first) }), visible)
        n++
      }
    }
  }
  assert.equal(n, 8_192)
})

function audienceOracle(check: typeof decide) {
  const eligible: number[] = []
  const accounts = ['A', 'B', 'C'] as const
  const scope: Scope = { ...local, origin: 'hosted' }
  for (let bits = 0; bits < 512; bits++) {
    const grant: Access = {
      ...access, scope, roster: accounts.filter((_, i) => bits & (1 << i)),
      approved: Boolean(bits & 8), signedIn: Boolean(bits & 16), compatible: Boolean(bits & 32),
      post: Boolean(bits & 64), reply: Boolean(bits & 128), fixedHistory: Boolean(bits & 256),
    }
    if (check(grant, { ...intent, scope }, true) === 'submit') eligible.push(bits)
  }
  // A and B only, hosted approval, login, client, posting, reply and history.
  assert.deepEqual(eligible, [0b111111011], 'substitute reader admitted by roster size')
  assert.equal(check({ ...access, roster: ['B', 'A'] }, intent, true), 'submit')
  const prior = { submitted: intent }
  const ack: Receipt = { ...intent, id: 'm1' }
  const changed = { ...intent, audience: 'live-room-including-future-readers' } as const
  assert.equal(check(access, intent, false, prior, ack), 'accepted')
  assert.equal(check(access, intent, false, prior, { ...ack, ...changed }), 'uncertain', 'receipt changed the audience')
  assert.equal(check(access, changed, true, prior, ack), 'conflict', 'key reused with different audience')
}

test('BO-49 · 512 audience decisions plus receipt checks reject count-only and audience-blind rules', () => {
  audienceOracle(decide)
  const variant = (patch: Partial<Rules>): typeof decide => (...args) => evaluate({ ...verified, ...patch }, ...args)
  assert.throws(() => audienceOracle(variant({ approvedPair: set => set.size === 2 })), /substitute reader admitted/)
  const noAudience = (a: Post, b: Post) => same(a.scope, b.scope) && a.key === b.key && a.digest === b.digest
  assert.throws(() => audienceOracle(variant({ exactPost: noAudience })), /receipt changed the audience/)
})

test('BO-49 · two same-mode services cannot share a cursor, approval or acknowledgement', () => {
  const other = { ...local, connection: 'replacement' } as const
  const next = { ...access, scope: other }
  assert.deepEqual(step(step(undefined, access, history), next, live)?.ids, [])
  assert.equal(decide(next, intent, true), 'denied')
  const late: Receipt = { ...intent, scope: other, id: 'm2' }
  assert.equal(decide(access, intent, true, { submitted: intent }, late), 'uncertain')
})

test('BO-49 · rejoining permits one expressly authorized lookup of the original receipt, never its history or another post', () => {
  const prior: Delivery = { submitted: intent }
  const receipt: Receipt = { ...intent, id: 'm3' }
  const joined: Scope = { ...local, membership: 2 }
  const current: Access = { ...access, scope: joined }
  assert.equal(decide(current, intent, false, prior, receipt), 'denied')
  const authorized = { ...current, historicalReceipt: local }
  assert.equal(decide(authorized, intent, false, prior), 'uncertain')
  assert.equal(decide(authorized, intent, false, prior, receipt), 'accepted')
  assert.equal(decide(authorized, intent, false, prior, { ...receipt, scope: joined }), 'uncertain')
  assert.equal(decide(authorized, intent, false, prior, { ...receipt, audience: 'private' }), 'uncertain')
  assert.equal(decide(authorized, intent, true, prior, receipt), 'denied')
  assert.equal(decide(authorized, intent, true), 'denied')
  assert.equal(decide(authorized, { ...intent, scope: joined }, true, prior, receipt), 'conflict')
  assert.deepEqual(step(undefined, authorized, history)?.ids, [])
  for (const change of [
    { approved: false }, { compatible: false }, { lookup: false }, { roster: ['B'] },
    { historicalReceipt: joined }, { scope: { ...joined, origin: 'hosted' }, signedIn: true },
    { scope: { ...joined, connection: 'replacement' } }, { scope: { ...joined, account: 'B' } },
    { scope: { ...joined, room: 'other' } }, { scope: { ...joined, thread: 'U' } },
  ] as const) {
    assert.equal(decide({ ...authorized, ...change }, intent, false, prior, receipt), 'denied')
  }
})
