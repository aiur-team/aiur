// The choice of a route in BO-20: own session, permitted bridge or none.
export type Kind = 'native' | 'bridge'
export type Offer = {
  kind: Kind, account: string, session: string, target: string, major: number
  operations: readonly string[], inputs: readonly string[], muted: boolean, permitted: boolean
  // The listing is true from observedMs until endsMs. null: it names no end, so nobody knows whether it is still true.
  observedMs: number, endsMs: number | null
}
export type Request = {
  id: string, account: string, session: string, target: string, major: number, operations: readonly string[], inputs: readonly string[], nowMs: number
  // undefined: nobody knows whether this was sent before.
  prior: { id: string, result: 'none' | 'unsupported' | 'refused' | 'accepted' | 'unknown' } | undefined
}
export type Route = { do: 'send by', kind: Kind, session: string } | { do: 'check receipt' | 'stop' | 'invalid' } | { do: 'unavailable', missing: Record<string, string[]> }
export type Looser = 'add offers together' | 'ignore the account' | 'ignore the session' | 'ignore the recipient' | 'ignore the major' | 'ignore the end' | 'no end means valid' |
  'ignore permission' | 'ignore operations' | 'ignore inputs' | 'a muted peer wakes' | 'unknown may try the bridge' | 'refused may try the bridge' | 'missing history means new' | 'prefer the bridge' |
  'believe a listing from the future' | 'an unknown result means new'

/** Everything that this one offer does not prove for this request. */
export function gaps(offer: Offer, request: Request, looser?: Looser): string[] {
  // A missing field is no proof, so each test asks for the good value.
  const wakes = offer.muted === false || looser === 'a muted peer wakes'
  const ended = !Number.isFinite(offer.endsMs) ? looser !== 'no end means valid' : request.nowMs >= offer.endsMs! && looser !== 'ignore the end'
  const early = !(offer.observedMs <= request.nowMs) && looser !== 'believe a listing from the future'
  return [
    ...(offer.account !== request.account && looser !== 'ignore the account' ? ['account'] : []),
    // A bridge has its own session. A native message uses the one that the caller named.
    ...(offer.kind === 'native' && offer.session !== request.session && looser !== 'ignore the session' ? ['session'] : []),
    ...(offer.target !== request.target && looser !== 'ignore the recipient' ? ['recipient'] : []),
    ...(offer.major !== request.major && looser !== 'ignore the major' ? ['major'] : []),
    ...(ended || early ? ['current listing'] : []),
    ...(offer.permitted !== true && looser !== 'ignore permission' ? ['permission'] : []),
    ...(looser === 'ignore operations' ? [] : request.operations.filter(name => !offer.operations.includes(name) || (name === 'wake' && !wakes))),
    ...(looser === 'ignore inputs' ? [] : request.inputs.filter(name => !offer.inputs.includes(name))),
  ]
}

/** The one route that may carry this message now, or the reason why none may. */
export function chooseRoute(request: Request, offers: readonly Offer[], looser?: Looser): Route {
  const { id, account, session, target, operations, prior } = request
  if (![id, account, session, target].every(Boolean) || !operations.length || !Number.isFinite(request.nowMs) || (prior && prior.id !== id)) return { do: 'invalid' }
  const result = prior?.result ?? (looser === 'missing history means new' ? 'none' : 'unknown')
  if (result === 'refused' && looser !== 'refused may try the bridge') return { do: 'stop' }
  // Only these two results prove that nothing was delivered. Any other word is no proof.
  const nothingSent = result === 'none' || result === 'unsupported' || (result === 'refused' && looser === 'refused may try the bridge') ||
    (result === 'unknown' && looser === 'unknown may try the bridge') || (result !== 'accepted' && result !== 'unknown' && looser === 'an unknown result means new')
  if (!nothingSent) return { do: 'check receipt' }
  const sorted = [...offers].sort((a, b) => a.session < b.session ? -1 : 1)
  const missing = sorted.map(offer => gaps(offer, request, looser))
  for (const kind of looser === 'prefer the bridge' ? ['bridge', 'native'] as const : ['native', 'bridge'] as const) {
    const fit = sorted.find((offer, i) => offer.kind === kind && !missing[i].length)
    if (fit) return { do: 'send by', kind, session: fit.session }
  }
  if (looser === 'add offers together' && missing.length > 1 && !missing[0].some(name => missing.slice(1).every(list => list.includes(name))))
    return { do: 'send by', kind: sorted[0].kind, session: sorted[0].session }
  return { do: 'unavailable', missing: Object.fromEntries(sorted.map((offer, i) => [offer.kind + ' ' + offer.session, missing[i]])) }
}
