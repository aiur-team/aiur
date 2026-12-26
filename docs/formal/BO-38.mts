import './BO-38/call.test.mts'
import './BO-38/inspection.test.mts'
export { receive, step } from './BO-38/call.mts'
export { inspect } from './BO-38/inspection.mts'

// Sources: docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-38.md, integration/DESTINATIONS.md (Identity, Recovery), integration/HOST-CAPACITY.md,
// integration/reviews/27-39.md and integration/methods.json (V1-38-C).
// Domain of a remote call: machine A and a replacement B at the same address, a second instance Y on A for the same project, one pause with key k1 and two contents,
// at most one repeated delivery, two boots, two major versions,
// one change by a local operator, a selection of the operation that ends and returns, one end of the grant,
// one deadline, A offline and back, a gateway restart, lost messages and replies, one loss of the owner's proof after the deadline, and every order.
// Domain of the inspection: every combination of thirteen facts about one destination (27,648 inputs).
export const contract = {
  owner: 'BO-38',
  scope: 'Reading one enrolled machine or hosted connection, sending it one permitted action, and finding out later what that action did.',
  assumptions: [
    'The transport proves which gateway answers. An address or a name does not.',
    'The receiver reads grant, clock, boot, selected operations, their versions and project generation in the step that applies the action.',
    'The owner of the action (BO-37) saves the effect and its receipt together and can find them by the full request.',
    'The owner keeps that proof at least until the deadline of the call. Later it may be gone.',
    'A boot, a version and a generation that has passed does not come back. A selection can.',
  ],
  invariants: [
    'An action meant for one instance on one machine never acts on another one, also when that one has the same address, project and key.',
    'One key acts at most once. Other content under the same key is a conflict.',
    'The effect needs, at that moment, a grant, time before the deadline, a selected operation, and the boot, version and generation that the caller saw.',
    'A receipt is returned only for this caller, instance, project, key and content, only from the first target, and only while the caller has a grant.',
    'A refusal is final only when no other copy of the call can still act. A wrong machine, a missing grant, an operation that is not selected or a passed deadline is not such a proof.',
    'Without that proof the result is unknown. Nothing is sent again, and no replacement is asked.',
    'Offline is said only when nothing was sent. Nothing waits, so only a new request can send it later.',
    'An inspection asks one machine and no peers. Shared slots count once. Old or missing facts never become a free slot or a permission to start.',
  ],
  progress: 'If A is reachable at its address, the grant lasts and the owner still has the proof, a lookup turns unknown into the receipt.',
  exclusions: [
    'A call that vanished on its way. It stays unknown, because nobody can prove that it will not arrive before the deadline.',
    'Clocks of two machines that differ. The deadline is judged on the clock of the receiver (live check).',
    'Real transport identity, real waiting time for a silent machine, and provider launches (BO-01, BO-30).',
  ],
  tickets: {
    'V1-38-A': 'inspect: two projects on one host show one ceiling, a peer is asked zero further questions, and a wrong identity gets nothing.',
    'V1-38-B': 'receive: a read-only caller, an operation that was not selected, a new boot and version 2 after discovery of version 1 are refused.',
    'V1-38-C': 'step send and look up: a repeat returns one receipt, other content conflicts, and a restart asks the first owner with the same key.',
    'V1-38-D': 'step replace: the reply is lost and B takes the address. A has one pause, B none, and the receipt is found when A is back.',
  },
} as const
