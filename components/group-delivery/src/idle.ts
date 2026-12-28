const HOUR = 3_600_000

/** What one Aiur instance saw on one host during a half-open period in Unix milliseconds. The caller ends the period when the reading gets old. */
export type HostReport = {
  /** The physical host and its current boot, not the name of the instance. null when they are not certain. */
  host: string | null, boot: string | null
  fromMs: number, untilMs: number
  /** Names of the free slots. A slot with a waiting session is not free. null when the slots were not read. */
  free: readonly string[] | null
  /** Tasks that may start on this host now. funded is null when nobody knows. The list is null when the queue was not read. */
  waiting: readonly { task: string, funded: boolean | null }[] | null
}
type Machine = { boot: string, free: Set<string>, assigned: Set<string> }

// All free slots on the same host share eligibility. Search each host once, then
// work back from the first spare slot, moving only the tasks on that path.
function place(first: string, eligible: Map<string, Set<Machine>>) {
  const queue = [first], incoming = new Map<Machine, string>(), previous = new Map<string, Machine>()
  for (const task of queue) {
    for (const host of eligible.get(task)!) {
      if (incoming.has(host)) continue
      incoming.set(host, task)
      if (host.assigned.size === host.free.size) {
        for (const occupant of host.assigned) {
          previous.set(occupant, host)
          queue.push(occupant)
        }
        continue
      }
      let spare: Machine | undefined = host
      while (spare) {
        const next = incoming.get(spare)!
        spare.assigned.add(next)
        spare = previous.get(next)
        spare?.assigned.delete(next)
      }
      return true
    }
  }
  return false
}

/** Count the free slots that a funded task could have used, or return why nobody can tell. */
function idleSlots(reports: Iterable<HostReport>, hosts: ReadonlySet<string>) {
  const machines = new Map<string, Machine>(), funding = new Map<string, boolean>(), reasons = new Set<string>()
  const eligible = new Map<string, Set<Machine>>()
  for (const { host, boot, free, waiting } of reports) {
    if (host === null || !hosts.has(host) || !boot) { reasons.add('host or boot unclear'); continue }
    if (!free) reasons.add('slots not read')
    if (!waiting) reasons.add('queue not read')
    const slots = new Set(free), machine = machines.get(host) ?? { boot, free: slots, assigned: new Set<string>() }
    machines.set(host, machine)
    if (machine.boot !== boot || machine.free.size !== slots.size || [...slots].some(slot => !machine.free.has(slot))) reasons.add('reports disagree')
    for (const { task, funded } of waiting ?? []) {
      if (funded === null || (funding.get(task) ?? funded) !== funded) { reasons.add('funding unclear'); continue }
      funding.set(task, funded)
      if (!funded) continue
      const choices = eligible.get(task) ?? new Set<Machine>()
      choices.add(machine)
      eligible.set(task, choices)
    }
  }
  if (machines.size < hosts.size) reasons.add('host did not report')
  if (reasons.size) return [...reasons].sort()

  const capacity = [...machines.values()].reduce((total, host) => total + host.free.size, 0)
  let count = 0
  for (const task of eligible.keys()) {
    if (count === capacity) break
    if (place(task, eligible)) count++
  }
  return count
}

/**
 * Measure `idle_slot_hours` version 1 over a half-open window, from reports of one authorized scope.
 * hosts names every physical host that should report. When one of several instances on a host is silent, only the caller can know it:
 * pass a report with waiting null for that time, because its queue can hold tasks that nobody else saw. A slot counts once per moment, and only while a funded task could start there.
 * A moment without a complete and consistent reading of every host is a gap. value covers the observed hours only and is null when there are none.
 */
export function idleSlotHours({ fromMs, untilMs, hosts, reports }: { fromMs: number, untilMs: number, hosts: readonly string[], reports: readonly HostReport[] }) {
  const time = (value: number) => Number.isSafeInteger(value) && value >= 0
  if (!time(fromMs) || !time(untilMs) || fromMs >= untilMs) return 'invalid-window'
  if (!hosts.length || reports.some(r => !time(r.fromMs) || !time(r.untilMs) || r.fromMs >= r.untilMs)) return 'invalid-report'

  const edges = [...new Set([fromMs, untilMs, ...reports.flatMap(r => [r.fromMs, r.untilMs])])].filter(at => at >= fromMs && at <= untilMs).sort((a, b) => a - b)
  const expected = new Set(hosts), coming = reports.toSorted((a, b) => a.fromMs - b.fromMs), current = new Set<HostReport>()
  const intervals: { fromMs: number, untilMs: number, slots: number }[] = [], gaps: { fromMs: number, untilMs: number, reasons: string[] }[] = []
  let observed = 0, idle = 0, next = 0
  for (const [i, end] of edges.slice(1).entries()) {
    const start = edges[i]
    while (next < coming.length && coming[next].fromMs <= start) current.add(coming[next++])
    for (const report of current) if (report.untilMs <= start) current.delete(report)
    const slots = idleSlots(current, expected)
    if (typeof slots !== 'number') {
      const last = gaps.at(-1)
      if (last?.untilMs === start && last.reasons.join() === slots.join()) last.untilMs = end
      else gaps.push({ fromMs: start, untilMs: end, reasons: slots })
      continue
    }
    observed += end - start
    idle += slots * (end - start)
    const last = intervals.at(-1)
    if (last?.untilMs === start && last.slots === slots) last.untilMs = end
    else if (slots) intervals.push({ fromMs: start, untilMs: end, slots })
  }
  return {
    row: { id: 'delivery-speed/idle_slot_hours', version: 1, unit: 'slot-hours', eligible: (untilMs - fromMs) / HOUR,
      observed: observed / HOUR, value: observed ? idle / HOUR : null },
    intervals, gaps,
  }
}
