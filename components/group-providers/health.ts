import type { chooseProvider } from './choose.ts'
import { efforts } from './levels.ts'

type Candidate = Parameters<typeof chooseProvider>[0]['candidates'][number]
type Account = Pick<Candidate['route'], 'provider' | 'account'>
type Login = { login: string, generation: string }
type Binding = Login & Pick<Candidate, 'route'>
type Event =
  | { kind: 'timeout', attempt: string }
  | { kind: 'outage', attempt: string }
  | Account & { kind: 'reading', freshness: 'fresh' | 'stale' }
  | Account & { kind: 'meter failed' | 'direct success' | 'rejected' }
  | Account & Login & { kind: 'verified', host: string }
  | Account & { kind: 'limited' | 'reset', window: string }
type Request = {
  preview: Binding, current: Binding & Pick<Candidate, 'granted' | 'operations'> & { signedIn: boolean },
  operation: string, attempt: string, windows: readonly string[], events: readonly Event[],
}
type Facts = {
  attempt: 'unaffected' | 'unknown' | 'transient', meter: 'unknown' | 'fresh' | 'stale', limited: readonly string[],
}
type Health = Facts & (
  | { reason: 'clear', blocked?: never }
  | { reason: 'invalid' | 'launch unknown', blocked: 'unknown' }
  | { reason: 'authentication', blocked: 'authentication' }
  | { reason: 'outage' | 'rate limit', blocked: 'unavailable' }
  | { reason: 'billing changed' | 'route changed' | 'login changed' | 'grant' | 'operation' | 'sign-in expired',
      blocked: 'unknown' | 'authentication' | 'unavailable', operation: string }
)

const named = (value: unknown) => typeof value === 'string' && value.trim().length > 0
const fields = ['id', 'host', 'provider', 'transport', 'model', 'family', 'account', 'billing', 'billingRef'] as const

function plain(value: unknown) {
  if (!value || typeof value !== 'object') return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

function validRequest(request: Request) {
  const route = request?.preview?.route
  return plain(request) && plain(request.preview) && plain(route) && fields.every(key =>
    Object.hasOwn(route, key) && (key === 'family' && route[key] === null || named(route[key]))) &&
    named(request.preview.login) && named(request.preview.generation) && named(request.attempt) &&
    named(request.operation) && Array.isArray(request.events) && Array.isArray(request.windows) &&
    request.windows.length > 0 && new Set(request.windows).size === request.windows.length &&
    [...request.windows].every(named)
}

function checkBinding({ preview, current, operation }: Request) {
  const actual = current?.route
  const expected = preview.route
  if (!plain(current) || !plain(actual) || fields.some(key => !Object.hasOwn(actual, key))) return 'route changed'
  if (actual.billing !== expected.billing || actual.billingRef !== expected.billingRef) return 'billing changed'
  if (fields.some(key => actual[key] !== expected[key])) return 'route changed'
  if (current.generation !== preview.generation || current.login !== preview.login) return 'login changed'
  if (current.signedIn !== true) return 'sign-in expired'
  if (current.granted !== true) return 'grant'
  if (!Array.isArray(current.operations) || !current.operations.includes(operation)) return 'operation'
}

/**
 * Classify a preview for one operation without changing quota, probing credentials or starting work.
 * @param request - Give the original chooser binding and current host facts. Login names are local
 * to a host. The host proves the actual provider account, payer and generation behind each name.
 * Supply the complete ordered evidence, with reading age evaluated by the meter owner, and all
 * applicable windows. Keep timeouts under a globally unique attempt until Runner reconciles them.
 * @returns Pass blocked to the candidate for this attempt only. A clear result still needs funding,
 * paid approval when applicable and a current chooser decision. No result confirms a launch.
 */
export function classifyRoute(request: Request): Health {
  const invalid = {
    attempt: 'unknown', meter: 'unknown', limited: [], reason: 'invalid', blocked: 'unknown',
  } as const
  if (!validRequest(request)) return invalid
  const { route } = request.preview
  const facts: Facts = { attempt: 'unaffected', meter: 'unknown', limited: [] }
  const limited = new Set<string>()
  let rejected = false
  for (const event of request.events) {
    if (!plain(event)) return invalid
    if (event.kind === 'timeout' || event.kind === 'outage') {
      if (!named(event.attempt)) return invalid
      if (event.attempt === request.attempt && facts.attempt !== 'unknown') {
        facts.attempt = event.kind === 'timeout' ? 'unknown' : 'transient'
      }
      continue
    }
    if (!named(event.account) || !named(event.provider)) return invalid
    if (event.account !== route.account || event.provider !== route.provider) continue
    switch (event.kind) {
      case 'reading':
        if (event.freshness !== 'fresh' && event.freshness !== 'stale') return invalid
        facts.meter = event.freshness
        break
      case 'meter failed':
        if (facts.meter === 'fresh') facts.meter = 'stale'
        break
      case 'direct success': break
      case 'rejected':
        rejected = true
        break
      case 'verified':
        if (event.host === route.host && event.login === request.preview.login &&
            event.generation === request.preview.generation) rejected = false
        break
      case 'limited':
      case 'reset':
        if (!named(event.window)) return invalid
        if (event.kind === 'limited') limited.add(event.window)
        else limited.delete(event.window)
        break
      default: return invalid
    }
  }
  facts.limited = request.windows.filter(window => limited.has(window))
  if (facts.attempt === 'unknown') return { ...facts, blocked: 'unknown', reason: 'launch unknown' }
  const reason = checkBinding(request)
  if (reason) {
    const blocked = reason === 'sign-in expired' ? 'authentication' : reason === 'operation' ? 'unavailable' : 'unknown'
    return { ...facts, blocked, reason, operation: request.operation }
  }
  if (rejected) return { ...facts, blocked: 'authentication', reason: 'authentication' }
  if (facts.limited.length) return { ...facts, blocked: 'unavailable', reason: 'rate limit' }
  if (facts.attempt === 'transient') return { ...facts, blocked: 'unavailable', reason: 'outage' }
  return { ...facts, reason: 'clear' }
}

/** One admitted proposal. Preserve the original choice and boost when recovering a lost reply. */
export type FundedChoice = Pick<Request, 'preview' | 'operation' | 'attempt' | 'windows'> & {
  limitRef: string
  effort: typeof efforts[number]
}

/** Current host evidence for one funded attempt. Omitted effort means unknown, null means unsupported. */
export type RouteReport = Pick<Request, 'current' | 'attempt' | 'events'> & {
  limitRef: string
  fresh: boolean
  /** Spend Limits still holds this reservation for the original attempt. */
  held: boolean
  effort?: string | null
}

/**
 * Check the host's observation against the admitted selection before each worker effect.
 * @param choice - Immutable inputs from the reservation owner, including the original limit reference.
 * @param report - Independently observed route, login and effort. Supply fresh evidence for this hold.
 * @returns Permission to continue this route check only. A refusal cannot settle a hold or prove nonlaunch.
 */
export function confirmRoute(choice: FundedChoice, report?: RouteReport): boolean {
  try {
    if (!report || !plain(report) || !plain(choice) || report.fresh !== true || report.held !== true ||
        !named(choice.limitRef) || report.limitRef !== choice.limitRef ||
        report.attempt !== choice.attempt || !efforts.includes(choice.effort) || report.effort !== choice.effort) return false
    const { preview, operation, attempt, windows } = choice
    const { current, events } = report
    return classifyRoute({ preview, operation, attempt, windows, current, events }).reason === 'clear'
  } catch { return false }
}
