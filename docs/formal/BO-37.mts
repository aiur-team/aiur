import './BO-37/target.test.mts'
import './BO-37/controls.test.mts'
export { target } from './BO-37/target.mts'
export { step } from './BO-37/controls.mts'

// Sources: docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-37.md, integration/COORDINATION.md, integration/reviews/27-39.md, methods.json (V1-37-D).
// Domain of the target: every registry made of X and Y (both project P) and Z (project Q), right and wrong host, named or missing instance and project, bound session or not, four scopes.
// Domain of the controls: instances X and Y on one machine with one worker slot, both with a ticket 42. X has six control requests from two people, one restart, two attempts,
// preparations that fail and a claim that can end.
// Y has one pause and one attempt. One outside hold, one end of the grant, workers that die or go silent, late reports, and every order.
export const contract = {
  owner: 'BO-37',
  scope: 'Which project instance a command means, how its pause and settings change, and when it may start a worker on a shared machine.',
  assumptions: [
    'Controls, receipts and reservations are saved per instance, each in one step. They survive a restart. The intent to start is saved before the worker starts.',
    'The machine (BO-28) counts slots for all instances. An exit report is true and names instance and attempt.',
    'The claim (BO-03), the outside hold and the grant are read in the same step that starts a worker.',
  ],
  invariants: [
    'A change names its instance or comes from a session bound to it. A folder or a single match is not enough.',
    'A command for one instance never changes the pause, settings, receipts or worker of another one.',
    'A change applies once, only with a grant and only at the expected generation. Its receipt answers only the same person with the same request to the same instance.',
    'Settings that fail validation are never applied. A restart keeps pause, settings and running workers.',
    'Only a new authorized resume ends a pause. It does not end an outside hold, and a late report ends nothing.',
    'A start names its reservation. A late start of an older one changes nothing.',
    'A worker starts only when, at that moment, there is a grant, no pause, no outside hold, a live claim, a free slot and an unchanged generation.',
    'A slot is freed only by a proven exit of that attempt or when a reservation ends without a saved intent to start. Silence stays unknown.',
    'A pause, a changed setting, a restart or a failed preparation frees an unused reservation at once.',
  ],
  progress: 'With a grant, a claim and no worker in the slot, an instance that is not paused can start one worker, also after a restart, with a fresh reservation.',
  exclusions: [
    'A pause does not stop a running worker. The answer says for each worker if it runs, stopped or is unknown.',
    'A worker that died without a report still says runs. That word means the last report, not a new observation.',
    'A silent worker that never reports keeps its slot until an operator proves that it ended.',
    'Process supervision, preparation of the checkout (BO-26), isolation (BO-13) and edits after the target branch moved.',
    'Work without a ticket has no claim. Here Y is such an instance.',
    'The same check before a pull request is opened, and several workers in one instance. Both need the live runner of #9201.',
  ],
  tickets: {
    'V1-37-A': 'target: a pause without an instance is ambiguous, also inside its folder. One visible project can be inspected by default.',
    'V1-37-B': 'step control: broken r9 leaves r7. A pause at 3 gives 4, its repeat gives 4 again, and a resume that expects 3 is stale.',
    'V1-37-C': 'step reserve and start: a second instance waits for the slot. A pause frees the unused slot at once. A hold or a lost claim frees it at the next start or when the reservation ends.',
    'V1-37-D': 'step restart: X keeps its pause, an old report cannot resume it, and Y keeps its worker, settings and slot.',
  },
} as const
