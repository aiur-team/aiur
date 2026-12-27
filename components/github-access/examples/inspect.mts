import { randomUUID } from 'node:crypto'
import { classifyRead, type GhRequest, type Invocation } from '../src/access.ts'
import { admitCall, settleCall, type Admission, type Hints, type QuotaStore } from '../src/admission.ts'

export type Ticket = Readonly<{ number: number, title: string, state: 'open' | 'closed' }>
/** What the gh adapter returns for one call. It reads the rate headers into hints. */
export type Reply = { status: number, body?: unknown, hints: Hints }
type Missing = { kind: 'unavailable', reason: string, retryAtMs?: number }
type Read = { kind: 'ticket', ticket: Ticket } | Missing
type Held = { ticket: Ticket, observedAtMs: number, order: number, generation: number }

/** One host-owned desk for every caller on this machine, so no caller keeps a private copy. */
export type Desk = {
  // The API root of the bound service, such as https://api.github.com.
  api: string
  // How many reads this desk has started. Two reads can start in the same millisecond.
  reads: number
  // The same clock as the quota store.
  now(): number
  // The current access grant of a caller. Null when access ended or is unknown.
  grant(viewer: string): string | null
  // Rises before an edit of this ticket and when it settles. Null in between.
  generation(endpoint: string): number | null
  held: Map<string, Held>
  pending: Map<string, { startedAtMs: number, order: number, result: Promise<Read> }>
  quota: { store: QuotaStore, quotaRef: string, limits: Admission['limits'] }
  // Leave it out where nothing may reach GitHub. It must have a deadline.
  gh?: (request: GhRequest) => Promise<Reply>
}
export type Ask = {
  viewer: string, repo: string, number: number, purpose: Exclude<Invocation['purpose'], 'write'>
  // A refresh takes a shared answer younger than this, never older than 30 seconds.
  // Without it, a refresh asks GitHub or joins a read under way.
  maxAgeMs?: number
}
export type View = { kind: 'held' | 'fresh' | 'verdict', ticket: Ticket, ageMs: number } | { kind: 'denied' } | Missing

const displayMs = 900_000, sharedMs = 30_000
const unavailable = (reason: string, retryAtMs?: number): Missing =>
  ({ kind: 'unavailable', reason, ...(retryAtMs !== undefined && { retryAtMs }) })

// A moved issue answers from another repository. A partial body proves nothing.
function parse(body: unknown, home: string, number: number): Ticket | undefined {
  const issue = (body ?? {}) as Record<string, unknown>
  const { title, state, repository_url: from } = issue
  if (issue.number !== number || typeof title !== 'string' || (state !== 'open' && state !== 'closed') ||
      typeof from !== 'string' || from.toLowerCase() !== home.toLowerCase()) return
  return Object.freeze({ number, title, state })
}

/**
 * Show a ticket from the held copy, refresh it for everyone, or read it alone for one verdict.
 * A verdict says what GitHub showed. It never permits an effect.
 */
export async function inspectTicket({ viewer, repo, number, purpose, maxAgeMs }: Ask, desk: Desk): Promise<View> {
  const { gh, held, pending, quota } = desk
  const endpoint = 'repos/' + repo + '/issues/' + number
  const grant = desk.grant(viewer)
  const plan = classifyRead({ repo, visibilityRef: grant, purpose, argv: ['api', endpoint] })
  if (plan.kind === 'deny') return { kind: 'denied' }
  const startedAtMs = desk.now(), generation = desk.generation(endpoint)
  if (generation === null) return unavailable('an edit is unresolved')
  const key = JSON.stringify([endpoint, grant]), shared = plan.kind === 'shared'

  const copy = held.get(key), copyAgeMs = startedAtMs - (copy?.observedAtMs ?? 0)
  const limitMs = Math.min(maxAgeMs ?? sharedMs, sharedMs)
  const reuseMs = plan.kind === 'snapshot' ? displayMs : shared && maxAgeMs !== undefined ? limitMs : 0
  if (copy?.generation === generation && copyAgeMs >= 0 && copyAgeMs < reuseMs) return { kind: 'held', ticket: copy.ticket, ageMs: copyAgeMs }
  if (plan.kind === 'snapshot') return unavailable('no usable copy')
  if (!gh) return unavailable('no GitHub transport')

  async function call(request: GhRequest): Promise<Read> {
    const { store, quotaRef, limits } = quota, op = randomUUID()
    const receipt = admitCall({ quotaRef, op, actor: viewer, pool: 'core', units: 1, background: false, limits }, store)
    if (receipt.kind === 'deferred') return unavailable('no allowance', receipt.untilMs)
    if (receipt.kind !== 'admitted') return unavailable('not admitted')
    // Without a reply the call stays charged.
    const { status, body, hints } = await gh!(request)
    if (settleCall({ quotaRef, op, hints }, store).kind !== 'settled') return unavailable('use not recorded')
    if (status !== 200) return unavailable('GitHub answered ' + status)
    const ticket = parse(body, desk.api + '/repos/' + repo, number)
    return ticket ? { kind: 'ticket', ticket } : unavailable('not this ticket')
  }
  const { run } = plan
  const send = async () => {
    const reply = await run(call)
    return reply.kind === 'ok' ? reply.value : unavailable('no reply')
  }

  const flight = JSON.stringify([key, generation])
  let read = shared ? pending.get(flight) : undefined
  const waitedMs = startedAtMs - (read?.startedAtMs ?? startedAtMs)
  const joined = read !== undefined && waitedMs >= 0 && waitedMs < limitMs
  if (!read || !joined) {
    const own = read = { startedAtMs, order: ++desk.reads, result: send() }
    if (shared) {
      pending.set(flight, own)
      void own.result.then(() => { if (pending.get(flight) === own) pending.delete(flight) })
    }
  }
  const result = await read.result
  // Access or the ticket can change while GitHub answers.
  if (desk.grant(viewer) !== grant) return { kind: 'denied' }
  if (desk.generation(endpoint) !== generation) return unavailable('changed during the read')
  if (result.kind !== 'ticket') return result

  const { ticket } = result, { startedAtMs: observedAtMs, order } = read, ageMs = desk.now() - observedAtMs
  if (!(ageMs >= 0)) return unavailable('the clock went back')
  if (!shared) return { kind: 'verdict', ticket, ageMs }
  if ((held.get(key)?.order ?? 0) < order) held.set(key, { ticket, observedAtMs, order, generation })
  // A reader who joined may have waited past its own limit. It asks again if it still needs an answer.
  return joined && ageMs >= limitMs ? unavailable('the shared answer is too old') : { kind: 'fresh', ticket, ageMs }
}
