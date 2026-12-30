import { createHash } from 'node:crypto'
import { lstatSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import type { Binding, Provider } from '../src/public-session.ts'
import type { Recovery } from '../src/recovery.ts'

// Pass the three installed exports. This example supplies no provider behavior.
type Runner = {
  reserveAttempt: typeof import('../src/attempt.ts').reserveAttempt
  openSession: typeof import('../src/public-session.ts').openSession
  recoverAttempt: typeof import('../src/recovery.ts').recoverAttempt
}
type Job = Omit<Binding, 'attempt' | 'generation' | 'funding'> & {
  generation?: never
  funding?: never
  key: string, revision: string, deadlineMs: number, limitRef: string, baseline: string
}
type Observation = {
  attempt: string, revision: string, inputHash: string, deadlineMs: number, turn: number,
  test: string, subjectExit: number, finishedMs: number, snapshot: string
  // The host witnessed report.txt being published into this snapshot.
  publication?: { attempt: string, turn: number, answerRef: string, digest: string }
}
type Client = { recovery: Recovery } & (
  | { kind: 'start', provider: Provider }
  // The trusted observer saw the test run. The agent's answer is not evidence.
  | { kind: 'recover', observe(attempt: string): Observation | undefined }
)

const hash = (value: string | Buffer) => createHash('sha256').update(value).digest('hex')
const present = (value: unknown) => typeof value === 'string' && value.trim().length > 0
const report = 'report.txt'
const prompt = 'Run trim.test.mjs once. Write only report.txt with the observed test name, a colon, a space, passed or failed, and one LF.'

// Small, frozen, private directories from the trusted host. Check even untracked
// files. Final bytes and modes cannot establish process or network isolation.
function tree(root: string, result = false): string {
  const folder = lstatSync(root)
  if (!folder.isDirectory()) throw Error('Bad snapshot')
  const entries = readdirSync(root).sort().filter(name => !result || name !== report)
  return hash(JSON.stringify([folder.mode, entries.map(name => {
    const path = join(root, name), stat = lstatSync(path)
    if (stat.isDirectory()) return [name, stat.mode, tree(path)]
    if (!stat.isFile() || stat.nlink !== 1) throw Error('Expected private regular files')
    return [name, stat.mode, hash(readFileSync(path))]
  })]))
}

// A starts one standalone task. B gets the same job and a read-only client,
// including when A disappeared before receiving the result of its first turn.
export async function reproduceFailure(runner: Runner, job: Job, client: Client) {
  const { key, revision, deadlineMs, limitRef, baseline, route, account, role, model, effort } = job
  const { recovery } = client
  const unverified = { kind: 'unverified' } as const
  if (job.generation !== undefined || job.funding !== undefined ||
      ![revision, limitRef, route, account, role, model].every(present) ||
      (effort !== undefined && !present(effort)) || !Number.isSafeInteger(deadlineMs) || deadlineMs <= 0) return unverified
  const fingerprint = (initial: string) => {
    const fields = [prompt, initial, route, account, model, role, limitRef]
    if (effort !== undefined) fields.push(effort)
    return hash(JSON.stringify(fields))
  }
  let admitted: string | undefined
  try {
    if (client.kind === 'recover') {
      const receipt = await runner.recoverAttempt(key, 0, recovery)
      if (receipt === 'uncertain' || receipt.disposition !== 'Terminal' || receipt.exit !== 0 ||
          receipt.outcome !== 'answer' || !receipt.outputDigest ||
          recovery.access(receipt.attempt) !== 'result') return unverified
      const { attempt } = receipt
      const observed = client.observe(attempt)
      if (!observed || observed.attempt !== attempt || observed.revision !== revision ||
          observed.turn !== 1 || observed.test !== 'trim' || observed.subjectExit !== 1 ||
          observed.deadlineMs !== deadlineMs || !Number.isSafeInteger(observed.finishedMs) ||
          observed.finishedMs <= 0 || observed.finishedMs > deadlineMs) return unverified
      if (recovery.access(attempt) !== 'result') return unverified
      const { snapshot, publication } = observed
      if (!publication || publication.attempt !== attempt || publication.turn !== observed.turn ||
          publication.answerRef !== receipt.answerRef || publication.digest !== receipt.outputDigest) return unverified
      const initial = tree(baseline)
      const payload = { inputHash: fingerprint(initial), revision, deadlineMs, limitRef }
      if (observed.inputHash !== payload.inputHash || tree(snapshot, true) !== initial) return unverified
      // A result observer cannot redefine the job. Compare the entire binding
      // against the prior standalone admission on a read-only handle.
      const prior = runner.reserveAttempt({ key, intentDigest: hash(JSON.stringify(payload)) },
        recovery.reservations, { attempt, payload })
      if (typeof prior === 'string' || prior.admitted !== false) return unverified
      const path = join(snapshot, report), stat = lstatSync(path)
      const expected = Buffer.from('trim: failed\n')
      if (!stat.isFile() || stat.nlink !== 1 || stat.size !== expected.length || (stat.mode & 0o111)) return unverified
      const bytes = readFileSync(path), digest = hash(bytes)
      if (!bytes.equals(expected) || digest !== receipt.outputDigest || recovery.access(attempt) !== 'result')
        return unverified
      return { kind: 'verified', attempt, digest } as const
    }

    if (Date.now() >= deadlineMs || readdirSync(baseline).includes(report) ||
        !lstatSync(join(baseline, 'trim.test.mjs')).isFile()) return unverified
    const inputHash = fingerprint(tree(baseline))
    const payload = { inputHash, revision, deadlineMs, limitRef }
    const intent = { key, intentDigest: hash(JSON.stringify(payload)) }
    const reserved = runner.reserveAttempt(intent, recovery.reservations)
    if (typeof reserved === 'string') return unverified
    const { attempt } = reserved
    const bound = runner.reserveAttempt(intent, recovery.reservations, { attempt, payload })
    if (typeof bound === 'string') return unverified
    if (bound.admitted) {
      admitted = attempt
      const tools = ['run:trim', 'write:report.txt']
      const handle = await runner.openSession({
        binding: { attempt, route, account, role, model, effort }, step: 'reproduce', hosted: false, revision,
        required: [], optional: [], maxGuideBytes: 0, tools: { required: tools, permitted: tools },
        limits: { turns: 1, callsPerTurn: 2, deadlineMs, spendCap: limitRef }, progressIntervalMs: 0,
      }, client.provider, recovery.sessions, Date.now)
      const outcome = handle.kind === 'ready' ? await handle.turn(prompt) : handle
      return { kind: 'recover', attempt, reason: outcome.kind } as const
    }
    return { kind: 'recover', attempt, reason: 'already admitted' } as const
  } catch {
    // Preserve the evidence for diagnosis. No retry launch or repair on read.
    return admitted ? { kind: 'recover', attempt: admitted, reason: 'interrupted' } as const : unverified
  }
}
