import assert from 'node:assert/strict'
import test from 'node:test'
import { idleSlotHours, type HostReport } from './idle.ts'

const MINUTE = 60_000
const funded = (...tasks: string[]) => tasks.map(task => ({ task, funded: true as boolean | null }))
/** Two free slots of host A and four funded tasks, for some minutes. */
const seen = (from: number, until: number, more: Partial<HostReport> = {}): HostReport =>
  ({ host: 'A', boot: 'b1', fromMs: from * MINUTE, untilMs: until * MINUTE, free: ['1', '2'], waiting: funded('t1', 't2', 't3', 't4'), ...more })

function report(reports: HostReport[], until = 30, hosts = ['A'], from = 0) {
  const result = idleSlotHours({ fromMs: from * MINUTE, untilMs: until * MINUTE, hosts, reports })
  assert.ok(typeof result !== 'string', String(result))
  const minutes = <T extends { fromMs: number, untilMs: number }>({ fromMs, untilMs, ...rest }: T) => ({ ...rest, at: [fromMs / MINUTE, untilMs / MINUTE] })
  return { row: result.row, value: result.row.value, intervals: result.intervals.map(minutes), gaps: result.gaps.map(minutes) }
}

test('two free slots for 30 minutes with four tasks give one slot-hour, and an unread queue gives a gap', () => {
  const { row, intervals, gaps } = report([seen(0, 30)])
  assert.deepEqual(row, { id: 'delivery-speed/idle_slot_hours', version: 1, unit: 'slot-hours', eligible: 0.5, observed: 0.5, value: 1 })
  assert.deepEqual([intervals, gaps], [[{ slots: 2, at: [0, 30] }], []])
  // The queue is not read in the next hour. The proven part stays, and the rest is unknown.
  const more = report([seen(0, 30), seen(30, 90, { waiting: null })], 90)
  assert.deepEqual([more.row.eligible, more.row.observed, more.value], [1.5, 0.5, 1])
  assert.deepEqual(more.gaps, [{ reasons: ['queue not read'], at: [30, 90] }])
})

test('two instances and a mirror count the same physical slots once', () => {
  const other = seen(0, 30, { waiting: funded('t3', 't4', 't5', 't6') })
  // The direct path adds the number of each instance.
  assert.equal(report([seen(0, 30)]).value! + report([other]).value!, 2)
  assert.equal(report([seen(0, 30), other]).value, 1)
  assert.equal(report([seen(0, 30), other, structuredClone(other), seen(0, 30)]).value, 1)
  // Several initiatives can wait for one slot, and a task can wait at two instances.
  assert.equal(report([seen(0, 30, { free: ['1', '1'] }), seen(0, 30, { free: ['1'] })]).value, 0.5)
  assert.equal(report([seen(0, 30, { waiting: funded('t1') }), seen(0, 30, { waiting: funded('t1', 't1') })]).value, 0.5)
  // The second instance is silent after ten minutes. Its queue is unknown, so an empty queue at the first one proves nothing.
  const quiet = report([seen(0, 30, { waiting: [] }), seen(0, 10), seen(10, 30, { waiting: null })])
  assert.deepEqual([quiet.value! * 60, quiet.row.observed * 60, quiet.gaps], [20, 10, [{ reasons: ['queue not read'], at: [10, 30] }]])
  // The same slot name on another host is another slot.
  assert.equal(report([seen(0, 30), seen(0, 30, { host: 'B' })], 30, ['A', 'B']).value, 2)
})

test('an unclear host or boot is a gap', () => {
  const cases: [string, HostReport[]][] = [['host or boot unclear', [seen(0, 30, { host: null })]], ['host or boot unclear', [seen(0, 30), seen(0, 30, { boot: null })]],
    ['host or boot unclear', [seen(0, 30), seen(0, 30, { host: 'unlisted' })]], ['reports disagree', [seen(0, 30), seen(0, 30, { boot: 'b2' })]],
    ['reports disagree', [seen(0, 30), seen(0, 30, { free: ['1'] })]], ['reports disagree', [seen(0, 30), seen(0, 30, { free: ['1', '3'] })]],
    ['slots not read', [seen(0, 30), seen(0, 30, { free: null })]]]
  for (const [reason, reports] of cases) for (const list of [reports, reports.toReversed()]) {
    const { row, value, intervals, gaps } = report(list)
    assert.deepEqual([value, row.observed, intervals], [null, 0, []], reason)
    assert.ok(gaps.length === 1 && gaps[0].reasons.includes(reason), reason + ' ' + JSON.stringify(gaps))
  }
  // A restart is a new boot at another time, not a dispute.
  assert.equal(report([seen(0, 15), seen(15, 30, { boot: 'b2' })]).value, 1)
  // One of two hosts goes silent. Nobody knows whether its slots were free.
  const { value, gaps } = report([seen(0, 30), seen(0, 10, { host: 'B', free: [] })], 30, ['A', 'B'])
  assert.deepEqual([value! * 60, gaps], [20, [{ reasons: ['host did not report'], at: [10, 30] }]])
})

test('unknown funding is a gap in the middle, and unfunded work is no reason to start', () => {
  const unknown = funded('t1', 't2').map(task => ({ ...task, funded: null }))
  const { row, value, gaps } = report([seen(0, 15), seen(15, 45, { waiting: unknown }), seen(45, 60)], 60)
  assert.deepEqual([value, row.eligible, row.observed], [1, 1, 0.5])
  assert.deepEqual(gaps, [{ reasons: ['funding unclear'], at: [15, 45] }])
  assert.equal(report([seen(0, 30, { waiting: [...funded('t1'), { task: 't2', funded: false }] })]).value, 0.5)
  // Two instances disagree about the same task.
  assert.deepEqual(report([seen(0, 30), seen(0, 30, { waiting: [{ task: 't1', funded: false }] })]).gaps[0].reasons, ['funding unclear'])
})

test('a task counts only on a host where it can start', () => {
  const only = (host: string, free: string[], ...tasks: string[]) => seen(0, 30, { host, free, waiting: funded(...tasks) })
  // B is full and the tasks need B. The free slots of A are not idle for them.
  assert.equal(report([only('A', ['1', '2']), only('B', [], 't1', 't2')], 30, ['A', 'B']).value, 0)
  // t1 fits both hosts and t2 only A. Both can start, in either order.
  for (const tasks of [['t1', 't2'], ['t2', 't1']]) assert.equal(report([only('A', ['1'], ...tasks), only('B', ['1'], 't1')], 30, ['A', 'B']).value, 1)
  assert.equal(report([only('A', ['1'], 't1', 't2'), only('B', ['1'])], 30, ['A', 'B']).value, 0.5)
})

test('one task ready at 10:12 and started at 10:20 gives eight minutes, without a cause', () => {
  const one = { free: ['1'] }, day = [seen(0, 12, { ...one, waiting: [] }), seen(12, 20, { ...one, waiting: funded('t1') }), seen(20, 30, { free: [], waiting: [] })]
  const { value, intervals, gaps } = report(day)
  assert.deepEqual([value! * 60, intervals, gaps], [8, [{ slots: 1, at: [12, 20] }], []])
  // A missing machine reading in between hides that part.
  const { value: rest, gaps: hole } = report([day[0], { ...day[1], untilMs: 14 * MINUTE }, { ...day[1], fromMs: 17 * MINUTE }, day[2]])
  assert.deepEqual([rest! * 60, hole], [5, [{ reasons: ['host did not report'], at: [14, 17] }]])
})

test('a session that waits for a test holds its slot, and polls do not split or repeat the time', () => {
  // OPS-21 and SIZE-18: slot 1 holds a waiting session during three polls. Only slot 2 is free.
  const polls = [0, 10, 20].map(from => seen(from, from + 10, { free: ['2'] }))
  assert.deepEqual(report(polls).intervals, [{ slots: 1, at: [0, 30] }])
  assert.equal(report([...polls, seen(5, 25, { free: ['2'] })].toReversed()).value, 0.5)
  // A gap stays between two equal intervals. Equal gaps join, and other reasons start a new one.
  assert.deepEqual(report([seen(0, 10), seen(20, 30)]).intervals, [{ slots: 2, at: [0, 10] }, { slots: 2, at: [20, 30] }])
  const blind = { free: null, waiting: null }
  assert.deepEqual(report([seen(0, 10, blind), seen(10, 20, blind), seen(20, 30, { waiting: null })]).gaps,
    [{ reasons: ['queue not read', 'slots not read'], at: [0, 20] }, { reasons: ['queue not read'], at: [20, 30] }])
  // Only the asked window counts.
  assert.deepEqual(report([seen(0, 90)], 60, ['A'], 30).intervals, [{ slots: 2, at: [30, 60] }])
  assert.equal(report([seen(0, 30, { free: [] })]).value, 0)
})

test('an invalid window or report gives no number', () => {
  const ask = (fromMs: number, untilMs: number, reports: HostReport[] = [], hosts = ['A']) => idleSlotHours({ fromMs, untilMs, hosts, reports })
  for (const [from, until] of [[5, 5], [6, 5], [-1, 5], [0, NaN], [0, 1.5]]) assert.equal(ask(from, until), 'invalid-window')
  for (const bad of [{ fromMs: 9, untilMs: 9 }, { fromMs: -1 }, { untilMs: NaN }]) assert.equal(ask(0, 9, [{ ...seen(0, 1), ...bad }]), 'invalid-report')
  assert.equal(ask(0, 9, [], []), 'invalid-report')
})

test('bounded: every pair of host reports and a second instance agree with a direct count', () => {
  const lists = [[], ['t1'], ['t2'], ['t1', 't2', 't3'], null], frees = [[], ['1'], ['1', '2'], null]
  const kinds = (host: string, boots: string[], ends = [15, 30]) => boots.flatMap(boot => frees.flatMap(free => lists.flatMap(tasks => ends.map(until =>
    seen(0, until, { host, boot, free, waiting: tasks && funded(...tasks) })))))
  const second = [undefined, ...kinds('A', ['b1', 'b2'])]
  let count = 0, known = 0
  for (const a of kinds('A', ['b1'])) for (const b of kinds('B', ['b1'], [30])) for (const c of second) {
    const reports = [a, b, ...c ? [c] : []]
    let minutes = 0, observed = 0
    for (const at of [0, 15]) {
      const now = reports.filter(r => r.untilMs > at * MINUTE), own = now.filter(r => r.host === 'A')
      const clear = own.length && now.some(r => r.host === 'B') && now.every(r => r.free && r.waiting) &&
        new Set(own.map(r => JSON.stringify([r.boot, r.free]))).size === 1
      if (!clear) continue
      observed += 15
      const on = (host: string) => ['t1', 't2', 't3'].filter(t => now.some(r => r.host === host && r.waiting!.some(w => w.task === t)))
      const [here, there] = [own[0].free!.length, b.free!.length], [left, right] = [on('A'), on('B')]
      // Try every number of starts on A. The rest of B's tasks can take B's slots.
      let best = 0
      for (let set = 0; set < 8; set++) {
        const picked = ['t1', 't2', 't3'].filter((_, i) => set & 1 << i)
        if (picked.length <= here && picked.every(t => left.includes(t))) best = Math.max(best, picked.length + Math.min(there, right.filter(t => !picked.includes(t)).length))
      }
      minutes += 15 * best
    }
    count++
    if (observed) known++
    for (const list of [reports, reports.toReversed(), [...reports, a]]) {
      const { row } = report(list, 30, ['A', 'B'])
      assert.deepEqual([row.value, row.observed], [observed ? minutes / 60 : null, observed / 60], JSON.stringify(reports))
    }
  }
  assert.ok(known > 5_000 && count > known, count + ' ' + known)
})

test('a last task that needs the first host can shift a long chain of portable tasks', () => {
  const hosts = Array.from({ length: 3000 }, (_, i) => 'h' + i)
  const tasks = hosts.slice(1)
  const reports = hosts.map((host, i) => seen(0, 60, {
    host, free: ['slot'], waiting: funded(...tasks.slice(Math.max(0, i - 1), i + 1)),
  }))
  reports.push(seen(0, 60, { host: hosts[0], free: ['slot'], waiting: funded('fixed') }))
  assert.equal(report(reports, 60, hosts).value, hosts.length)
})

test('bounded: every three-host eligibility graph matches the best independent assignment', () => {
  const hosts = ['A', 'B', 'C'], tasks = ['a', 'b', 'c']
  // Try every choice for each task, including leaving it unmatched.
  function best(choices: number[], slots: number[], i = 0): number {
    if (i === tasks.length) return 0
    let count = best(choices, slots, i + 1)
    for (let h = 0; h < hosts.length; h++) {
      if (!slots[h] || !(choices[h] & (1 << i))) continue
      count = Math.max(count, 1 + best(choices, slots.with(h, slots[h] - 1), i + 1))
    }
    return count
  }
  for (let graph = 0; graph < 512; graph++) for (let capacity = 0; capacity < 27; capacity++) {
    const choices = hosts.map((_, h) => (graph >> (3 * h)) & 7)
    const slots = hosts.map((_, h) => Math.floor(capacity / 3 ** h) % 3)
    const reports = hosts.map((host, h) => seen(0, 60, {
      host, free: ['x', 'y'].slice(0, slots[h]),
      waiting: funded(...tasks.filter((_, i) => choices[h] & (1 << i))),
    }))
    assert.equal(report(reports, 60, hosts).value, best(choices, slots), JSON.stringify({ choices, slots }))
  }
})
