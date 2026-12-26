import assert from 'node:assert/strict'
import test from 'node:test'

// Artifact Bridge. A model of its decisions, not a check of shipped code.
// Sources: components/BO-63.md, reviews V1-63-A to V1-63-C and the V1-63-C row
// of methods.json.
// Domains: 72 choices of a route; 256 receipts; all 852 reachable states of one
// update of version 7 by two helpers with up to three sends, where requests can
// be late or lost, two other saves can happen, access can end, and the history
// can be cut.
export const contract = {
  owner: 'BO-63',
  scope: 'Which route may read or update one approved artifact, which receipt proves it, and what follows a lost reply.',
  assumptions: [
    'The service enforces access and the base version at the moment of the write, in one step.',
    'The history of the service names the operation behind each version and says whether it is complete.',
    'The approved source gives account, version, digest and size. The request carries one operation key.',
  ],
  invariants: [
    'A refusal ends the attempt. Only a missing capability leads to an approved export or to a helper with its own exact grant.',
    'A file counts only if service, account, artifact, version, digest and size all match. Equal bytes from another account do not.',
    'A page of the application is not the file, whatever its status says.',
    'An update without a base version or without lookup by operation is not offered.',
    'One operation key writes at most once. Another try needs a complete history without that key and the unchanged base version.',
    'Only the operation key attributes a version. A newer version or equal content neither proves nor disproves the write.',
    'If the history cannot tell, the answer is uncertain and nothing is sent.',
  ],
  progress: 'With a complete history, a lost update is either attributed to its version or sent again to the unchanged base.',
  exclusions: [
    'Real accounts, services and exports. A model cannot say whether a service enforces conditions.',
    'Two approved updates of one artifact at a time.',
    'Keeping files in step. This owner moves one version once.',
  ],
  tickets: {
    'V1-63-A': 'route: native first, stop on a refusal, a helper only for a missing capability.',
    'V1-63-B': 'verify: every field of the receipt against the approved source.',
    'V1-63-C': 'settle and step: attribute version 8 to its key even when 9 is current, and never write twice.',
  },
} as const

export type Need = { operation: 'read' | 'update', native: 'works' | 'cannot' | 'denied', export: boolean, grant: 'exact' | 'other' | 'none', conditional: boolean }
export function route({ operation, native, export: exported, grant, conditional }: Need): 'native' | 'export' | 'helper' | 'stop' | 'unsupported' {
  if (native === 'denied') return 'stop'
  if (operation === 'update' && !conditional) return 'unsupported'
  if (native === 'works') return 'native'
  if (operation === 'read' && exported) return 'export'
  return grant === 'exact' ? 'helper' : 'unsupported'
}

export type Receipt = { service: string, account: string, artifact: string, version: number, digest: string, bytes: number, kind: 'file' | 'application page' }
const approved: Receipt = { service: 's', account: 'a', artifact: 'x', version: 7, digest: 'd', bytes: 10, kind: 'file' }
const fields = ['service', 'account', 'artifact', 'version', 'digest', 'bytes', 'kind'] as const
export const verify = (receipt: Receipt, status = 200) => status === 200 && fields.every(field => receipt[field] === approved[field]) ? 'verified' : 'rejected'

// Each version after 7 names the operation that made it, or another person.
export type Version = { by: 'K' | 'other', same: boolean }
// The first number that can still be read, and all versions from there.
export type History = { from: number, versions: readonly Version[], complete: boolean }
export type Settled = { result: 'committed', version: number, current: number } | { result: 'absent', current: number } | { result: 'uncertain' }
export function settle({ from, versions, complete }: History): Settled {
  const index = versions.findIndex(version => version.by === 'K'), current = from - 1 + versions.length
  if (index >= 0) return { result: 'committed', version: from + index, current }
  return complete ? { result: 'absent', current } : { result: 'uncertain' }
}

// The service sees requests when they arrive. A helper sees replies and history.
export type World = { versions: readonly Version[], hidden: number, complete: boolean, access: boolean, late: number, sends: number, asked: boolean }
export type Event = 'send' | 'send, late' | 'send, lost' | 'late one arrives' | 'other save' | 'other save, same bytes' | 'access ends' | 'history cut'
const events: Event[] = ['send', 'send, late', 'send, lost', 'late one arrives', 'other save', 'other save, same bytes', 'access ends', 'history cut']
// All helpers read the same history. A cut hides what was there at that time.
export const history = ({ versions, hidden, complete }: World): History => ({ from: 8 + hidden, versions: versions.slice(hidden), complete })
export const rules = {
  accept: (world: World) => world.access && world.versions.length === 0,
  maySend: (world: World) => {
    if (!world.asked) return true
    const seen = settle(history(world))
    return seen.result === 'absent' && seen.current === 7
  },
  settle,
}
export type Rules = typeof rules
export const start: World = { versions: [], hidden: 0, complete: true, access: true, late: 0, sends: 0, asked: false }
export function step(world: World, event: Event, allow: Rules = rules): World {
  const arrive = (now: World): World => allow.accept(now) ? { ...now, versions: [...now.versions, { by: 'K', same: true }] } : now
  if (event.startsWith('send')) {
    if (world.sends === 3 || !allow.maySend(world)) return world
    const sent = { ...world, sends: world.sends + 1, asked: true }
    return event === 'send' ? arrive(sent) : event === 'send, late' ? { ...sent, late: sent.late + 1 } : sent
  }
  if (event === 'late one arrives') return world.late ? arrive({ ...world, late: world.late - 1 }) : world
  if (event.startsWith('other')) return world.versions.filter(version => version.by === 'other').length < 2 ? { ...world, versions: [...world.versions, { by: 'other', same: event.endsWith('bytes') }] } : world
  return event === 'access ends' ? { ...world, access: false } : { ...world, hidden: world.versions.length, complete: false }
}
const run = (list: readonly Event[]) => list.reduce((world, event) => step(world, event), start)

const need: Need = { operation: 'read', native: 'works', export: true, grant: 'exact', conditional: true }
test('allowed: a native read, a helper for a missing capability, and one update', () => {
  assert.equal(route(need), 'native')
  assert.equal(route({ ...need, native: 'cannot', export: false }), 'helper')
  assert.equal(verify({ ...approved }), 'verified')
  assert.deepEqual(settle(history(run(['send']))), { result: 'committed', version: 8, current: 8 })
})

test('refused: a denied read, another account with the same bytes, an application page, and an update without conditions', () => {
  assert.equal(route({ ...need, native: 'denied' }), 'stop')
  assert.equal(route({ ...need, operation: 'update', conditional: false }), 'unsupported')
  assert.equal(route({ ...need, native: 'cannot', export: false, grant: 'other' }), 'unsupported')
  for (const change of [{ account: 'b' }, { version: 8 }, { digest: 'cut' }, { bytes: 9 }, { kind: 'application page' as const }]) assert.equal(verify({ ...approved, ...change }), 'rejected')
  const taken = run(['other save'])
  assert.deepEqual(step(taken, 'send').versions, taken.versions)
})

test('recovery: version 8 is attributed although 9 is current, and a cut history stops everything', () => {
  const later = run(['send', 'other save, same bytes'])
  assert.deepEqual(settle(history(later)), { result: 'committed', version: 8, current: 9 })
  assert.equal(step(later, 'send'), later)
  const cut = step(later, 'history cut')
  assert.deepEqual([settle(history(cut)), step(cut, 'send')], [{ result: 'uncertain' }, cut])
  // The request never arrived. The same key may try the same base again.
  const again = step(run(['send, lost']), 'send')
  assert.deepEqual(settle(history(again)), { result: 'committed', version: 8, current: 8 })
})

const flags = [false, true]
function checkRoutes(rule: typeof route) {
  let needs = 0
  for (const operation of ['read', 'update'] as const) for (const native of ['works', 'cannot', 'denied'] as const) for (const exported of flags) for (const grant of ['exact', 'other', 'none'] as const) {
    for (const conditional of flags) {
      needs++
      const chosen = rule({ operation, native, export: exported, grant, conditional })
      if (native === 'denied') assert.equal(chosen, 'stop', 'went around a refusal')
      else {
        if (operation === 'update') assert.ok(conditional || chosen === 'unsupported', 'wrote without conditions')
        if (chosen === 'helper') assert.equal(grant, 'exact', 'used a helper without its grant')
        assert.equal(chosen === 'native', native === 'works' && (operation === 'read' || conditional), 'left a working native route')
        if (operation === 'update') assert.notEqual(chosen, 'export', 'called an export an update')
        const other = operation === 'read' && exported ? 'export' : grant === 'exact' && (operation === 'read' || conditional) ? 'helper' : 'unsupported'
        if (native === 'cannot') assert.equal(chosen, other, 'missed an allowed route')
      }
    }
  }
  return needs
}

function checkReceipts(rule: typeof verify) {
  const other: Receipt = { service: 't', account: 'b', artifact: 'y', version: 8, digest: 'e', bytes: 9, kind: 'application page' }
  let receipts = 0
  for (let set = 0; set < 256; set++) {
    const mixed = Object.fromEntries(fields.map((field, index) => [field, (set & 1 << index ? other : approved)[field]])) as Receipt
    const result = rule(mixed, set & 128 ? 404 : 200)
    if (set === 0) assert.equal(result, 'verified', 'rejected the approved file')
    else assert.equal(result, 'rejected', 'accepted a different source')
    receipts++
  }
  return receipts
}

function explore(allow: Rules) {
  const queue = [start], seen = new Set([JSON.stringify(start)])
  for (const world of queue) {
    // What really happened decides whether the account is right.
    const written = world.versions.flatMap((version, index) => version.by === 'K' ? [8 + index] : []), told = allow.settle(history(world))
    if (told.result === 'committed') assert.deepEqual([told.version, told.current], [written[0], 7 + world.versions.length], 'named the wrong version')
    if (told.result === 'absent') assert.equal(written.length, 0, 'denied a write that happened')
    if (world.complete) assert.notEqual(told.result, 'uncertain', 'doubted a complete history')
    for (const event of events) {
      const next = step(world, event, allow), wrote = next.versions.filter(version => version.by === 'K').length - written.length
      if (wrote) {
        assert.ok(world.access, 'wrote after access ended')
        assert.ok(written.length === 0, 'wrote twice')
        assert.equal(world.versions.length, 0, 'overwrote a newer save')
      }
      if (event === 'send' && !world.asked) assert.equal(next.sends, 1, 'refused the first request')
      if (next.sends > world.sends && world.asked) assert.ok(world.complete && world.versions.length === 0, 'sent again without proof')
      const key = JSON.stringify(next)
      if (!seen.has(key)) { seen.add(key); queue.push(next) }
    }
  }
  return seen.size
}

test('exhaustive: routes and receipts', () => assert.deepEqual([checkRoutes(route), checkReceipts(verify)], [72, 256]))
test('exhaustive: none of 852 reachable states has two writes or a wrong account', () => assert.equal(explore(rules), 852))

test('negative control: each check catches a real weaker rule, for the expected reason', () => {
  const fails = (work: () => unknown, message: RegExp) => assert.throws(work, { name: 'AssertionError', message })
  fails(() => checkRoutes(item => route({ ...item, native: item.native === 'denied' ? 'cannot' : item.native })), /went around a refusal/)
  fails(() => checkRoutes(item => route({ ...item, conditional: true })), /wrote without conditions/)
  fails(() => checkRoutes(item => route({ ...item, grant: item.grant === 'other' ? 'exact' : item.grant })), /used a helper without its grant/)
  fails(() => checkRoutes(item => item.native === 'works' && item.operation === 'read' ? 'export' : route(item)), /left a working native route/)
  for (const field of fields) fails(() => checkReceipts((receipt, status) => verify({ ...receipt, [field]: approved[field] }, status)), /accepted a different source/)
  fails(() => checkReceipts(receipt => verify(receipt)), /accepted a different source/)
  const weaker: [Partial<Rules>, RegExp][] = [
    // Conditions left out at the service.
    [{ accept: world => rules.accept({ ...world, access: true }) }, /wrote after access ended/],
    [{ accept: world => world.access && !world.versions.some(version => version.by === 'K') }, /overwrote a newer save/],
    [{ accept: world => world.access && world.versions.every(version => version.by === 'K') }, /wrote twice/],
    // A helper that tries again at once, or on the newest version.
    [{ maySend: () => true }, /sent again without proof/],
    [{ maySend: world => !world.asked || settle(history(world)).result === 'absent' }, /sent again without proof/],
    [{ maySend: world => !world.asked || settle(history(world)).result !== 'committed' }, /sent again without proof/],
    [{ maySend: world => rules.maySend({ ...world, asked: true }) }, /refused the first request/],
    // Reading a cut history as empty, equal content as ours, and the newest version as ours.
    [{ settle: seen => settle({ ...seen, complete: true }) }, /denied a write that happened/],
    [{ settle: seen => settle({ ...seen, versions: seen.versions.map(version => version.same ? { ...version, by: 'K' } : version) }) }, /named the wrong version/],
    [{ settle: seen => { const found = settle(seen); return found.result === 'committed' ? { ...found, version: found.current } : found } }, /named the wrong version/],
    [{ settle: seen => settle({ ...seen, complete: false }) }, /doubted a complete history/],
  ]
  for (const [change, reason] of weaker) fails(() => explore({ ...rules, ...change }), reason)
  // The unchanged rules pass in the same kind of wrapper.
  assert.deepEqual([checkRoutes(item => route({ ...item })), checkReceipts((receipt, status) => verify({ ...receipt }, status))], [72, 256])
  assert.equal(explore({ accept: world => rules.accept({ ...world }), maySend: world => rules.maySend({ ...world }), settle: seen => settle({ ...seen, versions: [...seen.versions] }) }), 852)
})
