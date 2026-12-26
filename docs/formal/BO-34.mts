import './BO-34/diagnosis.test.mts'
import './BO-34/blame.test.mts'
import './BO-34/handoff.test.mts'
export { diagnose } from './BO-34/diagnosis.mts'
export { blame } from './BO-34/blame.mts'
export { handoff } from './BO-34/handoff.mts'

// Sources: docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-34.md, integration/LANDING.md (Diagnose failures, Classify a run that never tested),
// integration/reviews/27-39.md, integration/methods.json (V1-34-B) and components/ci-diagnosis/SKILL.md.
// Domain of the diagnosis: one wanted run at attempt 2, 36 kinds of returned identity and access, three listings, three provider refusals,
// and every list of up to two job records from two IDs and 27 kinds of record. A failed job has one or two real faults, of which the reader sees some.
// Domain of a mark: every list of up to two observations from 54 kinds that a new fault, a flaky test or a broken target can give.
// Domain of the handoff: two PRs with one base fault, of which one gets a second attempt and a second head, two faults, one message on its way, one end of access, every order.
export const contract = {
  owner: 'BO-34',
  scope: 'Reading one failed CI attempt, naming a cause for each failed job, and handing it to the one existing repair.',
  assumptions: [
    'The CI provider marks truthfully whether the annotations of a job are complete.',
    'The flake and target marks that diagnose reads come from blame, one for each failure.',
    'An observation says truthfully which test, head and base it ran, or says that this is unknown.',
    'A refusal comes from the provider for one attempt and says that no step ran.',
    'The repair thread can be read, and its owner checks the run and the access again in the step that saves a message.',
  ],
  invariants: [
    'A denied read, or evidence of another repository, run, head or attempt, never produces a cause.',
    'Each failed job of the attempt is visible, as its own lead or as a named gap.',
    'A shared fault, a flake or a lost machine never excuses a job that also has a new fault.',
    'A flake mark needs a green run of the same test on the same input. A target mark needs the same failure on the base that this run used. One failure alone blames nobody.',
    'Cut annotations, a missing page and an empty list are gaps. They never prove a flake or a run that did not start.',
    'A retry is only suggested, and only when every failed job lost its machine. Nothing is rerun, waived or repaired here.',
    'A message is sent and saved only while its attempt is the latest failed one and access lasts. One fault has one repair thread.',
  ],
  progress: 'With access, a proven attempt, all pages and all annotations, every failed job gets a cause other than unknown.',
  exclusions: [
    'A target branch that moved after the run. A mark stays true only for the base that the run used, and a new run needs new marks.',
    'Whether an explanation in words is right. A reviewer judges it.',
    'A run that turns green after its message was saved. The message names its head and attempt, so a reader can see that it is old.',
    'The one hour limit for an unresolved failure, and the equal protection and the expiry of an exception (V1-34-C). They need a clock and an owner of the test defect rules.',
    'A second cause that appears in a thread after its first repair. The repair owner separates it.',
    'Request limits (BO-02), required checks (BO-10), landing (BO-11) and final delivery of a message (BO-50).',
  ],
  tickets: {
    'V1-34-A': 'diagnose: returned head B gives changed-head, a denied read stops, and an attempt that was only asked for proves nothing.',
    'V1-34-B': 'blame and diagnose: a flake and a lint failure give two leads, cut annotations give unknown, and an empty list needs a refusal for this attempt.',
    'V1-34-C': 'handoff: a green second attempt makes the draft history. Two PRs with one base fault share one thread, and a lost reply is not sent again.',
  },
} as const
