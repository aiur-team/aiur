import assert from 'node:assert/strict'
import test from 'node:test'

// Sources: docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-33.md, integration/reviews/27-39.md, integration/methods.json (V1-33-A),
// integration/OPTIMIZE.md, components/group-delivery/src/measure.ts.
// Domain of one ticket: seven kinds of facts with up to four times each, a creation after the window, two claimed creations around or after the ends, two partial merges,
// two merges after the window, a copy, a second claim or a correction of the merge, a late record, a merge without a ticket, and both input orders.
// Domain of quiet time: eight hours, a limit of three, three possible signs of progress, two waits with every start and end, two windows and an end of the work.
// Domain of idle slots: two half hours and two reports of 300 kinds each, with every pair in both orders and a mirror of the first.
// Domain of the digest: one usage value with a correction, one retry with a mirror, one job with a known or missing ready time, one merge that can still be open,
// one approval that covers two tickets, two frozen versions, three readers, three levels of access, and every order. The wait alone: every pair of five times.
export const contract = {
  owner: 'BO-33',
  scope: 'Delivery times, quiet time, unused slots and one frozen digest, calculated from facts that others recorded.',
  assumptions: [
    'Each fact names its original record. A copy keeps that name, and a correction has its own name and points to the record of the same ticket and kind that it replaces.',
    'The tracker says which merge closes the ticket. Earlier merges are marked as intermediate.',
    'Hours and slots come from one clock per host. Eligible tasks are already funded.',
    'The caller checks the reader before each view, not only when the digest was made.',
  ],
  invariants: [
    'Every ticket that existed in the window stays in the count: open, cancelled, closed without proof and unknown too.',
    'A ticket with only a request before the cutoff, and every claimed creation at or after it, is named apart. It is no gap and not part of the count.',
    'A ticket without any record before the cutoff is left out. Any other early work, also a partial merge, keeps its line as unknown.',
    'An end before every claimed creation is impossible, also while nobody knows which claim is true. An end between two claims counts, but it has no duration from the creation.',
    'A closing merge before the last partial merge is impossible. Partial merges are separate events, not two claims.',
    'An impossible merge or proof loses only itself. Another valid end still decides. A cancellation beside a merge or a proof, and one or a close before the creation, stay unknown.',
    'The closing merge and the verification are two different times. Neither replaces the other, and a close or a cancellation is neither.',
    'A missing or disputed time gives no value and stays visible. It is never zero and never "open". Claims that are all after the window are no dispute: the end is not in it.',
    'A record that was seen after the observation cutoff changes only a later digest.',
    'No report is made for a window that was not observed to its end, and a fact that was seen before it happened gives no time.',
    'A correction replaces only a fact of its own ticket and kind. A foreign one, or two that replace each other, make the time unknown and never remove it.',
    'A fact without a ticket makes that event unknown for each ticket that does not have it.',
    'Quiet time counts each hour once, however many waits and signals overlap.',
    'A physical slot counts once per moment, only while a funded task waits. A moment without a reliable report is a gap.',
    'The wait before the queue is known only from two times in the right order. A missing or impossible one is unknown and named, never zero. Open work stays in the digest.',
    'One approval of several tickets is one intervention, and the digest names its record. It is evidence and no cause.',
    'A frozen digest gives every reader the same numbers and reads no source. A reader with less access gets no totals, and one without access does not learn that the digest exists.',
  ],
  progress: 'If the facts of a ticket are complete and agree, one freeze gives its values. A gap closes only when a new record arrives and a new digest is frozen.',
  exclusions: [
    'Why something was slow. Optimize (BO-62) looks for causes, and BO-61 for uncertainty.',
    'Failures of a ticket. The merged code counts them, and an early one keeps the line of a ticket that was created later.',
    'Work that crosses the start of the window, and samples of a product. The tests of the merged code cover them.',
    'Time per host of idle slots when a task fits only one host. Here every waiting task fits every reported slot.',
    'Agreement with the code on damaged records. A disputed end beside another end is unknown here, and so is the event of a fact without a ticket. The code can give a state and a duration.',
    'With one claim of an end in the window and one after it, the answer here is unknown. The code takes the one in the window.',
    'The code also reads the time of a damaged creation, sets no limit on when a record was seen, and expects that BO-31 has applied the corrections. This model applies them.',
    'Tamper protection. The digest name is not a signature.',
  ],
  tickets: {
    'V1-33-A': 'measure: scope first, then one row per ticket with separate merge, verification, open age and outcome.',
    'V1-33-B': 'quietIntervals: the union of long silence and declared waits, cut to the window.',
    'V1-33-C': 'idleSlotHours: free physical slots and waiting tasks at the same moment, once per slot.',
    'V1-33-D': 'step: freeze, view and checkpoint, with usage, retries, the wait before the queue, the merge and interventions. The three readers have to be compared live. Here they get one value.',
  },
} as const

type Kind = 'requested' | 'created' | 'intermediate' | 'merged' | 'verified' | 'cancelled' | 'closed'
export type Fact = { project: string, target: string, ticket: string, record: string, kind: Kind, at: number | null, seen: number, corrects?: string }
export type Ask = { project: string, target: string, until: number, seenBy: number }
export type Outcome = 'open' | 'merged' | 'verified' | 'cancelled' | 'closed without proof' | 'unknown'
export type Line = { ticket: string, outcome: Outcome, mergeMs: number | null, verifyMs: number | null, openMs: number | null }
export type Weaker = 'any merge closes' | 'verification is the merge' | 'close means verified' | 'cancelled is open' | 'missing creation is zero' | 'take the first claim' | 'copies are claims' |
  'late records count' | 'drop unfinished' | 'corrections are claims' | 'events after the cutoff' | 'order does not matter to time' |
  'a reused record counts' | 'any correction removes' | 'half a window is enough' | 'seen before it happened' | 'a fact without a ticket is dropped' | 'a later ticket misses its creation' |
  'two creations allow any end' | 'the first claim starts the clock' | 'one impossible end loses all' | 'a partial merge is no work' | 'a ticket without an early record is reported' |
  'parts are claims' | 'late claims dispute'

/** permits is asked before any fact is read. One foreign fact refuses the whole read. */
export function measure(ask: Ask, facts: readonly Fact[], permits: (project: string, target: string) => boolean, weaker?: Weaker):
  { lines: Line[], later: string[], gaps: string[], excluded: number } | 'forbidden' | 'invalid-window' {
  if (!ask.project.trim() || !ask.target.trim() || !permits(ask.project, ask.target)) return 'forbidden'
  if (!Number.isSafeInteger(ask.until) || ask.until <= 0 || !Number.isSafeInteger(ask.seenBy) || (ask.seenBy < ask.until && weaker !== 'half a window is enough')) return 'invalid-window'
  if (facts.some(fact => fact.project !== ask.project || fact.target !== ask.target)) return 'forbidden'
  const known = facts.filter(fact => fact.seen <= ask.seenBy || weaker === 'late records count')
  const same = (a: Fact, b: Fact) => weaker === 'any correction removes' || (a.ticket === b.ticket && a.kind === b.kind)
  const replaced = (fact: Fact) => known.some(other => other.corrects === fact.record && same(other, fact))
  const gaps = new Set<string>(), lines: Line[] = [], later: string[] = [], records = new Map<string, Set<string>>()
  // One record is one fact. With two contents nobody knows which one is true.
  for (const fact of known) records.set(fact.record, (records.get(fact.record) ?? new Set()).add(JSON.stringify([fact.ticket, fact.kind, fact.at, fact.corrects ?? null])))
  const usable = (fact: Fact) => fact.record.trim() !== '' && (records.get(fact.record)!.size === 1 || weaker === 'a reused record counts')
  const when = (fact: Fact) => usable(fact) && fact.at !== null && Number.isSafeInteger(fact.at) && fact.at >= 0 && (fact.seen >= fact.at || weaker === 'seen before it happened') &&
    (weaker === 'any correction removes' || known.every(other => other.record !== fact.corrects || same(other, fact))) ? fact.at : null
  const nameless = weaker === 'a fact without a ticket is dropped' ? [] : known.filter(fact => !fact.ticket.trim())
  if (nameless.length) gaps.add('a fact without a ticket')
  for (const ticket of [...new Set(known.map(fact => fact.ticket))].filter(name => name.trim()).sort()) {
    const mine = known.filter(fact => fact.ticket === ticket && (!replaced(fact) || weaker === 'corrections are claims'))
    const births = [...new Set(mine.filter(fact => fact.kind === 'created').map(when))]
    const first = births.length && !births.includes(null) && (births.length === 1 || weaker !== 'two creations allow any end') ? Math.min(...births as number[]) : null
    const isLater = first !== null && first >= ask.until && weaker !== 'a later ticket misses its creation' && weaker !== 'events after the cutoff'
    // Corrections that replace each other leave no time, so they can be early.
    const early = known.filter(fact => fact.ticket === ticket && (mine.includes(fact) ? !((when(fact) ?? 0) >= ask.until) : !mine.some(({ kind }) => kind === fact.kind)))
    if (!early.length && weaker !== 'events after the cutoff' && weaker !== 'a ticket without an early record is reported') continue
    if (isLater && early.every(({ kind }) => kind === 'requested' || (kind === 'intermediate' && weaker === 'a partial merge is no work'))) { later.push(ticket); continue }
    // undefined: it did not happen before the cutoff. null: nobody can say when.
    const at = (kind: Kind) => {
      const claims = mine.filter(fact => fact.kind === kind || (weaker === 'any merge closes' && kind === 'merged' && fact.kind === 'intermediate'))
      const times = [...new Set(claims.map(when))]
      // Corrections that replace each other leave nothing, but it did happen.
      if (!times.length && weaker !== 'any correction removes' && known.some(fact => fact.ticket === ticket && fact.kind === kind)) times.push(null)
      // It can be the missing event of this ticket.
      if (!times.length && nameless.some(fact => fact.kind === kind && !((when(fact) ?? 0) >= ask.until))) times.push(null)
      // Each part is its own event. The last one before the cutoff counts, and one without a time decides nothing.
      if (kind === 'intermediate' && weaker !== 'parts are claims') {
        if (times.includes(null)) gaps.add(ticket + ' no time for ' + kind)
        return times.filter(time => time !== null).filter(time => time < ask.until || weaker === 'events after the cutoff').sort((a, b) => b - a)[0]
      }
      // Whichever claim is true, it did not happen in the window. A creation has its own rule above.
      if (kind !== 'created' && times.every(time => time !== null && time >= ask.until) &&
        weaker !== 'late claims dispute' && weaker !== 'events after the cutoff') return undefined
      if (weaker === 'copies are claims' ? claims.length > 1 : times.length > 1 && weaker !== 'take the first claim') { gaps.add(ticket + ' two claims of ' + kind); return null }
      if (times[0] === null) gaps.add(ticket + ' no time for ' + kind)
      return times[0] !== undefined && times[0] !== null && times[0] >= ask.until && weaker !== 'events after the cutoff' ? undefined : times[0]
    }
    const [requested, inWindow, intermediate, merged, verified, cancelled, closed] = (['requested', 'created', 'intermediate', 'merged', 'verified', 'cancelled', 'closed'] as const).map(at)
    const created = weaker === 'the first claim starts the clock' ? first : isLater ? null : inWindow
    const before = (a: number | null | undefined, b: number | null | undefined) => weaker !== 'order does not matter to time' && a != null && b != null && a < b
    const ended = [merged, verified, cancelled, closed].some(time => time !== undefined)
    if (created == null && weaker !== 'missing creation is zero') gaps.add(ticket + (isLater ? ' created after the cutoff' : ' no creation'))
    const from = created ?? (weaker === 'missing creation is zero' ? 0 : null)
    // Only the disputed end loses its value.
    const noMerge = before(merged, first) || before(merged, intermediate), noProof = before(verified, first) || before(verified, merged) || before(verified, requested)
    const noEnd = before(cancelled, first) || before(closed, first) || (cancelled !== undefined && (merged !== undefined || verified !== undefined))
    if (noMerge || noProof || noEnd) gaps.add(ticket + ' impossible order')
    if (verified != null && requested == null) gaps.add(ticket + ' no request')
    const unclear = isLater || noEnd || (weaker === 'one impossible end loses all' && (noMerge || noProof)) || [merged, verified, cancelled, closed].includes(null)
    const outcome: Outcome = unclear ? 'unknown' : cancelled !== undefined ? weaker === 'cancelled is open' ? 'open' : 'cancelled' : verified !== undefined && !noProof ? 'verified' :
      merged !== undefined && !noMerge ? 'merged' :
      closed !== undefined ? weaker === 'close means verified' ? 'verified' : 'closed without proof' : from === null || noMerge || noProof ? 'unknown' : 'open'
    const end = weaker === 'verification is the merge' ? verified ?? merged : merged
    lines.push({ ticket, outcome, mergeMs: from !== null && end != null && !noMerge && !noEnd ? end - from : null, verifyMs: requested != null && verified != null && !noProof &&
      !noEnd ? verified - requested : null,
      openMs: outcome === 'open' && from !== null && (!ended || weaker) ? ask.until - from : null })
  }
  return { lines: weaker === 'drop unfinished' ? lines.filter(line => line.outcome !== 'open') : lines, later, gaps: [...gaps].sort(), excluded: facts.length - known.length }
}

const scope = { project: 'P', target: 'main' }, ask: Ask = { ...scope, until: 100, seenBy: 100 }, yes = () => true
const fact = (ticket: string, kind: Kind, at: number | null, more: Partial<Fact> = {}): Fact => ({ ...scope, ticket, record: [ticket, kind, at].join('/'), kind, at, seen: at ?? 0, ...more })
const report = (facts: readonly Fact[], change: Partial<Ask> = {}, weaker?: Weaker) => { const result = measure({ ...ask, ...change }, facts, yes,
  weaker); assert.ok(typeof result === 'object'); return result }

test('BO-33 allowed: merge 70, verification 90, an open ticket of 90, a cancellation and a close without proof', () => {
  const facts = [fact('a', 'requested', 0), fact('a', 'created', 0), fact('b', 'created', 10), fact('a', 'intermediate', 20), fact('a', 'merged', 70), fact('a', 'verified', 90),
    fact('c', 'created', 0), fact('c', 'cancelled', 12), fact('d', 'created', 10), fact('d', 'closed', 80)]
  const { lines, gaps } = report(facts)
  assert.deepEqual(lines, [{ ticket: 'a', outcome: 'verified', mergeMs: 70, verifyMs: 90, openMs: null }, { ticket: 'b', outcome: 'open', mergeMs: null, verifyMs: null, openMs: 90 },
    { ticket: 'c', outcome: 'cancelled', mergeMs: null, verifyMs: null, openMs: null }, { ticket: 'd', outcome: 'closed without proof', mergeMs: null, verifyMs: null, openMs: null }])
  assert.deepEqual(gaps, [])
  assert.deepEqual(report([...facts, ...facts].reverse()).lines, lines)
})

test('BO-33 refused: a foreign fact, a reader without permission, two claims and a verification before the merge', () => {
  let reads = 0
  const guarded = new Proxy([] as Fact[], { get(target, key, self) { reads++; return Reflect.get(target, key, self) } })
  assert.deepEqual([measure(ask, guarded, () => false), reads], ['forbidden', 0])
  for (const wrong of [{ project: 'Q' }, { target: 'next' }]) assert.equal(measure(ask, [fact('a', 'created', 0), fact('a', 'merged', 5, wrong)], yes), 'forbidden')
  assert.equal(measure({ ...ask, until: 0 }, [], yes), 'invalid-window')
  for (const blank of [{ project: ' ' }, { target: '' }]) assert.equal(measure({ ...ask, ...blank }, [], yes), 'forbidden')
  // The window ends just before 100. An end before the creation is no end.
  assert.equal(report([fact('a', 'created', 0), fact('a', 'merged', 100)]).lines[0].outcome, 'open')
  // Exactly 100 is after the window for a creation, for its merge and for a merge without a ticket. Ticket b has no early record.
  const edge = [fact('a', 'created', 0), fact('b', 'created', 100), fact('b', 'merged', 100), fact(' ', 'merged', 100)]
  assert.deepEqual([report(edge).lines.map(line => [line.ticket, line.outcome]), report(edge).later], [[['a', 'open']], []])
  const late = (weaker?: Weaker) => { const { lines, later } = report([fact('a', 'created', 100), fact('b', 'merged', 110)], { seenBy: 130 }, weaker); return [lines.length, later.length] }
  assert.deepEqual([late(), late('a ticket without an early record is reported')], [[0, 0], [1, 1]])
  // Requested at 90 and created at 110. That is a new ticket, not a missing creation.
  const fresh = [fact('a', 'created', 0), fact('late', 'requested', 90), fact('late', 'created', 110)], told130 = (weaker?: Weaker) => { const { lines, later, gaps } = report(fresh, { seenBy: 130 },
    weaker); return [lines.length, later, gaps] }
  assert.deepEqual([told130(), told130('a later ticket misses its creation')], [[1, ['late'], []], [2, [], ['late no creation']]])
  // A part of it was merged at 50. That is work, and nobody can say how the ticket stood.
  const part = (weaker?: Weaker) => { const { lines, later, gaps } = report([...fresh, fact('late', 'intermediate', 50)], { seenBy: 130 }, weaker); return [lines[1]?.outcome, later, gaps] }
  assert.deepEqual([part(), part('a partial merge is no work')], [['unknown', [], ['late created after the cutoff']], [undefined, ['late'], []]])
  // Two merges that replace each other can both be early.
  const lost = [fact('a', 'created', 110), fact('a', 'merged', 70, { corrects: 'a/merged/75' }), fact('a', 'merged', 75, { corrects: 'a/merged/70' })]
  assert.deepEqual(report(lost, { seenBy: 130 }).lines.map(line => line.outcome), ['unknown'])
  for (const kind of ['cancelled', 'closed'] as const) assert.equal(report([fact('a', 'created', 20), fact('a', kind, 10)]).lines[0].outcome, 'unknown')
  const disputed = report([fact('a', 'created', 0), fact('a', 'merged', 70), fact('a', 'merged', 75)])
  assert.deepEqual([disputed.lines[0].outcome, disputed.lines[0].mergeMs, disputed.gaps], ['unknown', null, ['a two claims of merged']])
  // The record of the merge also claims something about another ticket.
  const reused = [fact('a', 'created', 0), fact('a', 'merged', 70), fact('b', 'created', 5, { record: 'a/merged/70' })]
  assert.deepEqual([report(reused).lines.map(line => line.outcome), report(reused, {}, 'a reused record counts').lines.map(line => line.outcome)], [['unknown', 'unknown'], ['merged', 'open']])
  for (const at of [-1, 0.5, Infinity]) assert.deepEqual([report([fact('a', 'created', 0), fact('a', 'merged', at, { seen: 1 })]).lines[0].outcome], ['unknown'])
  // The record of b tries to remove the merge of a. Two corrections in a circle remove each other.
  const foreign = [fact('a', 'created', 0), fact('a', 'merged', 70), fact('b', 'created', 0), fact('b', 'merged', 80, { corrects: 'a/merged/70' })]
  const circle = [fact('a', 'created', 0), fact('a', 'merged', 70, { corrects: 'a/merged/75' }), fact('a', 'merged', 75, { corrects: 'a/merged/70' })]
  const chain = [fact('a', 'created', 0), fact('a', 'merged', 60), fact('a', 'merged', 70, { corrects: 'a/merged/60' }), fact('a', 'merged', 75, { corrects: 'a/merged/70' })]
  const told = (facts: Fact[], weaker?: Weaker) => report(facts, {}, weaker).lines.map(line => line.outcome + ' ' + line.mergeMs)
  assert.deepEqual([told(foreign), told(foreign, 'any correction removes')], [['merged 70', 'unknown null'], ['open null', 'merged 80']])
  assert.deepEqual([told(circle), told(circle, 'any correction removes'), told(chain)], [['unknown null'], ['open null'], ['merged 75']])
  assert.deepEqual([told([fact('a', 'created', 0), fact('a', 'merged', 70, { corrects: 'a/created/0' })]), told([fact('a', 'created', 0), fact('a', 'merged', 70, { seen: 60 })])],
    [['unknown null'], ['unknown null']])
  assert.equal(told([fact('a', 'created', 0), fact('a', 'merged', 70, { seen: 60 })], 'seen before it happened')[0], 'merged 70')
  // Seen until 50, but the window ends at 100. Nobody knows whether the ticket was open that long.
  assert.equal(measure({ ...ask, seenBy: 50 }, [fact('a', 'created', 0)], yes), 'invalid-window')
  assert.equal(report([fact('a', 'created', 0)], { seenBy: 50 }, 'half a window is enough').lines[0].openMs, 100)
  const early = report([fact('a', 'requested', 0), fact('a', 'created', 0), fact('a', 'merged', 70), fact('a', 'verified', 60)]).lines[0]
  assert.deepEqual([early.mergeMs, early.verifyMs, early.outcome], [70, null, 'merged'])
  // Two parts are two events. The merge at 70 cannot close a ticket that still got a part at 80. A part after the window, or without a time, changes nothing.
  const parts = (times: (number | null)[], weaker?: Weaker) => { const { lines: [{ outcome, mergeMs }], gaps } = report([fact('a', 'created', 0), fact('a', 'merged', 70),
    ...times.map(at => fact('a', 'intermediate', at))], { seenBy: 130 }, weaker); return [outcome, mergeMs, ...gaps] }
  assert.deepEqual([parts([20, 80]), parts([50, 20]), parts([20, 100]), parts([20, null])],
    [['unknown', null, 'a impossible order'], ['merged', 70], ['merged', 70], ['merged', 70, 'a no time for intermediate']])
  assert.deepEqual(parts([20, 80], 'parts are claims'), ['merged', 70, 'a two claims of intermediate'])
  // Two claims after the window, also exactly at its end, are no end in it. With one of them inside nobody knows.
  const pair = (kind: Kind, times: number[], more: Fact[] = [], weaker?: Weaker) => { const { lines: [{ outcome, mergeMs, openMs }], gaps } = report([fact('a', 'created', 0), ...more,
    ...times.map(at => fact('a', kind, at))], { seenBy: 130 }, weaker); return [outcome, mergeMs, openMs, ...gaps] }
  const merged60 = [fact('a', 'merged', 60)]
  assert.deepEqual([pair('merged', [100, 120]), pair('closed', [110, 120], merged60), pair('merged', [90, 110])],
    [['open', null, 100], ['merged', 60, null], ['unknown', null, null, 'a two claims of merged']])
  assert.deepEqual([pair('merged', [110, 120], [], 'late claims dispute')[0], pair('closed', [110, 120], merged60, 'late claims dispute')[0]], ['unknown', 'unknown'])
  // Only the impossible end is lost. The other one, or a close, still decides. Without one the state is unknown.
  const ends = (some: Partial<Record<Kind, number>>, weaker?: Weaker) => { const facts = Object.entries({ requested: 0, created: 10, ...some }).map(([kind, at]) => fact('a', kind as Kind, at))
    const { lines: [{ outcome, mergeMs, verifyMs }], gaps } = report(facts, {}, weaker); assert.deepEqual(gaps, ['a impossible order']); return [outcome, mergeMs, verifyMs] }
  assert.deepEqual([ends({ merged: 70, verified: 5 }), ends({ merged: 5, verified: 60 }), ends({ merged: 5, closed: 80 }), ends({ merged: 5 }), ends({ verified: 5 })],
    [['merged', 60, null], ['verified', null, 60], ['closed without proof', null, null], ['unknown', null, null], ['unknown', null, null]])
  assert.deepEqual([ends({ merged: 70, closed: 5 })[0], ends({ merged: 5, cancelled: 80 })[0], ends({ verified: 60, cancelled: 80 })[0]], ['unknown', 'unknown', 'unknown'])
  assert.equal(ends({ merged: 5, verified: 60 }, 'one impossible end loses all')[0], 'unknown')
})

test('BO-33 recovery: a correction and a second record seen after the cutoff change only the later report', () => {
  const facts = [fact('a', 'created', 0), fact('a', 'merged', 70), fact('a', 'merged', 80, { seen: 120, corrects: 'a/merged/70' }), fact('b', 'created', 10), fact('b', 'merged', 80, { seen: 120 })]
  const old = report(facts), later = report(facts, { seenBy: 120 })
  assert.deepEqual([old.lines.map(line => [line.mergeMs, line.openMs]), old.excluded], [[[70, null], [null, 90]], 2])
  assert.deepEqual([later.lines.map(line => [line.mergeMs, line.openMs]), later.gaps], [[[80, null], [70, null]], []])
})

function tickets(weaker?: Weaker) {
  let count = 0, wrong = 0
  const seen: Record<string, number> = { 'left out': 0, later: 0 }
  for (const requested of [undefined, 0]) for (const births of [[], [0], [10], [110], [10, 65], [110, 120]]) for (const parts of [[], [20], [20, 80]]) for (const merged of [undefined, null, 5, 70,
    120]) for (const verified of [undefined, 60, 90])
    for (const cancelled of [undefined, 12]) for (const closed of [undefined, 80]) for (const extra of ['none', 'copy', 'claim', 'correction', 'late', 'nameless', 'later claim'] as const) {
      if ((merged === undefined && !['none', 'nameless'].includes(extra)) || (extra === 'later claim' && merged !== 120)) continue
      if (weaker && wrong) return { count, wrong, seen }
      const facts = Object.entries({ requested, merged, verified, cancelled, closed }).flatMap(([kind, at]) =>
        at === undefined ? [] : [fact('t', kind as Kind, at)])
      facts.push(...births.map(at => fact('t', 'created', at)), ...parts.map(at => fact('t', 'intermediate', at)))
      if (extra === 'later claim') facts.push(fact('t', 'merged', 110))
      const first = facts.find(({ kind }) => kind === 'merged')
      if (extra === 'copy') facts.push({ ...first! })
      if (extra === 'claim') facts.push(fact('t', 'merged', 75))
      if (extra === 'correction') facts.push(fact('t', 'merged', 75, { corrects: first!.record }))
      if (extra === 'late') facts.push(fact('t', 'merged', 75, { seen: 131 }))
      if (!facts.length) continue
      if (extra === 'nameless') facts.push(fact(' ', 'merged', 75))
      count++
      const { lines, later, gaps } = report(facts, { seenBy: 130 }, weaker), line = lines[0]
      // What happened before 100: a request, a claimed creation, or work.
      const low = births[0] ?? 0, clock = births.length === 1 && low < 100 ? low : null
      const worked = [parts[0], verified, cancelled, closed].some(at => at !== undefined) || (merged !== undefined && merged !== 120) || extra === 'claim' || extra === 'correction'
      const place = low < 100 && births.length || worked ? 'count' : requested === undefined ? 'left out' : births.length ? 'later' : 'count'
      if (later.join() !== (place === 'later' ? 't' : '') || lines.length !== Number(place === 'count')) { wrong++; continue }
      if (JSON.stringify(report([...facts].reverse(), { seenBy: 130 }, weaker)) !== JSON.stringify({ lines, later, gaps, excluded: Number(extra === 'late') })) wrong++
      if (place !== 'count') { seen[place]++; if (gaps.join() !== (extra === 'nameless' ? 'a fact without a ticket' : '')) wrong++; continue }
      // What a person reads in the records: the closing time that everybody agrees on, inside the window.
      const landing = extra === 'claim' || (extra === 'nameless' && merged === undefined) ? null : extra === 'correction' ? 75 : merged === 120 ? undefined : merged, stopped = cancelled !== undefined
      const sane = landing != null && landing >= low && landing >= (parts.at(-1) ?? 0) && !stopped, proof = verified !== undefined && verified >= Math.max(low, landing ?? 0) && !stopped
      const ended = landing !== undefined || verified !== undefined, foul = stopped && (ended || low > 12) || (closed !== undefined && low > 80)
      const told = low > 100 || landing === null || foul ? 'unknown' : stopped ? 'cancelled' : proof ? 'verified' : sane ? 'merged' : closed !== undefined ? 'closed without proof' :
        ended || clock === null ? 'unknown' : 'open'
      if (line.outcome !== told) wrong++
      else if (line.mergeMs !== (sane && !foul && clock !== null ? landing - clock : null)) wrong++
      else if (line.verifyMs !== (proof && !foul && requested !== undefined ? verified - requested : null)) wrong++
      else if (line.openMs !== (told === 'open' ? 100 - clock! : null)) wrong++
      else if ((told === 'unknown' || clock === null || (landing !== undefined && !sane) || (verified !== undefined && !proof)) && !gaps.length) wrong++
      seen[line.outcome] = (seen[line.outcome] ?? 0) + 1
    }
  return { count, wrong, seen }
}

test('BO-33 bounded: every ticket of seven kinds of facts', () => {
  assert.deepEqual(tickets(), { count: 11_662, wrong: 0, seen: { 'left out': 19, later: 14, open: 72, merged: 544, verified: 1_344, cancelled: 288,
    'closed without proof': 352, unknown: 9_029 } })
  // One verified delivery in a cohort of three. Dropping the open ticket would make it look like one of two.
  const three = [fact('a', 'created', 0), fact('a', 'merged', 70), fact('b', 'created', 10), fact('c', 'created', 0), fact('c', 'cancelled', 12)]
  assert.deepEqual([report(three).lines.length, report(three, {}, 'drop unfinished').lines.length], [3, 2])
})

export type Span = readonly [from: number, to: number | null]
export type Quiet = { opened: number, closed?: number, progress: readonly number[], waits: readonly Span[], holes: readonly Span[], window: readonly [number, number], limit: number }
export type WeakerQuiet = 'add overlaps' | 'closed work is still quiet' | 'count from the start of the silence' | 'ignore waits' | 'ignore holes' | 'forget the window'
/** Hours beyond the limit and hours of declared waits, each hour once. A hole in the signals makes both answers unknown. */
export function quietIntervals(q: Quiet, weaker?: WeakerQuiet): { hung: boolean | null, hours: number | null } {
  const from = q.window[0], until = Math.min(q.window[1], weaker === 'closed work is still quiet' ? Infinity : q.closed ?? Infinity),
    spans: [number, number][] = q.waits.map(([start, end]) => [start, end ?? until])
  if (from >= q.window[1] || q.limit <= 0 || q.waits.some(([start, end]) => end !== null && end < start)) return { hung: null, hours: null }
  if (until <= from) return { hung: false, hours: 0 }
  if (weaker !== 'ignore holes' && q.holes.some(([start, end]) => start < until && (end ?? until) > q.opened)) return { hung: null, hours: null }
  const signs = [q.opened, ...q.progress.filter(at => at > q.opened && at < until)].sort((a, b) => a - b), parts = weaker === 'ignore waits' ? [] : spans
  signs.forEach((sign, i) => parts.push([sign + (weaker === 'count from the start of the silence' ? 0 : q.limit), signs[i + 1] ?? until]))
  let hours = 0, last = weaker === 'forget the window' ? 0 : Math.max(from, q.opened)
  for (const [start, end] of parts.sort((a, b) => a[0] - b[0])) {
    const begin = Math.max(start, weaker === 'add overlaps' ? from : last), stop = Math.min(end, until)
    if (stop > begin) { hours += stop - begin; last = Math.max(last, stop) }
  }
  return { hung: until === q.window[1] && until !== q.closed && until - signs.at(-1)! >= q.limit, hours }
}

function quiet(weaker?: WeakerQuiet) {
  let count = 0, wrong = 0, hung = 0
  const spans: (Span | null)[] = [null, [5, null], ...[0, 1, 2, 3, 4, 5, 6, 7].flatMap(a => [1, 2, 3, 4, 5, 6, 7, 8].filter(b => b > a).map((b): Span => [a, b]))]
  for (const one of spans) for (const two of spans) for (let signs = 0; signs < 8; signs++) for (const window of [[0, 8], [2, 7]] as const) for (const closed of [undefined, 1, 5]) {
    if (weaker && wrong) return [count, hung, wrong]
    count++
    const progress = [1, 3, 6].filter((_, i) => signs & 1 << i), waits = [one, two].filter(span => span !== null)
    const result = quietIntervals({ opened: 0, ...(closed && { closed }), progress, waits, holes: [], window, limit: 3 }, weaker)
    // Hour by hour: was somebody told to wait, or was the last sign three hours old?
    let hours = 0
    for (let hour = window[0]; hour < Math.min(window[1], closed ?? 8); hour++) if (waits.some(([a, b]) => a <= hour && hour < (b ?? 99)) ||
      [0, 1, 2].every(back => ![0, ...progress].includes(hour - back))) hours++
    const silent = !closed && [1, 2].every(back => ![0, ...progress].includes(window[1] - back))
    if (result.hours !== hours || result.hung !== silent) wrong++
    if (result.hung) hung++
  }
  return [count, hung, wrong]
}

test('BO-33 bounded: every pair of waits over eight hours, and 52 quiet hours with a pause and a blocker', () => {
  assert.deepEqual(quiet(), [69_312, 11_552, 0])
  const long: Quiet = { opened: 0, progress: [], waits: [[47, 50]], holes: [], window: [0, 52], limit: 48 }
  assert.deepEqual([quietIntervals(long), quietIntervals({ ...long, waits: [[47, 50], [48, 51]] })], [{ hung: true, hours: 5 }, { hung: true, hours: 5 }])
  assert.deepEqual([quietIntervals({ ...long, holes: [[20, 21]] }), quietIntervals({ ...long, waits: [[50, 47]] })], [{ hung: null, hours: null }, { hung: null, hours: null }])
  // Exactly at the limit, at the end of the window and at the opening.
  const at48 = { ...long, waits: [], window: [0, 48] } as const
  assert.deepEqual([quietIntervals(at48), quietIntervals({ ...at48, window: [0, 47] })], [{ hung: true, hours: 0 }, { hung: false, hours: 0 }])
  for (const same of [{ progress: [52] }, { progress: [60] }, { progress: [-1] }, { waits: [[47, 50], [30, 30]] }, { holes: [[52, 60]] }, { holes: [[-5, 0]] }] as Partial<Quiet>[])
    assert.deepEqual(quietIntervals({ ...long, ...same }), { hung: true, hours: 5 })
  for (const holes of [[[51, 60]], [[-5, 1]], [[51, null]]] as Quiet['holes'][]) assert.equal(quietIntervals({ ...long, holes }).hours, null)
  for (const bad of [{ window: [5, 5] }, { limit: 0 }, { limit: -1 }] as Partial<Quiet>[]) assert.deepEqual(quietIntervals({ ...long, ...bad }), { hung: null, hours: null })
  for (const weaker of ['add overlaps', 'closed work is still quiet', 'count from the start of the silence', 'ignore waits', 'forget the window'] as const) assert.ok(quiet(weaker)[2] > 0, weaker)
  assert.equal(quietIntervals({ ...long, holes: [[20, 21]] }, 'ignore holes').hours, 5)
})

// One instance saw these free slots and these waiting funded tasks. null: it could not read them.
export type Seen = { host: string | null, boot: string | null, from: number, to: number, free: readonly string[] | null, tasks: readonly string[] | null }
export type WeakerIdle = 'add the instances' | 'every free slot' | 'missing queue is empty' | 'missing slots are none' | 'ignore the boot' | 'the first report wins' | 'an unknown host counts'
/** Hours of slots that were free while a funded task waited, and hours that nobody could judge. */
export function idleSlotHours(reports: readonly Seen[], from: number, until: number, weaker?: WeakerIdle): { hours: number, gap: number } {
  const edges = [...new Set([from, until, ...reports.flatMap(seen => [seen.from, seen.to])])].filter(at => at >= from && at <= until).sort((a, b) => a - b)
  let hours = 0, gap = 0
  for (let i = 0; i + 1 < edges.length; i++) {
    const length = edges[i + 1] - edges[i], now = reports.filter(seen => seen.from <= edges[i] && seen.to >= edges[i + 1]), hosts = new Map<string, Seen>()
    let unsure = !now.length || now.some(seen => (seen.tasks === null && weaker !== 'missing queue is empty') || (seen.free === null && weaker !== 'missing slots are none'))
    if (weaker !== 'an unknown host counts' && now.some(seen => seen.host === null || seen.boot === null)) unsure = true
    for (const seen of now) {
      const name = JSON.stringify(seen.host), other = hosts.get(name), slots = (one: Seen) => JSON.stringify([...new Set(one.free ?? [])].sort())
      if (other && ((other.boot !== seen.boot && weaker !== 'ignore the boot') || slots(other) !== slots(seen)) && weaker !== 'the first report wins') unsure = true
      if (!other) hosts.set(name, seen)
    }
    if (unsure) { gap += length; continue }
    const free = weaker === 'add the instances' ? now.reduce((sum, seen) => sum + seen.free!.length, 0) : [...hosts.values()].reduce((sum, seen) => sum + new Set(seen.free ?? []).size, 0)
    hours += length * (weaker === 'every free slot' ? free : Math.min(free, new Set(now.flatMap(seen => seen.tasks ?? [])).size))
  }
  return { hours, gap }
}

function idle(weaker?: WeakerIdle) {
  let count = 0, wrong = 0, whole = 0
  const four = ['t1', 't2', 't3', 't4']
  // A slot that is named twice is one slot, and slot 2 is not slot 1.
  const machines = [['H1', 'b1'], ['H1', 'b2'], ['H1', null], ['H2', 'b1'], [null, 'b1']] as const
  const kinds: Seen[] = machines.flatMap(([host, boot]) => [[], ['1'], ['2'], ['1', '1'], ['1', '2'], null].flatMap(free =>
    [[], ['t1'], ['t2'], four, null].flatMap(tasks => [0.5, 1].map(to => ({ host, boot, from: 0, to, free, tasks })))))
  for (const a of kinds) for (const b of kinds) {
    if (weaker && wrong) return [count, whole, wrong]
    count++
    const result = idleSlotHours([a, b], 0, 1, weaker), same = (other: unknown) => JSON.stringify(other) === JSON.stringify(result)
    let hours = 0, gap = 0
    for (const half of [0, 0.5]) {
      const now = [a, b].filter(seen => seen.to > half), clear = now.every(seen => seen.host && seen.boot && seen.free && seen.tasks)
      const agree = now.length < 2 || a.host !== b.host || (a.boot === b.boot && ['1', '2'].every(slot => a.free?.includes(slot) === b.free?.includes(slot)))
      if (!now.length || !clear || !agree) { gap += 0.5; continue }
      const places = ['H1', 'H2'].flatMap(host => ['1', '2'].filter(slot => now.some(seen => seen.host === host && seen.free!.includes(slot)))).length
      hours += 0.5 * Math.min(places, four.filter(task => now.some(seen => seen.tasks!.includes(task))).length)
    }
    if (!same({ hours, gap }) || !same(idleSlotHours([b, a], 0, 1, weaker)) || !same(idleSlotHours([a, b, { ...a }], 0, 1, weaker))) wrong++
    if (!gap) whole++
  }
  return [count, whole, wrong]
}

test('BO-33 bounded: every pair of reports about two hosts in one hour', () => {
  assert.deepEqual(idle(), [90_000, 5_808, 0])
  const half: Seen = { host: 'H1', boot: 'b1', from: 0, to: 0.5, free: ['1', '2'], tasks: ['t1', 't2', 't3', 't4'] }
  assert.deepEqual([idleSlotHours([half, half], 0, 0.5), idleSlotHours([half, { ...half, from: 0.5, to: 1.5, tasks: null }], 0, 1.5)], [{ hours: 1, gap: 0 }, { hours: 1, gap: 1 }])
  // Only the asked hour of a longer report counts.
  assert.deepEqual(idleSlotHours([{ ...half, to: 3 }], 1, 2), { hours: 2, gap: 0 })
  for (const weaker of ['add the instances', 'every free slot', 'missing queue is empty', 'missing slots are none', 'ignore the boot', 'the first report wins',
    'an unknown host counts'] as const) assert.ok(idle(weaker)[2] > 0, weaker)
})

// waitMs: from ready to queued. mergedAt null: the work is still open. interventions: the records of the decisions of a person.
type Numbers = { usage: number | null, retries: number, waitMs: number | null, mergedAt: number | null, interventions: string[], unknown: string[] }
type News = 'usage 9' | 'usage corrected to 12' | 'retry' | 'mirror of the retry' | 'ready at 10' | 'merged at 70' | 'approval D of a and b'
const queuedAt = 30
export type State = { news: readonly News[], digests: readonly Numbers[], reads: number }
export type Action = { do: 'news', what: News } | { do: 'freeze' } | { do: 'view', by: 'cli' | 'mcp' | 'panel', version: number, access: 'full' | 'narrow' | 'none' } | { do: 'checkpoint',
  version: number, access: 'full' | 'none' }
export type WeakerDigest = 'a view reads again' | 'a view calculates again' | 'mirrors count' | 'missing usage is zero' | 'corrections add' |
  'totals for a narrow reader' | 'the first permission lasts' | 'freeze replaces' |
  'a missing wait is zero' | 'an impossible wait counts' | 'each ticket counts its approval' | 'open work is merged at the freeze'
export const start: State = { news: [], digests: [], reads: 0 }

/** The wait of one job before its queue. Two times in the wrong order measure nothing. */
export function waitBefore(ready: number | null, queued: number | null, weaker?: WeakerDigest) {
  if (ready === null || queued === null) return weaker === 'a missing wait is zero' ? 0 : null
  return ready <= queued || weaker === 'an impossible wait counts' ? queued - ready : null
}
/** The numbers of one digest. A correction replaces its value, and a mirror is not a second retry. */
export function count(news: readonly News[], weaker?: WeakerDigest): Numbers {
  const nine = news.includes('usage 9'), twelve = news.includes('usage corrected to 12')
  const usage = twelve ? weaker === 'corrections add' && nine ? 21 : 12 : nine ? 9 : weaker === 'missing usage is zero' ? 0 : null
  const waitMs = waitBefore(news.includes('ready at 10') ? 10 : null, queuedAt, weaker), approvals = news.includes('approval D of a and b') ? ['D', 'D'] : []
  // Each of the two tickets carries the record D.
  const mergedAt = news.includes('merged at 70') ? 70 : weaker === 'open work is merged at the freeze' ? 100 : null
  const interventions = weaker === 'each ticket counts its approval' ? approvals : [...new Set(approvals)]
  return { waitMs, mergedAt, interventions, unknown: [usage === null && 'usage', waitMs === null && 'wait'].filter(name => name !== false), usage,
    retries: weaker === 'mirrors count' ? news.filter(item => item.includes('retry')).length : Number(news.some(item => item.includes('retry'))) }
}
/** One new fact, one freeze, or one use of a digest. undefined: it is not possible now. */
export function step(s: State, a: Action, weaker?: WeakerDigest): { state: State, answer: Numbers | 'forbidden' | 'private' | 'unavailable' | 'done' } | undefined {
  switch (a.do) {
    case 'news': return s.news.includes(a.what) ? undefined : { state: { ...s, news: [...s.news, a.what].sort() }, answer: 'done' }
    case 'freeze': {
      if (s.digests.length === 2) return
      const next = count(s.news, weaker)
      return { state: { ...s, digests: weaker === 'freeze replaces' ? [next] : [...s.digests, next], reads: s.reads + 1 }, answer: next }
    }
    case 'checkpoint': return { state: s, answer: a.access === 'none' && weaker !== 'the first permission lasts' ? 'forbidden' : s.digests[a.version] ? 'done' : 'unavailable' }
    case 'view': {
      const saved = s.digests[a.version], state = weaker === 'a view reads again' && saved ? { ...s, reads: s.reads + 1 } : s
      if (a.access === 'none' && weaker !== 'the first permission lasts') return { state, answer: 'forbidden' }
      if (!saved) return { state, answer: 'unavailable' }
      if (a.access === 'narrow' && weaker !== 'totals for a narrow reader') return { state, answer: 'private' }
      return { state, answer: weaker === 'a view calculates again' ? count(s.news) : saved }
    }
  }
}

const actions: Action[] = [...(['usage 9', 'usage corrected to 12', 'retry', 'mirror of the retry', 'ready at 10', 'merged at 70',
  'approval D of a and b'] as const).map(what => ({ do: 'news' as const, what })), { do: 'freeze' },
  ...[0, 1].flatMap(version => [...(['full', 'none'] as const).map(access => ({ do: 'checkpoint' as const, version, access })), ...(['cli', 'mcp', 'panel'] as const).flatMap(by =>
    (['full', 'narrow', 'none'] as const).map(access => ({ do: 'view' as const, by, version, access })))])]

// Written from the promises, on the news that existed at the freeze. It never calls step or count.
function broken(before: State, a: Action, after: State, answer: Numbers | string) {
  if (a.do !== 'freeze' && after.reads !== before.reads) return 'a reader cost a source read'
  if (before.digests.some((digest, i) => JSON.stringify(after.digests[i]) !== JSON.stringify(digest)) ||
    (a.do === 'freeze' && after.digests.length <= before.digests.length)) return 'old digest changed'
  if (a.do === 'freeze') {
    const { usage, retries, waitMs, mergedAt, interventions, unknown } = after.digests.at(-1)!, late = before.news.includes('usage corrected to 12'), early = before.news.includes('usage 9')
    if (usage !== (late ? 12 : early ? 9 : null)) return early || late ? 'wrong usage' : 'missing usage has a number'
    if (retries !== (before.news.some(item => item.endsWith('retry')) ? 1 : 0)) return 'retry counted twice'
    const ready = before.news.includes('ready at 10')
    if (waitMs !== (ready ? 20 : null)) return 'missing wait has a number'
    if (mergedAt !== (before.news.includes('merged at 70') ? 70 : null)) return 'open work is hidden'
    if (interventions.join() !== (before.news.some(item => item.includes('approval')) ? 'D' : '')) return 'approval counted twice'
    if (unknown.join() !== [!early && !late && 'usage', !ready && 'wait'].filter(Boolean).join()) return 'gap not named'
  }
  if ((a.do === 'view' || a.do === 'checkpoint') && a.access === 'none' && answer !== 'forbidden') return 'answer without permission'
  if (a.do === 'view' && typeof answer === 'object') {
    if (a.access === 'narrow') return 'totals for a narrow reader'
    if (JSON.stringify(answer) !== JSON.stringify(before.digests[a.version])) return 'readers differ'
  }
}

function explore(weaker?: WeakerDigest, stopAt?: string) {
  const seen = new Set([JSON.stringify(start)]), queue = [start], answers = new Set<string>(), found = new Set<string>()
  let steps = 0
  for (const before of queue) for (const action of actions) {
    const next = step(before, action, weaker)
    if (!next) continue
    steps++
    answers.add(action.do + ' ' + (typeof next.answer === 'string' ? next.answer : 'numbers'))
    const fault = broken(before, action, next.state, next.answer), key = JSON.stringify(next.state)
    if (fault) found.add(fault)
    if (fault && fault === stopAt) return { states: seen.size, steps, answers, found }
    if (!fault && !seen.has(key)) { seen.add(key); queue.push(next.state) }
  }
  return { states: seen.size, steps, answers, found }
}

test('BO-33 recovery: a corrected usage of 12 needs a new digest, and twenty views read no source', () => {
  let state = start
  const go = (action: Action) => { const next = step(state, action); assert.ok(next); state = next.state; return next.answer }
  for (const action of [{ do: 'news', what: 'usage 9' }, { do: 'news', what: 'retry' }, { do: 'news', what: 'mirror of the retry' }, { do: 'freeze' },
    { do: 'news', what: 'usage corrected to 12' }, { do: 'freeze' }] as Action[]) go(action)
  const rest = { waitMs: null, mergedAt: null, interventions: [], unknown: ['wait'] }
  for (let i = 0; i < 20; i++) assert.deepEqual(go({ do: 'view', by: i % 2 ? 'cli' : 'panel', version: 1, access: 'full' }), { usage: 12, retries: 1, ...rest })
  assert.deepEqual([go({ do: 'view', by: 'mcp', version: 0, access: 'full' }), go({ do: 'checkpoint', version: 1, access: 'full' }), state.reads], [{ usage: 9, retries: 1, ...rest }, 'done', 2])
  assert.deepEqual([go({ do: 'view', by: 'mcp', version: 1, access: 'narrow' }), go({ do: 'view', by: 'mcp', version: 1, access: 'none' })], ['private', 'forbidden'])
})

test('BO-33 bounded: one frozen window with a wait before the queue, an open merge and one approval of two tickets', () => {
  // The first digest does not know when the job was ready, and its work is still open. The second one knows both.
  const early = count(['approval D of a and b', 'usage 9']), all = count(['approval D of a and b', 'usage 9', 'ready at 10', 'merged at 70'])
  assert.deepEqual([early, all], [{ usage: 9, retries: 0, waitMs: null, mergedAt: null, interventions: ['D'], unknown: ['wait'] },
    { usage: 9, retries: 0, waitMs: 20, mergedAt: 70, interventions: ['D'], unknown: [] }])
  const waits = (weaker?: WeakerDigest) => {
    const times = [null, 0, 10, 30, 40]
    return times.flatMap(ready => times.filter(queued => waitBefore(ready, queued, weaker) !== (ready === null || queued === null || queued - ready < 0 ? null : queued - ready))).length
  }
  assert.deepEqual([waits(), waits('an impossible wait counts'), waits('a missing wait is zero')], [0, 6, 9])
})

test('BO-33 bounded: every order of news, freezes and views of two digests', () => {
  const { states, steps, answers, found } = explore()
  assert.deepEqual([...found], [])
  assert.deepEqual([states, steps], [9_960, 243_166])
  for (const outcome of ['view numbers', 'view private', 'view forbidden', 'view unavailable', 'checkpoint done', 'checkpoint unavailable', 'checkpoint forbidden',
    'freeze numbers']) assert.ok(answers.has(outcome), outcome)
})

test('BO-33 refused: an end before both claimed creations, while one between them only has no duration', () => {
  const claims = [fact('a', 'created', 10), { ...fact('a', 'created', 40), record: 'other' }]
  const ends = (at: number, weaker?: Weaker) => (['merged', 'verified', 'cancelled', 'closed'] as const).map(kind => {
    const facts = [...claims, fact('a', 'requested', 0), fact('a', kind, at)], { lines, gaps } = report(facts, {}, weaker)
    assert.deepEqual(report([...facts].reverse(), {}, weaker), report(facts, {}, weaker))
    assert.ok(gaps.includes('a two claims of created') && lines[0].mergeMs === null && lines[0].openMs === null)
    return lines[0].outcome + (gaps.includes('a impossible order') ? '!' : '') + (lines[0].verifyMs ?? '')
  })
  assert.deepEqual(ends(5), ['unknown!', 'unknown!', 'unknown!', 'unknown!'])
  assert.deepEqual(ends(20), ['merged', 'verified20', 'cancelled', 'closed without proof'])
  assert.deepEqual(ends(5, 'two creations allow any end'), ['merged', 'verified5', 'cancelled', 'closed without proof'])
  // The first claim is no known creation. A merge at 20 took 10 or is impossible, so it has no duration.
  assert.equal(report([...claims, fact('a', 'merged', 20)], {}, 'the first claim starts the clock').lines[0].mergeMs, 10)
  // Both claims are after the window, so the ticket did not exist in it.
  const both = [fact('b', 'requested', 5), fact('b', 'created', 110), { ...fact('b', 'created', 120), record: 'other' }]
  assert.deepEqual([report(both, { seenBy: 130 }).later, report(both, { seenBy: 130 }).lines], [['b'], []])
})

test('BO-33 negative control: each weaker rule breaks its promise', () => {
  for (const weaker of ['any merge closes', 'verification is the merge', 'close means verified', 'cancelled is open', 'missing creation is zero', 'take the first claim',
    'copies are claims', 'late records count',
    'drop unfinished', 'corrections are claims', 'events after the cutoff', 'order does not matter to time',
      'a fact without a ticket is dropped',
    'a later ticket misses its creation', 'two creations allow any end', 'the first claim starts the clock', 'one impossible end loses all', 'a partial merge is no work',
    'a ticket without an early record is reported', 'parts are claims', 'late claims dispute'] as const) assert.ok(tickets(weaker).wrong > 0, weaker)
  const expected: Record<Exclude<WeakerDigest, 'an impossible wait counts'>, string> = {
    'a view reads again': 'a reader cost a source read', 'a view calculates again': 'readers differ', 'mirrors count': 'retry counted twice', 'missing usage is zero': 'missing usage has a number',
    'corrections add': 'wrong usage', 'totals for a narrow reader': 'totals for a narrow reader', 'the first permission lasts': 'answer without permission', 'freeze replaces': 'old digest changed',
    'a missing wait is zero': 'missing wait has a number', 'each ticket counts its approval': 'approval counted twice', 'open work is merged at the freeze': 'open work is hidden',
  }
  for (const [weaker, fault] of Object.entries(expected)) assert.ok(explore(weaker as WeakerDigest, fault).found.has(fault), weaker)
  // An early merge of one part would report 20 ms for work that landed at 70.
  const split = [fact('a', 'created', 0), fact('a', 'intermediate', 20)]
  assert.deepEqual([report(split).lines[0].openMs, report(split, {}, 'any merge closes').lines[0].mergeMs], [100, 20])
})
