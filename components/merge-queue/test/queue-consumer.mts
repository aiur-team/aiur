import { isDeepStrictEqual as same } from 'node:util'
import { admitLanding, planProbes, type Admission } from '../src/admit.ts'
import type { QueueRecord as Admissions } from '../src/resume.ts'
export { resumeQueue, type QueueHost } from '../src/resume.ts'

type Members = readonly { pr: number, head: string }[]

/** The failed queue group that is explained, and how its parts are tested. Every name comes from a trusted source. */
export type ProbeContext = { provider: string, entry: string, generation: number, inputs: string, recipe: string, environment: string, trustRef: string }
/** One small test of a part of a failed batch, with everything that its result depends on. */
export type Probe = { repo: string, branch: string, base: string, policyRev: string, required: Admission['required'], context: ProbeContext, batch: Members, group: Members }
type ProbeResult = 'passed' | 'failed'
export type QueueRecord = Admissions & { probes: Map<string, { probe: Probe, started?: true, result?: ProbeResult }> }
/** Runs one change of the shared record at a time and saves it before it returns. */
export type RecordStore = { transact<T>(decide: (saved: QueueRecord) => T): T }

/** An isolated test operation that cannot publish or merge. `find` returns a finished result for exactly these inputs. */
export type ProbeRunner = {
  find(key: string, probe: Probe): Promise<{ probe: Probe, result: ProbeResult } | undefined>
  start(key: string, probe: Probe): Promise<{ probe: Probe, result: ProbeResult } | undefined>
}
export type ProbeReport = {
  kind: 'observe' | 'changed' | 'waiting' | 'spent' | 'done'
  results: { group: Members, result: ProbeResult }[]
  batch: Members // the whole batch in its original order. All survivors need one test together, whatever the parts say.
}

/** A failed batch as it was when its diagnosis began. */
export type FailedBatch = { admission: Admission, context: ProbeContext }

const complete = ({ provider, entry, generation, inputs, recipe, environment, trustRef }: ProbeContext) =>
  Number.isSafeInteger(generation) && generation > 0 && [provider, entry, inputs, recipe, environment, trustRef].every(name => typeof name === 'string' && name.trim())

/**
 * Continue the tests of a failed batch. A test that may have started is only looked up by its key.
 * @param live - The current state of the batch and its base. It is read again before each test.
 * @param failed - Groups that repeated the same failure on identical inputs.
 * @param budget - All tests that may ever start for this batch, by any client. `spent` means that the next split does not fit.
 * @returns Results of parts. They explain a failure and never allow a landing.
 */
export async function resumeProbes(store: RecordStore, runner: ProbeRunner | undefined, { admission: frozen, context }: FailedBatch,
  live: () => Promise<FailedBatch & { baseHealthy: boolean }>, failed: readonly Members[], budget: number): Promise<ProbeReport> {
  const plan = admitLanding(frozen), batch = frozen.members.map(({ pr, head }) => ({ pr, head })), results: ProbeReport['results'] = []
  if (!runner || !complete(context)) return { kind: 'observe', results, batch }
  const { repo, branch, base, policyRev, required } = frozen
  const probeOf = (group: Members): Probe => structuredClone({ repo, branch, base, policyRev, required, context, batch, group })
  // The same batch on the same base has one budget. Another recipe or generation does not renew it.
  const sameBatch = (other: Probe) => other.repo === repo && other.branch === branch && other.base === base && same(other.batch, batch)
  for (let i = 0; ; i++) {
    const now = await live().catch(() => undefined)
    const groups = now ? planProbes(plan, admitLanding(now.admission), failed, budget, now.baseHealthy) : []
    if (!now || !same(now.context, context) || !same(now.admission.required, required) || !groups.length) return { kind: 'changed', results: [], batch }
    if (i === groups.length) return { kind: 'done', results, batch }
    const probe = probeOf(groups[i]), key = JSON.stringify(probe)
    const saved = store.transact(({ probes }) => structuredClone(probes.get(key)))
    let result = saved?.result
    if (!result) {
      const usable = (reply?: { probe: Probe, result: ProbeResult }) => reply && same(reply.probe, probe) && ['passed', 'failed'].includes(reply.result) ? reply.result : undefined
      const find = async () => usable(await runner.find(key, probe))
      try {
        result = await find()
        // Save the intent first. Whoever saved it starts the test, and nobody else does.
        const next = result ? 'known' : store.transact(({ probes }) => {
          if (probes.has(key)) return 'known'
          const open = groups.slice(i - i % 2, i - i % 2 + 2).filter(half => !probes.has(JSON.stringify(probeOf(half)))).length
          const spent = [...probes.values()].filter(row => row.started && sameBatch(row.probe)).length
          if (spent + open > budget) return 'spent'
          probes.set(key, { probe, started: true })
          return 'start'
        })
        if (next === 'spent') return { kind: 'spent', results, batch }
        if (next === 'start') result = usable(await runner.start(key, probe))
      } catch { /* The test may be running. */ }
      if (!result) return { kind: 'waiting', results, batch }
      store.transact(({ probes }) => { probes.set(key, { ...(probes.get(key) ?? { probe }), result }) })
    }
    results.push({ group: groups[i], result })
  }
}
