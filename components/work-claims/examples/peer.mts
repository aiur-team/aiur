// Compare one delivered assignment with a fresh reply from the lead's desk.
// Two maintainers carry the printed lines over a channel they already trust. Nothing here opens a connection.
import { randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createInterface } from 'node:readline'
import { text } from 'node:stream/consumers'
import { isDeepStrictEqual as same } from 'node:util'
import { assignmentDigest, openDesk, type Assignment, type Task } from './desk.mts'

const kinds = { request: 'peer-request-v1', reply: 'peer-reply-v1', receipt: 'peer-receipt-v1' } as const
const maxWindowMs = 600_000
const maxBytes = 65_536
const fields = ['journal', 'repoId', 'workKey', 'op', 'holder', 'scopes', 'base', 'packetDigest', 'generation', 'expiresAtMs'] as const

type Status = 'reserved' | 'acknowledged'
/**
 * What the worker expects, from the assignment message and never from the reply.
 * The lead reserved with priorGeneration. The lease that it delivers has the next one.
 */
export type Expected = Omit<Assignment, 'digest'> & { priorGeneration: string, status: Status }
type Request = Readonly<{ kind: typeof kinds.request, challenge: string, op: string }>
/** The worker's answer to one matching reply. It shows agreement when the lead looked and grants nothing. */
export type Receipt = { kind: typeof kinds.receipt, challenge: string, op: string, digest: string }
/** Local milliseconds. A correction can move the date back, and the steady timer can stop during sleep. */
type Moment = { wall: number, steady: number }
const now = (): Moment => ({ wall: Date.now(), steady: performance.now() })
type Desk = Pick<ReturnType<typeof openDesk>, 'lookup' | 'acknowledge'>

/** Waiting keeps the request open. Hold and match close it for good. */
export type Outcome =
  | { kind: 'waiting', reason: string }
  | { kind: 'hold', reason: string }
  | { kind: 'match', receipt: Receipt, generation: string, priorGeneration: string, remainingMs: number }

const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value)
const time = (value: unknown): value is number => Number.isSafeInteger(value) && Number(value) >= 0
const filled = (value: unknown): value is string => typeof value === 'string' && value.trim().length > 0

function parse(line: string) {
  if (line.length > maxBytes) return
  try { return JSON.parse(line) as unknown } catch { return }
}

function readExpected(value: unknown): Expected {
  const wrong = (name: string) => new Error('Check the expected ' + name)
  if (!record(value)) throw wrong('assignment')
  const { scopes, expiresAtMs, status } = value
  const names = [...fields, 'priorGeneration', 'status']
  if (Object.keys(value).length !== names.length || !names.every(name => Object.hasOwn(value, name))) throw wrong('fields')
  const read = (name: typeof fields[number] | 'priorGeneration') => {
    const entry = value[name]
    if (!filled(entry)) throw wrong(name)
    return entry
  }
  if (!Array.isArray(scopes) || !scopes.length || !scopes.every(filled) || !same(scopes, [...new Set(scopes)].sort())) throw wrong('scopes')
  if (!time(expiresAtMs)) throw wrong('expiresAtMs')
  if (status !== 'reserved' && status !== 'acknowledged') throw wrong('status')
  const priorGeneration = read('priorGeneration'), generation = read('generation')
  if (!/^(0|[1-9][0-9]*)$/.test(priorGeneration) || generation !== String(BigInt(priorGeneration) + 1n)) throw wrong('generation')
  return {
    journal: read('journal'), repoId: read('repoId'), workKey: read('workKey'), op: read('op'), holder: read('holder'),
    scopes: [...scopes], base: read('base'), packetDigest: read('packetDigest'), generation, expiresAtMs, priorGeneration, status,
  }
}

/**
 * Prepare the worker's expectation from the lead's saved acquisition and its live reservation.
 * Return nothing on uncertainty. This lookup neither reserves nor acknowledges the work.
 */
export function prepareExpected(task: Task, assignment: Assignment, desk: Pick<ReturnType<typeof openDesk>, 'reservation'>): Expected | undefined {
  try {
    const original = structuredClone(task), pinned = structuredClone(assignment)
    const { digest, ...fields } = pinned
    if (assignmentDigest(fields) !== digest) return
    const expected = readExpected({ ...fields, priorGeneration: original.expectedGeneration, status: 'reserved' })
    if (!same(desk.reservation(original), pinned)) return
    if (same(task, original) && same(assignment, pinned)) return expected
  } catch { return }
}

/**
 * Open one request and judge the replies to it. Keep the returned value in the process that asked.
 * @param value - The independently expected assignment.
 * @param windowMs - How long a reply counts as fresh, at most ten minutes.
 * @param clock - Local milliseconds. Only elapsed time counts, so both machines may disagree about the date.
 */
export function openCheck(value: unknown, windowMs: number, clock: () => Moment = now) {
  const expected = readExpected(value)
  if (!Number.isSafeInteger(windowMs) || windowMs <= 0 || windowMs > maxWindowMs) throw new Error('Choose a window of 1 to ' + maxWindowMs + ' ms')
  const { priorGeneration, status, ...assignment } = expected
  const digest = assignmentDigest(assignment)
  // Compare with this value only. The caller can hold the request object.
  const challenge = randomBytes(16).toString('hex')
  const request: Request = Object.freeze({ kind: kinds.request, challenge, op: expected.op })
  const asked = clock()
  let open = true

  function decide(line: string): Outcome {
    const at = clock(), wall = at.wall - asked.wall
    // Charge the larger one, so neither a correction nor sleep gives extra time.
    const elapsed = Math.ceil(Math.max(wall, at.steady - asked.steady))
    if (!(wall >= 0 && elapsed < windowMs)) return { kind: 'hold', reason: 'no fresh reply in the window' }
    const reply = parse(line)
    // A late or foreign reply must neither pass nor close this request.
    if (!record(reply) || reply.kind !== kinds.reply || reply.challenge !== challenge)
      return { kind: 'waiting', reason: 'not a reply to this request' }
    const { delivery, observedAtMs } = reply
    if (!record(delivery) || !record(delivery.assignment) || !time(observedAtMs)) return { kind: 'hold', reason: 'malformed reply' }
    const delivered = delivery.assignment
    const changed = fields.filter(name => !same(delivered[name], assignment[name]))
    if (changed.length) return { kind: 'hold', reason: 'different ' + changed.join(', ') }
    if (delivery.status !== status) return { kind: 'hold', reason: 'status is not ' + status }
    if (delivery.live !== true) return { kind: 'hold', reason: 'lease is not live' }
    if (!same(reply, { kind: kinds.reply, challenge, observedAtMs,
      delivery: { assignment: { ...assignment, digest }, status, live: true } })) return { kind: 'hold', reason: 'different digest or extra fields' }
    // The lead looked after we asked. Charge the whole round trip against its lease.
    const remainingMs = expected.expiresAtMs - observedAtMs - elapsed
    if (remainingMs <= 0) return { kind: 'hold', reason: 'lease ended' }
    const receipt: Receipt = { kind: kinds.receipt, challenge, op: expected.op, digest }
    return { kind: 'match', receipt, generation: expected.generation, priorGeneration, remainingMs }
  }

  return {
    request,
    receive(line: string): Outcome {
      if (!open) return { kind: 'hold', reason: 'request already closed' }
      const outcome = decide(line)
      if (outcome.kind !== 'waiting') open = false
      return outcome
    },
  }
}

/**
 * Answer one line from the worker on the lead's machine. The lead first authenticates who sent it.
 * A receipt records that the holder says it matched and accepts. The lead keeps no issued challenges,
 * so an acknowledgement never proves that a request and reply were exchanged.
 * @param recipient - The holder ID of that sender, taken from the channel and never from the line.
 * @returns The reply to a request, whether a receipt was acknowledged, or nothing for any other line.
 */
export function answer(line: string, recipient: string, desk: Desk, clock: () => number = Date.now) {
  const message = parse(line)
  if (!record(message) || !filled(message.op) || typeof message.challenge !== 'string' || !/^[a-f0-9]{32}$/.test(message.challenge)) return
  // Sample first. The lookup can only be newer than the time that we report.
  const observedAtMs = clock()
  const delivery = desk.lookup(message.op)
  if (!delivery || delivery.assignment.holder !== recipient) return
  if (message.kind === kinds.request) return { kind: kinds.reply, challenge: message.challenge, observedAtMs, delivery }
  if (message.kind === kinds.receipt && message.digest === delivery.assignment.digest)
    return { kind: 'acknowledged', done: desk.acknowledge(delivery.assignment) } as const
}

function readJson(file: string): unknown {
  // A parser or file error can quote private content or the journal path.
  try { return JSON.parse(readFileSync(file, 'utf8')) } catch { throw new Error('Give one readable JSON file') }
}

function hold(reason: string) {
  console.error('Hold. ' + reason + '. Do not start or continue this work.')
  process.exitCode = 2
}

async function worker(file: string, windowMs: number) {
  const check = openCheck(readJson(file), windowMs)
  const lines = createInterface({ input: process.stdin })
  const timer = setTimeout(() => lines.close(), windowMs)
  console.log(JSON.stringify(check.request))
  try {
    for await (const line of lines) {
      const outcome = check.receive(line)
      if (outcome.kind === 'waiting') { console.error('Ignored one line, ' + outcome.reason + '.'); continue }
      if (outcome.kind === 'hold') return hold(outcome.reason)
      const { receipt, generation, priorGeneration, remainingMs } = outcome
      console.log(JSON.stringify(receipt))
      console.error('Match when the lead looked. Reserved with prior generation ' + priorGeneration + ', delivered generation ' + generation +
        ', about ' + Math.floor(remainingMs / 1000) + ' s left. This grants no permission.')
      return
    }
    hold('no fresh reply in the window')
  } finally {
    clearTimeout(timer)
    lines.close()
    process.stdin.destroy()
  }
}

async function lead(file: string, recipient: string) {
  const location = readJson(file)
  if (!record(location) || !filled(location.file) || !filled(location.repoId) || !filled(location.journal)) throw new Error('Check the location file')
  const desk = openDesk({ file: location.file, repoId: location.repoId, journal: location.journal })
  const result = answer(await text(process.stdin), recipient, desk)
  if (!result) return hold('no matching delivery for this recipient')
  if (result.kind !== 'acknowledged') console.log(JSON.stringify(result))
  else if (result.done) console.error('Acknowledged.')
  else hold('the desk refused the acknowledgement')
}

if (import.meta.main) {
  const [mode, file, option, ...extra] = process.argv.slice(2)
  try {
    if (!file || !option || extra.length) throw new Error('Use worker EXPECTED.json WINDOW_MS or lead LOCATION.json RECIPIENT')
    if (mode === 'worker') await worker(file, Number(option))
    else if (mode === 'lead') await lead(file, option)
    else throw new Error('Choose worker or lead')
  } catch (error) { hold(error instanceof Error && !('code' in error) ? error.message : 'The desk is unavailable') }
}
