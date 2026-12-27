type Snapshot = { target: string, revision: string, atMs: number }
type Intake = Snapshot & {
  window: number | null, sampleMs: number, horizonMs: number, mode: 'normal' | 'finish' | 'stop'
  gap: boolean, severeSinceMs: number | null
}
type Offer = 'free' | 'credit' | 'urgent' | 'independent'
type Effect = { key: string, atMs: number } & (
  | { kind: 'landed', window: number | null }
  | { kind: Offer, window: number }
)
type History = Snapshot & { fromMs: number, complete: boolean, effects: readonly Effect[] }

const defaults = {
  nearRatio: 1.5, initialCredits: 1, bankFraction: .5, urgentFraction: .5, independentIntervals: 2,
}

/**
 * One fresh candidate. The caller checks holds, grant, hard limits and capacity for this snapshot
 * before setting eligible. Use Tickets' latest intake for this target and settings revision.
 * Count active writers and soon-reviewable PRs by their shared publication keys in nearReady.
 * For metering supply the authority's complete history since finish first began, through any stop.
 * Include confirmed PR members and successful fresh grants in commit order. Use their original
 * keys, times and windows. A proposal, retry or lost reply is never a second grant.
 * For a confirmed landing only, use null for a missing capacity reading. Like a measured zero,
 * it clears banked credits and earns none. Never substitute a later reading. Missing events
 * make the history incomplete. Every grant still needs a positive window.
 * Keep bank limits fixed through this episode. Change them after a return to normal.
 * Keep fromMs at the original boundary. Moving it forward would drop prior spending.
 */
export type StartPreview = Snapshot & {
  intake: Intake, eligible: boolean, policy?: 'observe' | 'pace', nearReady: readonly string[]
  baseIncident: boolean, urgent?: boolean, independent?: boolean, history?: History
  limits?: Partial<typeof defaults>
}

const named = (key: string) => typeof key === 'string' && key.trim() !== '' && key.isWellFormed()
const whole = (n: number) => Number.isSafeInteger(n) && n >= 0
const positive = (n: number) => whole(n) && n > 0
const fraction = (n: number) => n > 0 && n <= 1 && Number.isFinite(n)
const same = (a: Snapshot, b: Snapshot) => a.target === b.target && a.revision === b.revision

function valid(p: StartPreview, limits: typeof defaults) {
  const s = p.intake
  return named(p.target) && named(p.revision) && same(p, s) && whole(p.atMs) &&
    whole(s.atMs) && s.atMs <= p.atMs && p.atMs - s.atMs < s.sampleMs &&
    positive(s.sampleMs) && positive(s.horizonMs) && s.sampleMs <= s.horizonMs &&
    (s.severeSinceMs === null || (whole(s.severeSinceMs) && s.severeSinceMs <= s.atMs)) &&
    ['normal', 'finish', 'stop'].includes(s.mode) && s.gap === false && typeof p.baseIncident === 'boolean' &&
    Number.isFinite(limits.nearRatio) && limits.nearRatio >= 1 && whole(limits.initialCredits) &&
    fraction(limits.bankFraction) && fraction(limits.urgentFraction) && positive(limits.independentIntervals)
}

// Replay only the credited work. No balance is stored here or changed by a preview.
function balance(p: StartPreview, window: number, limits: typeof defaults) {
  const h = p.history
  if (!h || !same(p, h) || h.complete !== true || h.atMs !== p.atMs || !whole(h.fromMs) ||
      h.fromMs > p.intake.atMs || !Array.isArray(h.effects)) return
  const seen = new Map<string, string>()
  let lastStart = h.fromMs, lastUrgent: number | undefined
  let credits = limits.initialCredits, previous = h.fromMs
  const cap = (w: number) => Math.ceil(w * limits.bankFraction)
  for (const e of h.effects) {
    if (!e || !named(e.key) || !whole(e.atMs) || e.atMs > p.atMs ||
        !['landed', 'free', 'credit', 'urgent', 'independent'].includes(e.kind)) return
    const w = e.window === null ? 0 : e.window
    if (!whole(w) || (w === 0 && e.kind !== 'landed')) return
    const id = JSON.stringify([e.kind === 'landed', e.key])
    const value = JSON.stringify([e.kind, e.atMs, e.window])
    if (seen.get(id) === value) continue
    if (seen.has(id) || e.atMs < previous) return
    seen.set(id, value)
    previous = e.atMs
    if (e.kind === 'landed') {
      credits = Math.min(cap(w), credits + 1)
      continue
    }
    credits = Math.min(cap(w), credits)
    lastStart = e.atMs
    if (e.kind === 'credit') {
      if (!credits) return
      credits--
    }
    if (e.kind === 'urgent') lastUrgent = e.atMs
  }
  return { credits: Math.min(credits, cap(window)), lastStart, lastUrgent }
}

/**
 * Preview a fresh start after ranking eligible repairs. Never apply this to a repair of existing work.
 * @param input - All times in milliseconds. Defaults meter at 1.5 windows, or one during severe
 * pressure or a base incident. Bank up to half a window from one initial credit. Urgent exceptions
 * wait half a horizon between uses. Independent work waits two landing intervals without a start.
 * @returns Advice and whether to withhold the candidate from placement. Observation alone never
 * adds a pressure hold. Neither mode grants capacity. Recheck and charge at the original authority.
 * At the next scheduled sample boundary, pacing waits until the new reading arrives.
 */
export function paceStart(input: StartPreview) {
  const { policy = 'observe', intake: s, atMs } = input
  const limits = { ...defaults, ...input.limits }
  const wait = (reason: string, hold = policy === 'pace') => ({ advice: 'wait' as const, reason, hold })
  const offer = (advice: Offer, reason: string) => ({ advice, reason, hold: false })
  if (input.eligible !== true) return wait('existing limit or hold', true)
  if (policy !== 'observe' && policy !== 'pace') return wait('unknown policy', true)
  if (s.mode === 'stop') return wait('intake stopped')
  const w = s.window
  if (!valid(input, limits) || w === null || !positive(w)) return wait('no reliable capacity')
  if (s.mode === 'normal') {
    if (input.baseIncident || s.severeSinceMs !== null) return wait('inconsistent intake')
    return offer('free', 'normal intake')
  }
  if (!Array.isArray(input.nearReady)) return wait('unknown demand')
  const near = new Set(input.nearReady)
  const threshold = input.baseIncident || s.severeSinceMs !== null ? w : Math.ceil(w * limits.nearRatio)
  if (![...near].every(named) || !positive(threshold)) return wait('unknown demand')
  if (near.size < threshold) return offer('free', 'below threshold')

  const bank = balance(input, w, limits)
  if (!bank) return wait('incomplete grant history')
  if (bank.credits > 0) return offer('credit', 'available credit')
  if (input.urgent === true && (bank.lastUrgent === undefined ||
      atMs - bank.lastUrgent >= Math.ceil(s.horizonMs * limits.urgentFraction))) return offer('urgent', 'urgent exception')
  if (input.independent === true &&
      BigInt(atMs - bank.lastStart) * BigInt(w) >= BigInt(limits.independentIntervals) * BigInt(s.horizonMs)) {
    return offer('independent', 'independent exception')
  }
  return wait('await a landing')
}
