import type { VoiceBinding } from './bind.ts'

/** Account observation only. The limit is in characters. Times are Unix seconds, percent is used share. */
export type Subscription = Readonly<{
  provider: 'ElevenLabs', accountRef: string, session: string, model: string, voice?: string
  unit: 'characters' | 'minutes' | 'unknown', compatible: boolean
  used: number | null, limit: number | null, reset: number | null, observed: number
  remaining: number | null, percent: number | null, stale: boolean
}>

type Options = { signal: AbortSignal, now: () => number, previous?: Subscription }
type Fields = Record<string, unknown>

function record(value: unknown): value is Fields {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

function whole(value: unknown) {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null
}

function quantity(unit: Subscription['unit'], value: unknown) {
  if (unit === 'characters') return whole(value)
  return unit === 'minutes' && typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null
}

function observe(route: VoiceBinding, body: Fields, observed: number): Subscription {
  const { accountRef, session, model, voice } = route
  const unit = body.unit === undefined || body.unit === 'characters' ? 'characters' :
    body.unit === 'minutes' ? 'minutes' : 'unknown'
  const compatible = unit === 'characters'
  const used = quantity(unit, compatible ? body.character_count : body.used)
  const limit = whole(body.character_limit)
  const reset = whole(body.next_character_count_reset_unix)
  const stale = reset !== null && reset <= observed
  const known = !stale && compatible && used !== null && limit !== null
  return Object.freeze({
    provider: 'ElevenLabs', accountRef, session, model, ...(voice !== undefined && { voice }),
    unit, compatible, used, limit, reset, observed, stale,
    remaining: known ? Math.max(0, limit - used) : null,
    percent: known && limit > 0 ? 100 * used / limit : null,
  })
}

function stale(route: VoiceBinding, prior?: Subscription): Subscription | 'unavailable' {
  if (!prior || prior.provider !== route.provider || prior.accountRef !== route.accountRef ||
      prior.model !== route.model || prior.voice !== route.voice || whole(prior.observed) === null) return 'unavailable'
  const { provider, accountRef, session, model, voice, observed, unit } = prior
  return Object.freeze({
    provider, accountRef, session, model, ...(voice !== undefined && { voice }),
    unit, observed, compatible: unit === 'characters', stale: true, remaining: null, percent: null,
    used: quantity(unit, prior.used), limit: whole(prior.limit), reset: whole(prior.reset),
  })
}

/**
 * Read one explicitly selected account without polling, retrying or allocating any charge.
 * @param binding - A fresh quota port yielding one HTTP status and decoded subscription body.
 * @param options - Trusted Unix clock in seconds, cancellation and optional previous observation for this account.
 * @returns A dated observation. Failure can retain stale counts, never a balance or permission to spend.
 */
export async function readSubscription(binding: VoiceBinding, options: Options):
  Promise<Subscription | 'unsupported' | 'unavailable' | 'denied'> {
  if (binding.provider !== 'ElevenLabs' || binding.purpose !== 'quota') return 'unsupported'
  const { signal, now, previous } = options
  if (signal.aborted) return 'unavailable'
  let reading: Subscription | undefined
  function interrupted() {
    if (signal.aborted && signal.reason?.name !== 'TimeoutError') return 'unavailable'
    return stale(binding, reading ?? previous)
  }
  try {
    for await (const frame of binding.port.read(signal)) {
      if (signal.aborted) return interrupted()
      if (!record(frame) || (frame.accountRef !== undefined && frame.accountRef !== binding.accountRef) ||
          (frame.session !== undefined && frame.session !== binding.session)) return 'unavailable'
      if (frame.status === 401 || frame.status === 403) return 'denied'
      if (reading) return 'unavailable'
      if (frame.status !== 200 || !record(frame.body)) return stale(binding, previous)
      const observed = whole(now())
      if (observed === null) return 'unavailable'
      reading = observe(binding, frame.body, observed)
    }
  } catch (error) {
    if (error instanceof Error && error.message === 'Voice session denied') return 'denied'
    return interrupted()
  }
  return signal.aborted ? interrupted() : reading ?? stale(binding, previous)
}
