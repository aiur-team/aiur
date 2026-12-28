/** Immutable identity and requested ceiling for one attempt, including work without a ticket. */
export type ReserveRequest = {
  key: string, project: string, provider: string, run: string, attempt: string, account: string, initiative: string
  windows: readonly string[], policyRev: string, unit: string, ceiling: string, enforcementRef: string
}

/** A hold from the reservation owner or its refusal. Amounts are unsigned decimal strings in the requested unit. */
export type ReserveResult = { limitRef: string, held: string } |
  'stale' | 'conflict' | 'exhausted' | 'unenforceable' | 'unavailable'

/** The original hold and references to its measured usage and confirmed stop. */
export type SettleRequest = { limitRef: string, usageRef: string, stopReceipt: string }

/** Settlement in the hold's original unit. Incomplete evidence leaves the hold open. */
export type SettleResult = { charged: string, released: string } | 'uncertain' | 'conflict'

/** Match one original hold to a final, attempt-wide refusal at its launch owner. */
export type ReleaseRequest = { limitRef: string, requestRef: string }

/** Verified release without a measured usage event or change to a balance. */
export type ReleaseResult = { requestRef: string, released: string } | 'uncertain' | 'conflict'

/** Only the reservation owner can change balances. Quoting requires neither operation. */
export type SpendPorts = {
  /** Resolve every applicable window under one lock. A caller's list cannot narrow that set. */
  reserve(request: ReserveRequest): ReserveResult | Promise<ReserveResult>
  /** Charge measured usage and release verified unused units once against the original hold. */
  settle(request: SettleRequest): SettleResult | Promise<SettleResult>
  /** Optional when the launch owner can prove that no charge can arrive. */
  releaseNonStart?(request: ReleaseRequest): ReleaseResult | Promise<ReleaseResult>
}

/** Request a positive whole amount. Set advisory only when a soft target alone is acceptable. */
export type QuoteRequest = { amount: string, unit: string, includedOnly: boolean, advisory?: boolean }

/** Trusted policy for the effective route and account. Supply all applicable windows net of outstanding holds. */
export type QuotePolicy = {
  windows: readonly { name: string, unit: string, left?: string | null }[]
  // Advisory means no strict cap applies. Unknown enforcement cannot become advisory.
  enforcement: 'verified' | 'advisory' | 'unknown' | 'unavailable'
  overage?: 'blocked' | 'possible' | 'unknown'
}

type Blocker = { reason: 'invalid' | 'overage' | 'unenforceable' } |
  { window: string, reason: 'exhausted' | 'unknown' | 'wrong-unit' }

/** A read-only preview. Even a fitting quote conveys no hold or authority to launch. */
export type Quote = { fits: true, because: [] } | { fits: false, because: Blocker[] }

const named = (value: unknown) => typeof value === 'string' && value.trim() !== '' && value.isWellFormed()
const units = (value: unknown): value is string => typeof value === 'string' && /^(0|[1-9][0-9]*)$/.test(value)

/**
 * Compare the whole request against each remaining balance in its own unit.
 * @returns Every blocking window in policy order, or a fitting preview. Recheck policy at reservation time.
 */
export function quoteReservation(request: QuoteRequest, policy: QuotePolicy): Quote {
  const invalid: Quote = { fits: false, because: [{ reason: 'invalid' }] }
  if (!request || !policy) return invalid
  const { amount, unit, includedOnly, advisory } = request
  const { windows, enforcement, overage } = policy
  if (!units(amount) || amount === '0' || !named(unit) || typeof includedOnly !== 'boolean' ||
      (overage !== undefined && !['blocked', 'possible', 'unknown'].includes(overage)) ||
      (advisory !== undefined && typeof advisory !== 'boolean') || !Array.isArray(windows) || !windows.length) return invalid

  const because: Blocker[] = []
  if (includedOnly && overage !== 'blocked') because.push({ reason: 'overage' })
  if (enforcement !== 'verified' && !(enforcement === 'advisory' && advisory)) because.push({ reason: 'unenforceable' })

  const seen = new Set<string>()
  for (const window of windows) {
    if (!window) return invalid
    const { name, unit: balanceUnit, left } = window
    if (!named(name) || !named(balanceUnit) || seen.has(name)) return invalid
    seen.add(name)
    if (balanceUnit !== unit) because.push({ window: name, reason: 'wrong-unit' })
    else if (!units(left)) because.push({ window: name, reason: 'unknown' })
    // Canonical unsigned integers compare by digit count, then by digits. Never round through Number.
    else if (left.length < amount.length || (left.length === amount.length && left < amount))
      because.push({ window: name, reason: 'exhausted' })
  }
  return because.length ? { fits: false, because } : { fits: true, because: [] }
}
