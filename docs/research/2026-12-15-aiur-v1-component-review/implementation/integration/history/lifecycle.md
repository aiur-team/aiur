# Ticket lifecycle, approvals and holds

[Review index](../README.md) · [Coordination](../COORDINATION.md) · [Viewer budget](../BUDGET.md)

Each entry translates historical evidence into a proposed test. The owner proves its part once. Consumers inject the documented condition at their own boundary. These are overlapping cases, including proposals and preservation tests. Counts cannot establish incident frequency or successful remediation.

### LIFE-01

[Evidence L8-L13](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-03-aiur-retrospective/lifecycle-states-and-gates.md#L8-L13) · Owner [V1-07-A](../reviews/01-13.md#v1-07-a) · Affected [V1-09-A](../reviews/01-13.md#v1-09-a) [V1-59-A](../reviews/53-65.md#v1-59-a)

The December 3 census distinguished 11 workflow states among 27 labels. None of 36 multi-label open issues had two workflow states, but markers and holds still suppressed apparently ready work.

**Replay** — Replay an Open ticket carrying queue membership, a pause and a native blocker. Show one lifecycle value and independent reasons in the detail view. Clearing queue membership cannot release the other conditions. Reject a reader that converts each label into another state.

### LIFE-02

[Evidence L10-L11](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-03-aiur-retrospective/lifecycle-states-and-gates.md#L10-L11) · Owner [V1-09-A](../reviews/01-13.md#v1-09-a) · Affected [V1-07-A](../reviews/01-13.md#v1-07-a) [V1-08-A](../reviews/01-13.md#v1-08-a) [V1-30-A](../reviews/27-39.md#v1-30-a) [V1-59-A](../reviews/53-65.md#v1-59-a)

Intake parked undetermined work and worker follow-ups. The December 3 snapshot found 138 open issues with no state label, invisible to dispatch.

**Replay** — Read two unlabeled open issues, one accepted and fully scoped, the other a follow-up awaiting triage. Keep both visible. Show why the second lacks admission. Offer only the authorized eligible item to scheduling without inventing a blanket hold or clearing a deliberate one.

### LIFE-03

[Evidence L35-L36](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-03-aiur-retrospective/05-gates-labels-and-state.md#L35-L36) · Owner [V1-07-D](../reviews/01-13.md#v1-07-d) · Affected [V1-09-A](../reviews/01-13.md#v1-09-a) [V1-59-A](../reviews/53-65.md#v1-59-a)

Interrupted remove-then-add edits left no lifecycle label. An earlier contradictory-label incident produced 68 dispatch denials on 34 tickets in 13 hours.

**Replay** — Race a conditional status edit with an operator pause on the same revision. One wins and the stale edit must refresh before acting. Preserve the pause after reconciliation. If atomic conditional edits are unavailable, refuse the competing write without removing existing labels.

### LIFE-04

[Evidence L9-L10](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-03-aiur-retrospective/lifecycle-states-and-gates.md#L9-L10) · Owner [V1-09-C](../reviews/01-13.md#v1-09-c) · Affected [V1-01-C](../reviews/01-13.md#v1-01-c) [V1-07-D](../reviews/01-13.md#v1-07-d) [V1-11-C](../reviews/01-13.md#v1-11-c)

The inventory found 44 writer identities behind one state function. A common entry point alone left transition authority unclear.

**Replay** — Race a successful worker exit against a landing event. Exit alone cannot close the ticket. Confirm the final commit on its target, satisfy remaining requirements and request one conditional tracker edit. A duplicate callback reads the same closure without a second write.

### LIFE-05

[Evidence L11-L13](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-03-aiur-retrospective/lifecycle-states-and-gates.md#L11-L13) · Owner [V1-09-B](../reviews/01-13.md#v1-09-b) · Affected [V1-07-A](../reviews/01-13.md#v1-07-a) [V1-18-C](../reviews/14-26.md#v1-18-c) [V1-59-A](../reviews/53-65.md#v1-59-a)

Closed issues retained misleading active labels. The census counted 59 marked in progress and 132 marked paused, with possible overlap.

**Replay** — Read a closed ticket with obsolete activity labels and replay its pending wake. Show Done with delivery unknown if proof is missing. Trigger no worker. After authorized reopen require a new ticket generation and discard the older wake.

### LIFE-06

[Evidence L7-L9](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-15-core-simplification-handoff/evidence/repo-and-github-survey-2026-12-15.md#L7-L9) · Owner [V1-03-A](../reviews/01-13.md#v1-03-a) · Affected [V1-07-B](../reviews/01-13.md#v1-07-b) [V1-39-B](../reviews/27-39.md#v1-39-b) [V1-30-D](../reviews/27-39.md#v1-30-d)

The machine lease had shipped, yet 86 open issues still carried machine-prefixed labels on December 15. A closed implementation ticket did not demonstrate cutover.

**Replay** — Simulate clients with conflicting legacy prefix hints and one shared claim authority. Race them on the same repository and work key. Report the authoritative generation in the fleet view and admit one launch. With only stale hints, show unknown ownership and withhold contested starts.

### LIFE-07

[Evidence L45-L47](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-03-aiur-retrospective/05-gates-labels-and-state.md#L45-L47) · Owner [V1-03-D](../reviews/01-13.md#v1-03-d) · Affected [V1-09-B](../reviews/01-13.md#v1-09-b) [V1-35-A](../reviews/27-39.md#v1-35-a) [V1-39-B](../reviews/27-39.md#v1-39-b)

An orphan-claim release recurred every five minutes. Repeating recovery without checking the newest generation can disrupt replacement work and inflate incident counts.

**Replay** — Replay an orphan release every five minutes after ownership advances. Read the release receipt and current generation on a clean host. Preserve the replacement, launch no repair from the old event, show the current owner and group repeated reports into one incident.

### LIFE-08

[Evidence L39-L41](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-03-aiur-retrospective/05-gates-labels-and-state.md#L39-L41) · Owner [V1-28-D](../reviews/27-39.md#v1-28-d) · Affected [V1-13-C](../reviews/01-13.md#v1-13-c) [V1-09-A](../reviews/01-13.md#v1-09-a) [V1-30-D](../reviews/27-39.md#v1-30-d)

Paused work held all ten slots for about an hour in one incident. A timer-only release risks reusing capacity while a helper still runs.

**Replay** — Pause ten running attempts. Confirm nine empty trees and retain one live helper. Release exactly nine grants and allow eligible unrelated work to use those slots. Preserve every pause. Replaying cleanup cannot release the tenth grant until its own tree is confirmed empty.

### LIFE-09

[Evidence L49-L53](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-03-aiur-retrospective/05-gates-labels-and-state.md#L49-L53) · Owner [V1-15-B](../reviews/14-26.md#v1-15-b) · Affected [V1-19-D](../reviews/14-26.md#v1-19-d) [V1-36-D](../reviews/27-39.md#v1-36-d) [V1-78-B](../reviews/66-78.md#v1-78-b)

One permission question reportedly held four workers for about 17 hours each. Decisions reserved to a human also stalled a critical path.

**Replay** — Give four steps one required user-only Request. Expose a single unresolved case with the coordinator absent. Reject a delegated answer and a timed-out recommendation. Continue independent work. Resume only the affected steps after a matching authorized Command, once per step.

### LIFE-10

[Evidence L30-L31](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-03-aiur-retrospective/05-gates-labels-and-state.md#L30-L31) · Owner [V1-50-C](../reviews/40-52.md#v1-50-c) · Affected [V1-09-B](../reviews/01-13.md#v1-09-b) [V1-36-A](../reviews/27-39.md#v1-36-a)

A phantom pending-input condition blocked progress. Transport acknowledgment and actual consumption of required input are different facts.

**Replay** — Simulate queued input with a lost response. Report it unresolved until the scoped turn proves consumption. Replay the receipt twice after restart. Remove only the matching pending reason, preserve unrelated waits and send no duplicate message.

### LIFE-11

[Evidence L37-L38](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-03-aiur-retrospective/05-gates-labels-and-state.md#L37-L38) · Owner [V1-11-D](../reviews/01-13.md#v1-11-d) · Affected [V1-10-D](../reviews/01-13.md#v1-10-d) [V1-14-C](../reviews/14-26.md#v1-14-c) [V1-09-B](../reviews/01-13.md#v1-09-b)

A stale review base stranded an approved handoff. Separate requeue loops kept redispatching work under backoff.

**Replay** — Advance the target base while a reviewed PR waits. Refresh group checks and policy against its unchanged head. Reconcile any existing queue entry before retrying. If the reviewed head changes, refuse stale approval. Neither case alone warrants another worker.

### LIFE-12

[Evidence L43-L46](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-03-aiur-retrospective/05-gates-labels-and-state.md#L43-L46) · Owner [V1-09-B](../reviews/01-13.md#v1-09-b) · Affected [V1-14-C](../reviews/14-26.md#v1-14-c) [V1-17-C](../reviews/14-26.md#v1-17-c) [V1-11-C](../reviews/01-13.md#v1-11-c)

A stale changes-requested verdict still routed rework through another reconciler. Conversely a live change request could strand work waiting for review.

**Replay** — Replay duplicate review events through webhook and sweep. A current actionable rejection blocks landing and yields one repair decision. A base-only update cannot satisfy it. After verified final landing, replay the earlier rejection and require no new worker or reopened ticket.

### LIFE-13

[Evidence L93-L98](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-03-aiur-retrospective/lifecycle-states-and-gates.md#L93-L98) · Owner [V1-19-B](../reviews/14-26.md#v1-19-b) · Affected [V1-01-D](../reviews/01-13.md#v1-01-d) [V1-09-D](../reviews/01-13.md#v1-09-d) [V1-25-D](../reviews/14-26.md#v1-25-d)

Dispatch distinguished running, pending, scheduled retry and claimed work without a runtime. These observations could coexist without proving a worker actually started.

**Replay** — Lose the origin after shared intent and before local confirmation. Race a timer and a new dispatcher. Resolve the same attempt before any retry, keep uncertain spend reserved and charge no failure for absent evidence. A confirmed eligible failure consumes one retry despite duplicate events.

### LIFE-14

[Evidence L84-L92](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-03-aiur-retrospective/lifecycle-states-and-gates.md#L84-L92) · Owner [V1-02-C](../reviews/01-13.md#v1-02-c) · Affected [V1-07-A](../reviews/01-13.md#v1-07-a) [V1-30-D](../reviews/27-39.md#v1-30-d)

Budget-held actor history deferred authorization. Treating partial provenance as positive or negative permission risks unauthorized work or indefinite starvation.

**Replay** — Withhold page two of trigger history under a credential cooldown. Mark provenance incomplete, make no start and honor the cooldown across restart. After reset, read the missing history under the correct actor and reconsider once. A refused trigger stays ineligible.

### LIFE-15

[Evidence L119-L124](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-03-aiur-retrospective/lifecycle-states-and-gates.md#L119-L124) · Owner [V1-09-A](../reviews/01-13.md#v1-09-a) · Affected [V1-07-C](../reviews/01-13.md#v1-07-c) [V1-19-B](../reviews/14-26.md#v1-19-b) [V1-40-C](../reviews/40-52.md#v1-40-c)

The running dependency guard could proceed after a read error. This differed from admission checks and exposed dependent work to missing inputs.

**Replay** — Fail the next dependency page between turns. Show unresolved coverage even in a filtered view, without revealing restricted details. Hold the affected next turn. A cancelled prerequisite without its promised artifact cannot satisfy the requirement. Resume only on verified evidence or an authorized scope change.

### LIFE-16

[Evidence L104-L106](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-03-aiur-retrospective/lifecycle-states-and-gates.md#L104-L106) · Owner [V1-30-A](../reviews/27-39.md#v1-30-a) · Affected [V1-28-A](../reviews/27-39.md#v1-28-a) [V1-37-D](../reviews/27-39.md#v1-37-d) [V1-39-C](../reviews/27-39.md#v1-39-c)

Fleet admission stopped at the first hold across memory, disk, provider and other limits. A single selected reason could obscure independent constraints.

**Replay** — Simulate a paused project and a full disk on one host. Restart that project, restore disk space and recheck. Preserve its pause and show the remaining exclusion. Independently funded work with a healthy eligible host can still place. Stale capacity cannot authorize a start.

### LIFE-17

[Evidence L227-L231](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-03-aiur-retrospective/lifecycle-states-and-gates.md#L227-L231) · Owner [V1-25-B](../reviews/14-26.md#v1-25-b) · Affected [V1-01-A](../reviews/01-13.md#v1-01-a) [V1-15-B](../reviews/14-26.md#v1-15-b) [V1-19-D](../reviews/14-26.md#v1-19-d)

The December gate proposal suggested time-based bypasses for unreadable spend and decision stores. Those were recommendations, with no evidence that timeout established money or consent.

**Replay** — Advance a fixture clock beyond both proposed timeouts. Keep new capped spend unavailable and a required Request unresolved. Begin no dependent attempt. Restore only one authority and repeat. Require both a valid spend reservation and a current authorized Command before the dependent action.

### LIFE-18

[Evidence L112-L118](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-03-aiur-retrospective/lifecycle-states-and-gates.md#L112-L118) · Owner [V1-10-A](../reviews/01-13.md#v1-10-a) · Affected [V1-14-C](../reviews/14-26.md#v1-14-c) [V1-11-A](../reviews/01-13.md#v1-11-a) [V1-34-C](../reviews/27-39.md#v1-34-c)

No-op rework, stale proof, merge conflicts and unresolved findings independently blocked handoff. A single green check could obscure unrelated outstanding requirements.

**Replay** — Supply a red build and a passing lint check at the same unchanged head with a pending finding. Report each missing or failed requirement. Route one diagnosis to the current repair thread. Clearing lint or moving the base alone cannot admit the candidate.

### LIFE-19

[Evidence L226-L227](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-03-aiur-retrospective/lifecycle-states-and-gates.md#L226-L227) · Owner [V1-19-D](../reviews/14-26.md#v1-19-d) · Affected [V1-48-A](../reviews/40-52.md#v1-48-a) [V1-15-B](../reviews/14-26.md#v1-15-b) [V1-10-A](../reviews/01-13.md#v1-10-a)

Design approval acted as a dispatch gate. A label alone does not identify the exact reviewed export or prove that later changes were approved.

**Replay** — Replace board revision 6 with 7 between approval and implementation. Retain the earlier Command as history, mark visual proof stale and withhold the implementation step. A fresh approval naming revision 7 and its export can release that step once.

### LIFE-20

[Evidence L132-L136](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-03-aiur-retrospective/lifecycle-states-and-gates.md#L132-L136) · Owner [V1-35-B](../reviews/27-39.md#v1-35-b) · Affected [V1-11-C](../reviews/01-13.md#v1-11-c) [V1-36-A](../reviews/27-39.md#v1-36-a)

Held approval, stuck approval and queue-watchdog paths could all describe a single PR waiting to land. Their timers established delay without proving the outcome.

**Replay** — Advance one approved PR past two alert thresholds while queue visibility is incomplete. Keep landing unknown and expose one unresolved case for the same underlying failure. Resolve only on current authoritative evidence. An old recovery event must not clear a later recurrence.

### LIFE-21

[Evidence L257-L265](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-03-aiur-retrospective/lifecycle-states-and-gates.md#L257-L265) · Owner [V1-09-D](../reviews/01-13.md#v1-09-d) · Affected [V1-11-C](../reviews/01-13.md#v1-11-c) [V1-33-A](../reviews/27-39.md#v1-33-a)

A non-closing merge sent tickets to triage, hiding work still needing another PR. Conversely a partial merge could look final to observers.

**Replay** — Merge an intermediate PR at time 20 with a second required PR still open. Keep Active, preserve remaining work and record no final delivery. Confirm the closing merge on the target at 70. Close once and use 70 as the final merge endpoint.

### LIFE-22

[Evidence L264-L269](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-03-aiur-retrospective/lifecycle-states-and-gates.md#L264-L269) · Owner [V1-09-C](../reviews/01-13.md#v1-09-c) · Affected [V1-15-A](../reviews/14-26.md#v1-15-a) [V1-57-A](../reviews/53-65.md#v1-57-a) [V1-40-C](../reviews/40-52.md#v1-40-c)

The proposed completion rule separated post-deploy checks from merge, but also allowed cancelled children to finish an epic. Cancellation alone cannot prove a promised child output.

**Replay** — Confirm a final merge with acceptance met and a separate post-deploy check unavailable. Record Done once, open one follow-up Request and leave deployment unverified. In an epic fixture cancel a required child with no delivered output. Preserve the unmet dependency until replacement proof or authorized scope revision.

### LIFE-23

[Evidence L149-L157](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-03-aiur-retrospective/lifecycle-states-and-gates.md#L149-L157) · Owner [V1-33-A](../reviews/27-39.md#v1-33-a) · Affected [V1-09-A](../reviews/01-13.md#v1-09-a) [V1-31-A](../reviews/27-39.md#v1-31-a) [V1-32-D](../reviews/27-39.md#v1-32-d)

The eight-state proposal argued that separate CI, review and queue statuses were needed to measure delay. Compressing lifecycle names risks losing useful phase evidence.

**Replay** — Replay one Active ticket with overlapping CI and review intervals, a queue wait and a duplicate event. Retain each source and interval in the evidence. Keep the three-state disposition unchanged until final completion. Both views must agree, with elapsed delivery measured once and missing phase evidence visible.

### LIFE-24

[Evidence L224-L225](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-03-aiur-retrospective/lifecycle-states-and-gates.md#L224-L225) · Owner [V1-09-A](../reviews/01-13.md#v1-09-a) · Affected [V1-07-A](../reviews/01-13.md#v1-07-a) [V1-59-A](../reviews/53-65.md#v1-59-a) [V1-30-D](../reviews/27-39.md#v1-30-d)

An earlier design suggested expiring operator holds after 24 hours. Applying that default to a manual pause could restart work against explicit operator instructions.

**Replay** — Set aiur:paused and aiur:blocked alongside a timed wait. Read from a new host after 25 hours. Only the timed wait expires. Show both other reasons and their release conditions. Clear one label and try scheduling. Refuse until the second is removed and all other requirements pass.

### LIFE-25

[Evidence L244-L248](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-03-aiur-retrospective/lifecycle-states-and-gates.md#L244-L248) · Owner [V1-10-A](../reviews/01-13.md#v1-10-a) · Affected [V1-11-A](../reviews/01-13.md#v1-11-a) [V1-14-C](../reviews/14-26.md#v1-14-c) [V1-09-B](../reviews/01-13.md#v1-09-b)

A PR body check at handoff duplicated CI enforcement. Another repair label and extra rounds increased overhead without resolving which verdict covered the current body.

**Replay** — Edit the PR description while keeping the same commit. Ignore the earlier body verdict, reuse unaffected test evidence and request the current required check once. Hold admission until it passes. A repeated result must produce neither a fresh repair attempt nor an extra lifecycle transition.

### LIFE-26

[Evidence L119-L124](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-03-aiur-retrospective/lifecycle-states-and-gates.md#L119-L124) · Owner [V1-01-B](../reviews/01-13.md#v1-01-b) · Affected [V1-41-D](../reviews/40-52.md#v1-41-d) [V1-19-B](../reviews/14-26.md#v1-19-b)

Strict skill validation and repeated-command guards targeted unsafe or wasted turns. Removing all checks could let an agent start without required instructions or retry a permanent omission.

**Replay** — Start a workflow with optional guidance missing and verify the required role digest reaches the session before its first turn. Repeat with required content missing. Return a specific unmet requirement, start no turn and avoid automatic retries. Restore the scoped skill and resume only the incomplete step.
