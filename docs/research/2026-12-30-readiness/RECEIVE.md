# What reached the worker?

[December 31 answer](SECOND.md) · [Full factory callers](FACTORY.md) · [Field measurements](FIELD.md) · [Original acceptance case](JOURNEY.md)

**A worker can refuse to run correctly while the factory still fails to deliver.** The clearest example is a required guide. A simulated provider acknowledges it and runs. The installed first-turn Codex adapter cannot acknowledge it. The worker waits. A fixed-prompt recovery pass cannot settle this question.

## How to read these results

On December 31 we built 28 private packages from [V1 at fe1a9760](https://github.com/aiur-team/aiur/tree/fe1a9760bffbb00b2ea109f267511bf9f5d59687) using [pack](../../../scripts/packages/pack.mts) and [isolated installation](../../../scripts/packages/isolated.mts) outside a workspace on Node 24.22.3. All 20 selected consumer files passed together. They cover different contracts. The additional experiments below were temporary callers on that installation. They made no external submissions. They are recipes to repeat and turn into regression tests. They are not part of the distributed product or CI.

| Evidence | What it lets us count |
| --- | --- |
| Preview or a scheduled wake | A proposed action. Zero admissions or starts implied. |
| Persisted reservation and matching binding | One authorized attempt, still possibly unsent. A retry uses the original identity. |
| Provider observation of that turn starting | One start. A queue position, thread identifier or transport acknowledgement is insufficient. |
| Independently checked result and terminal observation | Count result and stop separately. A correct report does not release a worker that could still be running. |
| Served behavior for the intended audience | An earned user outcome. A merge alone cannot supply this evidence. |

## Before the first turn

Repeat these checks at the destination, then change one input between preparation and effect. Keep the other work runnable. The person approves the scope and exceptional authority. A model can suggest a route. Only the receiving operation can spend the grant.

| Required fact | Current evidence | Deliberate failure and missing proof |
| --- | --- | --- |
| Approved base, branch and workspace | [Branch caller](../../../scripts/packages/cases/ticket-branch.handoff.test.mjs) and [private reuse](../../../components/workspace-prewarming/examples/README.md). The host selects the reviewed revision, creates a private tree and checks the matching cache. | Move main before copying, corrupt a warm input and interrupt setup. Restore only compatible inputs. Still need one receiving process to report the checked-out commit, branch and isolation before model work under [#10406](https://github.com/aiur-team/aiur/issues/10406). Ticket replay in [#9095](https://github.com/aiur-team/aiur/issues/9095) does not establish workspace isolation. |
| Isolation and exclusive write scope | [Linux observation](https://github.com/aiur-team/aiur/issues/9112#issuecomment-8202818589), [claims consumer](../../../scripts/packages/cases/claims.test.mjs) and [Runtime restart](../../../scripts/packages/cases/restart-peers.handoff.test.mjs) are separate. The restart uses a simulated workspace, no claim and no required guides. | Race a duplicate claim and change parent generation. Require a verified restricted process and one current owner. A silent host cannot free its lease. [#9202](https://github.com/aiur-team/aiur/issues/9202) and [#9206](https://github.com/aiur-team/aiur/issues/9206) |
| Current promise and check | [Pickup](../../../scripts/packages/cases/creator-pickup.handoff.test.mjs) compares the link under the claim transaction. [Turn receipt](../../../scripts/packages/cases/turn-receipt.handoff.test.mjs) requires a trusted observer. | Withdraw before claim. Omit the latest acceptance line or let a host attest to an unread turn. The latter negative control exposes trust in the host. Destination evidence must name the exact task and check. [#10234](https://github.com/aiur-team/aiur/issues/10234) |
| Role, project instructions, model release, effort, tools and required skills | [Profile](../../../components/group-runner/src/profile.ts#L129) resolves pinned inputs. [Session](../../../components/group-runner/src/session.ts#L207) requires restrictions and matching digests. The [review fixture](../../../scripts/packages/cases/review-cycle.handoff.test.mjs#L265) confirms its brief, guide and read-only tool. | Omit a child, revoke a grant during delivery, change model effort or substitute an old receipt. Require no turn. A configured Compound Engineering review must include the actual approved guide closure. A received guide does not prove it was followed. [#10406](https://github.com/aiur-team/aiur/issues/10406) |
| Subscriptions and routing | [Ticket watches](../../../scripts/packages/cases/ticket-watches.handoff.test.mjs) and [listener delivery](../../../scripts/packages/cases/review-cycle.handoff.test.mjs#L327) have separate host inputs. | Require authority, installed ticket and upstream cursors before work. Bind the PR watch on opening. Drop a push, reconnect and confirm application of the current commit. No single receipt covers all of these today. [#9254](https://github.com/aiur-team/aiur/issues/9254) |

### A control that separates the adapter from the profile

Recreate the [Codex fixture](../../../components/group-runner/src/codex.test.ts#L38) with the public exports for attempt, session, profile and Codex. Use a fresh SQLite reservation per row, a simulated exclusive empty thread, the approved ticket digest and one permitted read tool. Make the transport count submissions and lose its first reply. Use the PR 8 at H1 role and guide from the installed [cycle](../../../scripts/packages/cases/review-cycle.handoff.test.mjs#L265).

| Input | Preview | Actual result | Transport submissions |
| --- | --- | --- | ---: |
| Direct control, standalone session with no required guides | Same complete candidate available | Uncertain on lost reply | 1 |
| Profile, one role block plus one pinned guide | Ready for inspection | Pending two digests | 0 |
| Same profile with a claim generation on the binding | Ready for inspection | Unsupported permissions | 0 |
| Remove the guide file | Unsupported | Missing file | 0 |
| Remove the role block | Unsupported | Invalid profile | 0 |

The [adapter](../../../components/group-runner/src/codex.ts#L45) explicitly requires a standalone binding. Its [delivery methods](../../../components/group-runner/src/codex.ts#L140) cannot provide guide receipts. The generation test adds a generation to the standalone fixture to check rejection. It cannot establish end-to-end behavior on an eligible fleet transport. [Runner follow-up](https://github.com/aiur-team/aiur/issues/9064#issuecomment-8243630564) and [#10406](https://github.com/aiur-team/aiur/issues/10406) keep capability checks separate from [#9064](https://github.com/aiur-team/aiur/issues/9064). Select a compatible receiver or hold before committing a worker. Never strip required instructions or pass a locally computed hash off as a receipt.

## No Executor

[Rehearsal on #9346](https://github.com/aiur-team/aiur/issues/9346#issuecomment-8243632359) used a temporary parent process as the explicit clock, 14 short-lived Node callers and one SQLite authority. No Executor was loaded. This checks causal order and persistence. No agent was launched.

1. Create blocking Request A at revision 1 and an independent ready step B. Scan twice. B reaches one [Runner reservation](../../../components/group-runner/src/attempt.ts). A remains untouched.
2. Submit the same direct user answer twice through [Request Service](../../../components/request/request-service/open.ts#L139) with the same revision and key. One answer receipt survives. Deny the step at use time and see a hold. Make the source page unreadable. [Triggers](../../../components/group-triggers/windows.ts) reports a gap.
3. Restore the original authority. Read the current responder, approval, evidence revision and step. [Workflow](../../../components/group-workflow/instance.ts#L56) persists one offer. Admit A once. Exit after admission, before committing the source checkpoint. No webhook is forwarded.
4. Start two new readers. Both find the original admission. Both keep the result unknown. Only after injecting a matching running witness does another pass record progress. A repeated scan yields no second offer. Final count, one admission each for A and B.

The parent supplied the ticks. The host supplied identity, capacity, grant checks and the final running observation. A first draft of the caller inferred running from admission. The stricter replay above removed that assumption. Still required for [#9346](https://github.com/aiur-team/aiur/issues/9346) are an independent wake source after every process exits, a real resume and B's actual result. Keep the pending operation discoverable even when no new event arrives.

## Interrupted review

[PR #10399](https://github.com/aiur-team/aiur/pull/10399) proves one publication recovery with a simulated endpoint. [PR #10403](https://github.com/aiur-team/aiur/pull/10403) connects the trigger and feedback to a worker reservation. The [additional joined replay](https://github.com/aiur-team/aiur/issues/10380#issuecomment-8243521110) uses both installed paths. All three repeats agreed after correcting the duplicate-source control.

| Break the journey here | Expected and observed in the temporary caller | Who still supplied the link |
| --- | --- | --- |
| Lose readiness on H1. Drop acknowledgement and replay twice. | A [sweep](../../../scripts/packages/cases/review-cycle.handoff.test.mjs#L350) reopens the same admission. Ticket 43 on PR 9 progresses independently of ticket 42 on PR 8. Each prompt identifies its own PR, head and ticket. | Host invokes the sweep, provides a complete repository view and simulates current reviewer, profile delivery and worker. |
| Withdraw readiness between receipt of instructions and dispatch. Try another ticket's attempt. | [Recheck](../../../components/group-triggers/review.ts) withholds work. A matched receipt cannot transfer to the other PR. | Authoritative reread and isolation are host obligations. The fixture cannot observe a real permission change. |
| Commit the first comment, then lose the reply. | [Publisher](../../../scripts/packages/cases/review-post.handoff.test.mjs#L139) exits in a child after a simulated remote commit. One request, one post, zero links. Deny read, restore it, inspect twice. One exact comment, one thread. With a changed round the historical link survives with zero repair notifications. | Host supplies publication permission and reconciles by project, route, round, original finding and content. An inaccessible, edited or ambiguous source waits. The reviewer has no write grant. |
| Add F2 while the writer is active. | Two verified links total. One repair notification, one writer wake, one next-turn delivery. A duplicate delivery recovers the same repair admission. | Temporary caller binds the publisher to the cycle's actual ticket, claim generation, wait and notification. It copies the snapshot, then forwards both observed identities. This is the manual relay to eliminate. |
| Writer disappears after updating the first finding. | H2 remains held with F2 open despite the supplied passing check on F1. A missing report, unconfirmed stop or disputed answer cannot clear the round. | The host supplies commits, answers and stop facts. Still need a full green CI event on H2, real disappearance and independently reconstructed state. |
| Resolve F2, recover H3, then deliver late H1 approval. | New H3 reviewer attempt. The admission trace for ticket 42 is review H1 → repair H1 → review H3. Old H1 approval cannot count on H3. | A host sweep supplies the new head. No proven push-to-reviewer listener or actual release of reviewer capacity. |
| Reuse the original comment as a different finding on H4. | Held when the control reuses the **observed** comment and thread. The first version reused old fixture names after changing the publisher. Those were distinct IDs and were correctly admitted. | Host must preserve provenance across round changes, even with different display names. |

**Next test.** Keep [#10380](https://github.com/aiur-team/aiur/issues/10380) open until the source sweep, confirmed comment and current ticket reach each other without the test copying state. Cut the process between every durable write and its response. Use a separate writer process and an actual stopped reviewer. For [#9254](https://github.com/aiur-team/aiur/issues/9254) reconnect from the last *applied* cursor. For [#9133](https://github.com/aiur-team/aiur/issues/9133) verify a repaired branch alone cannot clear a user decision. [#9346](https://github.com/aiur-team/aiur/issues/9346) removes the lead and repeats from a cold observer. No human forwards a ready, fix or answer event.

## Independent offline reports

The following are reports from the second team at [fe1a9760](https://github.com/aiur-team/aiur/tree/fe1a9760bffbb00b2ea109f267511bf9f5d59687). Treat them as proposed regressions until a reviewer reproduces the corresponding sources. No live provider, real publisher or real account was involved.

- **No Executor.** In one release exercise 11 of 15 scenarios completed. Four cuts held on an unknown effect, at code admission, reviewer admission, queue intent and upload preparation. The external driver supplied ten clock wakes and two human inputs. It could restart a known operation. It could not distinguish a committed-but-unsent intent from an effect with a lost reply. These are selected cuts, not a reliability percentage.
- **Notifications.** A consumer can lose authority between a saved finding and a writer wake. Revocation must prevent delivery. The remaining obligation still needs an authorized owner. Bind webhook and sweep to the same finding and round. The [example](../../../scripts/packages/cases/review-cycle.handoff.test.mjs#L326) uses a source signal ID and [calls the listener](../../../scripts/packages/cases/review-cycle.handoff.test.mjs#L502) before the wake admission. Replaying one ID misses the case where two sources name the same work. Reserve before sending. [#10413](https://github.com/aiur-team/aiur/issues/10413) also covers a new finding or head after a lost reply. Delivery to the first writer cannot prove that writer stopped.
- **Recovery requirement.** Keep the unresolved operation with its existing owner. Project a scoped hold with the work, age, last known effect, owner, next check and evidence needed. Surface the hold through a read-only [Attention Inbox](../../../components/attention-inbox/src/inbox.ts) source under [#10414](https://github.com/aiur-team/aiur/issues/10414). Leave age unknown without a timestamp. A partial page cannot clear a hold. Notify once if an authorized check becomes overdue. A stale read, a timeout or failure to reach the provider is never proof that an effect did not occur. No new queue or routine retry. [Triggers](../../../components/group-triggers/audit.ts) checks whether a check ran. Reserve [Alerts](../../../components/incident-alerts/src/signal.ts) for actual incidents.

## Lost launch reply

The [two client runs](https://github.com/aiur-team/aiur/issues/9064#issuecomment-8239976653) used installed clients and scripted responses. One synthetic submission, one writer exit and two fresh reads per case. The delivered and reply-lost cases returned the same checked result on each host. Only the delivered case explicitly printed the attempt count. Cancellation and deadline produced no successful publication. Both clients omitted the dynamic tool entries from history despite two host actions. Preserve independent action records.

| Cut | Safe continuation | Missing demonstration |
| --- | --- | --- |
| Accepted but explicit loss recorded | A fresh observer matches the original client, thread, turn, restriction and private result. Confirm exit independently. | One real submission, one actual start, one original attempt, one verified output. Report each count independently. |
| Caller dies during the save or acceptance is unknowable | Retain reservation. Inspect the original authority. A pending database row cannot authorize another send. Escalate visibly if lookup is inconclusive. | Crash while persisting acceptance. [Adapter](../../../components/group-runner/src/codex.ts#L103) distinguishes an explicit loss signal from an uncommitted response. |
| Cancellation or late success | Reconcile the original identity, terminal evidence and deadline. Preserve any late result separately. | Test separately with independent authority. Neither the offline case nor one permitted turn grants another submission. |

Follow [the existing procedure](../../../components/group-runner/examples/SUPERVISED.md) for [#9064](https://github.com/aiur-team/aiur/issues/9064). A qualified operator must establish an exclusive isolated profile, approved client, included-only eligible plan, no paid fallback, bounded tools and the hard stop. Keep the first allowed trial separate from an independent repeat. No login material, live permission or trial is part of this report.
