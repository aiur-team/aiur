import { createHash, randomBytes } from 'node:crypto'
import { isDeepStrictEqual as same } from 'node:util'
import type { OrderPage, Pick } from './queue.ts'

/** One reviewed scope. Both sides read it from their own trusted checkout, never from a comment. */
export type Scope = { issue: number, title: string, caller: string, files: readonly string[] }
/** The public part of one request. The checkout value is the digest of a private random number. */
export type PickupRequest = { issue: number, base: string, packet: string, checkout: string, pr?: number }
/** A donor's statement that one pickup has ended. Without a PR nothing is left to keep. */
export type Handback = { issue: number, op: string, work?: { pr: number, head: string } }
/** Keep this inside the donor's Git directory. Only the secret ties a pickup to this checkout. */
export type Saved = PickupRequest & { account: number, secret: string,
  at: number, files: readonly string[], sent?: boolean, returned?: string, returnSent?: boolean }

const sha = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex')
const sorted = (files: readonly string[]) => [...files].sort()

/** Identify the exact scope and base. A changed caller, title, file or base gives another digest. */
export function packetFor({ issue, title, caller, files }: Scope, base: string) {
  return sha(['donate-packet-v1', base, issue, title, caller, sorted(files)])
}

/** Bind the account that GitHub reports, so a copied request line never names the original pickup. */
export function operationFor(account: number, { packet, checkout, pr }: PickupRequest) {
  return sha(['donate-pickup-v1', account, packet, checkout, pr ?? null])
}

/** Prepare one pickup for this checkout. A second checkout of the same donor gets a different one. */
export function prepare(task: Scope, base: string, account: number, now: number, pr?: number): Saved {
  const secret = randomBytes(32).toString('hex')
  return { issue: task.issue, base, packet: packetFor(task, base), checkout: sha(['donate-checkout-v1', secret]),
    ...(pr && { pr }), account, secret, at: now, files: task.files }
}

const requestLine = /^Donate pickup request v1 · #([1-9]\d{0,8}) · base ([0-9a-f]{40}) · scope ([0-9a-f]{64}) · checkout ([0-9a-f]{64})(?: · PR ([1-9]\d{0,8}))?$/
const returnLine = /^Donate return v1 · #([1-9]\d{0,8}) · pickup ([0-9a-f]{64}) · (?:no work|PR ([1-9]\d{0,8}) at ([0-9a-f]{40}))$/

/** The whole public comment. It holds no account, usage, model or machine detail. */
export const formatRequest = ({ issue, base, packet, checkout, pr }: PickupRequest) =>
  'Donate pickup request v1 · #' + issue + ' · base ' + base + ' · scope ' + packet + ' · checkout ' + checkout + (pr ? ' · PR ' + pr : '')
/** State the exact PR head that holds the work, or that nothing is left. */
export const formatReturn = ({ issue, op, work }: Handback) =>
  'Donate return v1 · #' + issue + ' · pickup ' + op + ' · ' + (work ? 'PR ' + work.pr + ' at ' + work.head : 'no work')

/** Read one exact line. Anything around it makes the comment ordinary conversation. */
export function readRequest(body: unknown): PickupRequest | undefined {
  const [, issue, base, packet, checkout, pr] = (typeof body === 'string' && requestLine.exec(body)) || []
  if (issue) return { issue: Number(issue), base, packet, checkout, ...(pr && { pr: Number(pr) }) }
}
/** Read one exact return line, by the same rule as a request. */
export function readReturn(body: unknown): Handback | undefined {
  const [, issue, op, pr, head] = (typeof body === 'string' && returnLine.exec(body)) || []
  if (issue) return { issue: Number(issue), op, ...(pr && { work: { pr: Number(pr), head } }) }
}

/** Whether the queue still names this checkout's own pickup, even for an earlier V1 commit. */
export const names = (page: OrderPage, saved: Saved | undefined) => !!saved && !saved.returned && page.mode === 'pickup' &&
  page.claims.some(pick => pick.op === operationFor(saved.account, saved))

/**
 * Find this checkout's pickup in the published queue. A missing, expired or different entry is no permission.
 * @param now - Local milliseconds. The lead's desk still decides who may take the files next.
 */
export function ownPickup(page: OrderPage, task: Scope, saved: Saved | undefined, now: number): Pick | undefined {
  if (!saved || saved.returned || page.mode !== 'pickup' || saved.issue !== task.issue ||
      saved.packet !== packetFor(task, page.base) || saved.checkout !== sha(['donate-checkout-v1', saved.secret])) return
  const op = operationFor(saved.account, saved)
  const own = page.claims.find(pick => pick.op === op)
  if (own && own.issue === task.issue && own.packetDigest === saved.packet && same(sorted(own.files), sorted(task.files)) &&
      now < own.expiresAtMs) return own
}
