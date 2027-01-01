import { createHash } from 'node:crypto'
import { confirmRoute, type FundedChoice, type RouteReport } from '../../group-providers/health.ts'
import type { Binding, Effective, Provider } from './public-session.ts'

/** A worker adapter reporting the actual route after applying the requested restrictions. */
export type FundedProvider = Omit<Provider, 'restrict' | 'funding'> & {
  restrict(...args: Parameters<Provider['restrict']>): Promise<Effective & { report?: RouteReport }>
}

function pin(choice: FundedChoice) {
  const { attempt, limitRef, operation, preview, effort, windows } = choice
  const { route, login, generation } = preview
  const { id, host, provider, transport, model, family, account, billing, billingRef } = route
  const settings = [attempt, limitRef, operation, login, generation, effort, windows.toSorted(),
    id, host, provider, transport, model, family, account, billing, billingRef]
  const funding = createHash('sha256').update(JSON.stringify(settings)).digest('hex')
  return { attempt, account, model, effort, route: id, funding }
}

/**
 * Pair a funded worker binding with a provider for openSession or runProfiledTurn.
 * Add the role and any work claim generation to binding. Pass both results together.
 * @param admitted - The original reservation and exact selection, even on resume. Use opaque references only.
 * @param observe - Synchronous, read-only evidence for this grant and hold. A stale or missing observation pauses work.
 * @param adapter - Declare its unsupported needs, or an empty list, before a new attempt with guides. Check the same grant and login atomically at each effect. Report independently after restriction.
 * @returns A binding and provider for one attempt. A refusal says nothing about launch or billing outcomes.
 */
export function fundedWorker(admitted: FundedChoice, observe: () => RouteReport | undefined, adapter: FundedProvider) {
  const choice = structuredClone(admitted)
  const expected = pin(choice)
  function funding(binding: Binding) {
    return binding.funding === expected.funding && binding.attempt === expected.attempt &&
      binding.route === expected.route && binding.account === expected.account &&
      binding.model === expected.model && binding.effort === expected.effort && confirmRoute(choice, observe())
  }
  const provider: Provider = {
    get unsupported() { return adapter.unsupported },
    funding,
    open: binding => adapter.open(binding),
    find: attempt => adapter.find(attempt),
    async restrict(session, rules, binding) {
      const effective = await adapter.restrict(session, rules, binding)
      if (!confirmRoute(choice, effective.report)) throw Error('Unconfirmed worker settings')
      return effective
    },
    receipts: (session, query) => adapter.receipts(session, query),
    deliver: (session, step, guide, scope) => adapter.deliver(session, step, guide, scope),
    turn: (session, input, worker) => adapter.turn(session, input, worker),
  }
  return { binding: { ...expected }, provider }
}
