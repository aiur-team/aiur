import { createHash } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'

type Edge = 'local' | 'serve' | 'funnel' | 'cloudflare'
type Rule = {
  edge: Edge, audience: 'loopback' | 'tailnet' | 'public', project: string, receiver: string, method: 'GET' | 'POST', endpoint: string,
  target: string, gate: 'host-session' | 'github-signature', repoId: string | null, expiresAtMs: number | null
}
type Receipt = { installedBy: string, revision: string, settings: string }
type Change = { action: 'add' | 'remove', route: Rule, revision: string, settings: string, planDigest: string }

/** One inspected slot. Null mapping means verified absent. Supply a fresh Gateway receiver pin
 * and the selected Configuration revision. The host attests login or signature enforcement.
 * Use trusted time and an absolute expiry for each remote slot. Local access needs neither. */
export type AccessState = {
  project: string, settings: string, receiver: string | null, revision: string, port: number,
  origin: string | null, repoId: string | null, native: boolean, protection: Rule['gate'] | null,
  listener: number | null, outside: number | null,
  nowMs: number | null, expiresAtMs: number | null,
  /** The trusted owner's current route grant. Never infer it from the mapping or the request. */
  grant?: Receipt | null
  mapping: null | 'unknown' | { route: Rule, installedBy: string | null }
}

/** A host bound to one approved project. Each edge inspects only its selected listener slot. */
export type AccessHost = {
  /** Never probe a public address for the local choice. Report competing services as occupied. */
  inspect(edge: Edge): AccessState
  /** Serialize approval and grant checks with the conditional edit. Match the current settings,
   * receiver and never-reused slot revision. Install only into an empty slot, with default deny
   * for every other request. Check the deadline again when installing and serving. Save the
   * plan digest and exact expiry with the route. Allow removal after expiry. */
  change(step: Change): void
}

const named = (id: unknown): id is string => typeof id === 'string' && !!id.trim() && id.isWellFormed()
const time = (n: number | null): n is number => n !== null && Number.isSafeInteger(n) && n >= 0
const status = (n: number | null) => n !== null && Number.isInteger(n) && n >= 100 && n < 600 ? n : null
const digest = (plan: object) => createHash('sha256').update(JSON.stringify(plan)).digest('hex')

function https(origin: string | null, tailscale: boolean) {
  if (!origin || !URL.canParse(origin)) return false
  const url = new URL(origin)
  return url.protocol === 'https:' && url.origin === origin && !url.port &&
    /^(?:[a-z0-9-]+\.)+[a-z]{2,}$/.test(url.hostname) && (!tailscale || url.hostname.endsWith('.ts.net'))
}

function binding(edge: Edge, state: AccessState, gaps: string[]): Rule | null {
  const { project, port, origin, repoId } = state
  const hook = edge === 'cloudflare', local = edge === 'local'
  const receiver = local ? 'loopback' : state.receiver
  if (!['local', 'serve', 'funnel', 'cloudflare'].includes(edge)) gaps.push('selection')
  if (![project, state.settings, state.revision].every(named)) gaps.push('scope')
  if (!named(receiver)) gaps.push('gateway')
  if (!Number.isSafeInteger(port) || port < 1 || port > 65535) gaps.push('port')
  if (!local && !https(origin, !hook)) gaps.push('origin')
  if (hook && (!repoId || !/^[1-9]\d*$/.test(repoId))) gaps.push('repository')
  if (!receiver || gaps.length) return null
  const path = '/api/v1/' + (hook ? 'github/webhook' : edge === 'funnel' ? 'build-order' : 'dashboard')
  const target = 'http://127.0.0.1:' + port + path
  const audience = local ? 'loopback' : edge === 'serve' ? 'tailnet' : 'public'
  return { edge, audience, project, receiver, method: hook ? 'POST' : 'GET', endpoint: local ? target : origin + path,
    target, gate: hook ? 'github-signature' : 'host-session', repoId: hook ? repoId : null,
    expiresAtMs: !local && time(state.expiresAtMs) ? state.expiresAtMs : null }
}

/**
 * Preview exactly one route. No mapping is made for local access. A remote choice needs its
 * own approval. For rollback pass the receipt of that installation and review the removal.
 * Active means the mapping still exists. Check gaps for expiry, even when a probe succeeds.
 * Listener and outside HTTP status report observations only. A 401 proves no session.
 */
export function previewAccess(edge: Edge, host: AccessHost, undo?: Receipt) {
  let state: AccessState
  try {
    state = host.inspect(edge)
  } catch {
    return { edge, action: 'none', route: null, revision: '', settings: '', listener: null,
      outside: null, active: false, gaps: ['inspection unavailable'], rollback: null, planDigest: '' }
  }
  const gaps: string[] = []
  const route = binding(edge, state, gaps)
  const { mapping, revision, settings } = state
  const local = edge === 'local', listener = status(state.listener)
  const active = !local && !!mapping && mapping !== 'unknown' && isDeepStrictEqual(mapping.route, route)
  const outside = active ? status(state.outside) : null
  if (!local && state.native !== true) gaps.push('native tool')
  if (!local && mapping !== null && (!mapping || mapping === 'unknown')) gaps.push('mapping')
  else if (!local && mapping && !active) gaps.push('occupied slot')
  if (undo) {
    if (!active || !named(undo.installedBy) ||
        undo.revision !== revision || mapping.installedBy !== undo.installedBy) gaps.push('original installation')
  } else {
    if (!local) {
      const { grant } = state
      if (active && (!grant || !named(mapping.installedBy) || grant.installedBy !== mapping.installedBy ||
          grant.revision !== revision || grant.settings !== settings)) gaps.push('route grant')
      if (!time(state.nowMs) || !time(state.expiresAtMs)) gaps.push('route lifetime')
      else if (state.nowMs >= state.expiresAtMs) gaps.push('route expired')
    }
    if (listener !== 200 && listener !== 401 && !(edge === 'cloudflare' && listener === 405)) gaps.push('listener')
    const hook = edge === 'cloudflare'
    if (state.protection !== (hook ? 'github-signature' : 'host-session')) gaps.push(hook ? 'signature verifier' : 'host login')
  }
  const action = local || gaps.length ? 'none' : undo ? 'remove' : active ? 'none' : 'add'
  const rollback = route && action === 'add' ? { action: 'remove', method: route.method, endpoint: route.endpoint } : null
  const plan = { edge, route, action, revision, settings, listener, outside, active, gaps, rollback,
    ...(undo && { undo: { installedBy: undo.installedBy, revision: undo.revision, settings: undo.settings } }) }
  return { ...plan, planDigest: digest(plan) }
}

type AccessPreview = ReturnType<typeof previewAccess>

function observedResponse(value: number | null, hook: boolean) {
  const code = status(value)
  if (code === null) return { state: 'unknown', status: null } as const
  const responded = code < 400 || code === 401 || (hook && code === 405)
  return { state: responded ? 'responded' : 'http_error', status: code } as const
}

function selectedMapping({ edge, route, active, gaps }: AccessPreview) {
  if (edge === 'local') return null
  if (!route || gaps.includes('mapping')) return 'unknown'
  if (active) return 'matched'
  return gaps.includes('occupied slot') ? 'mismatch' : 'absent'
}

function observedGrant(plan: AccessPreview) {
  if (plan.edge === 'local') return null
  // Removal deliberately skips the live grant check.
  if (!plan.active || !plan.route || 'undo' in plan || plan.gaps.includes('route lifetime')) return 'unknown'
  if (plan.gaps.includes('route expired')) return 'expired'
  return plan.gaps.includes('route grant') ? 'unverified' : 'verified'
}

/**
 * Explain a trusted preview without another inspection. Null means the check does not apply.
 * A verified grant describes the installation at inspection time. The host still checks each session
 * or hook delivery. Polling requires its own approval. No route details or receipts leave this read.
 */
export function describeAccess(plan: AccessPreview) {
  const hook = plan.edge === 'cloudflare'
  const mapping = selectedMapping(plan)
  const listener = observedResponse(plan.listener, hook)
  const outside = mapping === null ? null : observedResponse(mapping === 'matched' ? plan.outside : null, hook)
  const fallback = hook && (plan.gaps.length > 0 || outside?.state !== 'responded')
  return { listener, mapping, grant: observedGrant(plan), outside,
    session: hook ? null : 'unverified', delivery: hook ? 'unverified' : null,
    fallback: fallback ? 'poll_if_authorized' : null } as const
}

/**
 * Re-read before and after one approved change. A lost reply never triggers another write.
 * Approval comes independently from the owner. Keep the receipt for rollback. The trusted
 * owner supplies that receipt as a live grant only while this route remains authorized.
 */
export function applyAccess(plan: ReturnType<typeof previewAccess>, approval: string, host: AccessHost):
  Receipt | 'stale' | 'unknown' | 'removed' {
  const current = previewAccess(plan.edge, host, 'undo' in plan ? plan.undo : undefined)
  const { action, route, revision, settings, planDigest } = current
  if (!route || (action !== 'add' && action !== 'remove') || approval !== planDigest ||
      !isDeepStrictEqual(current, plan)) return 'stale'
  try {
    host.change({ action, route: structuredClone(route), revision, settings, planDigest })
  } catch { /* Inspect the slot even when the response was lost. */ }
  return recoverAccess(current, host)
}

/**
 * Read the slot again after an unknown result. Keep the original preview JSON. An exact
 * installation can still be removed after expiry. Removed confirms absence, not who did it.
 * This does not edit the route, renew access or approve a later removal.
 */
export function recoverAccess(plan: ReturnType<typeof previewAccess>, host: Pick<AccessHost, 'inspect'>):
  Receipt | 'unknown' | 'removed' {
  try {
    const { planDigest, ...original } = plan
    const { action, route, revision } = original
    if (!route || (action !== 'add' && action !== 'remove') || digest(original) !== planDigest) return 'unknown'
    const after = host.inspect(route.edge)
    if (!named(after.revision) || revision === after.revision || route.project !== after.project ||
        after.receiver !== route.receiver) return 'unknown'
    const saved = after.mapping
    if (action === 'remove' && saved === null) return 'removed'
    if (action === 'add' && saved && saved !== 'unknown' && saved.installedBy === planDigest &&
        isDeepStrictEqual(route, saved.route)) return { installedBy: planDigest, revision: after.revision, settings: original.settings }
  } catch { /* No evidence of the outcome. */ }
  return 'unknown'
}

/**
 * Match the trusted connection's original URL, receiver and actual local destination. Return
 * only route metadata. Never forward headers. The host still checks each session at handoff,
 * or hands original bytes and GitHub delivery headers to Repository Mirror for verification.
 */
export function matchAccess(edge: Edge, host: AccessHost, request: {
  method: string, endpoint: string, receiver: string, target: string, headers: Readonly<Record<string, string>> | { keys(): Iterable<string> }
}) {
  try {
    const { route, active, gaps } = previewAccess(edge, host)
    if (!route || gaps.length || (edge !== 'local' && !active) || request.method !== route.method ||
        request.endpoint !== route.endpoint || request.target !== route.target || request.receiver !== route.receiver) return null
    const names = typeof request.headers.keys === 'function' ? [...request.headers.keys()] : Object.keys(request.headers)
    if (names.some(key =>
      /^(?:authorization|cookie|forwarded|proxy-authorization|x-forwarded-|x-remote-|tailscale-|cf-access-)/i.test(key))) return null
    return route
  } catch {
    return null
  }
}
