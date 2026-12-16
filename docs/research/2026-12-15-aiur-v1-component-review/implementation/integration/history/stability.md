# Reliability, restart and fleet operation

[Review index](../README.md) · [Coordination](../COORDINATION.md) · [Viewer budget](../BUDGET.md)

Each entry translates historical evidence into a proposed test. The owner proves its part once. Consumers inject the documented condition at their own boundary. These are overlapping cases, including proposals and preservation tests. Counts cannot establish incident frequency or successful remediation.

### STAB-01

[Evidence L9-L12](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-03-aiur-retrospective/03-daemon-stability.md#L9-L12) · Owner [V1-17-B](../reviews/14-26.md#v1-17-b) · Affected [V1-02-C](../reviews/01-13.md#v1-02-c) [V1-09-B](../reviews/01-13.md#v1-09-b) [V1-30-A](../reviews/27-39.md#v1-30-a) [V1-37-D](../reviews/27-39.md#v1-37-d)

Cold polling about 130 tickets after restart left dispatch idle for 20 to 26 minutes in historical reports. Those times are build-specific.

**Replay** — Interrupt a paged catch-up over 130 synthetic tickets. Resume from the last complete checkpoint under the same API budget. Reconcile existing attempts before placement. Keep tasks with missing facts ineligible while permitting fully verified independent work. Measure API calls and time to first eligible dispatch.

### STAB-02

[Evidence L13-L13](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-03-aiur-retrospective/03-daemon-stability.md#L13-L13) · Owner [V1-57-A](../reviews/53-65.md#v1-57-a) · Affected [V1-11-C](../reviews/01-13.md#v1-11-c) [V1-43-D](../reviews/40-52.md#v1-43-d) [V1-77-A](../reviews/66-78.md#v1-77-a)

Merged changes accumulated without reaching the running build. One deployment lagged by 18 commits.

**Replay** — Provide a confirmed merge and matching registry receipts for build B while the selected target still serves A. Report landing and publication separately, hold deployment verification and reject adoption credit until the intended route serves B and passes its probe.

### STAB-03

[Evidence L17-L20](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-03-aiur-retrospective/03-daemon-stability.md#L17-L20) · Owner [V1-37-D](../reviews/27-39.md#v1-37-d) · Affected [V1-31-C](../reviews/27-39.md#v1-31-c) [V1-36-D](../reviews/27-39.md#v1-36-d) [V1-30-D](../reviews/27-39.md#v1-30-d)

The retrospective counted 168 unresponsive alerts and 76 stalled wake alerts in about four days. Blocking work on one orchestrator could delay unrelated tickets.

**Replay** — Stall one project's telemetry sink and simulate a stopped Executor. Saturate the declared capture bound. Confirm a dropped observation, an unresolved case still available to a human and one authorized dispatch in a second project before the stalled write completes.

### STAB-04

[Evidence L24-L26](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-03-aiur-retrospective/03-daemon-stability.md#L24-L26) · Owner [V1-37-B](../reviews/27-39.md#v1-37-b) · Affected [V1-21-A](../reviews/14-26.md#v1-21-a) [V1-38-B](../reviews/27-39.md#v1-38-b)

Invalid live configuration and settings introduced ahead of a compatible build crashed the orchestrator twice.

**Replay** — Submit an out-of-range setting followed by a key unknown to the running component. Reject both reloads without advancing the applied revision. Confirm the last valid settings locally and exercise an authorized pause via the gateway. An unrelated disabled component's settings remain inert.

### STAB-05

[Evidence L27-L27](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-03-aiur-retrospective/03-daemon-stability.md#L27-L27) · Owner [V1-32-A](../reviews/27-39.md#v1-32-a) · Affected [V1-31-A](../reviews/27-39.md#v1-31-a) [V1-03-D](../reviews/01-13.md#v1-03-d) [V1-09-B](../reviews/01-13.md#v1-09-b)

A boot-time conversion of an unknown timestamp crashed the deployment and left eleven claims requiring manual repair.

**Replay** — Replay eleven claimed attempts with a missing event timestamp. Return unknown age for that event, preserve the claim identities and reconcile by key. A missing receipt must never grant a replacement launch or require rewriting tracker labels.

### STAB-06

[Evidence L28-L28](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-03-aiur-retrospective/03-daemon-stability.md#L28-L28) · Owner [V1-04-B](../reviews/01-13.md#v1-04-b) · Affected [V1-29-A](../reviews/27-39.md#v1-29-a) [V1-30-A](../reviews/27-39.md#v1-30-a) [V1-57-C](../reviews/53-65.md#v1-57-c)

An expanded reason value broke queue and orchestration consumers. The failing build reached both machines, with about three hours of lost dispatch reported on one.

**Replay** — Replay an added optional reason field and an incompatible required reason shape through old consumers. Accept the additive case. Reject incompatible input before dispatch without crashing. Simulate a failed canary, verify rollback on its host and leave the second host untouched.

### STAB-07

[Evidence L34-L36](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-03-aiur-retrospective/03-daemon-stability.md#L34-L36) · Owner [V1-28-D](../reviews/27-39.md#v1-28-d) · Affected [V1-09-A](../reviews/01-13.md#v1-09-a) [V1-13-C](../reviews/01-13.md#v1-13-c) [V1-30-D](../reviews/27-39.md#v1-30-d) [V1-35-A](../reviews/27-39.md#v1-35-a)

Paused tickets occupied all available slots while 163 tickets waited. Thousands of repeated no-slot messages accompanied the stall.

**Replay** — Fill a simulated host, pause the assigned tickets and confirm all but one worker tree stopped. Release only confirmed grants, schedule unrelated eligible work and retain the last grant until cleanup. Replaying identical capacity alarms must preserve one incident.

### STAB-08

[Evidence L37-L37](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-03-aiur-retrospective/03-daemon-stability.md#L37-L37) · Owner [V1-36-D](../reviews/27-39.md#v1-36-d) · Affected [V1-14-C](../reviews/14-26.md#v1-14-c) [V1-09-A](../reviews/01-13.md#v1-09-a) [V1-28-D](../reviews/27-39.md#v1-28-d)

Eight PRs waiting for review coincided with a drop to one active worker. A missing reviewer could delay substantial unrelated work.

**Replay** — Queue eight pending mandatory reviews with corresponding Requests and no running workers. Stop the Executor and reopen the inbox as an authorized human. Each pending Request appears once. Keep review requirements intact, refuse premature closure and make confirmed unused capacity available to other tasks.

### STAB-09

[Evidence L41-L41](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-03-aiur-retrospective/03-daemon-stability.md#L41-L41) · Owner [V1-24-A](../reviews/14-26.md#v1-24-a) · Affected [V1-23-A](../reviews/14-26.md#v1-23-a) [V1-09-A](../reviews/01-13.md#v1-09-a) [V1-30-A](../reviews/27-39.md#v1-30-a)

One provider exhausted its multi-day allowance and another reached its session limit. All twelve tickets entered an error disposition.

**Replay** — Give twelve ready tasks two exhausted routes with distinct reset windows. Require explicit exclusions, zero launches and no new lifecycle state. Advance the clock without a fresh meter and continue withholding admission. Restore only the independently confirmed funded route.

### STAB-10

[Evidence L42-L45](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-03-aiur-retrospective/03-daemon-stability.md#L42-L45) · Owner [V1-25-B](../reviews/14-26.md#v1-25-b) · Affected [V1-19-B](../reviews/14-26.md#v1-19-b) [V1-23-B](../reviews/14-26.md#v1-23-b) [V1-24-D](../reviews/14-26.md#v1-24-d) [V1-01-A](../reviews/01-13.md#v1-01-a)

Three concurrent research workflows exhausted a shared short-window quota. In another incident both machines lost the same provider windows.

**Replay** — Simulate three workflows producing 550 child proposals across two aliases of one account with ten units left. Request one unit per child. Admit at most ten, preserve independent account availability and reconcile lost replies without double reservation or a paid fallback.

### STAB-11

[Evidence L50-L51](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-03-aiur-retrospective/03-daemon-stability.md#L50-L51) · Owner [V1-28-C](../reviews/27-39.md#v1-28-c) · Affected [V1-37-C](../reviews/27-39.md#v1-37-c) [V1-78-A](../reviews/66-78.md#v1-78-a) [V1-27-B](../reviews/27-39.md#v1-27-b)

Background agents bypassed capacity controls on a loaded host. Separately, two daemons committed 48 GiB on a 31 GiB machine.

**Replay** — Race simulated background tasks, two local instances and a seed builder against 31 GiB of initial headroom. Require one host ledger or equivalent native admission. Three simultaneous 16 GiB requests can hold only one grant before release. A missing admission owner cannot increase capacity.

### STAB-12

[Evidence L52-L52](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-03-aiur-retrospective/03-daemon-stability.md#L52-L52) · Owner [V1-03-D](../reviews/01-13.md#v1-03-d) · Affected [V1-01-D](../reviews/01-13.md#v1-01-d) [V1-09-B](../reviews/01-13.md#v1-09-b) [V1-39-D](../reviews/27-39.md#v1-39-d)

A host crash left the daemon down for days. Recovery that depends on the original process cannot resolve long outages.

**Replay** — Remove A and its disk after launch acceptance. Use a clean B to recover the generation, launch intent and confirmed start from surviving authority. Retain uncertainty if the outcome cannot be established. Preserve unrelated work and issue no duplicate start from an offline status.

### STAB-13

[Evidence L53-L53](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-03-aiur-retrospective/03-daemon-stability.md#L53-L53) · Owner [V1-13-C](../reviews/01-13.md#v1-13-c) · Affected [V1-01-C](../reviews/01-13.md#v1-01-c) [V1-28-D](../reviews/27-39.md#v1-28-d)

Synthetic load generated by agents overwhelmed the host. Stopping a parent alone can leave resource-consuming helpers behind.

**Replay** — Use a simulated process tree with 83 helpers and no generated CPU load. Cancel the parent twice. Withhold slot reuse until the host confirms every descendant stopped. Record one release and leave a neighboring worker unaffected.

### STAB-14

[Evidence L54-L54](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-03-aiur-retrospective/03-daemon-stability.md#L54-L54) · Owner [V1-28-B](../reviews/27-39.md#v1-28-b) · Affected [V1-26-C](../reviews/14-26.md#v1-26-c) [V1-27-B](../reviews/27-39.md#v1-27-b) [V1-30-A](../reviews/27-39.md#v1-30-a)

Disk pressure at 97 percent stopped both fleets while retention was disabled.

**Replay** — Simulate 3 GiB free on the checkout volume with a 4 GiB request. Hold setup and seed publication. Keep dirty or unverified workspaces untouched. Place compatible work elsewhere and reconsider the original host only after a fresh sufficient disk reading.

### STAB-15

[Evidence L9-L11](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-03-aiur-retrospective/09-multi-machine.md#L9-L11) · Owner [V1-09-C](../reviews/01-13.md#v1-09-c) · Affected [V1-07-B](../reviews/01-13.md#v1-07-b) [V1-03-C](../reviews/01-13.md#v1-03-c) [V1-11-C](../reviews/01-13.md#v1-11-c)

Duplicating lifecycle labels per machine allowed a merge handler to write completion under the wrong machine's namespace.

**Replay** — Replay an old merge after a ticket changes owner and reopens. Reject the old generation even for an identical ticket number. Apply a verified final closure conditionally to the current repository and generation only. Leave the other repository untouched and create no machine-specific lifecycle label.

### STAB-16

[Evidence L10-L10](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-03-aiur-retrospective/09-multi-machine.md#L10-L10) · Owner [V1-08-D](../reviews/01-13.md#v1-08-d) · Affected [V1-03-A](../reviews/01-13.md#v1-03-a) [V1-40-B](../reviews/40-52.md#v1-40-b) [V1-09-B](../reviews/01-13.md#v1-09-b)

Two machines proposed duplicate quarantine work and nearly opened a duplicate PR. Concurrent changes also conflicted on shared literals.

**Replay** — Submit two differently titled repairs for the same failing check and revision. Refresh scoped matches under one work key and reuse the existing repair or PR. Supply a declared conflict over the same literal to the planner. Preserve that conflict without silently consolidating distinct requirements.

### STAB-17

[Evidence L10-L10](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-03-aiur-retrospective/09-multi-machine.md#L10-L10) · Owner [V1-03-B](../reviews/01-13.md#v1-03-b) · Affected [V1-30-B](../reviews/27-39.md#v1-30-b) [V1-25-D](../reviews/14-26.md#v1-25-d) [V1-39-B](../reviews/27-39.md#v1-39-b)

One machine sat idle while another held the work. Spare machine capacity alone cannot transfer ownership.

**Replay** — Give B spare capacity while A holds a current claim. Place other funded work without preempting A. After an authorized handback and confirmed stop, require a new generation before B can resume. Verify a late renewal loses and capacity borrowing never transfers provider entitlement.

### STAB-18

[Evidence L12-L12](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-03-aiur-retrospective/09-multi-machine.md#L12-L12) · Owner [V1-02-C](../reviews/01-13.md#v1-02-c) · Affected [V1-17-B](../reviews/14-26.md#v1-17-b) [V1-34-A](../reviews/27-39.md#v1-34-a) [V1-39-D](../reviews/27-39.md#v1-39-d)

A burst on one machine could consume the shared GitHub allowance and stop the other machine's work.

**Replay** — Give a catch-up sweep and a CI reader on separate machines the same last API unit. Admit at most one request, preserve the loser's cursor and expose a dated gap. Repainting fleet rows consumes no additional API budget. A separate allowance remains independent.

### STAB-19

[Evidence L23-L36](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/MPG-701-evidence.md#L23-L36) · Owner [V1-77-D](../reviews/66-78.md#v1-77-d) · Affected [V1-38-D](../reviews/27-39.md#v1-38-d) [V1-39-D](../reviews/27-39.md#v1-39-d) [V1-37-D](../reviews/27-39.md#v1-37-d) [V1-03-A](../reviews/01-13.md#v1-03-a)

The multi-gateway checklist lacked live coverage of simultaneous dispatch, partitions, remote pauses and dashboard behavior. One uncontrolled handoff could not establish general restart performance.

**Replay** — Submit two local instances, a loopback timeout and one historical handoff as evidence for a two-machine release. Keep live cases unverified. Require distinct authorized hosts, actual dispatch, partition and recovery observations against the selected build before claiming fleet readiness.

### STAB-20

[Evidence L38-L42](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/MPG-701-evidence.md#L38-L42) · Owner [V1-45-C](../reviews/40-52.md#v1-45-c) · Affected [V1-38-A](../reviews/27-39.md#v1-38-a) [V1-77-C](../reviews/66-78.md#v1-77-c)

The status command printed valid JSON but the launcher returned failure. The inconsistency broke both local and remote proof checks.

**Replay** — Compare direct, local CLI and gateway-backed status fixtures. Successful reads emit one parseable result and exit zero. A denied read emits a typed failure and a nonzero status. Reject a run with valid JSON and the wrong exit code as a parity failure.

### STAB-21

[Evidence L66-L74](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/MPG-209.md#L66-L74) · Owner [V1-38-A](../reviews/27-39.md#v1-38-a) · Affected [V1-39-C](../reviews/27-39.md#v1-39-c) [V1-48-B](../reviews/40-52.md#v1-48-b)

Gateway research identified the risk that one dead peer could stall an entire status table. It specified independent deadlines and explicit gaps.

**Replay** — Connect two mutually registered fake gateways and stall one. Bound each destination read, prohibit nested fleet queries and render available local rows without waiting for another refresh. Show age or unknown for the missing source. Repaint twenty times without another remote request.

### STAB-22

[Evidence L264-L267](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/MPG-304.md#L264-L267) · Owner [V1-37-A](../reviews/27-39.md#v1-37-a) · Affected [V1-32-C](../reviews/27-39.md#v1-32-c) [V1-39-A](../reviews/27-39.md#v1-39-a) [V1-48-C](../reviews/40-52.md#v1-48-c)

The project isolation study identified readers without inherited project context that could select the wrong snapshot or no snapshot.

**Replay** — Deliver a late snapshot callback without context after switching from project A to B. Both have ticket 42. Require an explicit scoped identity, discard the ambiguous update and prevent A's checkpoint or actions from appearing in B's view.

### STAB-23

[Evidence L67-L67](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-15-core-simplification-handoff/evidence/transcripts-and-incidents-to-2026-12-15.md#L67-L67) · Owner [V1-37-B](../reviews/27-39.md#v1-37-b) · Affected [V1-03-A](../reviews/01-13.md#v1-03-a) [V1-30-D](../reviews/27-39.md#v1-30-d) [V1-38-C](../reviews/27-39.md#v1-38-c) [V1-31-C](../reviews/27-39.md#v1-31-c)

A paused daemon consumed substantial resources. Separately a reported unexpected resume coincided with duplicate writers and control timeouts. The cause was unresolved.

**Replay** — Replay duplicate pause calls and a stale resume under a blocked capture sink. Restart the selected project while another instance competes for the ticket. Preserve the pause, admit no new child under it and reconcile the original receipt. Measure idle CPU and memory against the paused baseline.

### STAB-24

[Evidence L68-L68](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-15-core-simplification-handoff/evidence/transcripts-and-incidents-to-2026-12-15.md#L68-L68) · Owner [V1-28-A](../reviews/27-39.md#v1-28-a) · Affected [V1-30-A](../reviews/27-39.md#v1-30-a) [V1-35-A](../reviews/27-39.md#v1-35-a) [V1-39-C](../reviews/27-39.md#v1-39-c)

A reported lack of host pressure samples and fallback readings prevented authorized work from starting for 25 minutes.

**Replay** — Remove both pressure sources from one host. Report unknown capacity, exclude only affected placements and group repeated signals into one unresolved episode. Give a second qualified host fresh readings. Require eligible work to remain selectable there without disabling the first host's limits.

### STAB-25

[Evidence L69-L69](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-15-core-simplification-handoff/evidence/transcripts-and-incidents-to-2026-12-15.md#L69-L69) · Owner [V1-24-B](../reviews/14-26.md#v1-24-b) · Affected [V1-23-B](../reviews/14-26.md#v1-23-b) [V1-01-C](../reviews/01-13.md#v1-01-c) [V1-25-D](../reviews/14-26.md#v1-25-d)

Repeated provider session starts reportedly timed out despite successful direct execution. The usage probe also failed, leaving stale metering. The root cause was unconfirmed.

**Replay** — Simulate a start timeout and failed meter refresh. Keep the prior reading stale and distinguish route health from quota. Query the original attempt before changing routes. A successful independent direct probe cannot clear uncertain spend, confirm the prior launch or authorize a second start.
