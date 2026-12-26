# Reuse a GitHub answer without trusting it forever

**V1 acceptance contract · 20 December 2026.** A passive view must cost zero GitHub attempts, even after expiry. A worker can share a sufficiently recent observation. A decision that changes work needs independent current evidence. These are requirements for the proposed packages. No V1 savings or live behavior have been demonstrated.

[Incident paths](DASHBOARD-READS.md) · [Eight reuse options](GITHUB-TOOLS.md) · [Budget](BUDGET.md) · [Ticket examples](github-cases.json) · [GitHub Access](../components/BO-02.md#interfaces) · [Dashboard](../components/BO-48.md#interfaces)

## Why the two clocks matter

V0 [required a freshness choice](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/github/resource_fetch.ex#L18-L55). Its [transport policy](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/github/read_cache/policy.ex#L40-L67) also chose lifetimes. One layer could obscure a tighter requirement in another. [Defaults](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/github/read_cache/policy.ex#L103-L156) ranged from 30 seconds for issues and five minutes for configuration to an hour on webhook-backed repositories. The [four-hour sweep](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/github/read_cache.ex#L81-L95) limited retention, a different concern.

Keep **when the evidence was validated** separate from **when storage may discard it**. A read, cache hit, restart, failed refresh or unrelated webhook never renews freshness. A hot issue must still age. A stale record can support a visibly dated view without allowing work to proceed.

## Choose one purpose

Determine the operation from the trusted binding, normalized method, arguments and actual effect. A caller hint can tighten the policy. It cannot make a mutation, merge verdict or unclassified command eligible for reuse. At the passive boundary inject only a scoped snapshot reader. Do not give it a network client, a refresh callback or a shell.

| Purpose | Examples | Allowed result on a miss or expired evidence |
| --- | --- | --- |
| Display | Open, sort, filter, scroll, expand details, subscribe, reconnect, CLI status, export an existing report | Return last permitted evidence with age and coverage within the display bound, otherwise unavailable. No admission, timer, retry, queued repair or validator request. Preloading and lazy resources obey this too. |
| Refresh | An agent needs current context, an explicit user refresh, a funded event reconciliation | Reuse an eligible answer within the requested age. If missing or too old, join a compatible admitted read or obtain one grant. Coalesce overlapping force-refresh requests for the same observation. Show a refusal or retry time when unfunded. |
| Decision | Release a blocker, grant a claim, change review status, spend a reserved slot, admit a merge or dispatch | Require a new authorized read for this exact decision, current revision, coverage and policy. Never join a display or background read. Reject unknown or incomplete evidence. Check preconditions at the destination before the effect. |
| Write | Update labels, publish an issue, approve, enqueue or merge | Use independent authorization, conditional target identity and one effect receipt. Invalidate before sending. An uncertain outcome stays unresolved until reconciled. A failed read cannot justify retrying the write. |

A single decision can pass its validated result to its participants, scoped to that decision, until its inputs change. A second verdict needs its own evidence. If the API cannot enforce a required precondition, a check just before acting does not close the race. Withhold that guarantee or use a native rule at the protected destination.

## Freshness and expiry

Use one policy at [GitHub Access](../components/BO-02.md). The host provides trusted purpose and access facts. Start on one machine with the existing broker and authorized local snapshots. Add a shared authority only when another machine needs the same allowance. No cache daemon or new component.

**Proposed starting ceilings for review** come from the short V0 buckets. Use them in conformance fixtures. Optimal polling periods remain unmeasured. A shorter consumer limit, revocation, invalidation, grant expiry or stricter service directive wins. A repository can tighten limits. Relaxing one requires the evidence below.

| Data and purpose | Example ceiling | Expected behavior |
| --- | ---: | --- |
| Active issue, comment, dependency, PR, mutable ref, check summary for context | 30 s | An agent willing to accept ten seconds gets at most ten. Invalidate on relevant change or incomplete coverage. Older checks can never authorize a merge. |
| Descriptive repository configuration for browsing | 300 s | Invalidate on applicable settings or rule change. Review policy, current authorization and protected effects always need their actual authority. |
| Expired, otherwise valid display evidence | 900 s from validation in the fixture | Show age, last validation and missing sections. At the bound hide the mutable content. A known invalidation, access loss or unsafe gap can remove it earlier. Preserve usable independent panels. |
| Exact immutable blob by verified object ID | Identity-bound | Verify returned bytes and current access. The association between a branch or path and that ID still expires. Enforce finite local byte, entry and retention limits. A missing image stays local and unavailable until separately funded. |
| Missing, ambiguous, forbidden, error or partial response | No shared positive or negative lifetime | Do not replace the last complete observation with absence. Preserve only labeled partial coverage and cooldown metadata where authorized. A private 404 proves neither deletion nor permission. |
| Protected action, current permission, mutable verdict | Zero reuse across decisions | Even a one-millisecond-old unrelated observation is insufficient. Missing authority disables only the affected action. |

For an ordinary read, accept if and only if age is nonnegative and **strictly less than** the smallest applicable limit. Zero demands revalidation. A missing or untrusted age cannot satisfy a freshness bound. Persist validation time and source version. Use elapsed time within a process and a trusted time reference across restarts. Clock regression, excessive skew or a future timestamp invalidates the age.

Start age at the beginning of the successful validation request or an earlier authoritative source timestamp. Account for upstream age and freshness directives. Keep the resource's last-change time separate. A still-current old issue can validate today. Re-reading the local file or copying it to B must never reset its age.

Respect no-store and authorization restrictions. Bound storage separately from freshness. Evict expired, unreferenced payloads first. Keep invalidation generations, unresolved effects and deletion evidence long enough to reject old work. On compaction advance the minimum accepted generation before forgetting tombstones. A capacity refusal is explicit and cannot create a read loop.

## Share only compatible work

1. Match service, immutable repository ID, resource identity, normalized request including method, arguments, filters, pagination or GraphQL document and variables, representation, accepted media type, API version and relevant Vary inputs. Keep secrets out of keys and telemetry. Bypass storage if a safe partition cannot be expressed.
2. Match principal and current visibility scope, including grant revision. Recheck at lookup, handoff and delivery. Never share a private fill across grants just because two credentials draw on the same quota. Clear old views, queued data, browser entries and pending streams after revocation. Unknown private access hides the content even offline.
3. Require matching revision, field coverage, generation and caller freshness. A stricter or later waiter cannot inherit a weaker answer. A waiter can stop waiting without cancelling another reader. Timeout is never an implicit second fetch. An old job cannot refill a new generation.
4. Keep broker admission and snapshot visibility distinct. BO-02 owns transport, coalescing, budget and invalidation fences. [Repository Events](../components/BO-17.md) owns scheduled refresh, webhook reconciliation and durable projections where a host needs them. A standalone reader needs no webhook service.
5. Use one active refresh owner per equivalent scope. Persist the last complete result and recovery cursor atomically. A second machine uses an authorized shared projection or reports unavailable. A shared account needs a single authoritative reservation source. A network-mounted SQLite WAL, independent local ledgers or two tokens do not create one.

## Invalidate without flushing the world

The [finite cache model](../../../2026-12-17-reuse-options/probes/CACHE.md) exposed two independent failures. A restart forgot a pending edit. In a separate run an earlier response replaced the settled answer. Keep both traces as tests at the durable writer.

| Signal | Invalidate or withhold | Keep |
| --- | --- | --- |
| Issue, comment, label, dependency or hold changed | Its affected fields, relevant membership pages, counts and derived blocker decisions | Unrelated repository, independent object and known unaffected sections |
| PR head or base moves, rerun, check, review or policy changes | Branch mapping, affected membership, required check set and merge verdict for the old inputs | Prior immutable artifacts only under their original identity and access |
| Permission, installation, identity or visibility changes | Revoke the old audience immediately across cache, subscriptions, media and pending fills | Independent grants revalidated under their own scope |
| Local write admitted, ambiguous, completed or failed | Bump generation before the effect and again at settlement. Fence overlapping fills. Keep uncertainty across restart. | Unrelated keys. Rebuild affected answers only after the actual state is known. |
| Missed, duplicated, reordered or conflicting events | Mark affected coverage uncertain. Preserve the last complete cursor. Coalesce a bounded repair and reject older data after deletion. | Proven independent data. An unrelated heartbeat cannot extend this object's freshness. |

Exact invalidation needs evidence of the affected scope. When membership is unclear, dirty the containing authorized query family. Do not infer that a paginated result is complete from a single refreshed page. A current webhook can invalidate immediately. It establishes only the fields and revision it actually proves. No hour-long promotion just because some hooks are arriving.

A correctly scoped conditional REST 304 can renew validation for the matching known body and page only after access, generation and validator checks. Count the upstream attempt, retain new headers and distinguish primary debit from a local hit. No body, mismatched generation or uncertain authorization means unavailable. Never infer a free GraphQL request.

## Bound idle traffic

Account for SDKs, CLI subprocesses, redirects, retries, pages, media and event repair. Separate REST resource windows, GraphQL costs and secondary limits. Persist reservations, unsettled costs, cooldowns and protected capacity across restart. An apparent increase in remaining quota inside a window cannot release a reservation. Use authoritative reset evidence. Never estimate an unknown debit as zero.

A background budget is finite even with no viewers. Reconcile only active, due or dirty scopes. Prefer webhooks plus a bounded gap check. Coalesce equivalent work and back off with jitter under pressure. Respect the later applicable deadline, including server hints. Expiry alone never starts a job. A throttled account cannot stall an independently funded account.

## One observation for many consumers

A managed status script, test helper, listener and agent use the [same read policy](#share-only-compatible-work). Share a compatible observation within its authorization and quota domain. Enforce the common budget across aliases. Keep live decisions independent. No fallback login to evade a refusal. A caller outside the managed path is a coverage gap.

[Repo Events](../components/BO-17.md#v1-17-b) owns each authorized source cursor. Save normalized identity and revision before advancing through a completely reconciled range. [Message Bus](../components/BO-16.md#v1-16-c) has a separate delivery cursor per retained subscription. A missed hook, restart or replaced subscriber resumes from the last proven boundary. Where ordered replay is unavailable, overlap the read and deduplicate by source version. A page validator covers only that page. Gaps remain visible.

**Test a direction past the first page.** Put it at comment 101 with a page size of 100. Return an unchanged first page and fail the second. Restart. Change the wording from version 1 to version 2. Deliver matching normalized version 2 by hook and sweep. Require one logical change for the edit and no keyword filter. Divergent content at the same version requires a scoped refresh. Hold any dependent action while the conflict remains unresolved. Reverse the arrival order. A changed audience cannot inherit the previous reader's cursor or its evidence. Route an authenticated [direction](../launch/PROGRESS.md#directions-that-need-a-reply) separately from the observation.

## Acceptance before any claim

Use [the paired protocol](BUDGET.md#paired-acceptance-protocol) with a recording fake GitHub, active timers and positive controls. Require a bounded idle trace **and** zero additional attempts, admissions, denials, reservations, retries or jobs from viewers. Cover cold, warm, expired, rejected deposits, restart, another machine, missing hooks, permission loss, and all promised clients. Do not publish a savings estimate from the historical samples.

- Start at time 0. A worker with a 30-second limit can share at 29 seconds. A five-second caller cannot. At 30 a dashboard still shows dated information locally. At 900 the item is unavailable. Reopening or restarting never buys another second.
- At 12 seconds an edit invalidates the issue. The result cannot be reused at 13 even with an hour left in a parent cache. Release a late 304 after the edit, revoke permission during a queued reply, then restart. Expect no revived bytes, unauthorized action or extra fetch.
- Replace one scheduled sweep with a sweep triggered by the view on the same worker. Keep timing and cost fixed. Reject viewer activity even when totals match. A [missing cause](METER.md#who-initiated-the-work) leaves the comparison unverified.
- Seed an empty store. Two passive reads cost zero. Two simultaneous compatible explicit refreshes cost one admitted fetch. Two independent live verdicts cost two more. A secondary throttle changes availability, never the permission to use stale evidence.

Report validated local hits, stale displays, denied or unknown results, actual requests and debits, age at use, delay to observe a changed fact, unnecessary refreshes, stale decisions, verified completion time and recovery. Compare the same changes, faults and budgets when proposing a tuning change. Reject a faster path that loses a release, leaks data, duplicates an effect or conceals a missing result.

[Counterexamples by ticket](github-cases.json) are acceptance guidance. [The synthetic meter](METER.md) checks the measurement method alone. The future package and mounted clients must pass their own checks. Live verification and cross-factory comparisons each require explicit owner authorization.
