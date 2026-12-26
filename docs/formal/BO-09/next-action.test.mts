import assert from 'node:assert/strict'
import test from 'node:test'
import { decide, plain, type Facts, type Next, type Pull, type Step, type Weaker } from './next-action.mts'

const kinds: Omit<Step, 'id'>[] = [{}, { pausedBy: 'person' }, { untilMs: 100 }, { untilMs: 200 },
  { needs: [{ id: 'n', delivered: false }] }, { needs: [{ id: 'n', delivered: null }] }, { asks: [{ id: 'q', answered: false }] }]
const pull: Pull = { id: 'P8', head: 'h', base: 'b', state: 'review' }, finding = { id: 'F', head: 'h', base: 'b', handled: false }

// Written from the promises about holds, workers and delivery. It never calls decide.
function wrongNext(f: Facts, next: Next) {
  const early = (s: Step) => s.untilMs !== undefined && s.untilMs > f.atMs
  const label = (name: string) => f.labels.includes(name) ? ['ticket: ' + name] : []
  const waits = f.steps.flatMap(s => [...(early(s) ? [s.id + ': wait'] : []), ...(s.needs ?? []).filter(n => !n.delivered).map(n => s.id + ': needs ' + n.id),
    ...(s.asks ?? []).map(q => s.id + ': asks ' + q.id)])
  if (next.pauses.join() !== [...label('aiur:paused'), ...f.steps.filter(s => s.pausedBy).map(s => s.id + ': person')].join()) return 'pause not shown'
  if (next.blockers.join() !== [...label('aiur:blocked'), ...waits].join()) return 'blocker not shown'
  if (next.delivered === true &&
    !(f.closed && !f.cancelled && (f.noChange || f.pulls.some(p => p.state === 'merged')) && f.pulls.every(p => p.state === 'merged') && f.children.every(Boolean))) return 'false delivery'
  if (f.cancelled && f.closed && next.delivered !== false) return 'cancellation called delivery'
  const well = f.steps.filter(s => !s.pausedBy && !early(s) && !s.needs && !s.asks).map(s => s.id), work = JSON.parse(next.key ?? '[]')
  if (next.runnable.join() !== (f.labels.length ? '' : well.join())) return 'free work hidden'
  const doubt = !f.complete || f.closed === null || f.owner === 'unknown' || f.attempt === 'unknown' || f.children.includes(null)
  const fresh = !f.launched && f.attempt === 'none' && !f.pulls.length && !f.noChange && !f.cancelled
  const offered = f.ready && f.automatic && f.granted && !f.offeredElsewhere && f.owner !== 'other'
  // Open pull requests of our own worker: a current finding for a waiting worker, or one that is ready and has no such finding.
  const current = (p: Pull) => p.finding !== undefined && !p.finding.handled && p.finding.head === p.head
  const due = f.pulls.some(p => current(p) ? f.attempt === 'waiting' && p.finding!.base === p.base : p.state === 'ready')
  if (next.action === 'none' && due && !doubt && !f.closed && !f.labels.length && f.granted && f.launched && f.owner === 'self' && f.attempt !== 'queued') return 'pull request forgotten'
  if (next.action === 'none') return !f.closed && !doubt && well.length && !f.labels.length && fresh && offered ? 'work forgotten' : undefined
  if (f.labels.length) return 'acted on a held ticket'
  if (doubt || f.closed || !f.granted || f.owner === 'other') return 'acted without facts'
  if (next.action === 'start' && (f.launched || f.attempt !== 'none' || f.pulls.length)) return 'second worker'
  if ((next.action === 'start' || next.action === 'attach') && !well.includes(work[3])) return 'held step started'
  if (next.action === 'repair' && f.pulls.some(p => p.finding?.head !== p.head || p.finding.handled)) return 'repair of an old finding'
  if (next.action === 'close' && (f.cancelled || !f.pulls.every(p => p.state === 'merged') || f.children.includes(false) || f.steps.length)) return 'closed too early'
}
function decisions(weaker?: Weaker, stopAt?: string) {
  const lists: Step[][] = [[], ...kinds.map(kind => [{ id: 'one', ...kind }]), ...[0, 1, 5].map(n => [{ id: 'one', ...kinds[n] }, { id: 'two' }])]
  const pulls: Pull[][] = [[], [{ ...pull, state: 'checks' }], [{ ...pull, state: 'ready' }], [{ ...pull, finding }],
    [{ ...pull, state: 'ready', finding: { ...finding, head: 'old' } }], [{ ...pull, state: 'merged' }],
    [{ ...pull, state: 'merged' }, { ...pull, id: 'P9' }]]
  const others: Partial<Facts>[] = [{}, { complete: false }, { granted: false }, { ready: false }, { automatic: false }, { offeredElsewhere: true },
    { cancelled: true }, { noChange: true }, { children: [true] }, { children: [true, false] },
    { children: [null] }, { atMs: 60 }, { labels: ['aiur:other'] }]
  const tally: Record<string, number> = {}, found = new Set<string>()
  let count = 0
  for (const closed of [false, true, null]) for (const launched of [false, true]) for (const attempt of ['none', 'queued', 'unknown', 'running', 'waiting', 'stopped'] as const)
    for (const owner of ['free', 'self', 'other', 'unknown'] as const) for (const labels of [[], ['aiur:paused'], ['aiur:paused', 'aiur:blocked']])
    for (const steps of lists) for (const list of pulls) for (const other of others) {
      if (labels.length && Object.keys(other).length && other.complete !== false) continue
      const f: Facts = { ...plain, closed, launched, attempt, owner, labels, steps, pulls: list, ...other }, next = decide(f, weaker)
      count++
      tally[next.action] = (tally[next.action] ?? 0) + 1
      const fault = wrongNext(other.labels ? { ...f, labels: [] } : f, next)
      if (fault) found.add(fault)
      if (fault && fault === stopAt) return { count, tally, found }
      if (!weaker && steps.length + list.length > 2) assert.deepEqual(decide({ ...f, steps: steps.toReversed(), pulls: list.toReversed() }), next)
    }
  return { count, tally, found }
}

const next = (change: Partial<Facts>) => decide({ ...plain, ...change }), active = { launched: true, owner: 'self', attempt: 'waiting' } as const

test('BO-09 allowed: one start, free work beside a held step, and one review request', () => {
  assert.deepEqual([next({}).phase, next({}).action, next({}).key], ['open', 'start', '["R/1",1,"start","build"]'])
  const mixed = next({ ...active, steps: [{ id: 'integration', needs: [{ id: 'device', delivered: false }] }, { id: 'fixture' }] })
  assert.deepEqual([mixed.action, mixed.runnable, mixed.blockers], ['attach', ['fixture'], ['integration: needs device']])
  // It makes no difference for the free step whether the need of the other step is missing or unknown.
  for (const delivered of [false, null]) {
    const steps = [{ id: 'a', needs: [{ id: 'n', delivered }] }, { id: 'b' }]
    assert.deepEqual([next({ steps }).key, next({ steps }).blockers], ['["R/1",1,"start","b"]', ['a: needs n']])
    assert.deepEqual([next({ steps: steps.slice(0, 1) }).action, next({ steps: steps.slice(0, 1) }).runnable], ['none', []])
  }
  // The worker is dead, its pull request is ready. The same facts give the same key.
  const dead = next({ ...active, attempt: 'stopped', pulls: [{ ...pull, state: 'ready' }] })
  assert.deepEqual([dead.action, dead.key], ['requestReview', '["R/1",1,"requestReview","P8","b","h"]'])
})

test('BO-09 allowed: a pull request gets its review or repair while the only step left waits', () => {
  const waits: Omit<Step, 'id'>[] = [{ untilMs: 200 }, { needs: [{ id: 'device', delivered: false }] }, { needs: [{ id: 'device', delivered: null }] }, { asks: [{ id: 'q', answered: false }] }, { pausedBy: 'person' }]
  for (const wait of waits) {
    const steps = [{ id: 'try on a device', ...wait }], ready = next({ ...active, steps, pulls: [{ ...pull, state: 'ready' }] })
    assert.deepEqual([ready.action, ready.runnable, ready.pauses.length + ready.blockers.length], ['requestReview', [], 1])
    assert.equal(next({ ...active, steps, pulls: [{ ...pull, finding }] }).action, 'repair')
    assert.equal(next({ ...active, steps, pulls: [{ ...pull, state: 'merged' }] }).action, 'none')
  }
  // A hold on the ticket stops this too.
  for (const label of ['aiur:paused', 'aiur:blocked']) assert.equal(next({ ...active, labels: [label], pulls: [{ ...pull, state: 'ready' }] }).action, 'none')
})

test('BO-09 refused: all holds are shown, a cancelled ticket is not delivered, and the order of a list names nothing', () => {
  const all = next({ ...active, labels: ['aiur:paused', 'aiur:blocked'], steps: [{ id: 'one', needs: [{ id: 'n', delivered: false }], asks: [{ id: 'q', answered: false }] }] })
  assert.deepEqual([all.phase, all.action, all.pauses, all.blockers], ['in_progress', 'none', ['ticket: aiur:paused'], ['ticket: aiur:blocked', 'one: needs n', 'one: asks q']])
  assert.equal(next({ closed: true, cancelled: true }).delivered, false)
  // Two hosts can list the same steps in another order. They still name the same operation.
  assert.equal(next({ steps: [{ id: 'b' }, { id: 'a' }] }).key, next({ steps: [{ id: 'a' }, { id: 'b' }] }).key)
  assert.equal(next({ ...active, pulls: [{ ...pull, state: 'ready', finding: { ...finding, base: 'old' } }] }).action, 'none')
})

test('BO-09 bounded: the next action for every combination of facts', () => {
  const { count, tally, found } = decisions()
  assert.deepEqual([...found], [])
  assert.deepEqual([count, tally], [188_496, { none: 187_190, start: 48, attach: 196, requestReview: 880, repair: 110, close: 72 }])
})

test('BO-09 refused: a blank ticket, a wrong generation or time, and a step without its own name', () => {
  for (const change of [{ ticket: ' ' }, { generation: 0 }, { generation: 1.5 }, { generation: NaN }, { atMs: NaN }, { steps: [{ id: '' }] }, { steps: [{ id: 'a' }, { id: 'a' }] }])
    assert.equal(next(change).action, 'none', JSON.stringify(change))
  assert.deepEqual(next({ atMs: NaN, steps: [{ id: 'a', untilMs: 5 }] }).blockers, ['a: wait'])
})

test('BO-09 negative control: each weaker decision breaks its promise', () => {
  const facts: Record<Weaker, string> = { 'time ends every hold': 'pause not shown', 'unknown means delivered': 'blocker not shown', 'one hold is enough': 'blocker not shown',
    'a gap is fine': 'acted without facts',
    'start again beside a pull request': 'second worker', 'an uncertain attempt is over': 'acted without facts', 'old findings count': 'repair of an old finding',
    'one landed pull request is enough': 'false delivery',
    'closed means delivered': 'false delivery', 'a held step holds all': 'free work hidden',
    'an unknown need stops the ticket': 'work forgotten', 'a held step stops the pull request': 'pull request forgotten',
    'a landing beats a cancellation': 'closed too early' }
  for (const [weaker, fault] of Object.entries(facts)) assert.ok(decisions(weaker as Weaker, fault).found.has(fault), weaker)
})
