[Study index](README.md) · Round 1 · 4 briefs · Research draft, 15 December 2026

# Who owns the next action?

**BO-03 Work Claims leads this study.** The PC and NUC see the same ready issue, then the winner disconnects. Can an old worker still publish?

**Return one shared result.** An authority table for GitHub facts, live claims and local evidence. Replay simultaneous starts, partitions and handback. Add shared storage only for an invariant that fails.

**Compare** · [Beads](alternatives.md#beads) · [Symphony](alternatives.md#sym) · [Gas City](alternatives.md#city) · [Addy Osmani’s Factory](alternatives.md#addy)

The first method is primary. Other methods are checks. Peers share a question. Only the integration plan sets build prerequisites. The observations below describe the cited snapshots. The checks are proposed, and availability and performance remain unverified.

| Brief | Component | Lead method |
| --- | --- | --- |
| [BO-02](#bo-02) | GitHub Access | Trace existing behavior |
| [BO-03](#bo-03) | Work Claims | Compare Gas City & Beads |
| [BO-07](#bo-07) | Issue Tracker | Settle interfaces |
| [BO-08](#bo-08) | Request Intake | Test a skill first |

## BO-02

**GitHub Access** · Trace existing behavior · Measure against native

Which gh-access behavior can ship intact? Repeat concurrent reads, a write, then a fresh head check. Count upstream calls and wrong cache hits.

**Starting evidence** · [Code or test](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/packages/gh-access/test/standalone_test.py#L102-L115) · The standalone tests expect a write to invalidate an issue read and each status verdict to reach the client.

**Failure to test** · Issue two live verdict checks and verify both reach GitHub while concurrent eligible reads share a request.

**Direct alternative** · Let a provider replace caching when it shares the same budget across callers, invalidates after writes and verifies fresh merge state.

**Peers** · [BO-07](round-1-claim.md#bo-07), [BO-17](round-2-deliver.md#bo-17), [BO-06](round-2-work.md#bo-06)

**Compare** · [GitHub Agentic Workflows](alternatives.md#ghaw)

## BO-03

**Work Claims** · Compare Gas City & Beads · Settle interfaces · Measure against native

Race two hosts for one issue. Reclaim after expiry, then reject a late write from the old owner. What needs stronger coordination than a label?

**Starting evidence** · [Code or test](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/src/lib/aiur/ownership/github_ref.ex#L229-L243) · The GitHub reference implementation checks expiry before advancing ownership and rejects reclamation of a live lease.

**Failure to test** · Race two machines for an expired claim and verify a returning worker with an old generation cannot publish.

**Direct alternative** · Accept a tracker’s atomic claim if two competing machines produce one owner and a stale owner cannot commit work.

**Peers** · [BO-02](round-1-claim.md#bo-02), [BO-09](round-2-work.md#bo-09), [BO-30](round-2-fleet.md#bo-30), [BO-38](round-2-fleet.md#bo-38)

**Compare** · [Beads](alternatives.md#beads) · [Symphony](alternatives.md#sym) · [Addy Osmani’s Factory](alternatives.md#addy)

## BO-07

**Issue Tracker** · Settle interfaces · Trace existing behavior

Which tracker facts are portable? Expose unsupported dependency edits explicitly and verify the GitHub issue remains authoritative.

**Starting evidence** · [Code or test](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/src/lib/aiur/tracker.ex#L41-L55) · The tracker checks for prerequisite support before dispatching that request to its configured adapter.

**Failure to test** · Ask an adapter without prerequisite support for blocking issues and require an explicit unsupported result.

**Direct alternative** · Use the native tracker client for a single provider. Keep translation only for callers that must work across trackers.

**Peers** · [BO-02](round-1-claim.md#bo-02), [BO-03](round-1-claim.md#bo-03), [BO-08](round-1-claim.md#bo-08), [BO-09](round-2-work.md#bo-09)

**Compare** · [Symphony](alternatives.md#sym) · [Beads](alternatives.md#beads)

## BO-08

**Request Intake** · Test a skill first · Trace existing behavior

Replay an already requested feature with one new requirement. Can a skill extend the right issue and surface the active owner before a write?

**Starting evidence** · [Code or test](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/src/lib/aiur/ticket_consolidation.ex#L36-L52) · The consolidation routine copies context and moves dependency links before closing the duplicate.

**Failure to test** · Ask again for a feature with one extra requirement and suggest extending the active ticket without changing it during discovery.

**Direct alternative** · Let the model find prior work and propose a merge of scope. Retire custom ranking when it catches duplicates without suppressing distinct requests.

**Peers** · [BO-03](round-1-claim.md#bo-03), [BO-07](round-1-claim.md#bo-07), [BO-15](round-3-embed.md#bo-15)

**Compare** · [Matt Pocock’s skills](alternatives.md#matt) · [GitHub Agentic Workflows](alternatives.md#ghaw)
