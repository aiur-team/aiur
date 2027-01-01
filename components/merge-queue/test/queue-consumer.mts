import { isDeepStrictEqual as same } from 'node:util'
import { admitLanding, planProbes, type Admission } from '../src/admit.ts'
import type { QueueRecord as Admissions } from '../src/resume.ts'
export { resumeQueue, type QueueHost } from '../src/resume.ts'

type Members = readonly { pr: number, head: string }[]

/** The failed queue group that is explained, and how its parts are tested. Every name comes from a trusted source. */
export type ProbeContext = { provider: string, entry: string, generation: number, inputs: string, recipe: string, environment: string, trustRef: string }
/**
 * One small test of a part of a failed batch, with everything that its result depends on. `attempt` is there only for the
 * deliberate second test of a failed part. So it has its own key, and a recovered first result is never the second one.
 */
export type Probe = { repo: string, branch: string, base: string, policyRev: string, required: Admission['required'], context: ProbeContext, batch: Members, group: Members, attempt?: 2 }
/** `failure` names the first independent failure: its check, test and cause. Only a trusted host can give it, and without it a failure matches no other one. */
type ProbeResult = { result: 'passed' | 'failed', failure?: string }
type ProbeReply = { probe: Probe } & ProbeResult
export type QueueRecord = Admissions & { probes: Map<string, { probe: Probe, started?: true } & Partial<ProbeResult>> }
/** Runs one change of the shared record at a time and saves it before it returns. */
export type RecordStore = { transact<T>(decide: (saved: QueueRecord) => T): T }

/** An isolated test operation that cannot publish or merge. `find` returns a finished result for exactly these inputs and this attempt. */
export type ProbeRunner = {
  find(key: string, probe: Probe): Promise<ProbeReply | undefined>
  start(key: string, probe: Probe): Promise<ProbeReply | undefined>
}
type Reason = 'not finished' | 'failure unknown' | 'other failure' | 'did not repeat' | 'interaction' | 'not split'
export type ProbeReport = {
  kind: 'observe' | 'changed' | 'waiting' | 'spent' | 'done'
  results: ({ group: Members, attempt: 1 | 2 } & ProbeResult)[]
  unresolved: { group: Members, reason: Reason }[] // in the order of the tests. A single change that failed twice in the same way is not here.
  batch: Members // the whole batch in its original order. All survivors need one test together, whatever the parts say.
}

/** A failed batch as it was when its diagnosis began, with the failure that it repeated. */
export type FailedBatch = { admission: Admission, context: ProbeContext, failure?: string }

const named = (name: unknown) => typeof name === 'string' && name.trim() !== ''
const complete = ({ provider, entry, generation, inputs, recipe, environment, trustRef }: ProbeContext) =>
  Number.isSafeInteger(generation) && generation > 0 && [provider, entry, inputs, recipe, environment, trustRef].every(named)
const numbers = (group: Members) => group.map(({ pr, head }) => ({ pr, head }))

/**
 * Continue the tests of a failed batch. A test that may have started is only looked up by its key.
 * A half that fails like the batch is tested once more before its sibling. Only a second failure of the same name splits it.
 * @param live - The current state of the batch and its base. It is read again before each test.
 * @param failed - Groups that repeated the same failure on identical inputs. They need no second test here.
 * @param budget - All tests that may ever start for this batch, by any client. `spent` means that the next test does not fit.
 * @returns Results of parts. They explain a failure and never allow a landing.
 */
export async function resumeProbes(store: RecordStore, runner: ProbeRunner | undefined, { admission: frozen, context, failure }: FailedBatch,
  live: () => Promise<FailedBatch & { baseHealthy: boolean }>, failed: readonly Members[], budget: number): Promise<ProbeReport> {
  const plan = admitLanding(frozen), batch = numbers(frozen.members)
  const nothing = (kind: 'observe' | 'changed'): ProbeReport => ({ kind, results: [], unresolved: [{ group: batch, reason: 'not finished' }], batch })
  if (!runner || !complete(context) || !named(failure)) return nothing('observe')
  const { repo, branch, base, policyRev, required } = frozen
  const probeOf = (group: Members, attempt: 1 | 2): Probe =>
    structuredClone({ repo, branch, base, policyRev, required, context, batch, group, ...(attempt === 2 && { attempt }) })
  // The same batch on the same base has one budget. Another recipe or generation does not renew it.
  const sameBatch = (other: Probe) => other.repo === repo && other.branch === branch && other.base === base && same(other.batch, batch)
  const usable = (reply: ProbeReply | undefined, probe: Probe): ProbeResult | undefined => {
    if (!reply || !same(reply.probe, probe)) return
    if (reply.result === 'passed') return { result: 'passed' }
    if (reply.result === 'failed') return { result: 'failed', ...(named(reply.failure) && { failure: reply.failure }) }
  }

  const resultOf = (row?: Partial<ProbeResult>): ProbeResult | undefined => row?.result && { result: row.result, ...(row.failure && { failure: row.failure }) }

  /** The result of one test, or why there is none. */
  async function attempt(probe: Probe): Promise<ProbeResult | 'spent' | 'waiting'> {
    const key = JSON.stringify(probe), saved = store.transact(({ probes }) => resultOf(probes.get(key)))
    if (saved) return saved
    let found: ProbeResult | undefined
    try {
      found = usable(await runner!.find(key, probe), probe)
      // Save the intent first. Whoever saved it starts the test, and nobody else does.
      const next = found ? 'known' : store.transact(({ probes }) => {
        if (probes.has(key)) return 'known'
        const spent = [...probes.values()].filter(row => row.started && sameBatch(row.probe)).length
        if (!(spent < budget)) return 'spent'
        probes.set(key, { probe, started: true })
        return 'start'
      })
      if (next === 'spent') return 'spent'
      if (next === 'start') found = usable(await runner!.start(key, probe), probe)
    } catch { /* The test may be running. */ }
    if (!found) return 'waiting'
    const end = found
    // The first saved result stays, so every client reads the same one.
    return store.transact(({ probes }) => {
      const row = probes.get(key)
      if (!row?.result) probes.set(key, { ...(row ?? { probe }), ...end })
      return resultOf(row) ?? end
    })
  }

  const results: ProbeReport['results'] = [], unresolved: ProbeReport['unresolved'] = [], repeated = [...failed]
  const listed = (group: Members) => repeated.some(other => same(numbers(other), numbers(group)))
  let groups: Members[] = []
  /** The planner selects every split. It gets no limit here, so the tests that do not fit into the budget are still visible. */
  const split = () => planProbes(plan, plan, repeated, Infinity, true).map(numbers)
  /** Nothing that the results depend on has changed. */
  async function current() {
    const now = await live().catch(() => undefined)
    if (!now || !same(now.context, context) || now.failure !== failure || !same(now.admission.required, required)) return false
    groups = split()
    return planProbes(plan, admitLanding(now.admission), repeated, Infinity, now.baseHealthy).length > 0
  }
  for (let i = 0; ; i++) {
    if (!await current()) return nothing('changed')
    if (i === groups.length) return { kind: 'done', results, unresolved, batch }
    const group = groups[i], sibling = groups[i ^ 1]
    let reason: Reason | undefined
    for (const ordinal of [1, 2] as const) {
      if (ordinal === 2 && !await current()) return nothing('changed')
      const found = await attempt(probeOf(group, ordinal))
      if (typeof found === 'string') {
        const rest = groups.slice(i).map(group => ({ group, reason: 'not finished' as const }))
        return { kind: found, results, unresolved: [...unresolved, ...rest], batch }
      }
      results.push({ group, attempt: ordinal, ...found })
      if (found.result === 'passed') { if (ordinal === 2) reason = 'did not repeat'; break }
      if (listed(group)) break
      reason = !found.failure ? 'failure unknown' : found.failure !== failure ? 'other failure' : undefined
      if (reason) break
      if (ordinal === 2) repeated.push(group)
    }
    // A stack can forbid the split.
    if (group.length > 1 && listed(group) && !split().some(part => part.length < group.length && same(part[0], group[0]))) reason = 'not split'
    if (reason) unresolved.push({ group, reason })
    // The halves passed alone, so only together they can fail.
    const passed = (half: Members) => results.some(row => row.attempt === 1 && row.result === 'passed' && same(row.group, half))
    if (i % 2 && passed(sibling) && passed(group)) unresolved.push({ group: [...sibling, ...group], reason: 'interaction' })
  }
}
