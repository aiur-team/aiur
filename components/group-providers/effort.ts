import { chooseProvider } from './choose.ts'

type Request = Parameters<typeof chooseProvider>[0]
type Choice = ReturnType<typeof chooseProvider>
type Chosen = Extract<Choice, { status: 'chosen' }>
type Effort = Chosen['effort']
type Forecast = {
  window: string, fresh: boolean, resetInMs: number, surplus?: number, reserved: number, protected: number,
}
type Evidence = {
  model: string, from: Effort, to: Effort, matched: boolean, withinBudget: boolean, recoveryPreserved: boolean,
  pairs: readonly { id: string, floorMs: number, higherMs: number }[],
}
type Boost = {
  route: Chosen['route'], operation: string, from: Effort, to: Effort, cost: number,
  required: readonly string[], forecasts: readonly Forecast[], evidence: Evidence,
}

type Block = { reason: 'invalid' | 'off' | 'explicit' | 'retry' | 'scope' | 'unsupported' | 'ceiling' | 'not higher' | 'evidence' }
  | { window: string, reason: 'missing' | 'stale' | 'reset' | 'unknown' | 'insufficient' }
type Proposal =
  | Extract<Choice, { status: 'hold' }>
  | { status: 'floor', choice: Chosen, effort: Effort } & Block
  | { status: 'raised', choice: Chosen, effort: Effort, reason: 'surplus' }

const named = (value: unknown) => typeof value === 'string' && value.trim().length > 0
const units = (value: number | undefined): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0

function plain(value: unknown) {
  if (!value || typeof value !== 'object') return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

function exclusion(request: Request, choice: Chosen, boost: Boost) {
  if (boost.operation !== request.operation || boost.from !== choice.effort) return 'scope'
  if (boost.to === boost.from) return 'not higher'
  // Check the proposed level against the original ceiling and the exact same route.
  const target = chooseProvider({
    ...request, policy: undefined, minimum: boost.to, routePriority: [choice.route.id],
    retry: { route: boost.route, effort: boost.to },
  })
  if (target.status === 'hold') {
    if (target.reason === 'effort') return 'ceiling'
    if (target.excluded.some(item => item.id === choice.route.id && item.reason === 'effort')) return 'unsupported'
    return 'scope'
  }
  // Use the chooser's native ordering to reject a target below the funded floor.
  if (chooseProvider({ ...request, ceiling: boost.to }).status === 'hold') return 'not higher'
}

function improved(model: string, { from, to, evidence }: Boost) {
  if (!plain(evidence) || evidence.model !== model || evidence.from !== from || evidence.to !== to ||
      evidence.matched !== true || evidence.withinBudget !== true ||
      evidence.recoveryPreserved !== true || !Array.isArray(evidence.pairs) || evidence.pairs.length < 2) return false
  const seen = new Set<string>()
  for (const pair of evidence.pairs) {
    if (!plain(pair) || !named(pair.id) || seen.has(pair.id) || !units(pair.floorMs) || !units(pair.higherMs) ||
        pair.higherMs >= pair.floorMs) return false
    seen.add(pair.id)
  }
  return true
}

function blocker({ required, forecasts, cost }: Boost): Block | undefined {
  if (!units(cost) || !cost || !Array.isArray(required) || !required.length || !Array.isArray(forecasts)) {
    return { reason: 'invalid' }
  }
  const names = new Set(required)
  if (names.size !== required.length) return { reason: 'invalid' }
  const readings = new Map<string, Forecast>()
  for (const row of forecasts) {
    if (!plain(row) || readings.has(row.window) || !names.has(row.window)) return { reason: 'invalid' }
    readings.set(row.window, row)
  }
  for (const window of required) {
    if (!named(window)) return { reason: 'invalid' }
    const row = readings.get(window)
    if (!row) return { window, reason: 'missing' }
    if (row.fresh !== true) return { window, reason: 'stale' }
    if (!units(row.resetInMs) || !row.resetInMs) return { window, reason: 'reset' }
    const { surplus, reserved, protected: share } = row
    if (!units(surplus) || !units(reserved) || !units(share)) return { window, reason: 'unknown' }
    if (surplus - reserved - share < cost) return { window, reason: 'insufficient' }
  }
}

/**
 * Keep the chosen floor unless a separately permitted increase fits every applicable window.
 * @param request - Current chooser facts, including independent funding for the requested effort.
 * @param boost - Omit to disable. Supply one authorized route and effort pair. For this pair the
 * host supplies the full extra cost in whole allowance units, all policy window names, and fresh
 * forecasts of units expiring unused after funding the floor, before reservations and shares.
 * Reset times are milliseconds remaining. Match model, both effort levels, tasks, checks and limits,
 * with verified delivery times in milliseconds, within token and cost budgets and no worse recovery.
 * @returns The original hold or choice and proposed effort. Recheck and reserve before launching.
 */
export function proposeEffort(request: Request, boost?: Boost): Proposal {
  const choice = chooseProvider(request)
  if (choice.status === 'hold') return choice
  const floor = { status: 'floor', choice, effort: choice.effort } as const
  if (boost === undefined) return { ...floor, reason: 'off' }
  if (!plain(boost)) return { ...floor, reason: 'invalid' }
  if (request.retry) return { ...floor, reason: 'retry' }
  const explicit = choice.intent?.sources.some(row =>
    (row.source === 'ticket' || row.source === 'override') && row.effort !== undefined)
  if (explicit) return { ...floor, reason: 'explicit' }
  const reason = exclusion(request, choice, boost)
  if (reason) return { ...floor, reason }
  if (!improved(choice.route.model, boost)) return { ...floor, reason: 'evidence' }
  const block = blocker(boost)
  if (block) return { ...floor, ...block }
  return { status: 'raised', choice, effort: boost.to, reason: 'surplus' }
}
