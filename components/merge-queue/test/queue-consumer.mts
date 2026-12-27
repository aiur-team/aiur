// A queue observer that can disappear at any moment. Every call starts from the shared record alone.
// Admission, submission and landing proof are the merged code. The record and the provider are supplied by the caller.
import { isDeepStrictEqual as same } from 'node:util'
import { admitLanding, planProbes, type Admission } from '../src/admit.ts'
import { enqueueReviewed, type ProtectedQueue, type QueueJournal, type ReviewRequest } from '../src/enqueue.ts'
import { confirmLanding, type LandingRead, type Submission } from '../src/observe-landing.ts'

type Observation = QueueJournal extends Map<string, infer Row> ? Row : never
type Resolution = ReturnType<typeof confirmLanding>
type Members = readonly { pr: number, head: string }[]

/** An operation is never deleted. Its settlement is added next to what was sent. */
export type Operation = { request: ReviewRequest, observation: Observation, settlement?: Resolution }
/** One small test of a part of a failed batch, with every input that its result depends on. */
export type Probe = { repo: string, branch: string, base: string, policyRev: string, required: Admission['required'], batch: Members, group: Members }
type ProbeResult = 'passed' | 'failed'
export type QueueRecord = { operations: Map<string, Operation>, probes: Map<string, { probe: Probe, result?: ProbeResult }> }
/** Runs one change of the shared record at a time and saves it before it returns. */
export type RecordStore = { transact<T>(decide: (saved: QueueRecord) => T): T }

export type QueueHost = Pick<ProtectedQueue, 'provider' | 'atomic' | 'enqueue' | 'lookup'> & {
  landing(submission: Submission): Promise<LandingRead>
}
/** One line per operation. A landing says what reached the target. It says nothing about a release. */
export type QueueLine = { key: string, members: Members, state: string, entry?: string, commit?: string, reason?: string }

// Both are final. An entry that left the queue did not land, but nothing can land from it any more.
const settled = (operation?: Operation) => operation?.settlement?.kind === 'landed' || operation?.settlement?.kind === 'left'

/** The journal as one request sees it. A settled operation no longer holds the target, but its own key stays used. */
function writer(store: RecordStore, host: QueueHost, request: ReviewRequest): ProtectedQueue {
  return {
    provider: host.provider, atomic: host.atomic,
    enqueue: (intent, allowed) => host.enqueue(intent, allowed), lookup: (intent, id) => host.lookup(intent, id),
    transact: decide => store.transact(({ operations }) => {
      const journal: QueueJournal = new Map([...operations].filter(([key, operation]) => key === request.key || !settled(operation))
        .map(([key, { observation }]) => [key, observation]))
      const result = decide(journal)
      for (const [key, observation] of journal) operations.set(key, { ...(operations.get(key) ?? { request: structuredClone(request) }), observation })
      return result
    }),
  }
}

async function settle(store: RecordStore, host: QueueHost, key: string, observation: Observation & { kind: 'queued' }) {
  const { intent, entry } = observation
  const submission: Submission = { action: intent.action, key, provider: intent.provider, entry, generation: intent.generation, repo: intent.repo, branch: intent.branch,
    base: intent.base, policyRev: intent.policyRev, authorityRef: intent.authorityRef, proofRefs: intent.proofRefs, method: intent.method, members: intent.members }
  const read = await host.landing(submission).catch(() => undefined)
  if (!read) return
  store.transact(({ operations }) => {
    const operation = operations.get(key)!
    operation.settlement = confirmLanding(submission, read, operation.settlement)
  })
}

function line(key: string, { observation, settlement }: Operation): QueueLine {
  const { kind: state, intent: { members } } = observation, entry = 'entry' in observation ? { entry: observation.entry } : {}
  if (!settlement || settlement.kind === 'uncertain') return { key, members, state, ...entry }
  return { key, members, state: settlement.kind, ...entry, ...('commit' in settlement && { commit: settlement.commit }), ...('followUp' in settlement && { reason: settlement.followUp.reason }) }
}

/**
 * Continue after a disconnect. Recover what was sent, look for its landing, then offer the next requests.
 * A request that was sent is only looked up, with its original content, however the target moved since.
 * @param next - Requests with current evidence. Each needs its own key. A sent key is never sent again.
 */
export async function resumeQueue(store: RecordStore, host: QueueHost, next: readonly ReviewRequest[]): Promise<QueueLine[]> {
  const known = store.transact(({ operations }) => structuredClone([...operations]))
  for (const [key, operation] of known) {
    if (settled(operation)) continue
    const observation = await enqueueReviewed(operation.request, writer(store, host, operation.request))
    if (observation.kind === 'queued') await settle(store, host, key, observation)
  }
  const refused: QueueLine[] = []
  for (const request of next) {
    const answer = await enqueueReviewed(request, writer(store, host, request))
    // An answer without an intent sent nothing.
    if (!('intent' in answer)) refused.push({ key: request.key, members: request.admission.members.map(({ pr, head }) => ({ pr, head })), state: answer.kind, reason: answer.reason })
  }
  return [...store.transact(({ operations }) => structuredClone([...operations])).map(([key, operation]) => line(key, operation)), ...refused]
}

/** An isolated test operation that cannot publish or merge. `find` returns a finished result for exactly these inputs. */
export type ProbeRunner = {
  find(key: string, probe: Probe): Promise<{ probe: Probe, result: ProbeResult } | undefined>
  start(key: string, probe: Probe): Promise<{ probe: Probe, result: ProbeResult } | undefined>
}
export type ProbeReport = {
  kind: 'observe' | 'changed' | 'waiting' | 'done'
  results: { group: Members, result: ProbeResult }[]
  batch: Members // the whole batch in its original order. All survivors need one test together, whatever the parts say.
}

/**
 * Continue the tests of a failed batch. A test that may have started is only looked up by its key.
 * @param failed - Groups that repeated the same failure on identical inputs.
 * @param live - The current admission and base health. It is read again before each test.
 * @returns Results of parts. They explain a failure and never allow a landing.
 */
export async function resumeProbes(store: RecordStore, runner: ProbeRunner | undefined, frozen: Admission, live: () => Promise<{ admission: Admission, baseHealthy: boolean }>,
  failed: readonly Members[], budget: number): Promise<ProbeReport> {
  const plan = admitLanding(frozen), batch = frozen.members.map(({ pr, head }) => ({ pr, head })), results: ProbeReport['results'] = []
  if (!runner) return { kind: 'observe', results, batch }
  const { repo, branch, base, policyRev, required } = frozen
  for (let i = 0; ; i++) {
    const now = await live().catch(() => undefined)
    const groups = now ? planProbes(plan, admitLanding(now.admission), failed, budget, now.baseHealthy) : []
    if (!now || !same(now.admission.required, required) || !groups.length) return { kind: 'changed', results: [], batch }
    if (i === groups.length) return { kind: 'done', results, batch }
    const probe: Probe = structuredClone({ repo, branch, base, policyRev, required, batch, group: groups[i] }), key = JSON.stringify(probe)
    const saved = store.transact(({ probes }) => structuredClone(probes.get(key)))
    let result = saved?.result
    if (!result) {
      const usable = (reply?: { probe: Probe, result: ProbeResult }) => reply && same(reply.probe, probe) && ['passed', 'failed'].includes(reply.result) ? reply.result : undefined
      const find = async () => usable(await runner.find(key, probe))
      try {
        result = await find()
        // Save the intent first. Whoever saved it starts the test, and nobody else does.
        const mine = !result && store.transact(({ probes }) => !probes.has(key) && Boolean(probes.set(key, { probe })))
        if (mine) result = usable(await runner.start(key, probe))
      } catch { /* The test may be running. */ }
      if (!result) return { kind: 'waiting', results, batch }
      store.transact(({ probes }) => { probes.set(key, { probe, result }) })
    }
    results.push({ group: groups[i], result })
  }
}
