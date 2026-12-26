import './BO-35/signals.test.mts'
import './BO-35/notices.test.mts'
import './BO-35/restart-list.test.mts'
export { record } from './BO-35/signals.mts'
export { notify } from './BO-35/notices.mts'
export { openOutages } from './BO-35/restart-list.mts'

// Sources: docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-35.md, integration/reviews/27-39.md, integration/methods.json (V1-35-B),
// integration/COORDINATION.md and components/incident-alerts/src/signal.ts.
// Domain of the signals: one resource with three real outages in one log of twelve events and a forgery (one failure is published twice,
// one old recovery is announced again, one failure comes from a new stream generation),
// each delivered any number of times in any order, with or without authority. Identity: every pair of failures from two values in eight fields, also without a run or a cause.
// Four short histories: a deployment and its check in a second generation, a monitor that joins at event 49, a check from before its deployment,
// and a failure that is sent again at a new position.
// Domain of the notices: one episode that opens and closes, two senders, one end of the right to page, lost calls and replies, crashes, a working or failing lookup.
// Domain of the restart list: every set of four episodes, also with an unknown project, over two pages, three scopes at each read, each page available or not.
export const contract = {
  owner: 'BO-35',
  scope: 'Turning failures and recoveries of one source into outages, paging once for each change, and listing open outages after a loss.',
  assumptions: [
    'Sequences count up without a hole inside one stream generation. The source can deliver any event again.',
    'Authority means that this monitor may speak for this resource now. A recovery names the first event of its outage, so a monitor may join late.',
    'An outage, its event record and its notice are saved in one step.',
    'A positive lookup at the paging service comes from the exact notice key.',
  ],
  invariants: [
    'An outage is never closed while the newest delivered event says that the resource fails.',
    'A failure from before the recovery that closed its outage opens nothing and is not counted in a newer outage.',
    'A repeated event counts nothing. At a new position it only fills that position. The same ID with other facts or other evidence is a conflict. ' +
      'IDs are unique only inside one project, origin and topic.',
    'Other projects, resources and causes are other incidents. Each affected run counts once, and an unknown run makes the count a minimum. A blank run is refused.',
    'A recovery closes an outage only when every event from its first one to this recovery was heard. Older holes do not matter.',
    'A fix needs three events in this order in the stream of the outage: its last failure, a deployment on this resource, a check of that revision.',
    'Every saved change has one notice. A notice is never sent twice, and is confirmed only when the paging service has it.',
    'After a loss, a reader gets every open outage that he may see, or a named gap. Reading changes nothing.',
  ],
  progress: 'If one stream is delivered in order with authority, each outage opens at its first failure and closes at its recovery.',
  exclusions: [
    'An outage seen by two streams or two generations. Their order is unknown, so one recovery cannot close it and a person or a fresh episode must (tested below).',
    'An outage that began before the monitor joined, or that joined an older one whose recovery is gone. It stays open with a gap until a person closes it.',
    'A failure that was lost before a copy of the first event of its outage was heard. If the original never comes, nothing shows that hole.',
    'Lost or swapped events. Two real outages can then share one episode. It stays open with a visible gap until a person closes it (tested below).',
    'A notice that vanished on its way. Without a positive lookup it stays uncertain and nobody is paged again.',
    'A deployment that only another stream reports. The check needs both in one stream, because only then their order is known.',
    'An opening page that leaves after the outage closed. The recovery page then says that it is over.',
    'A page that already left when the right to page ended. It cannot be called back.',
    'Failure thresholds above one, the wording of a page (BO-66), the journal (BO-16) and closing tickets.',
  ],
  tickets: {
    'V1-35-A': 'record: 200 failures over four runs are one outage with four runs. One event ID on two topics or in two projects is two failures.',
    'V1-35-B': 'record: recovery 3 delivered after failure 4 leaves the second outage open. A deployment alone leaves fixed false.',
    'V1-35-C': 'notify: outage and notice are saved together. After a lost reply only a receipt completes the notice, and a failed lookup keeps it open.',
    'V1-35-D': 'record twice in any order, and openOutages: a fresh reader finds the old open outage, no closed or private one, and a gap for a missing page.',
  },
} as const
