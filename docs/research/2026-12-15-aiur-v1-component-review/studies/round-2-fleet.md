[Study index](README.md) · Round 2 · 11 briefs · Research draft, 15 December 2026

# What may we start this week?

**BO-30 Scheduler leads this study.** Both projects share one subscription and two hosts. A quota sample expires as a host goes offline.

**Return one shared result.** A trace of weekly entitlements, machine slots, reservations, actual usage and rollback. Show how idle capacity can be lent without violating a task’s effort floor.

**Compare** · [Paperclip](alternatives.md#paper) · [Symphony](alternatives.md#sym) · [Gas City](alternatives.md#city)

The first method is primary. Other methods are checks. Peers share a question. Only the integration plan sets build prerequisites. The observations below describe the cited snapshots. The checks are proposed, and availability and performance remain unverified.

| Brief | Component | Lead method |
| --- | --- | --- |
| [BO-22](#bo-22) | Usage Ledger | Trace existing behavior |
| [BO-23](#bo-23) | Quota Monitor | Trace existing behavior |
| [BO-24](#bo-24) | Provider Selection | Measure against native |
| [BO-25](#bo-25) | Spend Limits | Settle interfaces |
| [BO-28](#bo-28) | Host Capacity | Trace existing behavior |
| [BO-29](#bo-29) | Build Queue | Define fresh scope |
| [BO-30](#bo-30) | Scheduler | Compare Gas City & Beads |
| [BO-37](#bo-37) | Project Runtime | Compare Gas City & Beads |
| [BO-38](#bo-38) | Machine Gateway | Settle interfaces |
| [BO-57](#bo-57) | Release Manager | Trace existing behavior |
| [BO-64](#bo-64) | Host Actions | Settle interfaces |

## BO-22

**Usage Ledger** · Trace existing behavior · Settle interfaces

Replay duplicated and corrected usage across projects. Where does a provider record become a single attributable charge?

**Starting evidence** · [Code or test](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/src/lib/aiur/usage_ledger.ex#L35-L40) · The usage ledger exposed separate results for an accepted record, a duplicate record and an error.

**Failure to test** · Replay one cached-token record and change the rate table, verifying the estimated cost changes while measured tokens stay fixed.

**Direct alternative** · Consume provider usage records by ID. Retire estimation where authoritative usage is complete and reconciliation prevents double counting.

**Peers** · [BO-23](round-2-fleet.md#bo-23), [BO-25](round-2-fleet.md#bo-25), [BO-31](round-1-learn.md#bo-31), [BO-33](round-1-learn.md#bo-33)

**Compare** · [Paperclip](alternatives.md#paper)

## BO-23

**Quota Monitor** · Trace existing behavior · Measure against native

Compare a fresh window, a stale estimate and a missing meter with the provider view. Preserve unknown capacity across every interface.

**Starting evidence** · [Code or test](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/src/lib/aiur/provider_meter_projection.ex#L350-L363) · The meter projection explicitly marked stale windows and treated missing observation timestamps as unknown.

**Failure to test** · Simulate a failed refresh during reset and verify the previous reading stays visibly stale without inventing a new allowance.

**Direct alternative** · Prefer first-party limit and reset data. Delete scraping or forecasting for providers whose native readings are timely and complete.

**Peers** · [BO-22](round-2-fleet.md#bo-22), [BO-24](round-2-fleet.md#bo-24), [BO-53](round-1-surface.md#bo-53)

**Compare** · [Paperclip](alternatives.md#paper)

## BO-24

**Provider Selection** · Measure against native · Define fresh scope

Replay expiring surplus on two accounts. How often can effort increase safely, and will every choice respect the requested minimum?

**Starting evidence** · [Code or test](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/src/lib/aiur/accounts/smart.ex#L51-L68) · The Smart ranker ordered accounts by class, then hours to reset for expiring accounts, preserving original order for ties.

**Failure to test** · Simulate expiring surplus, then stale readings and a retry, verifying effort returns to the configured minimum or waits if unavailable.

**Direct alternative** · Delegate optimization to a native router when it respects every task’s effort floor, account order and hard spending cap.

**Peers** · [BO-20](round-1-run.md#bo-20), [BO-23](round-2-fleet.md#bo-23), [BO-25](round-2-fleet.md#bo-25), [BO-29](round-2-fleet.md#bo-29)

**Compare** · [Paperclip](alternatives.md#paper)

## BO-25

**Spend Limits** · Settle interfaces · Define fresh scope

Two projects reserve the same remaining allowance before either posts usage. Who settles the debit when one attempt is cancelled?

**Starting evidence** · [Code or test](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/src/lib/aiur/orchestrator/dispatch_policy/spend_cap.ex#L9-L18) · The dispatch policy allowed an issue without a tracker identity to proceed without consulting the admission function.

**Failure to test** · Race two unticketed launches against one remaining allowance and verify a single reservation, even after the winning client retries.

**Direct alternative** · Accept native hard budgets when concurrent reservations across the relevant accounts cannot overspend. Keep a shared limit where scopes differ.

**Peers** · [BO-22](round-2-fleet.md#bo-22), [BO-24](round-2-fleet.md#bo-24), [BO-29](round-2-fleet.md#bo-29), [BO-30](round-2-fleet.md#bo-30)

**Compare** · [Paperclip](alternatives.md#paper)

## BO-28

**Host Capacity** · Trace existing behavior · Settle interfaces

Compare predicted and observed headroom with missing samples and simultaneous starts. Should a host ever promise a slot from unknown capacity?

**Starting evidence** · [Code or test](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/src/lib/aiur/gateway/capacity.ex#L42-L58) · Gateway Capacity returns infinity for missing headroom entries but distinguishes an acquisition timeout from a missing broker.

**Failure to test** · With one remaining slot, race two starts and drop the capacity feed. Require at most one grant under the configured cap.

**Direct alternative** · Use the host’s admission controls when they account for all concurrent workers and return an explicit refusal under pressure.

**Peers** · [BO-30](round-2-fleet.md#bo-30), [BO-37](round-2-fleet.md#bo-37), [BO-38](round-2-fleet.md#bo-38)

**Compare** · [Paperclip](alternatives.md#paper)

## BO-29

**Build Queue** · Define fresh scope · Settle interfaces · Compare Gas City & Beads

Define weekly shares for machine time and each provider separately. Who sets the reset window and can one initiative borrow idle capacity?

**Starting evidence** · [Code or test](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/src/lib/aiur/intent/writer.ex#L10-L22) · Intent Writer validates and timestamps a change, appends it locally and then prompts the synchronization process.

**Failure to test** · Move a ticket while offline, reconnect and replay the same edit. Both clients must converge without a second move.

**Direct alternative** · Use the tracker’s queue when shared ordering, holds and effort shares survive edits from two clients. Remove the separate ordering layer.

**Peers** · [BO-23](round-2-fleet.md#bo-23), [BO-25](round-2-fleet.md#bo-25), [BO-28](round-2-fleet.md#bo-28), [BO-30](round-2-fleet.md#bo-30)

**Compare** · [Paperclip](alternatives.md#paper) · [Beads](alternatives.md#beads)

## BO-30

**Scheduler** · Compare Gas City & Beads · Measure against native · Settle interfaces

Replay one queue on two hosts plus cloud workers. Can placement respect a disconnected host, reserved shares and a waiting high-priority job?

**Starting evidence** · [Code or test](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/src/lib/aiur/gateway/placement_policy.rs#L45-L57) · The Rust placement policy filters by slots and capabilities, then breaks ties on priority, available slots and input index.

**Failure to test** · Reverse the order of equally qualified gateways with identical capacity. Both previews must choose the same gateway and start no workers.

**Direct alternative** · Let a model or native scheduler propose placement. Keep admission and ownership checks until the chosen host enforces both.

**Peers** · [BO-03](round-1-claim.md#bo-03), [BO-24](round-2-fleet.md#bo-24), [BO-28](round-2-fleet.md#bo-28), [BO-29](round-2-fleet.md#bo-29)

**Compare** · [Symphony](alternatives.md#sym) · [Gas City](alternatives.md#city) · [Paperclip](alternatives.md#paper) · [Machinist and ESF](alternatives.md#machine)

## BO-37

**Project Runtime** · Compare Gas City & Beads · Settle interfaces

Restart one of two project runtimes on a host. Which workspaces, settings and quotas remain local, and which host limits remain shared?

**Starting evidence** · [Code or test](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/src/lib/aiur/project.ex#L22-L38) · The project module scopes keys and topics by current project identity but returns them unchanged when context is absent.

**Failure to test** · Run two repositories with the same ticket number. Reject an unscoped pause, then pause one and verify the other keeps working.

**Direct alternative** · Use a managed runtime when project isolation, shared host limits and restart behavior hold across repositories without a resident Aiur process.

**Peers** · [BO-01](round-1-run.md#bo-01), [BO-13](round-1-run.md#bo-13), [BO-26](round-1-run.md#bo-26), [BO-28](round-2-fleet.md#bo-28), [BO-38](round-2-fleet.md#bo-38)

**Compare** · [Gas City](alternatives.md#city) · [Symphony](alternatives.md#sym)

## BO-38

**Machine Gateway** · Settle interfaces · Compare Gas City & Beads

How does a caller identify a specific machine, project and permitted operation? Reject a stale peer and retry one acknowledged request safely.

**Starting evidence** · [Code or test](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/src/lib/aiur/gateway/grant_confirmation.ex#L46-L60) · Grant confirmation checks the requested peer, categories and local gateway identity against an open decision and rejects stale grants.

**Failure to test** · Lose a response and discover a replacement gateway. Check the original receipt and never send that change to the replacement.

**Direct alternative** · Use a native remote session when it addresses the intended machine and project with equivalent permissions and a verifiable result.

**Peers** · [BO-37](round-2-fleet.md#bo-37), [BO-39](round-3-embed.md#bo-39), [BO-64](round-2-fleet.md#bo-64), [BO-68](round-3-edge.md#bo-68)

**Compare** · [Gas City](alternatives.md#city) · [OpenInspect](alternatives.md#inspect)

## BO-57

**Release Manager** · Trace existing behavior · Settle interfaces

After a failed rollout on one host, which version is actually running? Verify rollback without changing another project or republishing a package.

**Starting evidence** · [Code or test](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/packaging/npm/aiur-cli/libexec/engine/restart_rollback.sh#L118-L143) · The restart helper restores a release snapshot, retries startup and returns a failure status if recovery fails.

**Failure to test** · Make both the new build and the restored build fail startup and verify that no healthy deployment is reported.

**Direct alternative** · Prefer native deployment controls that prove the installed version, a passing health check and a working rollback on the chosen target.

**Peers** · [BO-38](round-2-fleet.md#bo-38), [BO-43](round-1-surface.md#bo-43), [BO-64](round-2-fleet.md#bo-64)

**Compare** · [Machinist and ESF](alternatives.md#machine)

## BO-64

**Host Actions** · Settle interfaces · Define fresh scope

Replace one OGM broker request with a named host action. What minimal authority and result receipt prevent repeating it after a timeout?

**Starting evidence** · [Code or test](https://github.com/its-everdred/open-game-maker/blob/24f6d0d9e7b2c28297ab3d48f44ec2b1e86aac58/docs/research/2026-12-15-aiur-improvements/exhibits/mock-broker.py#L276-L295) · OGM’s broker scans workspace requests, renames each claimed file and dispatches work through a bounded thread pool.

**Failure to test** · Replay a screenshot request after losing its receipt and verify one job ran and both callers receive the same result.

**Direct alternative** · Use approved native machine actions when they enforce the same target, allowed operation and single receipt after a retry.

**Peers** · [BO-38](round-2-fleet.md#bo-38), [BO-13](round-1-run.md#bo-13), [BO-57](round-2-fleet.md#bo-57)

**Compare** · [Machinist and ESF](alternatives.md#machine) · [GitHub Agentic Workflows](alternatives.md#ghaw)
