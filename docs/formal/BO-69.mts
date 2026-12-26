import './BO-69/traces.test.mts'
import './BO-69/search.test.mts'
import './BO-69/controls.test.mts'

// Push Relay. A model of its decisions, not a check of shipped code.
// Sources: components/BO-69.md, reviews V1-69-A to V1-69-C and the V1-69-C row
// of methods.json.
// Domains: 288 looks at a receipt; all 64 reachable states of one alert with two
// senders, one key and two devices, where the provider accepts, rejects or is
// lost, the finish is not recorded, a day passes, rows are removed and the
// device registration ends.
export const contract = {
  owner: 'BO-69',
  scope: 'What a sender may learn about one alert, and that no missing answer ever sends it again.',
  assumptions: [
    'The sender saves its intent with the key before the first submission, where all its processes can read it.',
    'The relay reserves a key and calls the provider in one place, and records what the provider really said.',
    'The relay clock decides the age of a receipt.'
  ],
  invariants: [
    'Admission by the relay and acceptance by the provider are two answers. Neither says that a person saw the alert.',
    'Only a clear provider answer is reported as accepted, gone or failed. Everything else is unknown.',
    'From 86,400 seconds on both answers are unknown, even if the row is still there. So is a receipt from the future.',
    'Without a current registration of this device by this sender nothing is looked up. Another device with the same key has its own receipt.',
    'A broken or unknown store is unavailable, not empty.',
    'Two copies of one submission that are on their way at once still make one call. A copy older than a day is refused, because its row may be gone.',
    'One key calls the provider at most once. Looking, waiting, a lost answer or an expired receipt never submits it again.'
  ],
  progress: 'While the receipt is younger than a day, the sender can read every answer that was recorded.',
  exclusions: [
    'Whether to alert at all (BO-66), and which device it is (BO-68).',
    'Whether a phone showed the alert. Only the device can say so.',
    'Real provider answers, and what an operator does about an unknown one.'
  ],
  tickets: {
    'V1-69-A': 'inspect: access first, then admission and provider apart, with unknown for an unclear error.',
    'V1-69-B': 'inspect: 86,399 seconds still counts, 86,400 does not, and a locked store is unavailable.',
    'V1-69-C': 'step: two submissions and one provider call, also after a lost answer, expiry and a removed row.'
  }
} as const

export * from './BO-69/rules.mts'
