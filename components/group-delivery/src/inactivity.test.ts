import assert from 'node:assert/strict'
import test from 'node:test'
import { quietIntervals, type Span, type Work } from './inactivity.ts'

const HOUR = 3_600_000
const span = (from: number, until: number | null): Span => ({ fromMs: from * HOUR, untilMs: until === null ? null : until * HOUR })
const at = (hour: number) => span(hour, hour)
const work: Work = { ticket: 'a', openedMs: 0, progress: [], waits: [], covered: [span(0, 200)] }

function report(items: Work[], from = 0, until = 52) {
  const result = quietIntervals({ fromMs: from * HOUR, untilMs: until * HOUR, work: items })
  assert.ok(typeof result !== 'string', String(result))
  const [hung, hours] = result.rows
  return { ...result, hung, hours }
}
/** One ticket as [hung, hours, intervals in hours]. */
function one(more: Partial<Work>, from?: number, until?: number) {
  const { tickets: [row] } = report([{ ...work, ...more }], from, until)
  return [row.hung, row.hours, row.intervals?.map(({ fromMs, untilMs }) => [fromMs / HOUR, untilMs! / HOUR])]
}

test('52 quiet hours with a hold and a blocker give one hung ticket and five hours', () => {
  // The hold covers 47 to 50 and the silence is over the limit from 48. Together 47 to 52.
  assert.deepEqual(one({ waits: [span(47, 50)] }), [true, 5, [[47, 52]]])
  assert.deepEqual(one({ waits: [span(47, 50), span(48, 51)] }), [true, 5, [[47, 52]]])
  const { hung, hours, gaps } = report([{ ...work, waits: [span(47, 50)] }])
  assert.deepEqual(hung, { id: 'delivery-speed/hung_tickets', version: 1, unit: 'count', eligible: 1, observed: 1, value: 1 })
  assert.deepEqual(hours, { id: 'delivery-speed/no_progress_hours', version: 1, unit: 'hours', eligible: 1, observed: 1, value: 5 })
  assert.deepEqual(gaps, [])
})

test('the window cuts the result and does not restart the 48 hours', () => {
  assert.deepEqual(one({ waits: [span(46, 52)] }, 50, 54), [true, 4, [[50, 54]]])
  // Exactly 48 quiet hours are hung, with no time beyond the limit yet.
  assert.deepEqual(one({}, 0, 48), [true, 0, []])
  assert.deepEqual(one({}, 0, 47), [false, 0, []])
  // The clock starts when the ticket opens, not at the start of the window.
  assert.deepEqual(one({ openedMs: 10 * HOUR }), [false, 0, []])
  // An event at the end of the window is outside it.
  assert.deepEqual(one({ progress: [at(52)] }), [true, 4, [[48, 52]]])
})

test('a hold shorter than the limit still counts, and it does not count as progress', () => {
  assert.deepEqual(one({ waits: [span(10, 12)] }), [true, 6, [[10, 12], [48, 52]]])
  assert.deepEqual(one({ waits: [span(10, null)], progress: [at(20)] }), [false, 42, [[10, 52]]])
})

test('missing coverage is a gap, never zero and never an open end', () => {
  for (const covered of [[], [span(0, 20), span(21, 52)], [span(0, 51)], [span(1, 52)]]) {
    const { tickets, hung, hours, gaps } = report([{ ...work, covered }])
    assert.deepEqual([tickets[0].hung, tickets[0].hours, tickets[0].intervals], [null, null, null])
    assert.deepEqual([hung.value, hung.observed, hours.value, hours.observed], [null, 0, null, 0])
    assert.match(gaps[0], /^a: /)
  }
  // OPS-31: a saved copy fills the hole. Overlapping copies count each record once.
  const early = { ...work, progress: [at(1)], waits: [span(47, 50)], covered: [span(0, 30)] }, late = { ...work, waits: [span(47, 50)], covered: [span(25, 52)] }
  assert.deepEqual(report([early]).tickets[0].hours, null)
  const { tickets, hours } = report([early, late])
  assert.deepEqual([tickets.length, tickets[0].hours, hours.eligible], [1, 5, 1])
  // Nothing older than 48 hours before the window can change the answer.
  assert.deepEqual(one({ covered: [span(102, 152)] }, 150, 152), [true, 2, [[150, 152]]])
  assert.deepEqual(one({ covered: [span(103, 152)] }, 150, 152), [null, null, undefined])
})

test('the total keeps unknown tickets visible, and finished work is not hung', () => {
  const ended = { ...work, ticket: 'done', endedMs: 50 * HOUR }, unknown = { ...work, ticket: 'lost', covered: [] }
  const before = { ...work, ticket: 'before', endedMs: 0 }, after = { ...work, ticket: 'after', openedMs: 52 * HOUR }
  const { tickets, hung, hours, gaps } = report([work, ended, unknown, before, after])
  assert.deepEqual(tickets.map(row => [row.ticket, row.hung, row.hours]), [['a', true, 4], ['done', false, 2], ['lost', null, null]])
  assert.deepEqual([hung.eligible, hung.observed, hung.value], [2, 1, 1])
  assert.deepEqual([hours.eligible, hours.observed, hours.value], [3, 2, 6])
  assert.equal(gaps.length, 1)
  // A ticket that ends at the cutoff was open for the whole window.
  assert.deepEqual(one({ endedMs: 52 * HOUR })[0], true)
  // Finished work is not hung, even when its hours are unknown.
  assert.deepEqual(one({ endedMs: 50 * HOUR, covered: [] }), [false, null, undefined])
  assert.deepEqual(report([]).rows.map(row => row.value), [null, null])
})

test('two reviews during a repair count the actual wait of the writer once', () => {
  // Reviews wait from 10 to 20 and from 14 to 24. The writer and a nested agent repair from 12 to 16.
  const waits = [span(10, 20), span(14, 24)], repair = [span(12, 16), span(13, 15)]
  assert.deepEqual(one({ waits, progress: repair }, 0, 30), [false, 10, [[10, 12], [16, 24]]])
  // Between two rounds the reviewer has stopped. That time is no review wait.
  assert.deepEqual(one({ waits: [span(2, 4), span(8, 9)] }, 0, 30), [false, 3, [[2, 4], [8, 9]]])
  // Quiet time starts when the repair ends. A repair that still runs is not quiet.
  assert.deepEqual(one({ progress: [span(1, 10)] }, 0, 60), [true, 2, [[58, 60]]])
  assert.deepEqual(one({ progress: [span(1, null)] }, 0, 60), [false, 0, []])
})

test('an impossible or disputed record makes only its own ticket unknown', () => {
  const bad: Partial<Work>[] = [{ waits: [span(50, 47)] }, { progress: [span(5, 4)] }, { covered: [span(52, 0)] }, { openedMs: NaN }, { openedMs: -1 },
    { endedMs: -1 }, { endedMs: NaN }, { openedMs: 9, endedMs: 8 }, { waits: [{ fromMs: 0.5, untilMs: 1 }] }, { ticket: ' ' }]
  for (const more of bad) {
    const { tickets, gaps } = report([{ ...work, ticket: 'b' }, { ...work, ...more }])
    assert.deepEqual(tickets.map(row => row.hours), [4, null], JSON.stringify(more))
    assert.deepEqual(gaps, [(more.ticket ?? 'a') + ': invalid record'])
  }
  for (const other of [{ openedMs: HOUR }, { endedMs: HOUR }]) assert.equal(report([work, { ...work, ...other }]).tickets[0].hours, null)
  for (const [fromMs, untilMs] of [[5, 5], [6, 5], [-1, 5], [0, NaN], [0, 1.5]]) assert.equal(quietIntervals({ fromMs, untilMs, work: [] }), 'invalid-window')
})

test('bounded: every pair of waits, three repairs, an end and a hole agree with a count hour by hour', () => {
  // One step is 16 hours, so the limit is three steps and the ticket lives for eight.
  const STEP = 16, scale = (spans: (readonly [number, number])[]) => spans.map(([a, b]) => span(a * STEP, b * STEP))
  const pairs = [0, 2, 4, 6].flatMap(a => [1, 3, 5, 8].filter(b => b > a).map(b => [a, b] as const))
  const repairs = [[1, 1], [3, 5], [6, 6]] as const
  let count = 0, known = 0
  for (const first of [undefined, ...pairs]) for (const second of [undefined, ...pairs]) for (let mask = 0; mask < 8; mask++)
    for (const [from, until] of [[0, 8], [5, 8]]) for (const end of [undefined, 4, 7]) for (const hole of [undefined, 0, 1, 2, 4, 7]) {
      if (end !== undefined && end <= from) continue // It finished before the window. See the test of the total.
      const waits = [first, second].filter(pair => pair !== undefined), progress = repairs.filter((_, i) => mask & 1 << i)
      const covered = hole === undefined ? [[0, 8] as const] : [[0, hole] as const, [hole + 1, 8] as const]
      const [hung, hours] = one({ waits: scale(waits), progress: scale([...progress]), covered: scale(covered), ...(end && { endedMs: end * STEP * HOUR }) }, from * STEP, until * STEP)
      const stop = Math.min(end ?? 8, until)
      /** Count each step. hidden is a sign of progress that nobody recorded. */
      const direct = (hidden: number[] = []) => {
        const signs = [[0, 0], ...progress, ...hidden.map(step => [step, step])]
        const busy = (step: number) => signs.some(([a, b]) => a <= step && step < b)
        const silent = (step: number) => signs.every(([a, b]) => a > step || step - Math.min(b, step) >= 3)
        let steps = 0
        for (let step = from; step < stop; step++) if (!busy(step) && (silent(step) || waits.some(([a, b]) => a <= step && step < b))) steps++
        return [end === undefined && signs.every(([a, b]) => a >= stop || stop - Math.min(b, stop) >= 3), steps * STEP]
      }
      count++
      const relevant = hole !== undefined && hole < stop && hole + 1 > from - 3
      assert.equal(hours === null, relevant)
      if (hours === null) continue
      known++
      assert.deepEqual([hung, hours], direct())
      // A hole that is ignored must not matter, whatever happened in it.
      if (hole !== undefined && hole < stop) assert.deepEqual([hung, hours], direct([hole]))
    }
  assert.ok(known > 10_000 && count > known, count + ' ' + known)
})
