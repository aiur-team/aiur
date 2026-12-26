import type { Source } from './history.ts'

/**
 * The original attempt and its opaque launcher binding. The binding identifies the worker
 * incarnation, including the server, session and pane when a local tab is involved.
 */
export type SessionTarget = { source: Source, bindingRef: string }

type Observation = (SessionTarget & {
  current: boolean, state: 'active' | 'ended', joinRef?: string
}) | 'timeout' | undefined

/** Read-only provider operations under one authenticated caller, independent of saved history. */
export type SessionProvider = {
  /** Return the current join grant for this target. Change its ID when access changes. */
  grant(target: SessionTarget): (SessionTarget & { grant: string }) | undefined
  /**
   * Check the exact original binding without attaching, resuming or opening a replacement.
   * The owner bounds this lookup and marks only fresh, independently verified status current.
   */
  lookup(target: SessionTarget): Observation | Promise<Observation>
}

type Status = { live: 'available', joinRef: string } | { live: 'gone' | 'unknown' }
const fields = ['project', 'repository', 'ticket', 'account', 'run', 'attempt', 'session', 'child'] as const
const named = (value: unknown): value is string => typeof value === 'string' && !!value.trim() && value.isWellFormed()

function pin({ source, bindingRef }: SessionTarget) {
  const { project, repository, ticket, account, run, attempt, session, child } = source
  if (![project, repository, ticket, account, run, attempt, session, bindingRef].every(named) ||
      (child !== undefined && !named(child))) return
  const identity = Object.freeze({ project, repository, ticket, account, run, attempt, session, ...(child && { child }) })
  return Object.freeze({ source: identity, bindingRef })
}

function matches(target: SessionTarget, observed: SessionTarget) {
  const { source, bindingRef } = observed
  return target.bindingRef === bindingRef && fields.every(key => target.source[key] === source[key])
}

function permission(target: SessionTarget, provider: SessionProvider) {
  const allowed = provider.grant(target)
  if (allowed && matches(target, allowed)) {
    const { grant } = allowed
    if (named(grant)) return grant
  }
}

function status(target: SessionTarget, observed: Observation): Status {
  if (!observed || observed === 'timeout' || observed.current !== true || !matches(target, observed))
    return { live: 'unknown' }
  const state = observed.state
  if (state === 'ended') return { live: 'gone' }
  const joinRef = observed.joinRef
  return state === 'active' && named(joinRef) ? { live: 'available', joinRef } : { live: 'unknown' }
}

/**
 * Check whether the original agent session can still be joined, without opening it.
 * @param selected - The original launcher target. Display names never identify a session.
 * @param provider - Check the independent join permission before lookup and again before disclosure.
 * @returns Denied on missing or changed permission. Only confirmed exit means gone. Uncertain
 * or replaced sessions are unknown. The launcher must revalidate any opaque join reference at use.
 */
export async function describeSession(selected: SessionTarget, provider: SessionProvider): Promise<Status | 'denied'> {
  try {
    const target = pin(selected)
    if (!target) return 'denied'
    const grant = permission(target, provider)
    if (!grant) return 'denied'
    let result: Status
    try {
      result = status(target, await provider.lookup(target))
    } catch {
      result = { live: 'unknown' }
    }
    return permission(target, provider) === grant ? result : 'denied'
  } catch {
    return 'denied'
  }
}
