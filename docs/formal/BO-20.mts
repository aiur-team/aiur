import './BO-20/message.test.mts'
import './BO-20/route.test.mts'
export { chooseRoute, gaps, type Offer, type Request, type Route } from './BO-20/route.mts'
export { start, step, type Action, type State } from './BO-20/message.mts'

// Sources: docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-20.md, integration/reviews/14-26.md, integration/methods.json (V1-20-C),
// launch/CLOUD.md, components/capability-routing/SKILL.md, references/session-probes.md and examples/late-receipt.md.
// Domain of the choice: 3 requests (text, text and wake, image), 7 earlier results of the message, one of them a word that nobody knows, and one native and one bridge offer.
// Each offer is absent or has one of 8 sets of abilities and at most one of 10 defects. The native session may also have a newer listing without any operation.
// Domain of the message: M7 of account P, one listing that can expire or be read again, one upgrade or one withdrawn operation, login changes,
// a permission of the caller and access to both routes that can end or come back, in every order. At most two submissions follow from the rules.
export const contract = {
  owner: 'BO-20',
  scope: 'Whether one operation of one account can use its own session, a permitted bridge or no route, and what may follow after a lost reply.',
  assumptions: [
    'An offer is what the provider listed for this exact account, session, recipient and major version, with the times when it was read and when it ends.',
    'The caller saves that a message was submitted before it sends it, under one ID and one route that it keeps.',
    'A provider checks access again when the message arrives. It says unsupported only when nothing was delivered.',
    'The receipt of the first route can be read with the original account, session and message ID.',
  ],
  invariants: [
    'One offer alone must meet every need. Abilities of two sessions or channels are never added together.',
    'The newest listing of one session counts, also when an older one has not ended. Each listing is explained on its own.',
    'A missing fact is reported as missing. An expired listing, or one without an end, proves nothing.',
    'After a submission no route sends the message again, unless the provider proved that it did nothing because it lacks the feature. That answer also ends the listing it contradicts.',
    'The permission of the caller is read again before each submission. After the message left, only the provider can still refuse it.',
    'A refusal ends routing. No other route, login or later grant changes that.',
    'A bridge is used only when no session of the caller fits, and only with its own permission for this recipient and content.',
    'Reading a listing, choosing a route and reading a receipt never send anything.',
    'The empty history of another login says nothing about the first message. An answer to an earlier submission says nothing about the newest one.',
  ],
  progress: 'With a current listing that meets every need, one submission is reachable. After a lost reply the original receipt settles the message, or a person must.',
  exclusions: [
    'Which of several fitting providers is best (BO-24), stored receipts and message expiry (BO-50), and attempts of a worker (BO-01).',
    'A caller that gives the same message a new ID. This rule would see a new message.',
    'Whether a listing is true. A real session needs a live check for each direction, and a delivered message proves no wake, reading or reply.',
    'Offers of the caller that both fit. The first session by name is taken, so the written order does not matter.',
  ],
  tickets: {
    'V1-20-A': 'chooseRoute: a text message fits a session that can only send. An unattended launch without cancel and result lists what is missing.',
    'V1-20-B': 'gaps: account, session, recipient, major, end of the listing, permission, operations and inputs of one offer. A muted recipient cannot be woken.',
    'V1-20-C': 'step: after a timeout of M7, a login change and a new bridge there is still one submission. The original receipt settles it.',
  },
} as const
