// The life of message M7 in BO-20: listing, choice, submission and reply.
import { chooseRoute, type Kind, type Offer } from './route.mts'

// The caller can only see its listing, its saved result and replies.
type Sent = { by: Kind, truth: 'travelling' | 'accepted' | 'refused' | 'unsupported' | 'lost' }
export type State = {
  // What is true at the providers.
  upgraded: boolean, open: Record<Kind, boolean>, login: 'P' | 'Q', sent: readonly Sent[]
  // What the caller read, whether that listing has ended, and the route that it chose.
  listing: { upgraded: boolean, open: Record<Kind, boolean>, ended: boolean } | null, chosen: Kind | null
  prior: 'none' | 'unsupported' | 'refused' | 'accepted' | 'unknown'
}
export type Action = { do: 'list' | 'end' | 'choose' | 'submit' | 'arrive' | 'lose' | 'reply' | 'upgrade' | 'login' | 'own history' | 'original receipt' | 'old reply' } | { do: 'toggle', kind: Kind }
export type Weaker = 'resend by the bridge after a timeout' | 'another route after a refusal' | 'empty history means not sent' | 'submit the old choice' | 'keep the choice after a new login' |
  'a listing is a test message' | 'the provider trusts the listing' | 'an accepted message may be sent again' | 'any reply settles the message'
export const start: State = { upgraded: false, open: { native: true, bridge: false }, login: 'P', sent: [], listing: null, chosen: null, prior: 'none' }

type Listing = NonNullable<State['listing']>
const offerOf = (s: State, kind: Kind, { upgraded, open, ended }: Listing): Offer => ({
  kind, account: s.login, session: kind === 'native' ? 'S1' : 'K1', target: 'R', major: kind === 'native' && upgraded ? 2 : 1,
  operations: ['send'], inputs: ['text'], muted: false, permitted: open[kind], observedMs: 0, endsMs: ended ? 5 : 10,
})

// The choice for M7 with the listing and the saved result of now.
function chooseNow(s: State, weaker?: Weaker) {
  const account = weaker === 'keep the choice after a new login' ? s.login : 'P'
  const offers = s.listing ? [offerOf(s, 'native', s.listing), offerOf(s, 'bridge', s.listing)] : []
  const looser = weaker === 'resend by the bridge after a timeout' ? 'unknown may try the bridge'
    : weaker === 'another route after a refusal' ? 'refused may try the bridge' : undefined
  return chooseRoute({ id: 'M7', account, session: 'S1', target: 'R', major: 1, operations: ['send'], inputs: ['text'], nowMs: 5,
    prior: { id: 'M7', result: s.prior } }, offers, looser)
}

/** One event of the message and its answer. Undefined means that this cannot happen now. */
export function step(s: State, action: Action, weaker?: Weaker): { state: State, answer: string } | undefined {
  const to = (answer: string, change: Partial<State> = {}) => ({ answer, state: { ...s, ...change } }), last = s.sent.at(-1)
  const settle = (truth: Sent['truth'], answer: string) => to(answer, { sent: [...s.sent.slice(0, -1), { ...last!, truth }] })
  switch (action.do) {
    case 'list': return to('listed', { listing: { upgraded: s.upgraded, open: s.open, ended: false },
      ...(weaker === 'a listing is a test message' && { sent: [...s.sent, { by: 'native', truth: 'travelling' }] }) })
    case 'end': return s.listing && !s.listing.ended ? to('ended', { listing: { ...s.listing, ended: true } }) : undefined
    case 'choose': {
      const route = weaker === 'an accepted message may be sent again' && s.prior === 'accepted' ? { do: 'send by' as const, kind: 'native' as const } : chooseNow(s, weaker)
      return to(route.do === 'send by' ? route.kind : route.do, { chosen: route.do === 'send by' ? route.kind : null })
    }
    case 'submit': {
      if (!s.chosen || s.sent.length === 3) return
      // The choice can be old, so it is made again in the step that saves the submission.
      const now = chooseNow(s, weaker), same = now.do === 'send by' && now.kind === s.chosen
      if (!same && weaker !== 'submit the old choice' && weaker !== 'an accepted message may be sent again') return to('choose again', { chosen: null })
      return to('submitted', { chosen: null, prior: 'unknown', sent: [...s.sent, { by: s.chosen, truth: 'travelling' }] })
    }
    case 'arrive': {
      if (last?.truth !== 'travelling') return
      if (weaker === 'the provider trusts the listing') return settle('accepted', 'silence')
      return settle(last.by === 'native' && s.upgraded ? 'unsupported' : s.open[last.by] ? 'accepted' : 'refused', 'silence')
    }
    case 'lose': return last?.truth === 'travelling' ? settle('lost', 'silence') : undefined
    case 'reply':
    case 'original receipt':
      if (!last || s.prior !== 'unknown') return
      if (last.truth === 'travelling' || last.truth === 'lost') return to('unknown')
      return to(last.truth, { prior: last.truth })
    // The answer to an earlier submission arrives again. It names its own route, so it says nothing about the newest one.
    case 'old reply':
      if (s.sent.length < 2 || s.prior !== 'unknown') return
      return to('about an earlier one', weaker === 'any reply settles the message' ? { prior: 'unsupported' } : {})
    case 'own history': return s.login === 'P' ? undefined : to('nothing found', weaker === 'empty history means not sent' ? { prior: 'none' } : {})
    case 'upgrade': return s.upgraded ? undefined : to('done', { upgraded: true })
    // Listings and choices belong to the login that made them.
    case 'login': return to('done', { login: s.login === 'P' ? 'Q' : 'P', ...(weaker !== 'keep the choice after a new login' && { listing: null, chosen: null }) })
    case 'toggle': return to('done', { open: { ...s.open, [action.kind]: !s.open[action.kind] } })
  }
}
