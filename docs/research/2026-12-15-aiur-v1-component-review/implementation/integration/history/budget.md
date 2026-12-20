# GitHub budget and dashboard availability

[Review index](../README.md) · [Coordination](../COORDINATION.md) · [Viewer budget](../BUDGET.md)

Each entry translates historical evidence into a proposed test. The owner proves its part once. Consumers inject the documented condition at their own boundary. These are overlapping cases, including proposals and preservation tests. Counts cannot establish incident frequency or successful remediation.

### API-01

[Evidence L11-L12](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-03-aiur-retrospective/07-github-budget.md#L11-L12) · Owner [V1-17-B](../reviews/14-26.md#v1-17-b) · Affected [V1-02-C](../reviews/01-13.md#v1-02-c) [V1-09-B](../reviews/01-13.md#v1-09-b) [V1-30-A](../reviews/27-39.md#v1-30-a)

Silent webhooks led to a full poll and 4,556 of 5,000 GraphQL points spent in 22 minutes. A larger App allowance also ran dry.

**Replay** — Disable webhooks with a full backlog. Resume a paged cursor within a fixed GraphQL allowance. Do not widen the budget on account changes. Leave incomplete dependencies unknown and admit unrelated funded work.

### API-02

[Evidence #2265](https://github.com/aiur-team/aiur/issues/2265) · Owner [V1-17-A](../reviews/14-26.md#v1-17-a) · Affected [V1-02-B](../reviews/01-13.md#v1-02-b) [V1-07-B](../reviews/01-13.md#v1-07-b)

Poll and webhook pipelines bypassed the same resource store. The report estimated about 92% of GraphQL spend on bypass paths.

**Replay** — Send one resource revision by hook and overlapping sweep. Merge once. A pending stale fill cannot roll it back. Account for the one scheduled reconciliation, including all conditional attempts.

### API-03

[Evidence L14](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-03-aiur-retrospective/07-github-budget.md#L14) · Owner [V1-02-C](../reviews/01-13.md#v1-02-c) · Affected [V1-33-A](../reviews/27-39.md#v1-33-a) [V1-77-C](../reviews/66-78.md#v1-77-c)

One sample left 96% of GraphQL spend unattributed. Attribution gaps obscured the cause of repeated exhaustion.

**Replay** — Inject a subprocess and a metered API call, then an external untracked debit. Attribute the first two once. Expose the residual and unknown coverage. A lower attributed total alone cannot pass a savings comparison.

### API-04

[Evidence L15-L17](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-03-aiur-retrospective/07-github-budget.md#L15-L17) · Owner [V1-02-C](../reviews/01-13.md#v1-02-c) · Affected [V1-18-B](../reviews/14-26.md#v1-18-b) [V1-37-D](../reviews/27-39.md#v1-37-d) [V1-30-D](../reviews/27-39.md#v1-30-d)

A local hold fired with 4,447 of 5,000 remaining. Boot storms generated 50 to 150 holds per minute.

**Replay** — Replay a cooldown and a separate local ceiling with healthy upstream capacity. Distinguish them. Coalesce duplicate wakes across boots. Admit once after authoritative reset. Report cause and next retry without lifting valid independent limits.

### API-05

[Evidence L18-L19](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-03-aiur-retrospective/07-github-budget.md#L18-L19) · Owner [V1-02-C](../reviews/01-13.md#v1-02-c) · Affected [V1-30-D](../reviews/27-39.md#v1-30-d) [V1-78-A](../reviews/66-78.md#v1-78-a)

Agent headroom was constrained by GitHub. Bulk jobs once left just 56 of 5,000 requests and dispatch refused work.

**Replay** — Spend a bulk allowance under two aliases of the same upstream principal. Preserve reserved decision capacity, refuse further bulk requests and prove ordinary work on an independent funded account can proceed.

### API-06

[Evidence #8534](https://github.com/aiur-team/aiur/issues/8534) · Owner [V1-02-D](../reviews/01-13.md#v1-02-d) · Affected [V1-09-B](../reviews/01-13.md#v1-09-b) [V1-10-A](../reviews/01-13.md#v1-10-a) [V1-17-C](../reviews/14-26.md#v1-17-c)

Repeated branch lookups, CI recovery and comment reads were measured at 1,230, 713 and 597 REST calls per hour respectively.

**Replay** — Replay one unchanged PR across ten scheduled checks and three clients. Bound refreshes by due resources. Count every page, retry and 304. A new head must invalidate the old verdict before any write.

### API-07

[Evidence #8108](https://github.com/aiur-team/aiur/issues/8108) · Owner [V1-02-C](../reviews/01-13.md#v1-02-c) · Affected [V1-28-D](../reviews/27-39.md#v1-28-d) [V1-37-D](../reviews/27-39.md#v1-37-d)

Orphaned renewers could hold GitHub budget slots indefinitely.

**Replay** — Terminate the initiating boot during a lease. Deny orphan renewal and recover unused concurrency once. Keep uncertain usage charged until reconciled and reject the late release of a successor’s slot.

### API-08

[Evidence L27](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-03-aiur-retrospective/07-github-budget.md#L27) · Owner [V1-07-B](../reviews/01-13.md#v1-07-b) · Affected [V1-02-B](../reviews/01-13.md#v1-02-b) [V1-09-A](../reviews/01-13.md#v1-09-a) [V1-17-B](../reviews/14-26.md#v1-17-b) [V1-30-A](../reviews/27-39.md#v1-30-a)

Per-dependent checks on every tick drained Core. A stale cache later hid the fact that a blocker closed.

**Replay** — Hold a large fan-out on one dependency for ten ticks. No per-dependent poll. Drop its closing hook. Reconcile once under budget, distinguish delivered from cancelled and release exactly eligible dependents on B.

### API-09

[Evidence #8722](https://github.com/aiur-team/aiur/issues/8722) · Owner [V1-18-B](../reviews/14-26.md#v1-18-b) · Affected [V1-02-C](../reviews/01-13.md#v1-02-c) [V1-09-A](../reviews/01-13.md#v1-09-a) [V1-37-B](../reviews/27-39.md#v1-37-b)

Hold expiry alone consumed 13% of attributed Core spend in one sample, scaling with the parked backlog.

**Replay** — Simulate 530 holds and one due version. Fire the wake twice on separate hosts. Recheck only the due version under budget. A renewal suppresses release. No calls for unrelated holds.

### API-10

[Evidence #8645](https://github.com/aiur-team/aiur/issues/8645) · Owner [V1-77-C](../reviews/66-78.md#v1-77-c) · Affected [V1-02-D](../reviews/01-13.md#v1-02-d) [V1-48-B](../reviews/40-52.md#v1-48-b) [V1-58-D](../reviews/53-65.md#v1-58-d) [V1-59-B](../reviews/53-65.md#v1-59-b)

The idle baseline had expensive independent callers. Dashboard usage was suspected but its share was unknown.

**Replay** — Run matched zero-viewer and active-viewer traces with pollers enabled and a positive control. Reject any viewer-triggered background job, direct or indirect request, or hidden admission. Report idle spend separately.

### API-11

[Evidence #8650](https://github.com/aiur-team/aiur/pull/8650) · Owner [V1-58-D](../reviews/53-65.md#v1-58-d) · Affected [V1-02-D](../reviews/01-13.md#v1-02-d) [V1-40-C](../reviews/40-52.md#v1-40-c) [V1-48-B](../reviews/40-52.md#v1-48-b) [V1-59-B](../reviews/53-65.md#v1-59-b)

Build detail and selected graph views could fetch on cache miss. A later fix used shared observations and added attribution.

**Replay** — Open Build, graph selection, ticket detail and analytics against empty and restored storage. Report age or unavailable with no viewer-driven upstream work, even after scrolling, reconnect and delayed callbacks.

### API-12

[Evidence #6440](https://github.com/aiur-team/aiur/issues/6440) · Owner [V1-77-C](../reviews/66-78.md#v1-77-c) · Affected [V1-02-D](../reviews/01-13.md#v1-02-d) [V1-48-B](../reviews/40-52.md#v1-48-b)

The isolated page-open test sometimes observed GitHub comment traffic. A failed aggregate check alone cannot identify its initiator.

**Replay** — Unfreeze independent watchers. Replay a scheduled comment read, then add a viewer-triggered deferred comment read. Paired traces must pass only the former. Disable transport to prove the positive control marks the test inconclusive.

### API-13

[Evidence #1492](https://github.com/aiur-team/aiur/issues/1492) · Owner [V1-48-B](../reviews/40-52.md#v1-48-b) · Affected [V1-32-D](../reviews/27-39.md#v1-32-d) [V1-58-A](../reviews/53-65.md#v1-58-a)

Queued snapshot reads timed out behind dispatch and blanked the dashboard.

**Replay** — Block the dispatch mailbox. Show last authorized rows with observation age and unavailable sections. Keep remaining navigation interactive. Never query GitHub to recover a render timeout.

### API-14

[Evidence #1543](https://github.com/aiur-team/aiur/issues/1543) · Owner [V1-32-D](../reviews/27-39.md#v1-32-d) · Affected [V1-39-A](../reviews/27-39.md#v1-39-a) [V1-48-B](../reviews/40-52.md#v1-48-b)

The dashboard became stale again under sustained fleet load.

**Replay** — Saturate observation delivery, then recover. Keep section-specific coverage and age, coalesce outdated updates, retain terminal evidence and converge to the latest authorized revision without polling per viewer.

### API-15

[Evidence #442](https://github.com/aiur-team/aiur/issues/442) · Owner [V1-37-D](../reviews/27-39.md#v1-37-d) · Affected [V1-46-D](../reviews/40-52.md#v1-46-d) [V1-48-B](../reviews/40-52.md#v1-48-b)

A second instance could fail at boot because both wanted the same dashboard port.

**Replay** — Start two instances with one occupied port. Return an explicit scoped endpoint or an isolated bind error. Preserve the working host, its selected project and the ability to use the worker without a dashboard.

### API-16

[Evidence #4835](https://github.com/aiur-team/aiur/issues/4835) · Owner [V1-48-B](../reviews/40-52.md#v1-48-b) · Affected [V1-56-C](../reviews/53-65.md#v1-56-c) [V1-32-D](../reviews/27-39.md#v1-32-d)

A documentation dashboard fixture crashed without a runtime snapshot table.

**Replay** — Open the fixture without a daemon, external cache or network. Require a usable supplied sample or explicit unavailable sections, no startup side effects and no upstream calls.

### API-17

[Evidence #8721](https://github.com/aiur-team/aiur/issues/8721) · Owner [V1-48-A](../reviews/40-52.md#v1-48-a) · Affected [V1-58-A](../reviews/53-65.md#v1-58-a) [V1-29-A](../reviews/27-39.md#v1-29-a) [V1-24-A](../reviews/14-26.md#v1-24-a)

Missing provider identities and inflated remaining-work counts made status misleading. An obsolete route remained visible.

**Replay** — Combine two aliases, an unknown provider, duplicate rows and a superseded route. Display unknown, count distinct scoped tickets once and expose only installed current actions.

### API-18

[Evidence #5507](https://github.com/aiur-team/aiur/issues/5507) · Owner [V1-02-C](../reviews/01-13.md#v1-02-c) · Affected [V1-48-B](../reviews/40-52.md#v1-48-b) [V1-30-A](../reviews/27-39.md#v1-30-a)

The GitHub quota panel could remain stuck with a missing reset despite healthy upstream availability.

**Replay** — Omit one reset header, then deliver a fresh valid observation for that pool. Keep a dated unknown until recovery. Never lift another pool’s cooldown, wedge a healthy operation indefinitely or probe from a dashboard refresh.

### API-19

[Evidence #5789](https://github.com/aiur-team/aiur/issues/5789) · Owner [V1-58-A](../reviews/53-65.md#v1-58-a) · Affected [V1-32-D](../reviews/27-39.md#v1-32-d) [V1-48-D](../reviews/40-52.md#v1-48-d)

A Build status strip displayed a confusing mix of stale state and recent age.

**Replay** — Provide a new envelope with an old sample. Use source age and completeness for freshness, explain each stale reason and match CLI output under clock skew.

### API-20

[Evidence #8993](https://github.com/aiur-team/aiur/issues/8993) · Owner [V1-15-C](../reviews/14-26.md#v1-15-c) · Affected [V1-48-C](../reviews/40-52.md#v1-48-c) [V1-59-C](../reviews/53-65.md#v1-59-c)

A recorded decision revision notice disappeared on the next detail reload.

**Replay** — Reload after a Command revision. Preserve acknowledgment for that decision and action only. Clear on supersession, authorization loss or project switch. Never re-submit the Command on reconnect.
