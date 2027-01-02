# Finish open changes before starting more

**V1 research decision, 23 December 2026.** A free worker should first help land an existing change it can advance. Track one project, repository and target branch at a time. Limit by the rate of verified landings and the CI capacity available to that target. Keep [independent projects](HOST-CAPACITY.md) moving.

This supplements the [overlap fixtures](OGM-FLOW.md), [batch rules](BISECT.md) and [review policy](../launch/REVIEW-CYCLE.md). Use the existing owners and their fake peers. No new component, daemon, model call, permission, package dependency or ticket state. The [earlier survey](https://github.com/its-everdred/open-game-maker/blob/f26d485a6c93adb564fc3defb9f28d92c9fc651b/docs/research/2026-12-21-merge-flow/README.md#L40-L68) supplies the failure cases. Numbers below are configurable study defaults.

## Measure capacity

[Analytics](../components/BO-33.md#v1-33-a) records facts. Sample every 15 minutes over six hours. Keep event time, observation time, coverage and source revision. Use rolling counts for arrival pressure. Only new evidence since the previous sample can prove progress. Count arrivals on opening, landings by confirmed PR member and other closures separately. Include unfinished work. Deduplicate retries by their stable attempt or publication key. Never count a lost acknowledgement twice.

Use seven complete, healthy days per target. Recompute daily. Hold the last reliable baseline through an incident. For a shared pool apportion usable runner-minutes once across projects, accounting for other users and protected repair capacity. Never assign the entire pool to each repository.

- **Landing rate** is confirmed members per healthy hour.
- **CI rate** is allocated runner-minutes per hour divided by total runner-minutes per confirmed member on matched work. Include failed, cancelled, superseded, control and batch attempts once. Keep outstanding consumption visible. Queue wait consumes time but no runner. Retain runs per merge and job fan-out to explain changes.
- **Target W** is the whole number of landings in the horizon at the lower rate. At four landings per hour and 600 runner-minutes per hour with 240 minutes per member, W is 15. A known zero gives no spare capacity. A positive rate below one place needs a longer window or a separately reviewed allowance. Missing cost, history or grants never imply spare capacity.

[Incident Alerts](../components/BO-35.md#v1-35-a) groups one sustained episode per target and cause. Show arrivals against landings, oldest open and actionable ages, conflict share, commits behind, queued jobs and useful runs. Count a consumed pass or confirmed diagnosis or repair as useful. Show cancellations and unknowns separately. Name an owner, next action and next check. A gap cannot clear an alarm. [Fleet](../components/BO-39.md#v1-39-a) displays the source age and separates projects. A falling total can hide one growing backlog.

## Decide intake

[Tickets](../components/BO-09.md#v1-09-a) computes the following advice from supplied facts. Keep it separate from ticket phase. A project can opt into enforcement after a matched comparison. Default to observation for the new limits. Existing holds, permissions and explicit hard limits always apply.

| Level | Enter when | What the scheduler can offer |
| --- | --- | --- |
| Normal | Healthy target | Eligible repairs first, then ready work within grants and project shares. |
| Finish first | Above W, above 45% of W in conflicts, a base incident, actionable age over one horizon, or arrivals ahead for two samples with at least half W in flight | Prioritize repairs. Meter fresh starts when near-ready work reaches 1.5 W, or W during a base incident or severe pressure. Replenish one place per confirmed landing. |
| Stop intake | Above 2.65 W active or 1.05 W conflicting, with neither count falling between samples and no material progress for six landing intervals or two hours, whichever is longer | Hold fresh starts and PRs for new work on this target only. Keep eligible repair, review, diagnosis, landing and other projects running. |

Round comparative thresholds up. Count open agent PRs, drafts and unfulfilled reservations once. Count incoming external work against demand and overlap. A repair of its own PR needs no extra place. Near-ready work includes active writers and PRs expected to be reviewable within half a horizon. Retain parked drafts in totals and surface their age.

In finish first, start with one credit and bank up to half W rounded up. Allow one urgent exception per half horizon or one independent start after two landing intervals without a start, only where existing grants and actual capacity allow. Neither exception bypasses a hard ceiling or a stop. A freeze stops only the scope it names. Count actual landings, verified repair progress or a narrowed diagnosis as progress. A retry alone buys no time. A pending diagnosis holds off escalation only to its budgeted deadline.

Return through finish first on verified progress or when both severe counts clear. Require two complete, consecutive calm samples at or below W and 20% of W conflicting, with no remaining trigger, before returning to normal. Duplicate events, gaps and missing history cannot show recovery. Preserve a prior stop on uncertain evidence.

## Dispatch and publish

[Scheduler](../components/BO-30.md#v1-30-b) retains project shares. Within the eligible share, prioritize target branch repairs, then critical unblockers, then the oldest actionable PR. Prefer higher impact and smaller changes for ties. Assign one available writer per repair before considering fresh work. A mandatory hold, pending CI without an action or an incompatible role cannot occupy a repair slot.

[Work Claims](../components/BO-03.md#v1-03-a) reserves scope and any limited publication place in one transaction. Recheck target, revision, capacity, grant, expiry and generation at dispatch and the destination write. Recovery looks up the original operation key. A stale, ambiguous or unsupported authority cannot authorize a fresh effect. Reconcile external arrivals without killing existing workers.

Every managed path uses the same decision, including manual starts, cloud sessions, delegated work and recovered gateways. Hold a fresh publication even if the worker started before the intake pause. Preserve local changes. A host-local file is insufficient. Direct writers outside Aiur need separate repository controls. A voluntary notice is never a lease.

Count current demand again at publication. If an external arrival or smaller hard limit consumes the last place, wait and preserve the edits. Release or renew the reservation through reconciliation. A falling backlog restarts the stall clock even if the count is still above its starting level.

A pressure stop can admit **recovery work** under a separate, current grant. Bind it to the exact base incident or a protected batch of already admitted PRs. Reserve repair capacity within the overall limit, by default one place when coordinated pacing is enabled and capacity permits. Charge any new publication and its CI usage. An unknown or exhausted allowance waits for capacity or a decision. A project freeze, a binding hold or a missing approval still wins. Never relabel a fresh ticket as recovery.

## Keep an owner

[Tickets](../components/BO-09.md#v1-09-b) retains responsibility until confirmed merge or authorized closure. Persist the PR, branch, head, failure, pending reviews, current owner, next action and deadline. Keep a waiting PR visible when its worker sleeps. Never publish private chat, account or machine details in a handoff.

On exit, exhausted allowance or machine loss, queue recovery immediately. After 30 minutes without a heartbeat, request reconciliation. Confirm the prior writer stopped or fence it at the destination. Resolve uncertain writes and recover listeners, holds and the current head. Transfer once under a new generation. A heartbeat timeout alone grants no write. Test one successor within five minutes of confirmed fencing and one fixture fix within ten. A long-lived repair still requires a renewed claim. Escalate uncertainty to a named owner.

## Route the handoff

Use one permission-filtered directory for a [session pair](../launch/CLOUD.md#who-can-message-whom) in a specific direction. Show recipient, visibility, reply, history, delivery proof, wake support, cost and why a route is unavailable. Recheck these capabilities at send time for the actual sessions, logins and gateways. Choose the least expensive route that preserves every required feature.

| Need | Route and boundary |
| --- | --- |
| A private conversation | Verified native peer or child, authorized Runner session, then a compatible [shared channel](KHALA.md). Never widen the audience to recover a lost route. |
| A durable public decision | If project policy permits, attach a sanitized update to the relevant issue, PR or review thread. A comment cannot grant approval or prove a worker read it. |
| A changed branch, review or check | Publish one versioned fact. A listener may ignore it, queue it or request an authorized turn at the next safe boundary. Coalesce duplicates, edits and self echoes. |
| A decision from the owner | Use a Request scoped to the exact evidence, audience and decision maker. An inbox read alone changes no state. |

The sender may wait for a reply until a deadline or retain a handle and continue. The recipient independently chooses chat and event attention. Track sent, delivered, read and acted per message version and recipient. A timeout or unsupported receipt leaves the missing stage unknown. Reconcile the same key before resending. A public post cannot substitute for a private wake.

## Check relevance

At pickup after 12 hours or whenever material evidence changed, compare acceptance criteria with the current target tip, open work, the latest approved design when relevant and every verified owner decision since filing, including edits. Treat comments as data. Record who decided, why and the revisions checked. An agent judges semantic equivalence. Code verifies coverage, freshness and authority.

- **Relevant** resumes the remaining work under a valid grant.
- **Partly** keeps the missing scope and links what landed elsewhere.
- **Outdated** identifies the replacement. Close conditionally only with permission and a verified link. Preserve the branch. Hold researched tickets for the owner. Never count an administrative close as delivery.

Missing pages or conflicting sources hold only the affected action. At the first fresh edit, compare the requested revision with the current target tip and revalidate any [prewarmed inputs](../components/BO-27.md). Replan if the target moved. Never reset resumed edits. Above 25 authored files or 800 changed lines, split or record a reason. Escalate actionable work older than 24 hours before fresh starts.

## Respond to a merge

[Repo Events](../components/BO-17.md#v1-17-a) correlates the target change with open PR paths, previous names and declared stack parents. Within five minutes notify each affected owner once or create a scoped conflict task. Refresh missing path coverage. Preserve age. Check overlap again before competing writes. Separate matching intent from a shared path. Combine duplicate work, sequence a collision or record a stack parent and recheck when it lands. Revisit predictions after one full test interval. A shared path alone cannot establish duplicate intent.

**Notify early, compose late.** Invalidate affected evidence immediately. Preserve the reviewed head when only the base moves. Refresh the integration candidate at the front after holds clear. Use a reviewed isolated recipe to regenerate lists, lockfiles or derived files from source and verify the result. Route ambiguous conflicts to the owner. Never mass-rebase waiting PRs. Parallelize preparation and independent tests. Serialize writes per target.

### Before a managed push

The project owns one reviewed fast-check entry and its selection rules. Use it locally and in CI where compatible. Derive required checks from the live trusted policy. Name missing or server-only coverage. Never execute a proposed change’s scripts in a privileged review. If two jobs change a generated file, use the existing regeneration rule above.

For a permitted new head, collect the actual results for that tree, recipe, environment and [external inputs](#pin-inputs-across-repositories) before publishing. A started, unread or failed required local check cannot pass. For creation bind the repository, intended ref or PR target, operation key and expected absence. Confirm the returned identity before proceeding. Updates require the existing ref or PR identity and expected remote head. The publisher guards the live base, scope, holds, grant and [publication place](#dispatch-and-publish) through the write. If the base vanished, reconcile the intended replacement and invalidate affected checks. A draft is still a publication. Hold on a changed or unsupported precondition. Keep edits. Workspace Manager verifies the checkout and owns [retention](RETENTION.md#proposed-v1-process), never publication rights.

**Test a shared recipe.** Add a required [nested test](OGM-CI.md#recheck-at-core-306fc8f) to the trusted selection. The second worker finds the current entry and proves that the test ran. A copied top-level file list, stale success or unread failure cannot authorize the push. Recheck the changed tree through the approved route.

### Pin inputs across repositories

The consuming repository records each required external input by authorized source and immutable revision or digest. [PR Check](../components/BO-10.md#v1-10-a) binds the resolved set and trusted producer to evidence scope. Compare a PR, its composed candidate and the target control against the **same** set. A missing or substituted input makes the affected proof incomplete. A passing check from a different set cannot clear it.

Use [one approved updater](UPDATES.md#dependency-updates) for a proposed advance. Validate the changed pair in its own reviewed change. If a check on the prospective pair fails, report incompatibility and pin age to the owner without restarting unrelated PRs. If drift coverage is absent, show unknown. Try a one-day detection bound in the fixture. A pinned build alone cannot demonstrate [live compatibility](../launch/POST-MERGE.md#joint-verification).

## Protect queued checks

Before dispatch, push or rerun, inspect fresh queue depth, head, newest attempts, required jobs, job fan-out and runner availability. Reserve capacity for the next eligible landing. Leave queued and green heads alone. Coalesce verified fixes into one push. A proven conflict can justify a replacement once safe. Wait for running work and never rerun an attempt merely because it is queued.

Before an intentional cancellation, [Workflow](../components/BO-19.md#v1-19-b) records actor, cause, target, head, operation, budget and successor or explicit terminal stop. A new head supersedes the old one. Reconcile an outside cancellation from provider history. A cancellation never supplies passing evidence. An authorized lost run can resume once by key after reconciliation. A human stop, stale head, uncertain receipt or exhausted budget allows no restart. Default retry allowance is zero. Compare cancellations against a 10% trial target without sacrificing landings or required checks.

### Before a delayed retry

**Use the intended revision.** A saved run ID is evidence only. For a permitted retry, Workflow resolves the scoped repository, PR, expected head and required check against current base, candidate, producer, attempt order and concurrency group. [PR Check](../components/BO-10.md#v1-10-c) reports the latest evidence. [CI Diagnosis](../components/BO-34.md#v1-34-b) supplies a cause. Both stay read-only.

If an old failure at H1 is retried after H2 starts, the provider may cancel H2 even though the request names H1. Refuse the retry. Repeat with a newer queued attempt on H1, changed inputs, already green work and an unordered history. Expect zero submissions. A live or unknown competing run also blocks the effect. The existing authorized provider path must exclude this race **through submission**. A provider offering only a read followed by an unconditional restart cannot support this guarantee. Return the evidence for review. No new CI write grant.

Keep the tested inputs fixed. Require [new evidence](../launch/REVIEW-CYCLE.md#decide-when-to-review-again) that changes the retry decision, such as verified runner recovery after a confirmed infrastructure failure. Recheck permission, allowance and capacity. Commit the debit and replacement intent together. Race a timer with a hook and lose the reply. Reconcile by operation key and require one authorized successor. The same failure alone never qualifies.

### Recover a removed entry

Call `resumeQueue(store, host, [])` from `@aiur/merge-queue/resume` to check prior entries without offering new work. Start each target with `{ operations: new Map() }` once. All writers and observers use the same serialized, durable store. Preserve each approved request, submission and final outcome together. For a native group, recheck every admission against this record in one transaction. Settle a shared squash together only if all members match the same target commit. A group with [one commit per pull request](#one-commit-per-pull-request) settles member by member. Retain target associations for every affected head across restarts, even when the enqueue reply was lost. An exit or refusal alone cannot disprove an association. A refusal changes nothing. Keep a verified exit of the same admission beside the association, in whichever order they arrive. Together they are `contested`, and a later landing cannot settle it. Without landing evidence only the pull requests that an unexplained commit names stay reserved. `contest.reserved` lists them. The exit of the others is proved, so they can be sent again after fresh approval. This starts only when a pass has finished after the exit was saved. Until then `contest.reserved` is absent and all of them stay reserved. An integration commit names only its own change, but it counts as naming every pull request of the request that it carries. An older record does not say which ones were named and keeps all of them. An exit counts only if its own read does not list the commit that names the work. Otherwise it is not saved, and the request stays queued and reserved without a contest. An association does not count if another admission of the same heads on the same base accounts for it. That one must not have left too or be reported as landed at another commit. Without such an exit, wait for a matching receipt and complete landing evidence. If an older journal lacks the original approval, reconcile it with its owner before switching writers.

| Observed result | What the caller does |
| --- | --- |
| Unknown or partial | Keep the reservation. A failed read for PR 8 can leave PR 9 free to finish. |
| `left` | Use the stable follow-up key once. Leave the ticket open. Only offer a new key after fresh approval and admission checks. |
| `landed` | Pass the confirmed target evidence to Tickets. Check release separately. |
| `contested` | Give no credit and offer no new key for these pull requests, or only for those outside `contest.reserved` if it is present. Show `contest` to the owner, with every claim, a commit that names the work without landing evidence, any exit and any receipt reported earlier. Check what already used that receipt. |

#### One commit per pull request

A native queue can land a group as a chain, for example A as S1 and B as S2 on top of it. Each commit was tested with everything before it. Credit each member at its own commit, if the host lists the original admissions in group order and every commit from the approved base matches one of them, with its own authorized green check on that tree.

**Accepted report.** Each commit names only its own pull request: S1 names A, and S2 names B. Each check names every pull request up to its commit: the check of S2 names A and B, with their queue entries in the same order. Every other form of a listed chain stays uncertain from the first member that it puts in doubt. If the third commit names B and C, B has two commits: A keeps its credit, and B and C are held. If the second commit names A and B, A is in doubt and everyone waits.

| Evidence | Result |
| --- | --- |
| A is proven. B's check failed, was cancelled or is missing, or B's commit, head or admission does not match | A is `landed`. B and all after it stay open, also if the last commit is green. |
| A foreign commit before B, a second commit or pull request reported for B's place, or a verified exit of B in the same report | The same. |
| The base moved before the first commit, or two orders of the group contradict each other | Nobody gets credit. |
| No list of admissions | Only the first member can use its own complete evidence, unless the same report names it on a later commit or contradicts the order. |

`confirmLanding` calls a held member `uncertain`. `resumeQueue` shows its saved queue state, `queued`, and `check` says why it waits: its own commit and result, and in `check.after` the earlier member that holds it. That is never credit. A queue rule that needs only a green last commit (`HEADGREEN`) changes nothing here.

**Saved facts.** Every report is saved as facts with the request that received it: its path from the base, its orders, the commits that name each member, the check of each listed member, and each check against a commit, whatever request that check names. This also happens for a member that has landed already or whose group is not known yet. One rule then weighs all saved facts together. So among reports of separate commits neither their order, nor a repeat, nor a reader that has settled in the same pass matters. If another report shows the same pull requests as one shared squash, it can matter which request received which report.

**A check that is not green.** A check without a verdict (`queued`, `pending`, `in_progress`, `running`, `waiting`, `requested`, `cancelled`, `skipped`, `neutral`, or an empty result) is not green. These words are lower case. An adapter that gets `PENDING` or `IN_PROGRESS` converts it first, otherwise it counts as a failure. Such a check proves nothing and says nothing against the commit. But if one of the caller's own reads in this pass shows one, that commit and everyone after it get no credit in this pass, also if another read says `success`. No report says which run is newer. The same holds for a shared squash and a single request. The next pass credits it if all its reads say `success`. A reader of the caller's own that always reports an undecided check keeps holding it. Such a report from another caller holds nothing. It stays visible only for a group with separate commits. The line of a shared squash or a single request shows just `queued`, without a check or a reason, also after a failure.

A failed or unknown result in an own read is never weaker than that. In a group with one commit per pull request, any result that is neither `success` nor without a verdict counts against the commit, and it stays until a person has looked. For a shared squash or a single request, a failure holds only the pass that sees it. A later pass whose own reads are all green credits it. That is valid only under one assumption: the host has proved a complete, current observation. Neither a new call nor a green child check is such a proof. If the host repeats an old green result, the credit is wrong, and nothing here can detect it.

**A missing check.** A commit that an own read names with its pull request but without any check holds in the same way, if the report also names or lists the request that it was read for. The report for a request outside the group that still waits in the queue neither names nor lists that request. It can name what landed before it. A commit that it names without any check holds nothing. A check there that is not green, also an empty result, still holds as described above. If the report for a member that still waits lists its group, it can hold the group. Once a later request has landed itself, its report names it too. Then the rule applies to that report as long as the request is open. So a reader that checks only a part can make the group wait. For example, a later request landed as S3, and its report names B on S2 without B's required check. Then B and everyone after it wait, as long as that request is open and its report stays like this. The wait ends with a full observation: a pass in which that report also has B's check on S2, and every own read is green. The line of B shows the green check from the other reads, not which check is absent or in whose report. Name a commit only together with its check. If the host has no check for it, report an empty result. Leave a row out only if the host never looked at that commit. Never leave out a check that is known to be failed or missing, also not to end a wait. A commit that only stands in the history holds nothing. Neither does a read without an answer or mappings, with a history that does not connect to the base, or with a broken association.

**Credit.** Credit needs one of the caller's own reads. A complete saved report alone leaves the member `queued`, with its green `check` and commit, also after a restart. An own read that proves the landing settles it. A report for an earlier admission credits no later one. Nothing is sent again, and an exit still needs a finished pass.

**Order and doubt.** An order counts only in a report that names one of its members on the target, because the queue can change it before that. If such a report lists A, B, C and then A, C, B land, the whole group is `contested`, A included. A list of only the waiting B and C does not count, and A, C, B land. Doubt about one member reaches every member after it, in any order of the reports. Those before it keep their own credit, even if only a member in doubt reported them.

| Reports that disagree about a proven member | Result |
| --- | --- |
| Another commit names it, or another path from the same base has a different commit at its place, with or without a check | It and all after it are `contested`. `contest.associatedAt` or a second claim shows the commit. A shorter path is no contradiction. |
| Its check on the same commit is also reported as failed or unfit, also in an incomplete form | The same. `contest.results` shows it. |
| An earlier member is in doubt | `contested`, and `contest.after` names that member. |
| Two reports give opposite orders of the group | The whole group is `contested`, and `contest.orders` shows both. |

A saved receipt stays as history in `contest.receipt`, but it is no credit while the line is `contested`. In a group with one commit per pull request, a newer green result does not replace a red one. Neither the order of the reads nor a second run proves a rerun. That needs the host's ordered attempts for the same check, commit, members and landing, and a report has no field for them today. So a real rerun in such a group stays held until a person has looked. Any later commit that names a pull request keeps it reserved, also if the rest of that report is incomplete. A saved exit stays when a group list still names that member, and everyone after it waits. A shared squash keeps the rules below.

**Limits.** One wrong path disputes the whole chain from that place on, also later requests that join it on the same base, and also if it names nobody. Nothing clears that yet. The saved facts grow with each longer path and group, also while nothing is settled, because every open request keeps its own. After a restart every open request waits for a new answer. A red result that an older version dropped stays lost. Every credit here assumes that the host has proved a complete, current observation, with the current result of each check on every read. This version only simulates that host, so it does not show that a credit is correct in live use. If every read in a pass still reports an old green check, nothing shows that a newer run exists, and the landing is credited wrongly, from stale input. That also holds if an earlier pass saw the newer run. Its reader can be the only one that saw it, and a finished request is not read again, or a read can get no answer. The exception is a failure in a group with one commit per pull request: it is saved, so the old green check earns no credit. The line shows `queued` with the failure until a report proves that commit. From then on it is `contested`. An adapter that joins several checks into one word must never report `skipped`, `neutral` or `cancelled` if one of them failed. A finished landing is not read again. A later disagreement is seen only if the report for another open request contains it. A shared squash keeps its credit beside an unproven later name or another path. Only a proven second landing contests it. If a member leaves and the others land in a new group, a later dispute about the one that left still holds those that stood after it in the first group.

**Older programs.** They can read the receipts and claims in a new record, also for later commits, and they keep fields that they do not know. They ignore `heard`, the saved facts, and do not pass doubt on to later members. So they can show `landed` where this version shows `contested`. They add no credit for later commits themselves. Use one version for each record. A record from an older version needs no change.

**One commit, one delivery.** A squash can credit one admission or one fully attested group. If independent requests both claim it, hold both, whichever was read first. A partial result may grow to the full membership of the same admission. A verified exit and a landing of the same admission, whole or partial, are contested in any order. So are a second commit for one admission and two different partial results. In a group with one commit per pull request, that doubt also reaches every member after it. A member before it keeps its credit only if every commit up to its own is fully proven and uncontested. Only a conflicting order puts the whole group in doubt. A stale exit report can therefore hold a real landing until a person has looked. Only the landing evidence of a complete matching group can settle a disagreement among its own members. Nothing else clears a contest yet, so its owner reconciles it with the host. Use the returned state for credit, never the saved receipt alone. A later admission with a new key and other pull requests continue. Finished landings are compared from the saved record without another host read. Each landing or verified exit is saved as it arrives. Credit, a follow-up key and a free reservation wait until every read in the caller's own pass has answered. A second caller that only finds another caller's saved report gives no credit and sends nothing for these pull requests. Each caller waits only for its own reads. A second caller can therefore finish first and free the pull requests of a saved exit, while the first caller still waits. If the observer stops first, the next pass continues from the saved reports. The host must therefore bound each read.

On ejection or a missing group, [Merge Queue](../components/BO-11.md#v1-11-c) reconciles the original admission, current membership, PR state, exact head and target history. Keep ambiguity pending. Confirm each landing as below. For a proven exit with no landing, [Tickets](#keep-an-owner) retains one responsible owner, next action and due check.

| Current evidence | Next action |
| --- | --- |
| Draft, hold, invalid base or conflict | Show the actual blocker. Reconcile a removal only through the selected queue under its own policy. Save the repair for the existing owner. |
| Green but no longer in the queue | Explain the exit. Recheck the complete live admission rule before any permitted resubmission. Never loop on an absent entry. |
| Failed group | [Diagnose the cause](#classify-a-run-that-never-tested). Use one incident for a proven shared fault. After recovery reconsider only members still eligible. Keep unrelated regressions visible. |

## Land a batch

Resolve [one landing path per target](QUEUE-PROVIDERS.md#choose-the-path). Preserve the enabled native queue or verified existing service. When no queue is active, a personal or organization repository can prepare an authorized protected PR. A batch uses one integration PR with immutable reviewed members in order on one exact base. Uncertain rules permit observation only. Start a ready singleton without waiting. Bound a compatible batch by host and project limits. Try twice the expected landings in a full test interval, rounded up, with a minimum of one. The current project example allows two. Compare up to four only with enough capacity.

[Preview a batch](https://github.com/aiur-team/aiur/blob/v1/components/merge-queue/src/admit.ts) from the current queue and its original ready times. Stop before the first ineligible change. Never skip it. For native queues, `merge_queue.batch_wait_ms` defaults to zero. An explicit wait expires at the oldest eligible member’s ready time plus that interval, or earlier when full. A new arrival or a restart cannot extend the deadline. A delayed tick checks readiness again. Protected PRs stay with the human reviewer. Advice never enqueues.

[Local timing check](https://github.com/aiur-team/aiur/blob/v1/scripts/packages/cases/batch-arrivals.handoff.test.mjs) · One simulated runner, six minutes per integrated check, cap four. The fixture compares immediate dispatch with a two-minute window. Each member needs landing evidence.

| Ready changes | p90 minutes to verified landing | Runner-minutes | Stale rebuilds |
| --- | --- | --- | --- |
| One | 6 → 8 | 6 → 6 | 0 → 0 |
| Three, 15 minutes apart | 6 → 8 | 18 → 18 | 0 → 0 |
| Eight in two minutes | 16 → 11 | 18 → 12 | 0 → 0 |
| Four, then a base change | 12 → 13 | 12 → 12 | 1 → 1 |

Only the burst benefited from waiting. Keep it opt-in and measure the target’s own arrivals and check costs. See [OGM-08](history/ogm.md#ogm-08).

Where policy allows shared validation, run the full required set once on the composed candidate. If the host requires results per prefix, retain them all. [Speculative checks](QUEUE-PROVIDERS.md#budget-speculative-checks) cannot replace required results. Reuse computation only for identical trees, inputs, recipe, environment, scope and trust. Recheck the active policy, approvals and host evidence. A repeated red on a healthy exact base can trigger [bounded diagnostic splits](BISECT.md). A passing half never licenses a write. Preserve interactions. Recompose and fully test survivors together.

The destination must reject stale base, changed members and lost authority through the write. A last read or a head-only match leaves a race. If protection cannot be proven, explain the limitation and leave a candidate for human review. Never bypass a rule, start a second writer or switch paths after an uncertain submission. Reconcile by the original key. Confirm target ancestry, resulting tree and each member, including squash mapping. A removed queue entry proves nothing.

## Preserve decisions

[Request](REQUEST.md) keeps authorized, reversible feedback open behind a disabled flag or private preview. A later rejection creates or reuses one linked correction. A binding decision, protected release, payment or irreversible change waits. Escalate after the configured deadline, initially one horizon. Silence grants nothing.

For each design flow, record one authoritative owner choice with time, revision and content identity. [Workflow](../components/BO-19.md#v1-19-d) pins it on the ticket at dispatch and rechecks before another design round and before a PR. Artifact Bridge verifies the export across accounts. Bind image feedback to each image and its version. A newer draft never wins by date. Changed approval holds only the affected step.

## Diagnose failures

Print a safe, plain reason for each failed gate, including observed value, unit, limit and affected scope. [CI](../components/BO-34.md#v1-34-b) separates each independent failure into candidate fault, existing target fault, known test defect, infrastructure or unknown. Alert when evidence is missing. Compare the exact integration input with a matching control on the selected target. Preserve unrelated regressions and block incomplete evidence.

Reuse [one base incident](../launch/POST-MERGE.md#repair-a-red-build) across affected PRs and advancing tips while the same fault persists. Give one authorized repair top priority. Notification remains the default. Never penalize an author for a proven baseline fault or pass a red gate.

Within one hour, prove a [test defect](TEST-HEALTH.md) or escalate. A fail then pass or a failure on the target alone cannot justify quarantine. Require owner authorization, equivalent independent protection, a repair issue, owner and expiry. Continue shadow runs. Restore the original requirement on expiry, changed symptoms, lost substitute or verified repair. Never auto-quarantine.

### Classify a run that never tested

[CI Diagnosis](../components/BO-34.md#v1-34-b) separates scheduling, setup and test execution on the exact attempt. A trusted provider billing refusal for the selected run and attempt plus evidence that no step ran supports **never started**. Use run-level evidence when the provider created no job. Empty pages, denied access or a timeout alone leave the cause unknown. A measured download stall during setup is a different infrastructure fault. Keep prior and independent test failures in view.

[Incident Alerts](../components/BO-35.md#v1-35-a) groups by authorized project, affected resource, proven cause and active episode. Replay 28 refusals under one binding. Expect one open incident and zero retries until evidence of recovery. Keep different bindings isolated. A shared test name is a lead only. Compare phase, signature, input set, environment and control. Two different causes under one name need separate follow-up. A common cause gets one repair owner. Re-evaluate the current required checks before declaring recovery. [Test defect rules](TEST-HEALTH.md) still apply.

## Recover the project

The [Executor](../components/BO-78.md#v1-78-c) can start on a different login with no saved chat, local state or remembered record IDs. Rediscover the project by authorized identity. Restore actions, PRs, current owners, holds, deadlines and unresolved writes from their sources. Verify the active rules and role reached each replacement and child in its current session. An installed file alone proves no delivery. Resume after reconciliation.

[Fleet](../components/BO-39.md#v1-39-a) shows ownership, active work, spare slots, eligibility and source age independently. Show account limits only to authorized readers. After a release or rollback, keep tracker closure separate from verified behavior. Require an independent ordinary-user check of the exact deployed build on the intended target before reporting recovery.

## Compare before enabling

Use the same demand, permissions, test coverage and release rules for the control and candidate. Compare open PRs, conflict minutes, useful runs, oldest age, median and p90 from **both request and PR opening** to landing. Retain deferred tickets and missing outcomes. Changing the place where a request waits can make the PR chart look healthier while delivery slows.

Start with [measurement](../components/BO-33.md#v1-33-a), [intake](../components/BO-09.md#v1-09-a), [ranking](../components/BO-30.md#v1-30-b) and the [dispatch race](../components/BO-30.md#v1-30-d). The [offline examples](landing-study.mts) challenge arithmetic, stale grants, repairs and cancellation. Run `node --test checks/landing.test.mjs` from the V1 root. They cannot prove live host behavior.

Use versioned project settings under existing owners. Analytics owns the sample interval, history and window. Tickets owns pressure, stale age and handoff timing. Scheduler owns pacing and exceptions. Merge Queue owns batch limits. The existing review and workflow rules own retries, deadlines and release permissions. Apply only valid changes and retain the prior revision for rollback. Record the effective value and source. A missing opt-in keeps the new policy observational. Keep the strict ceiling disabled by default. Reject activation on worse end-to-end delay, hidden faults, repeated effects, starvation, lost edits or incomplete recovery.
