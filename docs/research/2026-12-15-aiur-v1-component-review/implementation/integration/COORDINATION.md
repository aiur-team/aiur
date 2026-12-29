# What survives the loss of the originating machine?

**Decision for the V1 ticket plan · 16 December 2026.** This contract applies to coordinated work from the first runner and tracker fixtures. It supersedes the optional publication of attempt evidence in [the earlier storage study](../STORAGE.md). It requires no new database for a direct agent run. See [current evidence and outstanding checks](CREATOR-REQUESTS.md#what-failed-and-what-exists).

## Give Paused and Blocked first-class treatment

Keep three lifecycle values. Display **Open, Active, Done, Paused and Blocked** as named, filterable conditions. A ticket can satisfy several filters. Count distinct tickets in totals. Always show the primary phase, both applicable conditions, their causes, evidence age and any uncertainty. Include an explicit pause and resume action for authorized users. The CLI, board, detail view and API consume the same projection. A hold on one project or one machine is a different control from a ticket pause.

| Fact | Authoritative evidence for coordinated tickets | Meaning |
| --- | --- | --- |
| Open, Active or Done | Native tracker state and incarnation plus a shared confirmed start for that incarnation | Open until an accepted start, Active through waits, Done on closure. Track delivery separately. A native close without final proof cannot discharge an artifact. |
| Paused | A present `aiur:paused` label **or** an effective versioned hold covering this ticket | Stop admission for the affected scope. For existing workers request a safe stop and expose acknowledgement separately. A lost worker is never shown as stopped merely because a pause exists. |
| Blocked | `aiur:blocked` for a manual external dependency, unresolved required native edges or a required unanswered Request | Show each cause separately, including the precise step it affects. A recommendation, cancellation or missing evidence cannot substitute for a required artifact or Command. |
| Owner and progress | Shared work claim, generation and per-child launch records | Distinguish the authority to write, most recent confirmed start, liveness and delivery. An Active ticket may have zero live workers. |
| Unknown | Missing, inaccessible, partial, stale or conflicting required evidence | Retain dated facts for display when still authorized. Mark affected eligibility unknown and withhold the effect. A known blocker remains visible during an incomplete read. |

The two label spellings are proposed V1 conventions. No live labels or V0 workflows are migrated here. A raw manual label is a persistent independent stop until explicitly removed by a permitted actor. A timed operator hold remains a separate, versioned record, with the [existing 24-hour default](https://github.com/aiur-team/aiur/blob/main/docs/research/product-decisions.md#operator-hold-expiry), renewal and reminder. Do not mirror a timed hold into an indistinguishable persistent label. UI pause must say which scope and duration is being set. Expiring the timed hold never removes a raw label. Only an authorized explicit resume can remove a manual stop. A user who can edit labels outside Aiur can also change the raw signal. Repositories needing stronger authorization must require a protected hold in addition.

For a [managed deferral](CREATOR-REQUESTS.md#resume-exactly-one-hold), record a verifiable end and a review time. Catch up after a missed event. Release only the matching version and preserve intervening priority decisions. A manual stop stays in force.

### Why this split

- A five-value enum makes scanning easy, but Open + Paused and Active + Paused resume differently. Paused + Blocked loses a cause. Eleven named legacy labels already required [102 transition pairs](../STATE.md#what-can-be-removed).
- A label is cheap to observe in an existing issue listing. V0 [already recognized a prefix-based pause](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/src/lib/aiur/orchestrator/operator_holds.ex#L13-L34). [Gas City](https://github.com/gastownhall/gascity/blob/7b8fe12c52201372714904511380f9d423a01ca2/internal/beads/beads.go#L246-L257) also preserves raw reasons behind three states. Keep native blocking edges instead of copying each derived change into labels.
- GitHub [adds labels](https://docs.github.com/rest/issues/labels#add-labels-to-an-issue), [replaces a set](https://docs.github.com/rest/issues/labels#set-labels-for-an-issue) and [removes a name](https://docs.github.com/rest/issues/labels#remove-a-label-from-an-issue). The [published schema](https://github.com/github/rest-api-description/blob/76c08e16301ac89683775fa478bd3ce75b15fb96/descriptions/api.github.com/api.github.com.json) gives removal a name, with no expected hold version. Never replace unrelated labels or blindly retry a delayed removal after a re-add. A label alone cannot prove a launch, provide a lease or make a GitHub edit atomic with a process start.
- GitHub's [blocked-by list](https://docs.github.com/rest/issues/issue-dependencies#list-dependencies-an-issue-is-blocked-by) is paginated. Check all required pages and typed outcomes. A vanished edge or missing access cannot be interpreted as an empty graph. Use the small authoritative record for intentional releases where a tracker cannot express them reliably.

### A ticket can have a blocked step and work to do

Show the unmet result and the next authorized action together. [The handoff procedure](HANDOFFS.md#finish-what-can-run-park-and-resume) saves an unfinished step and reconciles its actual release condition. It does not create a manual pause, clear a separate hold or authorize work behind a whole-ticket blocker. Reconstruct the wait from the shared authority when another host takes over.

## Minimal shared evidence

Use the existing ticket ownership record as the first candidate for a small, conditionally updated journal. [V0 already distinguishes instances on one host](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/src/lib/aiur/ownership/record.ex#L1-L22) and [compares the previous object ID and rereads ambiguous writes](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/src/lib/aiur/ownership/github_ref.ex#L1-L18). Test the target repository's actual permissions, conditional write support, cost and retention before adopting it. A branch name, force push, local SQLite, shared filesystem path or synced independent copy is insufficient proof. [Beads explicitly limits leases to a granting replica](https://github.com/gastownhall/beads/blob/4c21ddec803fe9c9c36e23d4605b0eade98af753/internal/storage/issueops/lease.go#L164-L170).

**One contract, two modes.** Direct, unticketed calls can use one approved local or hosted route and cannot publish under a shared ticket claim. Coordinated mode requires a durable authority readable independently of the originating host. Prefer an existing conditional store or a provider offering equivalent receipts. A single-writer service hosted only on the lost machine fails this test. Consider shared PostgreSQL for transactional limits spanning keys only after measuring the simpler alternatives. Do not start a database, gateway or Executor to read a saved result.

| Key or value | Required guarantees |
| --- | --- |
| Ticket identity | Tracker service and instance, immutable project/repository and issue IDs, ticket incarnation. A repository rename preserves identity. An identically numbered issue elsewhere is distinct. Reopening creates a new incarnation. A missed close/reopen requires reconciliation. |
| Work authority | Canonical work key, exclusive authenticated claimant and unique dispatch key, placement ([destination revision and option](DESTINATIONS.md#identity), local instance and boot or scoped provider binding), fresh generation per transfer, authority time and expiry. Account aliases cannot create new work keys. A claim can be contested only within its actual write scope. Shared placement never identifies a claimant. Recheck the winning identity at renewal and effect. |
| Delegation | Under one parent claim, record a stable child key, allowed scope, parent generation and attempt ID. Explicitly grant nonconflicting work on the same ticket to multiple agents on either machine. A second instance may host a child. It cannot become a competing parent. Check conflicting write sets across tickets, including shared manifests. One authorized parent publishes the combined result. |
| Durable decision inputs | Current queue and ticket holds with owner, version, reason, release condition and expiry where applicable. Resolve dependencies, approvals and outstanding Requests from authoritative readers by scope, including a bounded listing without local IDs. Preserve revisions and coverage. |
| Launch and completion | Reserve once by semantic operation key and intent digest. Bind attempt, approved scope, generation, limits and prepared input digest before calling the provider. Retain acceptance, result digest or unresolved outcome by key across takeover and retries. Store only opaque references allowed by the repository's visibility. Keep transcript, prompts, private answers and raw credentials out. |
| Liveness | A dated observation of the bound attempt, local boot or hosted request and session. A queued receipt cannot establish liveness. Expired observations cannot authorize replacement. No per-agent heartbeat writes to GitHub. Retain unresolved receipts through the entire retry horizon. Compact only after the owner can still prevent replay. |

### Control and conflict boundaries

- [V1-09-B](reviews/01-13.md#v1-09-b) reconciles explicit control intents outside pure projection. [V1-07-B](reviews/01-13.md#v1-07-b) handles supported tracker edits only. For strict manual controls use the protected record. Name-only GitHub removal cannot protect against a stop removed and re-added in between. Where conditional release is unavailable, surface the current native control for deliberate operator resolution. Never report success until reconciled. Include protected blocks as independent causes, even while the raw label is absent.
- Per-ticket conditional writes cannot exclude two tickets promising the same manifest. [The offline experiment](REPLAY.md) reproduces this failure. Reserve the whole set of overlapping writes under one repository authority or prove disjoint work before admission. Fail a contested set as a unit. Permit independent preparation with isolated outputs. A shared manifest edit needs one designated writer. Measure false conflicts before adopting finer locks.
- During a strict pause, one child can stop while another is partitioned. [V1-37-C](reviews/27-39.md#v1-37-c) retains uncertain occupancy. Unaffected work with proven free resources continues. A receipt for the control is distinct from acknowledgment by each child.

### Child ownership at admission

[Work Claims](../components/BO-03.md#v1-03-a) owns the clock, generation, scope and child deadline. Runner checks `ownsChild` before a coordinated start. Host, budget, queue holds and protected writes retain their own checks.

- Serialize by repository. Sample the authority clock under the lock. Persist the latest valid millisecond reading with leases and receipts even on a refusal or replay. A missing, unsafe or earlier reading cannot grant work. Exact retries can still return history.
- Require the same holder, generation, child and covered scopes. Both the parent and the original child grant must still be live. Renewing the parent never extends a child. Transfer starts a new generation. Expiry alone cannot prove that a child stopped or free its scope for another child.
- A store must supply milliseconds and return its decision synchronously. A future reading, including one in the wrong unit, can block that repository. Pause its writers. Only the operator may repair the clock after reconciling all leases, grants and receipts with their destinations. Never lower the clock automatically.
- After confirmed cleanup, release or transfer the parent before granting the same child scope in a new generation. The old generation cannot reuse it.
- Restore the clock and child evidence on restart. Initialize a missing clock only for an empty store. Reconcile older records with the authority before admitting more work. Never infer a child deadline from today's parent or treat a previous success as permission to write.

### Reading the operation sketches

These names describe evidence in a particular call. They require no common service or new database. Pass only the facts for the selected case. If the caller can already supply the data, keep the decision local and pure.

| Name | Minimum meaning for the example |
| --- | --- |
| `TicketEvidence` | Snapshot with scoped native state and incarnation, labels, holds, prerequisite results, required Requests, claim and confirmed starts. For review or closure include open PRs, checks, remaining work and generation-bound final proof. Carry the reader's source revisions. Evaluate time only at the supplied `atMs`. |
| `Cause` | Stable identity, source revision, affected scope and release condition. For a timed hold include its authorized expiry. Order by scope and stable ID. Multiple causes can apply to one step. Withhold private details outside the reader's grant. |
| `Coverage` | For each required source distinguish complete, partial, stale and unavailable. Empty data from a failed or incomplete read never clears a restriction. Unknown lifecycle or delivery is represented by null. A dated prior observation can be shown separately. |
| `TicketDecision` and `StepEligibility` | BO-09 returns a phase, delivered result, separate pause and blocker lists, coverage, eligibility and at most one action. A step needs only the relevant causes, coverage and eligibility. A known prohibiting cause gives false. If a required fact is missing and no prohibition is known, use null. Neither result admits a start. Recheck current authority before any effect. |
| `ChildObservation` | Work identity, claim generation, child and attempt IDs, local boot or hosted binding and receipt, last observation and stop acknowledgment. Use unknown for missing data. A mirror never counts as another child. Group by work and generation without dropping authorized siblings. |

### A decision on a second machine

Use one Active ticket with a strict pause on the wiring step, a manual external block, a missing hit event and a required design Request. Give both readers the same authorized snapshot. The audio fixture belongs to an independently permitted step.

| New observation | Expected decision for wiring |
| --- | --- |
| Cold reader on machine B, no local agent | Active, one pause and three blockers. Return no action. B can still identify the separate fixture work. |
| Release the pause and accept the same Command twice | Active, no pause, manual block and missing event still visible. No launch. |
| Clear the manual block. The event listing loses page two | Keep the known unmet result visible and flag partial coverage. Withhold wiring. |
| Recover a complete listing, see a draft PR | Still blocked. The agreed ready revision has not been observed. |
| Verify the current ready revision and all other grants | Reuse the saved clip. Competing resumes can admit only the same scoped child once. Recheck the landing result before declaring delivery. |

The explicit pause in this example covers only wiring. A ticket-wide pause also stops the fixture. The same test with a non-blocking Request omits that cause entirely. Run this case against local fixtures first. A passing model cannot establish live cross-machine recovery.

### Required revisions to the earlier sketches

1. **BO-07 and BO-17** supply scoped, versioned evidence with independent completeness for labels, dependencies and tracker incarnation. Fetch once per eligible refresh through BO-02. Replaying an old notification cannot erase a newer fact. Treat a tracker-provided Active as a candidate until the shared launch fact is confirmed.
2. **BO-09** consumes the same immutable evidence vector and explicit clock on every host. In addition to the next action, return lifecycle, delivery (true, false or unknown), independent pauses and blockers with stable reason IDs, coverage and eligibility for the requested scope. This replaces the single-reason assumption in the first `decide` sketch. Sort causes deterministically. Show incomplete reasons even when the next action is none. Never infer a transition from a user's local clock or a page view.
3. **BO-03, BO-25, BO-28 and BO-30** reserve by scoped dispatch key. A preview never grants capacity. At admission recheck holds, blockers, account, destination, claim and generation. Each machine has one effective ceiling across all its instances. A known failed grant releases only its own unused reservations. Hold uncertain spend until reconciled.
4. **BO-01 and BO-37** publish launch intent before the effect. Admit each authorized child once. A confirmed start must be independently recoverable via a shared receipt or stable provider lookup. If A vanishes between acceptance and confirmation, query that key. An inconclusive reply is **unknown**, even after lease expiry. Withhold automatic recovery on providers unable to meet the guarantee. Do not convert a reservation to Active or expose a second Start button.
5. **BO-32, BO-38 and BO-39** expose one row per ticket with a deduplicated list of child attempts, ownership generation, last observations, acknowledgement and unavailable details. A cold reader uses the shared sources directly, without an RPC to A. Recover authority before reattaching. A transferred claim does not kill an existing process.
6. **BO-11 and every other effect owner** must validate generation at the protected destination or use one publisher that serializes transfers and effects. Recover a lost success by key before retrying. A shared claim in one database cannot transact a separate provider call. If the backend cannot fence or reconcile the effect, refuse unattended conflicting writes.

**Race boundary.** A raw GitHub stop added before the last authoritative read must prevent admission. Between that read and an external effect there is no cross-system atomicity. Report pending acknowledgement and stop at the next safe point. For strict pause, commit a versioned hold against the same admission authority and serialize it with grants. After acknowledgement no new grants may be issued under that scope. A partitioned machine cannot promise immediate stop. Show which workers acknowledged and which are unknown. Permit unrelated work with independent evidence and budgets.

**How to check a protected write.** In the [two-connection replay](../../../2026-12-17-reuse-options/probes/CLAIMS.md), checking a second row in the same statement still allowed an old worker to overwrite the new result. For a local database, prefer a generation condition on the row being changed, or lock the grant through the write and receipt. A shared key handles duplicates of one intent. Recheck ownership independently for a different intent. Do not require a database for standalone use.

### Recovery before a pull request

[Verify the published branch](../launch/CLOUD.md#published-work) separately from the attempt and the claim. The [local Git control](REPLAY.md#before-a-pull-request) demonstrates a former writer can still advance an unchanged branch. Distinguish recoverable work from authority to continue.

## Recover the current work

**Rebuild from each owner.** At startup, on relevant changes and after gaps, include obligations without a session or a PR. A first complete authorized pass must account for each eligible item or give the exact barrier. A desktop assignment left in a message can be a hint. Only an approved binding constrains placement. No hand-filled membership file, second ledger or live Executor is required.

| Question | Authoritative record | Who reads it |
| --- | --- | --- |
| What is the current work? | Issue Tracker supplies the native issue and PR references. Build Order supplies verified edges. Build Queue owns desired order and per-peer application receipts. | Ticket Handling derives eligibility from these and [current controls](#control-and-conflict-boundaries). Scheduler ranks eligible options even with no active agents. |
| Who can act? | Work Claims owns the fenced writer. Ticket Handling keeps [PR responsibility](LANDING.md#keep-an-owner) through landing or authorized closure. Runner owns attempt identity, liveness and exit evidence. | At intake and before a replacement, find the same ticket or verified fault and existing repair across branches and gateways. A label, timeout or matching filename cannot supply or release a claim. |
| What holds it? | The tracker owns raw labels. Ticket Handling reconciles ticket holds, Build Queue owns queue intent, Project Runtime owns project controls. Configuration supplies effective limits. | Each consumer reads the current scoped causes. On confirmed holder exit mark the timed hold orphaned at the next observation. Show reason, current owner or gap, revision, renewal and expiry. A lost heartbeat is uncertainty. Notify the responsible operator once. Expiry removes only the matching timed cause. |
| Which lane gets it? | Workflow owns the [saved step](HANDOFFS.md#a-wait-that-outlives-its-caller). PR Check reads current proof. [Merge Queue](LANDING.md#recover-a-removed-entry) owns actual admission and landing evidence. Release owns target verification. | Derive candidates for test, merge and publish separately from the same current scope. Keep actual queue positions, decisions and receipts. Never infer success by subtracting two lists. |

**Loss before any PR.** A claimed child disappears before publishing or parking. [Project Runtime or an existing authorized timer](DESTINATIONS.md#recovery) outside that session checks the expected sign of life. At a missed deadline, open one scoped episode and query Runner by the original key. Planned sleep is distinct from lost coverage. Neither silence nor an unavailable observer proves termination. Keep the slot reserved while occupancy is uncertain. Check for outstanding effects by their original keys. No automatic claim release or replacement. Reconcile or fence the original writer before handoff.

**The cold start check.** Remove the coordinator, transcript, local lists and listener. Leave two ready assignments, an orphaned timed hold under an independent hard stop, a parked child, a decided Request and an uncertain publish. [Fleet View](../components/BO-39.md#v1-39-a) shows each permitted row with owner, placement, last evidence and age, blocked step, next action and deadline. Mark partial sources. Keep hidden projects private. Reconcile the publish by key. A view never refreshes upstream or dispatches work.

For a repair wake, [Runner](../components/BO-01.md#v1-01-b) supplies the current PR and head, failed check and smallest permitted excerpt, effective rules, scope and expected proof. Fetch more only for a named gap. Preserve attempt identity on recovery. A smaller brief never licenses another launch.

[Executor](../components/BO-78.md#v1-78-b) may add intent and open questions. Bind the current role, rules and [one reusable operation](HANDOFFS.md#before-writing-a-helper) to the actual receiving session. Require evidence of delivery before the next affected step after a rule change. A running session with the old brief cannot bypass the new control. Keep independent work moving.

## First acceptance run

Before any coordinated self-build, use the BO-01, 03, 07 and 09 fixtures together. Do not wait for the optional fleet UI. Repeat on two real authorized hosts before claiming distributed support. A fake store alone never proves provider behavior.

1. A runs two instances. A and B see repository R, issue 42. S also has issue 42. Both A instances contend for R. Exactly one claim wins. Under it run one child per instance on disjoint files and a third on B. Reject an overlapping fourth, then replay the winning key. Require three distinct accepted attempts. Simulate a saturated host and an independent account separately.
2. Set both manual conditions, one renewed timed hold, a native dependency and a required Request. Permanently remove A, including its disk. Cold-start a reader on B with empty local state. Recover Active, Paused and Blocked with every cause, claim generation, child IDs and confirmed start facts. Keep the lost host's health unknown. S remains unaffected. A denied reader sees no private history.
3. Remove only the manual pause. Deliver the old expiry and a stale Command. Nothing resumes. Resolve each other cause in a different order, including a cancelled dependency that never delivered. Do not relaunch existing children. Only after release and reconciliation may a new eligible action be admitted. Replay identical facts in both clients and require equal output.
4. Repeat the loss immediately before and immediately after provider acceptance. Prove a single launch or a visible unresolved intent with zero speculative retries. Transfer authority, reconnect the obsolete owner and reject a stale commit. Reopen the ticket and reject every previous-generation completion.
5. Block the shared source and one tracker page. No start or merge may depend on the missing fact. Reconnect and recover from durable sources with bounded calls. Compare against [the dashboard budget experiment](BUDGET.md). Record age, time to verified recovery, extra reads/writes, lost and duplicate effects and work still needing intervention.

**Reject this design** if two authorized readers with the same facts disagree, owner loss erases a confirmed fact, stale approvals release newer holds, a stale effect wins, or adequate freshness exhausts the measured API budget. Try a narrower record or a shared transactional authority before adding another synchronization service.
