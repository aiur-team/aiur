import './BO-66/traces.test.mts'
import './BO-66/search.test.mts'
import './BO-66/controls.test.mts'

// Notification Rules. A model of its decisions, not a check of shipped code.
// Sources: components/BO-66.md, reviews V1-66-A to V1-66-C and the V1-66-B row
// of methods.json.
// Domains: 512 reachable states of two Requests that both begin at revision 1;
// 5,184 pairs of alert keys; all 12,512 reachable states of one Request
// with two revisions and two devices, where the phone is paired twice, old events
// come again at any time, access and subscription end, and receipts get lost.
export const contract = {
  owner: 'BO-66',
  scope: 'Whether one paired device gets an alert for one revision of a Request, and when that alert is withdrawn.',
  assumptions: [
    'The host supplies the status and revision of the Request, project access, pairing and subscription at the moment of sending.',
    'Every admitted alert or withdrawal leaves a receipt at the relay. The sender knows when its own copy has a gap.',
    'A new pairing of a device gets a new number, and an old number never returns.'
  ],
  invariants: [
    'An alert goes only to a paired and subscribed device with access, for the current revision of an open Request.',
    'One pairing gets at most one alert and one withdrawal for each Request and revision, however often an event is repeated.',
    'Two Requests stay apart, even with the same project, device and revision. Withdrawing one leaves the other.',
    'A device that unsubscribed but still has access can get the withdrawal of an alert that it received.',
    'A withdrawal names an alert that this pairing really got. A new pairing never gets the withdrawal of an old one.',
    'With an unknown status or a gap in the receipts nothing is sent. The answer is to refresh.',
    'A preview changes nothing, and no decision here changes how an agent is woken.'
  ],
  progress:
    'With a known status and complete receipts, a new open Request alerts each subscribed device once, and closing it withdraws each of those alerts.',
  exclusions: [
    'Sound, Focus and quiet hours. The device controls them.',
    'Whether a device showed or removed anything. A withdrawal is only a request.',
    'Delivery itself (BO-69), pairing (BO-68) and the Request (BO-15).'
  ],
  tickets: {
    'V1-66-A':
      'preview: access, pairing, subscription and current revision decide, with a separate key for each pairing, revision and effect.',
    'V1-66-B': 'preview and step: one withdrawal for the original alert, and refresh when receipts are missing.',
    'V1-66-C': 'step traces: repeated events after a restart send nothing new, and a second pairing starts fresh.'
  }
} as const

export * from './BO-66/rules.mts'
