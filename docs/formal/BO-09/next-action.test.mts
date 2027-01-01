import assert from 'node:assert/strict'
import test from 'node:test'
import { decide, plain, type Facts, type Next, type Pull, type Step, type Weaker } from './next-action.mts'

const known = { enumerated: true, needs: [] } as const
const kinds: Omit<Step, 'id'>[] = [{}, { pausedBy: 'person' }, { untilMs: 100 }, { untilMs: 200 },
  { needs: [{ id: 'n', delivered: false }] }, { needs: [{ id: 'n', delivered: null }] }, { asks: [{ id: 'q', answered: false }] }]
const pull: Pull = { id: 'P8', head: 'h', base: 'b', state: 'review' }, finding = { id: 'F', head: 'h', base: 'b', handled: false }

// Written from the promises about holds, workers and delivery. It never calls decide.
function wrongNext(f: Facts, next: Next) {
  const early = (s: Step) => s.untilMs !== undefined && s.untilMs > f.atMs
  const label = (name: string) => f.labels.includes(name) ? ['ticket: ' + name] : []
  const waits = f.steps.flatMap(s => [...(!s.enumerated || !s.needs ? [s.id + ': unread needs'] : []), ...(early(s) ? [s.id + ': wait'] : []), ...(s.needs ?? []).filter(n => !n.delivered).map(n => s.id + ': needs ' + n.id),
    ...(s.asks ?? []).map(q => s.id + ': asks ' + q.id)])
  if (next.pauses.join() !== [...label('aiur:paused'), ...f.steps.filter(s => s.pausedBy).map(s => s.id + ': person')].join()) return 'pause not shown'
  if (next.blockers.join() !== [...label('aiur:blocked'), ...waits].join()) return 'blocker not shown'
  // A no-change proof stands alone, and a landing needs its own proof beside the merged pull request.
  const proven = f.proof === 'noChange' ? f.pulls.length === 0 : f.proof === 'merged' && f.pulls.some(p => p.state === 'merged')
  if (next.delivered === true &&
    !(f.closed && !f.cancelled && proven && f.pulls.every(p => p.state === 'merged') && f.children.every(Boolean))) return 'false delivery'
  if (f.cancelled && f.closed && next.delivered !== false) return 'cancellation called delivery'
  const well = f.steps.filter(s => !s.pausedBy && !early(s) && s.enumerated && s.needs?.every(n => n.delivered) && !s.asks).map(s => s.id), work = JSON.parse(next.key ?? '[]')
  if (next.runnable.join() !== (f.labels.length ? '' : well.join())) return 'free work hidden'
  const doubt = !f.complete || f.closed === null || f.owner === 'unknown' || f.attempt === 'unknown' || f.children.includes(null)
  const fresh = !f.launched && f.attempt === 'none' && !f.pulls.length && f.proof === null && !f.cancelled
  const offered = f.ready && f.automatic && f.granted && !f.offeredElsewhere && f.owner !== 'other'
  // Open pull requests of our own worker: a current finding for a waiting worker, or one that is ready and has no such finding.
  const current = (p: Pull) => p.finding !== undefined && !p.finding.handled && p.finding.head === p.head
  // The finding belongs to a listed step, and no person paused that step. Without any pause there is nothing to prove.
  const independent = (p?: Pull) => !f.steps.some(s => s.pausedBy !== undefined) || f.steps.some(s => s.id === p?.finding?.step && s.pausedBy === undefined)
  if (next.action === 'repair' && !independent(f.pulls.find(p => p.id === work[3]))) return 'repair without proof of independence'
  const mend = f.attempt === 'waiting' && f.pulls.some(p => current(p) && p.finding!.base === p.base && independent(p)), due = mend || f.pulls.some(p => p.state === 'ready' && !current(p))
  if ((next.action === 'none' ? due : next.action === 'requestReview' && mend) && !doubt && !f.closed && !f.labels.length && f.granted && f.launched && f.owner === 'self' && f.attempt !== 'queued') return 'pull request forgotten'
  if (next.action === 'none') return !f.closed && !doubt && well.length && !f.labels.length && fresh && offered ? 'work forgotten' : undefined
  if (f.labels.length) return 'acted on a held ticket'
  if (doubt || f.closed || !f.granted || f.owner === 'other') return 'acted without facts'
  if (next.action === 'start' && (f.launched || f.attempt !== 'none' || f.pulls.length)) return 'second worker'
  if ((next.action === 'start' || next.action === 'attach') && !well.includes(work[3])) return 'held step started'
  if (next.action === 'repair' && !f.pulls.some(p => p.id === work[3] && current(p))) return 'repair of an old finding'
  if (next.action === 'close' && (f.cancelled || !proven || !f.pulls.every(p => p.state === 'merged') || f.children.includes(false) || f.steps.length)) return 'closed too early'
}
function decisions(weaker?: Weaker, stopAt?: string) {
  const lists: Step[][] = [[], [{ id: 'one', needs: [] }], ...kinds.map(kind => [{ ...known, id: 'one', ...kind }]), ...[0, 1, 5].map(n => [{ ...known, id: 'one', ...kinds[n] }, { ...known, id: 'two' }]),
    ...[1, 4].map(n => [{ ...known, id: 'one', ...kinds[1] }, { ...known, id: 'two', ...kinds[n] }])]
  const pulls: Pull[][] = [[], [{ ...pull, state: 'checks' }], [{ ...pull, state: 'ready' }], [{ ...pull, finding }],
    [{ ...pull, state: 'ready', finding: { ...finding, head: 'old' } }], [{ ...pull, state: 'merged' }],
    [{ ...pull, state: 'merged' }, { ...pull, id: 'P9' }], [{ ...pull, finding }, { ...pull, id: 'P9', state: 'ready' }],
    // The finding belongs to the first step, to the second one, to a name that is never listed, or there is one for each step.
    ...['one', 'two', 'gone'].map(step => [{ ...pull, finding: { ...finding, step } }]), [{ ...pull, finding: { ...finding, step: 'one' } }, { ...pull, id: 'P9', finding: { ...finding, id: 'G', step: 'two' } }]]
  const others: Partial<Facts>[] = [{}, { complete: false }, { granted: false }, { ready: false }, { automatic: false }, { offeredElsewhere: true },
    { cancelled: true }, { proof: 'noChange' }, { children: [true] }, { children: [true, false] },
    { children: [null] }, { atMs: 60 }, { labels: ['aiur:other'] }]
  const tally: Record<string, number> = {}, found = new Set<string>()
  let count = 0
  for (const closed of [false, true, null]) for (const launched of [true, false]) for (const attempt of ['waiting', 'none', 'queued', 'unknown', 'running', 'stopped'] as const)
    for (const owner of ['self', 'free', 'other', 'unknown'] as const) for (const labels of [[], ['aiur:paused'], ['aiur:paused', 'aiur:blocked']])
    for (const steps of lists) for (const list of pulls) for (const other of others) {
      if (labels.length && Object.keys(other).length && other.complete !== false) continue
      const f: Facts = { ...plain, closed, launched, attempt, owner, labels, steps, pulls: list,
        // A merged pull request comes with its proof. Only the no-change proof below takes its place.
        proof: list.some(p => p.state === 'merged') ? 'merged' : null, ...other }, next = decide(f, weaker)
      count++
      tally[next.action] = (tally[next.action] ?? 0) + 1
      const fault = wrongNext(other.labels ? { ...f, labels: [] } : f, next)
      if (fault) found.add(fault)
      if (fault && fault === stopAt) return { count, tally, found }
      if (!weaker && steps.length + list.length > 2) assert.equal(JSON.stringify(decide({ ...f, steps: steps.toReversed(), pulls: list.toReversed() })), JSON.stringify(next))
    }
  return { count, tally, found }
}

const next = (change: Partial<Facts>) => decide({ ...plain, ...change }), active = { launched: true, owner: 'self', attempt: 'waiting' } as const

test('BO-09 bounded: all capitalizations of each reserved label retain its own hold', () => {
  for (const control of ['aiur:paused', 'aiur:blocked']) {
    let variants = ['']
    for (const letter of control) {
      variants = variants.flatMap(prefix => letter === ':' ? [prefix + letter] : [prefix + letter, prefix + letter.toUpperCase()])
    }
    const expected = next({ labels: [control] })
    assert.equal(expected.action, 'none')
    for (const name of variants) assert.deepEqual(next({ labels: [name] }), expected)
  }
  const both = next({ labels: ['AIUR:Blocked', 'aiur:Paused', 'Aiur:BLOCKED'] })
  assert.deepEqual([both.pauses, both.blockers], [['ticket: aiur:paused'], ['ticket: aiur:blocked']])
  assert.equal(next({ labels: ['aiur:blocked:old', 'aiur:pause'] }).action, 'start')
})

test('BO-09 allowed: one start, free work beside a held step, and one review request', () => {
  assert.deepEqual([next({}).phase, next({}).action, next({}).key], ['open', 'start', '["R/1",1,"start","build"]'])
  const mixed = next({ ...active, steps: [{ ...known, id: 'integration', needs: [{ id: 'device', delivered: false }] }, { ...known, id: 'fixture' }] })
  assert.deepEqual([mixed.action, mixed.runnable, mixed.blockers], ['attach', ['fixture'], ['integration: needs device']])
  // It makes no difference for the free step whether the need of the other step is missing or unknown.
  for (const delivered of [false, null]) {
    const steps = [{ ...known, id: 'a', needs: [{ id: 'n', delivered }] }, { ...known, id: 'b' }]
    assert.deepEqual([next({ steps }).key, next({ steps }).blockers], ['["R/1",1,"start","b"]', ['a: needs n']])
    assert.deepEqual([next({ steps: steps.slice(0, 1) }).action, next({ steps: steps.slice(0, 1) }).runnable], ['none', []])
  }
  // The worker is dead, its pull request is ready. The same facts give the same key.
  const dead = next({ ...active, attempt: 'stopped', pulls: [{ ...pull, state: 'ready' }] })
  assert.deepEqual([dead.action, dead.key], ['requestReview', '["R/1",1,"requestReview","P8","b","h"]'])
})

test('BO-09 allowed: a pull request gets its review or repair while the only step left waits', () => {
  const waits: Omit<Step, 'id'>[] = [{ untilMs: 200 }, { needs: [{ id: 'device', delivered: false }] }, { needs: [{ id: 'device', delivered: null }] }, { asks: [{ id: 'q', answered: false }] }]
  for (const wait of waits) {
    const steps = [{ ...known, id: 'try on a device', ...wait }], ready = next({ ...active, steps, pulls: [{ ...pull, state: 'ready' }] })
    assert.deepEqual([ready.action, ready.runnable, ready.pauses.length + ready.blockers.length], ['requestReview', [], 1])
    assert.equal(next({ ...active, steps, pulls: [{ ...pull, finding }] }).action, 'repair')
    assert.equal(next({ ...active, steps, pulls: [{ ...pull, state: 'merged' }] }).action, 'none')
  }
  // A hold on the ticket stops this too.
  for (const label of ['aiur:paused', 'aiur:blocked']) assert.equal(next({ ...active, labels: [label], pulls: [{ ...pull, state: 'ready' }] }).action, 'none')
})

test('BO-09 refused: a pause on a step stops the repair of this step, and of a finding whose step nobody knows', () => {
  const paused = { ...known, id: 'a', pausedBy: 'person' }, of = (steps: Step[], step?: string, ...more: Pull[]) => next({ ...active, steps, pulls: [{ ...pull, finding: { ...finding, step } }, ...more] })
  for (const steps of [[paused, { ...known, id: 'b' }], [paused, { ...known, id: 'b', untilMs: 200 }]]) {
    // Related, and unknown: no repair. Known to belong to b: repair.
    for (const step of ['a', undefined, '', ' ']) assert.equal(of(steps, step).action, 'none', String(step))
    assert.equal(of(steps, 'b').action, 'repair')
    // A review changes no code, so it is still requested.
    assert.equal(of(steps, 'a', { ...pull, id: 'P9', state: 'ready' }).key, '["R/1",1,"requestReview","P9","b","h"]')
    // The finding of another pull request, for b, gets its repair.
    assert.equal(of(steps, 'a', { ...pull, id: 'P9', finding: { ...finding, id: 'G', step: 'b' } }).key, '["R/1",1,"repair","P9","b","h","G"]')
  }
  // Without a pause the relation does not matter.
  for (const step of ['a', 'b', undefined]) assert.equal(of([{ ...known, id: 'a', untilMs: 200 }], step).action, 'repair')
})

test('BO-09 refused: a step name that is not listed is no proof that a repair is independent', () => {
  const of = (step: string, ...steps: Step[]) => next({ ...active, steps, pulls: [{ ...pull, finding: { ...finding, step } }] }).action
  // Misspelled, or the step is finished: nobody can tell the difference, so the repair waits for the pause.
  for (const name of ['B', 'b ', 'finished']) {
    assert.equal(of(name, { ...known, id: 'a', pausedBy: 'person' }, { ...known, id: 'b' }), 'none', name)
    for (const steps of [[], [{ ...known, id: 'b' }], [{ ...known, id: 'a', untilMs: 200 }, { ...known, id: 'b' }]]) assert.equal(of(name, ...steps), 'repair', name)
  }
  assert.equal(of('b', { ...known, id: 'a', pausedBy: 'person' }), 'none')
})

test('BO-09 refused: all holds are shown, a cancelled ticket is not delivered, and the order of a list names nothing', () => {
  const all = next({ ...active, labels: ['aiur:paused', 'aiur:blocked'], steps: [{ ...known, id: 'one', needs: [{ id: 'n', delivered: false }], asks: [{ id: 'q', answered: false }] }] })
  assert.deepEqual([all.phase, all.action, all.pauses, all.blockers], ['in_progress', 'none', ['ticket: aiur:paused'], ['ticket: aiur:blocked', 'one: needs n', 'one: asks q']])
  assert.equal(next({ closed: true, cancelled: true }).delivered, false)
  // Two hosts can list the same steps in another order. They still name the same operation.
  assert.equal(next({ steps: [{ ...known, id: 'b' }, { ...known, id: 'a' }] }).key, next({ steps: [{ ...known, id: 'a' }, { ...known, id: 'b' }] }).key)
  assert.equal(next({ ...active, pulls: [{ ...pull, state: 'ready', finding: { ...finding, base: 'old' } }] }).action, 'none')
})

test('BO-09 refused: only a proof that fits the pull requests closes or delivers a ticket', () => {
  const merged: Pull = { ...pull, state: 'merged' }, done = { launched: true, owner: 'self', attempt: 'stopped', steps: [] } as const
  // The last two columns are the answers with the rule from before, which took every list of merged pull requests as a proof.
  const cases: [Facts['proof'], Pull[], Next['action'], boolean | null, Next['action'], boolean | null][] = [
    ['noChange', [], 'close', true, 'close', true], ['merged', [merged], 'close', true, 'close', true], ['merged', [merged, { ...merged, id: 'P9' }], 'close', true, 'close', true],
    ['noChange', [merged], 'none', null, 'close', true], [null, [merged], 'none', null, 'close', true],
    ['merged', [], 'none', null, 'none', null], [null, [], 'none', null, 'none', null],
    ['noChange', [merged, pull], 'none', null, 'none', null], ['merged', [merged, pull], 'none', null, 'none', null]]
  for (const [proof, pulls, action, delivered, ...before] of cases) {
    const open: Facts = { ...plain, ...done, proof, pulls }, closed = { ...open, closed: true }, name = proof + ' with ' + pulls.length, old: Weaker = 'a listed merge is a proof'
    assert.deepEqual([decide(open).action, decide(closed).delivered], [action, delivered], name)
    assert.deepEqual([decide(open, old).action, decide(closed, old).delivered], before, name)
    // The promises above see the old rule exactly where its answers are wrong.
    assert.deepEqual([wrongNext(open, decide(open)), wrongNext(closed, decide(closed))], [undefined, undefined], name)
    const wrong = before[0] !== action
    assert.deepEqual([wrongNext(open, decide(open, old)), wrongNext(closed, decide(closed, old))], wrong ? ['closed too early', 'false delivery'] : [undefined, undefined], name)
  }
  // A proof shows earlier work, so nothing starts beside it.
  for (const proof of ['merged', 'noChange'] as const) assert.equal(next({ proof }).action, 'none')
})

test('BO-09 bounded: incomplete enumeration and delivery cannot borrow another step’s permission', () => {
  const second = { ...pull, id: 'P9', finding: { ...finding, id: 'G', step: 'two' } }
  const first = { ...pull, finding: { ...finding, step: 'one' } }
  for (const step of [{ id: 'one' }, { id: 'one', needs: [] }, { id: 'one', enumerated: true },
    { ...known, id: 'one', needs: [{ id: 'n', delivered: null }] }]) {
    const steps = [step, { ...known, id: 'two' }]
    for (const pulls of [[first, second], [second, first]]) {
      const result = next({ ...active, steps, pulls })
      assert.deepEqual([result.action, JSON.parse(result.key!)[3], result.runnable], ['repair', 'P9', ['two']])
    }
  }
  const unchecked = { ...plain, steps: [{ id: 'one', needs: [] }] }
  assert.equal(decide(unchecked).action, 'none')
  assert.equal(decide(unchecked, 'omitted coverage is empty').action, 'start')
})

test('BO-09 bounded: the next action for every combination of facts', () => {
  const { count, tally, found } = decisions()
  assert.deepEqual([...found], [])
  assert.deepEqual([count, tally], [411_264, { none: 408_736, start: 48, attach: 196, requestReview: 1_580, repair: 640, close: 64 }])
})

test('BO-09 refused: a blank ticket, a wrong generation or time, and a step without its own name', () => {
  for (const change of [{ ticket: ' ' }, { generation: 0 }, { generation: 1.5 }, { generation: NaN }, { atMs: NaN }, { steps: [{ id: '' }] }, { steps: [{ ...known, id: 'a' }, { ...known, id: 'a' }] }])
    assert.equal(next(change).action, 'none', JSON.stringify(change))
  assert.deepEqual(next({ atMs: NaN, steps: [{ ...known, id: 'a', untilMs: 5 }] }).blockers, ['a: wait'])
})

test('BO-09 negative control: each weaker decision breaks its promise', () => {
  const facts: Record<Weaker, string> = { 'omitted coverage is empty': 'blocker not shown', 'time ends every hold': 'pause not shown', 'unknown means delivered': 'blocker not shown', 'one hold is enough': 'blocker not shown',
    'a gap is fine': 'acted without facts',
    'start again beside a pull request': 'second worker', 'an uncertain attempt is over': 'acted without facts', 'old findings count': 'repair of an old finding',
    'one landed pull request is enough': 'false delivery',
    'closed means delivered': 'false delivery', 'a held step holds all': 'free work hidden',
    'an unknown need stops the ticket': 'work forgotten', 'a held step stops the pull request': 'pull request forgotten', 'a paused step still gets a repair': 'repair without proof of independence',
    'an unknown relation is independent': 'repair without proof of independence', 'a name that is not listed is independent': 'repair without proof of independence', 'one paused step stops every repair': 'pull request forgotten',
    'a landing beats a cancellation': 'closed too early', 'a listed merge is a proof': 'closed too early' }
  for (const [weaker, fault] of Object.entries(facts)) assert.ok(decisions(weaker as Weaker, fault).found.has(fault), weaker)
})
