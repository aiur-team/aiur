# Manual work, automation and evidence

[Review index](../README.md) · [Coordination](../COORDINATION.md) · [Viewer budget](../BUDGET.md)

Each entry translates historical evidence into a proposed test. The owner proves its part once. Consumers inject the documented condition at their own boundary. These are overlapping cases, including proposals and preservation tests. Counts cannot establish incident frequency or successful remediation.

### OPS-01

[Evidence L18-L25](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-15-core-simplification-handoff/evidence/operator-experience-and-workarounds.md#L18-L25) · Owner [V1-01-D](../reviews/01-13.md#v1-01-d) · Affected [V1-05-B](../reviews/01-13.md#v1-05-b) [V1-77-B](../reviews/66-78.md#v1-77-b)

Direct delegation replaced orchestration for 108 runs over four days. Prompt files and repeated worker rules made it hard to isolate what Aiur contributed to a single job.

**Replay** — Run the same one-file fixture directly and through the packed adapter without a tracker, daemon or Executor. Stop the caller after launch. Recover the original output once, verify its contents and record served build, elapsed time and any manual steps for both paths.

### OPS-02

[Evidence L56-L60](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-15-core-simplification-handoff/evidence/operator-experience-and-workarounds.md#L56-L60) · Owner [V1-01-B](../reviews/01-13.md#v1-01-b) · Affected [V1-13-D](../reviews/01-13.md#v1-13-d) [V1-41-D](../reviews/40-52.md#v1-41-d)

Remote shells could not find the agent executable. Wrapper scripts patched the environment, and per-worker rules repeated setup that differed across workspaces.

**Replay** — In an isolated remote-shell fixture with the correct role installed but its required executable absent, report unsupported before any worker turn. Restore the tool, change the required guide and require the new delivery acknowledgment before proceeding.

### OPS-03

[Evidence L250-L254](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-15-core-simplification-handoff/evidence/operator-experience-and-workarounds.md#L250-L254) · Owner [V1-03-C](../reviews/01-13.md#v1-03-c) · Affected [V1-30-D](../reviews/27-39.md#v1-30-d) [V1-39-D](../reviews/27-39.md#v1-39-d) [V1-78-A](../reviews/66-78.md#v1-78-a)

Multiple machines coordinated lane claims through messages and time-limited comments. A delayed worker could retain a stale understanding of who could write.

**Replay** — Race an Executor delegation and a scheduler for the same repository and work key. Allow one start. Transfer ownership while the old worker is suspended. Reconnect a fresh fleet viewer, show the new generation and reject the first worker’s publication despite its earlier chat claim.

### OPS-04

[Evidence L255-L260](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-15-core-simplification-handoff/evidence/operator-experience-and-workarounds.md#L255-L260) · Owner [V1-49-D](../reviews/40-52.md#v1-49-d) · Affected [V1-36-C](../reviews/27-39.md#v1-36-c) [V1-50-A](../reviews/40-52.md#v1-50-a) [V1-43-B](../reviews/40-52.md#v1-43-b)

Listeners expired after 30 minutes and required repeated manual renewal. Missing or incompatible chat tooling also interrupted observation.

**Replay** — Expire a listener and restart with an unavailable client package. Distinguish a registry timeout from confirmed absence. Show a gap in unread coverage and issue no wake. Restore a compatible client with the original account and reconcile overlapping history without counting a forwarded message twice.

### OPS-05

[Evidence L30-L32](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-03-aiur-retrospective/08-executor-interventions.md#L30-L32) · Owner [V1-78-C](../reviews/66-78.md#v1-78-c) · Affected [V1-14-C](../reviews/14-26.md#v1-14-c) [V1-11-A](../reviews/01-13.md#v1-11-a) [V1-33-C](../reviews/27-39.md#v1-33-c)

Eight reviews waiting on the Executor coincided with worker utilization dropping from ten of ten to one of nine. Manual review became a bottleneck.

**Replay** — Stop the coordinator with eight review candidates and unrelated eligible work. Continue permitted verification. Hold candidates requiring independent approval, admit only those satisfying current rules and measure idle slots against fresh eligible work. Missing queue observations must yield incomplete coverage.

### OPS-06

[Evidence L194-L200](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-15-core-simplification-handoff/evidence/operator-experience-and-workarounds.md#L194-L200) · Owner [V1-36-D](../reviews/27-39.md#v1-36-d) · Affected [V1-15-D](../reviews/14-26.md#v1-15-d) [V1-19-D](../reviews/14-26.md#v1-19-d)

Lost wake events forced manual review sweeps. A blocking user prompt could stall the whole loop even when only one step required an answer.

**Replay** — Open a required Request while observers are disconnected. Reconnect two clients after the notification gap. Show the unresolved Request once and keep independent work moving. A stale answer leaves the step blocked. Let only the current authorized Command release it once.

### OPS-07

[Evidence L261-L263](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-15-core-simplification-handoff/evidence/operator-experience-and-workarounds.md#L261-L263) · Owner [V1-50-D](../reviews/40-52.md#v1-50-d) · Affected [V1-20-C](../reviews/14-26.md#v1-20-c) [V1-49-B](../reviews/40-52.md#v1-49-b)

Native messages sometimes failed or lacked delivery confirmation. Switching channels without a receipt risked duplicate instructions.

**Replay** — Simulate a lost native acknowledgment after acceptance. A replacement client must look up the original message before using a bridge. A different account sees no backlog. A matching receipt suppresses a second channel post. Missing lookup leaves delivery uncertain.

### OPS-08

[Evidence L307-L310](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-15-core-simplification-handoff/evidence/operator-experience-and-workarounds.md#L307-L310) · Owner [V1-50-C](../reviews/40-52.md#v1-50-c) · Affected [V1-20-A](../reviews/14-26.md#v1-20-a) [V1-01-C](../reviews/01-13.md#v1-01-c) [V1-21-C](../reviews/14-26.md#v1-21-c)

A running worker could not receive updated instructions. Restarting it manually required transferring configuration and risked repeating work.

**Replay** — Give a live worker a new configuration revision through a route lacking mid-turn delivery. Report the missing capability and keep the prior confirmed revision. A queued notice alone cannot establish consumption. Recover the original attempt before considering replacement and start nothing on unknown liveness.

### OPS-09

[Evidence L56-L59](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-03-aiur-retrospective/08-executor-interventions.md#L56-L59) · Owner [V1-35-A](../reviews/27-39.md#v1-35-a) · Affected [V1-36-A](../reviews/27-39.md#v1-36-a) [V1-06-C](../reviews/01-13.md#v1-06-c) [V1-10-D](../reviews/01-13.md#v1-10-d)

Thousands of alerts competed with actionable cases. PR snapshots up to 69 hours old and an unavailable watcher sent operators back to manual conflict checks.

**Replay** — Replay 200 identical queue failures from four runs alongside an unavailable branch watcher and old PR evidence. Expect one incident with four affected runs, a visible source gap and no current branch pass. A changed PR head invalidates the historical evidence independently.

### OPS-10

[Evidence L264-L268](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-15-core-simplification-handoff/evidence/operator-experience-and-workarounds.md#L264-L268) · Owner [V1-08-B](../reviews/01-13.md#v1-08-b) · Affected [V1-07-D](../reviews/01-13.md#v1-07-d) [V1-45-B](../reviews/40-52.md#v1-45-b) [V1-37-A](../reviews/27-39.md#v1-37-a)

Ticket creation used the runtime checkout’s repository when the intended project lacked a running instance. An unrelated project briefly gained work during a freeze.

**Replay** — Select repository A from checkout B with only B running. Preserve A through CLI, intake and tracker validation. Allow an explicitly supported standalone A path. If the destination cannot be proved, refuse the edit without redirecting to B or starting either runtime.

### OPS-11

[Evidence L269-L277](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-15-core-simplification-handoff/evidence/operator-experience-and-workarounds.md#L269-L277) · Owner [V1-45-B](../reviews/40-52.md#v1-45-b) · Affected [V1-08-B](../reviews/01-13.md#v1-08-b) [V1-65-C](../reviews/53-65.md#v1-65-c)

Operator commands encountered policy refusals and nested-terminal startup errors. A routine read or intake check required manual troubleshooting before the operator could proceed.

**Replay** — Run a declared saved-file read inside an existing terminal session with no daemon. Expect one local reader, the original shell and no startup. Then submit an intake fixture rejected by policy. Return the owner’s reason, perform zero edits and never try another transport to evade the refusal.

### OPS-12

[Evidence L96-L100](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-15-core-simplification-handoff/evidence/operator-experience-and-workarounds.md#L96-L100) · Owner [V1-08-D](../reviews/01-13.md#v1-08-d) · Affected [V1-07-D](../reviews/01-13.md#v1-07-d) [V1-35-A](../reviews/27-39.md#v1-35-a)

Agents filed tickets with unexpected bodies. Operators added readback scripts and maintained separate incident intake records across machines.

**Replay** — Submit the same incident from two hosts. Map both to one scoped proposal. Simulate a write acknowledgment followed by a mismatched body on readback. Leave the original scope unresolved and inspect the existing target before any retry. Never count an unverified creation as successful.

### OPS-13

[Evidence L297-L301](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-15-core-simplification-handoff/evidence/operator-experience-and-workarounds.md#L297-L301) · Owner [V1-14-C](../reviews/14-26.md#v1-14-c) · Affected [V1-35-C](../reviews/27-39.md#v1-35-c) [V1-36-A](../reviews/27-39.md#v1-36-a) [V1-11-A](../reviews/01-13.md#v1-11-a)

A PR authored by the reviewing identity could not meet independent approval requirements. Repeated bot comments added noise while the work had to be resubmitted.

**Replay** — Replay 30 observations of an author-only approval on one protected head. Require an independent reviewer, zero landing admissions and one unresolved inbox case with one opening notice. A matching notice receipt after restart must not produce another post.

### OPS-14

[Evidence L68-L76](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-15-core-simplification-handoff/evidence/operator-experience-and-workarounds.md#L68-L76) · Owner [V1-11-A](../reviews/01-13.md#v1-11-a) · Affected [V1-14-C](../reviews/14-26.md#v1-14-c) [V1-10-D](../reviews/01-13.md#v1-10-d) [V1-09-B](../reviews/01-13.md#v1-09-b)

Worker pushes, changed bases and stale merge references forced manual branch updates and repeated approvals. Prior green checks could refer to the wrong revision.

**Replay** — Approve head A against base X. Advance the base to Y, then replace the head with B while collecting evidence. Require fresh target evidence and review for B. Preserve unresolved changes after a base-only update. Admit nothing using A’s checks or approval.

### OPS-15

[Evidence L281-L284](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-15-core-simplification-handoff/evidence/operator-experience-and-workarounds.md#L281-L284) · Owner [V1-10-C](../reviews/01-13.md#v1-10-c) · Affected [V1-11-A](../reviews/01-13.md#v1-11-a) [V1-34-A](../reviews/27-39.md#v1-34-a)

Editing a PR description did not refresh its required check. Operators reopened changes manually to trigger a new result.

**Replay** — Run the operator’s read-only diagnosis on a red description check. Change the body without rerunning checks. Keep admission blocked and cite the latest producer and attempt. A similarly named green result from another workflow cannot substitute. The diagnosis must never close and reopen a PR.

### OPS-16

[Evidence L142-L149](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-15-core-simplification-handoff/evidence/operator-experience-and-workarounds.md#L142-L149) · Owner [V1-34-B](../reviews/27-39.md#v1-34-b) · Affected [V1-06-A](../reviews/01-13.md#v1-06-a) [V1-10-C](../reviews/01-13.md#v1-10-c) [V1-11-A](../reviews/01-13.md#v1-11-a)

Batched rebases saturated CI for an hour. A failed merge group could reflect main, a candidate or a separate intermittent failure.

**Replay** — Supply one failed group with an intermittent job and a distinct required failure also present on main. Preserve both causes and identify the relevant revisions. Truncated evidence cannot establish a flake. Issue no batch reruns or landing admissions while required checks remain unresolved.

### OPS-17

[Evidence L37-L39](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-03-aiur-retrospective/08-executor-interventions.md#L37-L39) · Owner [V1-11-D](../reviews/01-13.md#v1-11-d) · Affected [V1-10-C](../reviews/01-13.md#v1-10-c) [V1-09-C](../reviews/01-13.md#v1-09-c)

Two manual queue removals cancelled 15 merge-group runs. Repairing one candidate disrupted unrelated work.

**Replay** — Lose an enqueue reply with two candidates in the queue. A new client finds the original entry without removing or resubmitting either candidate. A cancelled group run and no target evidence leave closure unconfirmed. Recheck the next candidate against the current base.

### OPS-18

[Evidence L285-L296](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-15-core-simplification-handoff/evidence/operator-experience-and-workarounds.md#L285-L296) · Owner [V1-11-B](../reviews/01-13.md#v1-11-b) · Affected [V1-06-B](../reviews/01-13.md#v1-06-b) [V1-14-C](../reviews/14-26.md#v1-14-c) [V1-09-C](../reviews/01-13.md#v1-09-c)

A merge with failing checks broke two browser tests and blocked later work. Multiple landing scripts competed where the native queue was unavailable.

**Replay** — Replay a repository lacking a protected queue with a failing required check and two proposed merge callers. Refuse landing. Keep the affected ticket open and surface the failing branch revision. Even after checks recover, an unsupported target must never fall back to an unprotected merge.

### OPS-19

[Evidence L26-L30](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-03-aiur-retrospective/08-executor-interventions.md#L26-L30) · Owner [V1-09-B](../reviews/01-13.md#v1-09-b) · Affected [V1-03-B](../reviews/01-13.md#v1-03-b) [V1-01-C](../reviews/01-13.md#v1-01-c) [V1-39-B](../reviews/27-39.md#v1-39-b)

A boot crash stranded eleven claims. Operators had to inspect work and repair tracker state manually before progress resumed.

**Replay** — Remove a worker machine with one open PR and an unresolved attempt. From a cold client reconcile the current claim and original attempt. Missing evidence cannot release the claim. After verified expiry and confirmed worker exit, preserve the PR and request review once without launching a replacement.

### OPS-20

[Evidence L179-L188](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-15-core-simplification-handoff/evidence/operator-experience-and-workarounds.md#L179-L188) · Owner [V1-09-A](../reviews/01-13.md#v1-09-a) · Affected [V1-07-B](../reviews/01-13.md#v1-07-b) [V1-40-B](../reviews/40-52.md#v1-40-b) [V1-58-A](../reviews/53-65.md#v1-58-a)

Label edits left tickets invisible, while cached dependencies and priority chains blocked work. A missing status label looked like deliberate parking.

**Replay** — Read a native open issue without workflow labels. Show Open and keep a soft ordering hint separate from a hard prerequisite. Incomplete dependency evidence means readiness unknown. Add manual pause and blocker labels, then clear only the blocker. Preserve Paused and forbid dispatch.

### OPS-21

[Evidence L36-L37](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-03-aiur-retrospective/08-executor-interventions.md#L36-L37) · Owner [V1-28-D](../reviews/27-39.md#v1-28-d) · Affected [V1-13-C](../reviews/01-13.md#v1-13-c) [V1-30-D](../reviews/27-39.md#v1-30-d) [V1-33-C](../reviews/27-39.md#v1-33-c) [V1-78-A](../reviews/66-78.md#v1-78-a)

Pausing 24 tickets held all ten worker slots for about an hour. Unmanaged background agents also exhausted an already loaded host.

**Replay** — Pause ten tickets and stop the Executor. Mark nine workers exited and one cleanup uncertain. After a fresh capacity sample, propose nine unrelated workers and one supervisor helper. Permit at most nine starts. Report any unused eligible slot time once, regardless of how many operators reconnect.

### OPS-22

[Evidence L114-L117](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-15-core-simplification-handoff/evidence/operator-experience-and-workarounds.md#L114-L117) · Owner [V1-28-C](../reviews/27-39.md#v1-28-c) · Affected [V1-21-B](../reviews/14-26.md#v1-21-b) [V1-30-C](../reviews/27-39.md#v1-30-c) [V1-37-D](../reviews/27-39.md#v1-37-d)

Interactive use competed with multiple daemons for CPU. Custom scripts repeatedly changed worker caps or suspended builds across projects.

**Replay** — Lower one simulated host’s capacity during concurrent requests from two projects. Reject overrides beyond the new ceiling. Share one remaining slot across both instances and keep unrelated work eligible on another qualified host. Restart one project and verify the other retains its grant.

### OPS-23

[Evidence L208-L212](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-15-core-simplification-handoff/evidence/operator-experience-and-workarounds.md#L208-L212) · Owner [V1-25-B](../reviews/14-26.md#v1-25-b) · Affected [V1-23-B](../reviews/14-26.md#v1-23-b) [V1-24-D](../reviews/14-26.md#v1-24-d) [V1-01-A](../reviews/01-13.md#v1-01-a)

Concurrent workflows exhausted a shared provider allowance. Independent workers and per-account reporting made it important to distinguish aliases from separate budgets.

**Replay** — Let a direct worker consume the last unit reserved for a shared provider account. Request a higher effort level under a second alias from another project. Show one depleted pool, no boost and zero starts below the required floor. Leave an independently funded account usable.

### OPS-24

[Evidence L170-L177](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-15-core-simplification-handoff/evidence/operator-experience-and-workarounds.md#L170-L177) · Owner [V1-37-D](../reviews/27-39.md#v1-37-d) · Affected [V1-21-C](../reviews/14-26.md#v1-21-c) [V1-39-C](../reviews/27-39.md#v1-39-c) [V1-33-C](../reviews/27-39.md#v1-33-c)

One restart interrupted dispatch for over twenty minutes. Hot reload of keys ahead of the compatible build crashed orchestration twice.

**Replay** — Apply a new setting to two projects when one runtime cannot validate it. Preserve its prior revision and pause through restart. The other project keeps progressing. A cold fleet reader distinguishes requested and confirmed versions. Measure idle capacity only during intervals with fresh queue and slot evidence.

### OPS-25

[Evidence L162-L169](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-15-core-simplification-handoff/evidence/operator-experience-and-workarounds.md#L162-L169) · Owner [V1-57-A](../reviews/53-65.md#v1-57-a) · Affected [V1-43-D](../reviews/40-52.md#v1-43-d) [V1-76-B](../reviews/66-78.md#v1-76-b) [V1-38-A](../reviews/27-39.md#v1-38-a)

A merge did not change the running artifact until rebuild. Independent launch paths and device bindings made it easy to control the previous instance.

**Replay** — Give a simulated controller a valid new package receipt but an old serving digest. Hold the rollout. Switch the target instance while a device key is pressed. Releasing the key must invoke no action. Require a fresh identity, serving digest and functional probe before reporting the new version.

### OPS-26

[Evidence L214-L221](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-15-core-simplification-handoff/evidence/operator-experience-and-workarounds.md#L214-L221) · Owner [V1-13-C](../reviews/01-13.md#v1-13-c) · Affected [V1-26-C](../reviews/14-26.md#v1-26-c) [V1-28-B](../reviews/27-39.md#v1-28-b)

Orphaned helpers consumed host capacity. Scratch exhaustion and broad cleanup could disrupt unrelated shells or remove evidence needed for recovery.

**Replay** — Exit a parent with a live helper and an uncollected output. Keep the reservation, refuse workspace removal and report pressure on the target volume. After verified process cleanup, leave borrowed or reassigned paths intact. A missing disk sample cannot justify another start.

### OPS-27

[Evidence L304-L306](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-15-core-simplification-handoff/evidence/operator-experience-and-workarounds.md#L304-L306) · Owner [V1-63-A](../reviews/53-65.md#v1-63-a) · Affected [V1-20-C](../reviews/14-26.md#v1-20-c) [V1-19-D](../reviews/14-26.md#v1-19-d)

A helper needed interactive trust approval before accessing a design artifact. Automated work stopped and the operator had to intervene.

**Replay** — Simulate a design read awaiting interactive authorization. Stop without changing accounts or sending a second helper. Keep the dependent step blocked even with an older approval. Resume only when the requested export and current authorized Command are verified.

### OPS-28

[Evidence L42-L54](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-03-aiur-retrospective/08-executor-interventions.md#L42-L54) · Owner [V1-33-D](../reviews/27-39.md#v1-33-d) · Affected [V1-31-D](../reviews/27-39.md#v1-31-d) [V1-05-C](../reviews/01-13.md#v1-05-c)

Short measurement windows showed little feature delivery despite parking other tickets. A merge count alone could not explain the time spent on intervention and repair.

**Replay** — Replay a fixed window with feature and repair merges, a mirrored retry, a manual intervention, an unfinished trial and a missing observation. Require one retry across views and explicit incomplete coverage. Keep the unfinished trial in the denominator and do not infer a speed improvement from the feature share.

### OPS-29

[Evidence L61-L74](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-03-aiur-retrospective/08-executor-interventions.md#L61-L74) · Owner [V1-19-C](../reviews/14-26.md#v1-19-c) · Affected [V1-08-A](../reviews/01-13.md#v1-08-a) [V1-09-A](../reviews/01-13.md#v1-09-a) [V1-35-B](../reviews/27-39.md#v1-35-b)

Operational fixes accumulated in notes and scripts. An automation epic appeared closed while several linked follow-ups remained open.

**Replay** — Give two reviewers the same recurring failure, an existing repair owner and an epic with an outstanding required child. Link both findings to the existing owner. Keep verification open without the next observation window. Deployment alone proves no fix, and an unfinished required child prevents successful completion.

### OPS-30

[Evidence L18-L22](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-03-aiur-retrospective/08-executor-interventions.md#L18-L22) · Owner [V1-41-D](../reviews/40-52.md#v1-41-d) · Affected [V1-42-D](../reviews/40-52.md#v1-42-d) [V1-01-B](../reviews/01-13.md#v1-01-b) [V1-55-C](../reviews/53-65.md#v1-55-c)

Operational guidance grew into extensive handoffs and frequently changing skills. A fresh operator risked following outdated instructions or missing a correction.

**Replay** — Update one client’s required guide and leave the other pinned. On a clean host, follow a superseded reference to the corrected source. Show the operation unavailable where its installed version is incompatible. An old delivery acknowledgment must not unlock a session requiring the new guide.

### OPS-31

[Evidence L124-L126](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-15-core-simplification-handoff/evidence/operator-experience-and-workarounds.md#L124-L126) · Owner [V1-31-D](../reviews/27-39.md#v1-31-d) · Affected [V1-16-C](../reviews/14-26.md#v1-16-c) [V1-33-B](../reviews/27-39.md#v1-33-b)

Measurement needed a one-off collector to copy journal records before retention removed them. A late reader risked treating a partial interval as complete.

**Replay** — Trim the retained prefix before an offline reader reconnects. Report a cursor gap, then replay an overlapping saved copy. Count each observation once. If one event is still missing, mark the affected quiet interval incomplete without changing the runner’s terminal receipt.
