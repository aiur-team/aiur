# Admit work against the open PRs it can affect

**V1 acceptance proposal · 16 December 2026.** [Aiur #9049](https://github.com/aiur-team/aiur/issues/9049) closed as not planned after this review. Keep its examples with the existing owners below. Use the [landing policy](LANDING.md) for capacity, repair priority and recovery. No new queue, polling service or ticket state.

## What the incident establishes

- In [seven days][flow] OGM Core went from 8 to 14 open PRs with 516 arrivals, 448 merges and 62 other closures. The reconstructed peak was 144, including drafts across all targets. This count cannot calibrate a limit on eligible agent PRs. The [proposed 12–16][pilot] is a pilot range only.
- [Repeat conflict detection to the next distinct fix][clocks] took 52 minutes median across 34 Core receipts on 21 PRs. Unresolved cases were omitted. [Visible branch syncs][starts] affected 133/440 Core and 72/249 Games merged branches, including proactive updates. A shared file predicts possible contention. Neither a sync nor a shared file proves duplicate intent.
- [Local checkout records][starts] showed 3/66 fresh Core starts and 0/28 fresh Games starts behind. Separately, 16/16 recreated Games branches resumed older heads. Four of the 12 with a subsequent author commit still lacked some changes already present at checkout. The retained samples cannot establish fleet-wide rates or blame the scheduler for every base move.

## What to reuse and where it stops

The [report][runtime] distinguishes the observed release from staged Aiur changes. Source inspection below uses the staged commit `f27f959aa6`. It does not establish activation or measured benefit.

| Existing evidence | Boundary to retain |
| --- | --- |
| [Intake policy][intake] and [#9046](https://github.com/aiur-team/aiur/pull/9046) [admission test][running] | Intake rechecks matches. The hot-path test defers a competing ticket while a worker runs, then admits it with the worker removed. [Conflict counts][census] describe observed mergeability. They cannot supply a complete open-PR file set. [Peer rows][truncation] can truncate at 32 paths. |
| [Queue controls][queue] and [#9020](https://github.com/aiur-team/aiur/pull/9020) [weighted allocation][allocation] | Ranked sets, start triggers and reserved slots coordinate starts. A set can contain many PRs. The [gateway caller][caller] still uses the five-argument priority allocator. The seven-argument weighted function alone demonstrates no live fairness. |
| [Checkout][checkout], [base fetch][base], [regression tests][resume] and [restack][restack] | Fresh branches already try to fetch the configured base. Recreated workspaces prefer the existing remote branch. A failed fetch can fall back locally. Restacking idle dependents after a blocker merges cannot establish freshness for arbitrary launches. |

## Amend the existing fixtures

1. **Separate intent from contention.** [V1-08-A](../tickets/V1-08-A.md) compares acceptance criteria, owners and proposed paths. Extend an existing equivalent change. Keep a distinct change to the same manifest separate. [V1-17-A](../tickets/V1-17-A.md) adds PR identity, lifecycle, target, head and file coverage to the observation fixture. Include previous names on renames. After worker exit, defer the competing scoped change against the open PR, including a human PR. Let unrelated work run. Hide the conflict on page two, then change the head. Incomplete evidence stays unknown. A late close must not defeat a reopen. Retry once on the next [complete funded observation](BUDGET.md).
2. **Count one intended publication once.** [V1-09-A](../tickets/V1-09-A.md) applies the versioned, opt-in repository policy. Count distinct open agent PRs including drafts plus reserved new publications, replacing a reservation when its PR appears. A repair bound to its own PR consumes no new place. It still respects other conflicts, permissions and holds. Show count, limit, blocking PRs and evidence age. At 12 open and a limit of 10, refuse fresh work and allow an eligible repair.
3. **Race the final place.** At 9/10, give two hosts identical previews for disjoint tickets. [V1-30-D](../tickets/V1-30-D.md) must show one fresh grant. [V1-03-A](../tickets/V1-03-A.md) reserves the last place and write scope together at coordinated admission. Drop the reply and repeat from another host. Reconcile by key before reuse. An unsupported authority cannot promise a hard limit. External PRs can still arrive. Reconcile excess without cancelling live workers.
4. **Prefer finishing work.** [V1-30-B](../tickets/V1-30-B.md) ranks an eligible repair ahead of fresh work within the affected repository. Preserve independent projects’ shares, count provisional grants and lend unused capacity. Test a sustained repair stream against a second funded project. A queued position or an opened PR cannot authorize integration.
5. **Check the chosen revision.** [V1-37-C](../tickets/V1-37-C.md) records dispatch base A and target tip B observed at checkout. If a fresh launch requires the current base and A moved, recompute eligibility and prepare B under a new input digest. [V1-26-B](../tickets/V1-26-B.md) verifies the requested commit against actual HEAD. On resume preserve head H and edits, record ancestry against B and route divergence for reconciliation. Simulate a failed fetch and another advance before first commit. Report unknown or later drift separately. Never reset work or claim fresh evidence from a cached checkout.

## What would change the decision

Replay the same burst, capacity and base changes with running-only checks, then open-PR checks, then the additional limit. Include a shared manifest, a harmless shared document, a repair and an unrelated repository. [V1-33-A](../tickets/V1-33-A.md) retains unfinished work and missing joins. Record request-to-verified-delivery p90, conflict retries, incorrect deferrals, idle slot time and GitHub reads. Reject any double grant, lost edit or starvation. Leave the extra limit off if it fails to improve delivery or recovery under matched load. The [report’s coverage gaps][coverage] preclude a retrospective speedup claim.

[flow]: https://github.com/its-everdred/open-game-maker/blob/3702e3409d7805d7b97217548353670f959ca423/docs/research/2026-12-15-aiur-improvements/ogm-merge-bottleneck-report.md#L23-L39
[pilot]: https://github.com/its-everdred/open-game-maker/blob/3702e3409d7805d7b97217548353670f959ca423/docs/research/2026-12-15-aiur-improvements/ogm-merge-bottleneck-report.md#L14
[clocks]: https://github.com/its-everdred/open-game-maker/blob/3702e3409d7805d7b97217548353670f959ca423/docs/research/2026-12-15-aiur-improvements/ogm-merge-bottleneck-report.md#L41-L52
[starts]: https://github.com/its-everdred/open-game-maker/blob/3702e3409d7805d7b97217548353670f959ca423/docs/research/2026-12-15-aiur-improvements/ogm-merge-bottleneck-report.md#L102-L106
[runtime]: https://github.com/its-everdred/open-game-maker/blob/3702e3409d7805d7b97217548353670f959ca423/docs/research/2026-12-15-aiur-improvements/ogm-merge-bottleneck-report.md#L118-L130
[coverage]: https://github.com/its-everdred/open-game-maker/blob/3702e3409d7805d7b97217548353670f959ca423/docs/research/2026-12-15-aiur-improvements/ogm-merge-bottleneck-report.md#L147-L149
[intake]: https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/scripts/ticket-intake-policy.mts#L18-L25
[running]: https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/src/test/aiur/orchestrator/dispatcher/overlap_admission_test.exs#L15-L49
[census]: https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/src/test/aiur/landing_watch/conflict_census_test.exs#L5-L26
[truncation]: https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/src/lib/aiur/overlap_reviewer/live_index.ex#L72-L84
[queue]: https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/src/lib/aiur/config/schema/build_queue.ex#L10-L33
[allocation]: https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/src/lib/aiur/gateway/allocation.ex#L22-L40
[caller]: https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/src/lib/aiur/gateway/capacity.ex#L168-L184
[checkout]: https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/src/lib/aiur/workspace/checkout.ex#L27-L64
[base]: https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/src/lib/aiur/workspace/checkout.ex#L136-L145
[resume]: https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/src/test/aiur/workspace/checkout_test.exs#L46-L87
[restack]: https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/src/lib/aiur/orchestrator/restack_scheduler.ex#L46-L65
