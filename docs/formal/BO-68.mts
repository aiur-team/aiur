import './BO-68/traces.test.mts'
import './BO-68/search.test.mts'
import './BO-68/controls.test.mts'

// Device Pairing. A model of its decisions, not a check of shipped code.
// Sources: components/BO-68.md, reviews V1-68-A to V1-68-D and the V1-68-B row
// of methods.json.
// Domains: 64 reads of a project; all 448 reachable states of one gateway with two
// approvals for a phone and one for a watch that depends on it, where three
// operations race, commits are interrupted, replies are lost, approvals expire
// and pairings are revoked, also late.
export const contract = {
  owner: 'BO-68',
  scope: 'When an approval becomes a pairing, what a repeated or interrupted attempt gets, and what a revocation ends.',
  assumptions: [
    'The connection proves which device is speaking. The operator confirmed that device and this gateway.',
    'The store commits all parts of one change or none, and lets competing changes run one after another.',
    'The gateway clock decides expiry.',
    'One device has one live pairing at a time. The operator accepts that a new pairing replaces the older one.'
  ],
  invariants: [
    'One approval makes at most one pairing, only for its own device, only on its own gateway and only before it expires.',
    'The used mark, the pairing and the receipt exist together or not at all.',
    'The same request from the same device gets its original pairing back, also after expiry. Anything else under that operation is refused.',
    'A wrong device or a wrong request does not use up the approval.',
    'After an interrupted commit or a lost reply the caller hears "unknown", never the number of a pairing.',
    'A revoked pairing never works again. Its old receipt grants nothing.',
    'Revoking or replacing a pairing ends everything that depends on it, and nothing else.',
    'A pairing alone shows no project. Each project and instance needs its own current grant.'
  ],
  progress:
    'With a live approval, its device can pair, and after a lost reply or an interrupted commit the same request succeeds.',
  exclusions: [
    'Whether the operator recognized the right device. A person does that.',
    'Which projects a device should see (BO-38), and push registration (BO-69).',
    'A real database, a real clock and secrets.'
  ],
  tickets: {
    'V1-68-A': 'enroll: the exact device and gateway, and 700 is already too late.',
    'V1-68-B': 'step: one commit for all parts, one winner for each approval, and the same pairing on a repeat.',
    'V1-68-C': 'step: dependents end with their pairing, and a late revocation leaves the newer one alone.',
    'V1-68-D': 'mayRead: a live pairing and a grant for this project and instance, checked for every read.'
  }
} as const

export * from './BO-68/rules.mts'
