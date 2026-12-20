# Review, queue and landing

[Review index](../README.md) · [Coordination](../COORDINATION.md) · [Viewer budget](../BUDGET.md)

Each entry translates historical evidence into a proposed test. The owner proves its part once. Consumers inject the documented condition at their own boundary. These are overlapping cases, including proposals and preservation tests. Counts cannot establish incident frequency or successful remediation.

### LAND-01

[Evidence L9-L11](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-03-aiur-retrospective/02-defects-and-fix-chains.md#L9-L11) · Owner [V1-09-B](../reviews/01-13.md#v1-09-b) · Affected [V1-14-C](../reviews/14-26.md#v1-14-c) [V1-11-A](../reviews/01-13.md#v1-11-a)

A worker dispatched onto an approved, auto-merging PR reverted the accepted fix.

**Replay** — Replay a stale rework event on an approved queued head. Inspect the existing PR without starting a worker. Then inject a new head. Require fresh review and zero admissions using the superseded approval.

### LAND-02

[Evidence L10-L11](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-03-aiur-retrospective/02-defects-and-fix-chains.md#L10-L11) · Owner [V1-11-C](../reviews/01-13.md#v1-11-c) · Affected [V1-09-C](../reviews/01-13.md#v1-09-c) [V1-36-A](../reviews/27-39.md#v1-36-a)

An approved PR could revert to draft and silently leave the merge queue.

**Replay** — Observe a queued PR return to draft with its entry missing and no target commit. Keep landing uncertain and delivery unconfirmed. Surface the unresolved review once. An old enqueue receipt cannot close the ticket.

### LAND-03

[Evidence L30-L31](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-03-aiur-retrospective/02-defects-and-fix-chains.md#L30-L31) · Owner [V1-09-B](../reviews/01-13.md#v1-09-b) · Affected [V1-17-C](../reviews/14-26.md#v1-17-c) [V1-14-C](../reviews/14-26.md#v1-14-c)

A second reconciliation path kept routing rework from an obsolete review decision after an earlier repair.

**Replay** — Deliver an old changes-requested event by webhook and sweep after an independently approved replacement head. Refresh standing review evidence and dispatch no repair. Repeat with a base-only update and keep unresolved findings outstanding.

### LAND-04

[Evidence L30-L32](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-03-aiur-retrospective/02-defects-and-fix-chains.md#L30-L32) · Owner [V1-10-C](../reviews/01-13.md#v1-10-c) · Affected [V1-06-B](../reviews/01-13.md#v1-06-b) [V1-11-A](../reviews/01-13.md#v1-11-a)

A page limit continued to cause read failures after an initial pagination fix.

**Replay** — Feed check and main readers a decisive failure on the last permitted page and another next-page link. Retain the failure and flag incomplete coverage without exceeding the cap. With only successes in the visible prefix, withhold a passing verdict and queue admission.

### LAND-05

[Evidence L30-L33](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-03-aiur-retrospective/02-defects-and-fix-chains.md#L30-L33) · Owner [V1-10-A](../reviews/01-13.md#v1-10-a) · Affected [V1-48-D](../reviews/40-52.md#v1-48-d) [V1-56-D](../reviews/53-65.md#v1-56-d)

A visual verification task repeatedly inspected the wrong URL, undermining the evidence for the intended surface.

**Replay** — Supply a valid screenshot digest and a successful HTTP response for a different route at the same commit. Reject the visual scope match. Require captures of the requested desktop and phone routes and verify the actual deployed revision before claiming publication.

### LAND-06

[Evidence L30-L34](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-03-aiur-retrospective/02-defects-and-fix-chains.md#L30-L34) · Owner [V1-18-B](../reviews/14-26.md#v1-18-b) · Affected [V1-28-A](../reviews/27-39.md#v1-28-a) [V1-31-C](../reviews/27-39.md#v1-31-c)

Repeated fixes addressed CPU bursts, yet high idle CPU spikes recurred. The retrospective does not establish one cause.

**Replay** — As a regression probe, replay unchanged windows and self-generated activity during simulated host pressure. Expect no wakeups, bounded telemetry buffering and no grant on missing mandatory capacity data. Compare idle CPU against an inactive control before attributing the spikes.

### LAND-07

[Evidence L29-L33](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-03-aiur-retrospective/04-merge-queue-and-ci.md#L29-L33) · Owner [V1-34-B](../reviews/27-39.md#v1-34-b) · Affected [V1-10-C](../reviews/01-13.md#v1-10-c) [V1-11-A](../reviews/01-13.md#v1-11-a)

A repaired ingestion test continued to flake. Clusters of intermittent failures also reached merge groups.

**Replay** — Replay repeated attempts at one head with intermittent ingestion failure and an independent lint failure. Retain both leads. Truncate the annotations and require an inconclusive flake diagnosis. Neither an earlier green attempt nor a quarantine hypothesis satisfies failing required checks.

### LAND-08

[Evidence L35-L40](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-03-aiur-retrospective/04-merge-queue-and-ci.md#L35-L40) · Owner [V1-11-D](../reviews/01-13.md#v1-11-d) · Affected [V1-09-B](../reviews/01-13.md#v1-09-b) [V1-10-D](../reviews/01-13.md#v1-10-d)

The branch update path crashed, then missed approved conflicts on stale merge references. Reopening could reuse an obsolete base.

**Replay** — Reopen an approved PR after its base advances. Replay an interrupted update and a green result for the obsolete merge reference. Recover the existing entry, require evidence for the new base and preserve the conflict without a second enqueue or automatic worker launch.

### LAND-09

[Evidence L52-L55](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-03-aiur-retrospective/02-defects-and-fix-chains.md#L52-L55) · Owner [V1-33-A](../reviews/27-39.md#v1-33-a) · Affected [V1-05-C](../reviews/01-13.md#v1-05-c) [V1-09-C](../reviews/01-13.md#v1-09-c)

Some PRs accumulated many change requests while others went unreviewed. Counting only landed work hides abandoned and waiting changes.

**Replay** — At one cutoff replay a ticket with three reviews before final merge, another still unreviewed and a third with a PR closed unmerged. Count one completed delivery, retain outstanding ages and show the unverified outcomes separately. A closed PR alone cannot prove ticket delivery.

### LAND-10

[Evidence L57-L59](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-03-aiur-retrospective/02-defects-and-fix-chains.md#L57-L59) · Owner [V1-04-B](../reviews/01-13.md#v1-04-b) · Affected [V1-45-C](../reviews/40-52.md#v1-45-c) [V1-77-C](../reviews/66-78.md#v1-77-c)

Widening a shared reason tuple broke downstream formatters and caused repeated fleet crashes.

**Replay** — Feed old and new consumers an additive reason field and an incompatible major. Preserve the original error classification across JSON and text for the additive case. Reject the incompatible binding before invocation while another command stays usable.

### LAND-11

[Evidence L57-L60](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-03-aiur-retrospective/02-defects-and-fix-chains.md#L57-L60) · Owner [V1-37-B](../reviews/27-39.md#v1-37-b) · Affected [V1-21-A](../reviews/14-26.md#v1-21-a)

Two orchestrator crashes followed application of configuration keys the running build could not parse.

**Replay** — Simulate two instances on different builds. Apply a new active key only understood by the newer build. Require a visible validation refusal and the previous effective revision on the older instance. Read back both independently and preserve the older instance's pause.

### LAND-12

[Evidence L11-L14](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-03-aiur-retrospective/04-merge-queue-and-ci.md#L11-L14) · Owner [V1-34-A](../reviews/27-39.md#v1-34-a) · Affected [V1-10-C](../reviews/01-13.md#v1-10-c) [V1-11-A](../reviews/01-13.md#v1-11-a)

Large CI fan-out saturated hosted runners. One recorded window had 33 runs queued and only one running.

**Replay** — Replay 33 queued runs, one running and no completed required check for the current head. Identify scheduling delay without diagnosing a test failure. Keep required evidence pending and deny landing. Later accept only the matching successful attempt.

### LAND-13

[Evidence L44-L46](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-03-aiur-retrospective/04-merge-queue-and-ci.md#L44-L46) · Owner [V1-35-A](../reviews/27-39.md#v1-35-a) · Affected [V1-36-A](../reviews/27-39.md#v1-36-a) [V1-34-A](../reviews/27-39.md#v1-34-a)

Runner congestion generated 2,891 alerts in four days, obscuring other operational failures.

**Replay** — Replay 2,891 same-project queue warnings for one congested runner pool with duplicate deliveries. Group one unresolved episode preserving distinct run IDs. Show one inbox case with source age. An independent project and a real failed check must remain distinguishable.

### LAND-14

[Evidence L16-L17](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-03-aiur-retrospective/04-merge-queue-and-ci.md#L16-L17) · Owner [V1-11-D](../reviews/01-13.md#v1-11-d) · Affected [V1-34-A](../reviews/27-39.md#v1-34-a) [V1-35-A](../reviews/27-39.md#v1-35-a) [V1-36-A](../reviews/27-39.md#v1-36-a)

An entry waited for checks for roughly four hours while no merge-group runs appeared.

**Replay** — Replay an accepted queue entry with no matching run through a bounded observation window. Preserve the entry and expose missing check evidence as one unresolved case. The deadline triggers no second enqueue, false success or repair dispatch.

### LAND-15

[Evidence L37-L39](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-03-aiur-retrospective/04-merge-queue-and-ci.md#L37-L39) · Owner [V1-34-B](../reviews/27-39.md#v1-34-b) · Affected [V1-19-B](../reviews/14-26.md#v1-19-b) [V1-11-A](../reviews/01-13.md#v1-11-a)

Eleven simultaneous rebases flooded CI and produced apparent one-minute timeouts.

**Replay** — Replay eleven refreshed candidates with delayed runner starts and a timeout before any test executes. Separate queue wait from execution failure. Never spend a workflow retry on an unresolved attempt or waive the missing required result.

### LAND-16

[Evidence L15-L17](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-03-aiur-retrospective/04-merge-queue-and-ci.md#L15-L17) · Owner [V1-11-C](../reviews/01-13.md#v1-11-c) · Affected [V1-10-C](../reviews/01-13.md#v1-10-c) [V1-09-D](../reviews/01-13.md#v1-09-d)

Manual dequeues cancelled fifteen group runs while the queue head waited for hours.

**Replay** — Remove a queue prefix and cancel its descendant runs. Treat those cancellations as unsatisfied evidence. Require target history for each affected PR before confirming a landing. Replaying removals causes no ticket closures or duplicate repair starts.

### LAND-17

[Evidence L54-L58](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-03-aiur-retrospective/04-merge-queue-and-ci.md#L54-L58) · Owner [V1-18-C](../reviews/14-26.md#v1-18-c) · Affected [V1-09-B](../reviews/01-13.md#v1-09-b) [V1-11-D](../reviews/01-13.md#v1-11-d)

Additional watchers and recovery paths accumulated around the same landing stalls while agents continued spending on undeliverable work.

**Replay** — Deliver a landing timeout simultaneously through a timer, event replay and coordinator using one logical operation key. Invoke the owner once and recover the existing queue entry. No watcher may create an extra ticket, start a competing worker or submit another enqueue.

### LAND-18

[Evidence L64-L65](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-15-core-simplification-handoff/evidence/transcripts-and-incidents-to-2026-12-15.md#L64-L65) · Owner [V1-09-B](../reviews/01-13.md#v1-09-b) · Affected [V1-10-C](../reviews/01-13.md#v1-10-c) [V1-11-A](../reviews/01-13.md#v1-11-a)

Seven armed PRs lost CI before execution during a reported rework cancellation incident. Merges stopped for about five hours.

**Replay** — Replay seven current PR checks queued but unstarted, then issue a delayed rework event for a superseded head. Require zero cancellations of current checks and zero replacement attempts. If cancellation is independently observed, keep the required check unsatisfied and block admission.

### LAND-19

[Evidence L64-L65](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-15-core-simplification-handoff/evidence/transcripts-and-incidents-to-2026-12-15.md#L64-L65) · Owner [V1-06-A](../reviews/01-13.md#v1-06-a) · Affected [V1-11-A](../reviews/01-13.md#v1-11-a) [V1-34-C](../reviews/27-39.md#v1-34-c)

A main monitor reportedly treated the latest untested push as green despite an earlier failure and frequent superseding cancellations.

**Replay** — Replay main A failed, B cancelled and C queued. C remains pending. Preserve A as historical failure and block landing against unverified C. A late success on B cannot clear C. A current success on C must suppress stale repair outreach.

### LAND-20

[Evidence L64-L65](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-15-core-simplification-handoff/evidence/transcripts-and-incidents-to-2026-12-15.md#L64-L65) · Owner [V1-34-C](../reviews/27-39.md#v1-34-c) · Affected [V1-06-C](../reviews/01-13.md#v1-06-c) [V1-08-A](../reviews/01-13.md#v1-08-a)

An automatically filed main repair contained inaccurate last-green and reproduction details.

**Replay** — Provide an incomplete main history and a reproduction from another head. Report last-green as unknown and omit the unrelated reproduction. Link the current matching run to the existing repair owner, then replay and require no second outreach.

### LAND-21

[Evidence L150-L154](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-15-core-simplification-handoff/evidence/operator-experience-and-workarounds.md#L150-L154) · Owner [V1-34-A](../reviews/27-39.md#v1-34-a) · Affected [V1-10-C](../reviews/01-13.md#v1-10-c) [V1-19-B](../reviews/14-26.md#v1-19-b)

CLI check exit codes stalled waiters and echoed script text produced spurious failure matches.

**Replay** — Simulate a pending CLI result with an echoed failure phrase and no failed job. Bound the wait and inspect structured current-attempt checks. Pending remains unresolved. A missing provider read cannot trigger an automatic repair or consume a retry.

### LAND-22

[Evidence L152-L155](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-15-core-simplification-handoff/evidence/operator-experience-and-workarounds.md#L152-L155) · Owner [V1-11-B](../reviews/01-13.md#v1-11-b) · Affected [V1-09-B](../reviews/01-13.md#v1-09-b)

Disabling auto-merge could leave a PR queued. A protected-branch refusal could also conceal an existing entry.

**Replay** — Simulate an ambiguous queue response followed by a native entry for the same operation and reviewed head. Reconcile its identity before retry. A different head stays uncertain. Neither a local toggle nor refusal text authorizes a direct merge or replacement attempt.

### LAND-23

[Evidence L45-L47](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/merge-policy/dynamic-queue.md#L45-L47) · Owner [V1-05-B](../reviews/01-13.md#v1-05-b) · Affected [V1-33-A](../reviews/27-39.md#v1-33-a) [V1-61-C](../reviews/53-65.md#v1-61-c) [V1-62-A](../reviews/53-65.md#v1-62-a)

All three landings after a queue setting change used runs created earlier. Attributing those landings to the new settings would manufacture a gain.

**Replay** — Replay three post-switch landings from pre-switch builds and two unfinished new runs. Keep creation cohort and actual build identity separate from landing time. Preserve censored outcomes and withhold a tuning recommendation based on the raw post-switch rate.

### LAND-24

[Evidence L45-L51](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/merge-policy/dynamic-queue.md#L45-L51) · Owner [V1-11-C](../reviews/01-13.md#v1-11-c) · Affected [V1-32-B](../reviews/27-39.md#v1-32-b) [V1-09-C](../reviews/01-13.md#v1-09-c)

A failed queue tip coincided with landing under a successful descendant. Empty membership arrays made exclusive attribution unprovable.

**Replay** — Supply a failed prefix, a passing descendant and an empty Actions membership list. Require independent PR association and target reachability before confirming either result. A matching timestamp alone leaves delivery unverified and the ticket Active. Count a verified constituent once.

### LAND-25

[Evidence L68-L72](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-15-core-simplification-handoff/evidence/operator-experience-and-workarounds.md#L68-L72) · Owner [V1-14-C](../reviews/14-26.md#v1-14-c) · Affected [V1-10-C](../reviews/01-13.md#v1-10-c) [V1-11-A](../reviews/01-13.md#v1-11-a)

An approval workaround ignored failures in two named checks. Copying that behavior into a generic client could bypass required project checks.

**Replay** — Replay approval at a pinned head with a failing mandatory body check, a passing optional test and an older green check of the same name. Require the current failure to block admission. A corrected body alone cannot release it until the required check passes.

### LAND-26

[Evidence L41-L41](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-03-aiur-retrospective/voice-handoff.md#L41-L41) · Owner [V1-11-D](../reviews/01-13.md#v1-11-d) · Affected [V1-34-B](../reviews/27-39.md#v1-34-b) [V1-06-A](../reviews/01-13.md#v1-06-a) [V1-10-C](../reviews/01-13.md#v1-10-c) [V1-03-C](../reviews/01-13.md#v1-03-c)

The retrospective recommended preserving failed-batch bisection. A failed merge group alone cannot identify one faulty PR. Treating every member as faulty risks unnecessary rework.

**Replay** — Replay a failing ordered group ABCD with a passing base. Reproduce the same failure on CD and C alone. Preserve A, B and D in order for fresh validation. Repeat with a red base, lost runner, intermittent result and revoked writer. Permit no automatic removal or merge.
