# What happened before the first worker turn?

**Aiur building Aiur · 28 December 2026**

At [8c792581](https://github.com/aiur-team/aiur/tree/8c79258172de449d6cfcb833752e3cb9b37684a5) seven of eleven requested behaviors had an explicit V1 contract. Checkpoint frequency was partial. Three branch behaviors were missing. These are observations about this one workflow, not a completion percentage.

V0 [resolved a branch](https://github.com/aiur-team/aiur/blob/be8676b3/src/lib/aiur/workspace/provisioner.ex#L38-L76) and [prepared the workspace before starting](https://github.com/aiur-team/aiur/blob/be8676b3/src/lib/aiur/workspace.ex#L69-L94). The rewrite split this behavior across packages. A detached worktree and a valid cache alone left the caller to connect them.

## Baseline

| Request | V1 owner at that revision | Observed gap |
| --- | --- | --- |
| One writer | [Work Claims](https://github.com/aiur-team/aiur/blob/8c79258172de449d6cfcb833752e3cb9b37684a5/docs/research/2026-12-15-aiur-v1-component-review/implementation/launch/PLANNING.md#pickup) | A real lead journal worked. A peer still needed a live reply. |
| Prepare before spending a turn | [Scheduler, Tickets and Runner](https://github.com/aiur-team/aiur/blob/8c79258172de449d6cfcb833752e3cb9b37684a5/docs/research/2026-12-15-aiur-v1-component-review/implementation/launch/DISPATCH.md#L43) | The order was clear. Our workers were already running. |
| Private worktree at a pinned commit | [Workspace Manager](https://github.com/aiur-team/aiur/blob/8c79258172de449d6cfcb833752e3cb9b37684a5/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-26.md#v1-26-b) | Real Git. Every managed writer started detached. |
| Create the assigned branch | Missing | [BO-26](https://github.com/aiur-team/aiur/blob/8c79258172de449d6cfcb833752e3cb9b37684a5/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-26.md#L78) explicitly left branch policy to its caller. No automatic binding. |
| Keep the target warm | [Workspace Prewarming](https://github.com/aiur-team/aiur/blob/8c79258172de449d6cfcb833752e3cb9b37684a5/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-27.md#configuration) | Keys covered the commit, toolchain and setup inputs. No refresh on our live pickup. |
| Reuse setup privately | [Prewarming and Workspace Manager](https://github.com/aiur-team/aiur/blob/8c79258172de449d6cfcb833752e3cb9b37684a5/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-27.md#v1-27-c) | Verified restore existed, but depended on a host callback. |
| Deliver the current ticket and pre-prompt | [Runner, Configuration, Workflow and Build Order](https://github.com/aiur-team/aiur/blob/8c79258172de449d6cfcb833752e3cb9b37684a5/docs/research/2026-12-15-aiur-v1-component-review/implementation/launch/DELEGATION.md#worker-brief) | Both machines needed help connecting follow-ups to the original brief. |
| Load skills and check tools | [Skills and Runner](https://github.com/aiur-team/aiur/blob/8c79258172de449d6cfcb833752e3cb9b37684a5/docs/research/2026-12-15-aiur-v1-component-review/implementation/launch/DELEGATION.md#skill-delivery) | Five guide files agreed. Being able to calculate a profile did not prove session delivery. |
| Publish the branch before editing | Missing | Recovery could find an existing branch. No creation at pickup. |
| Link it on the issue | Missing | No rule for a single verified notice after lost replies. |
| Commit and push regularly | [Partial · handoff guidance](https://github.com/aiur-team/aiur/blob/8c79258172de449d6cfcb833752e3cb9b37684a5/docs/research/2026-12-15-aiur-v1-component-review/implementation/launch/CLOUD.md#L166) | Writers were asked to publish milestones. No default checkpoint at the end of a tested slice. |

## What we ran

1. **Review.** The same local Work Claims journal recorded and released nine review assignments over three PRs. The three, two and four reviews on [Tracker](https://github.com/aiur-team/aiur/pull/10109), [Runner](https://github.com/aiur-team/aiur/pull/10110) and [Scheduler](https://github.com/aiur-team/aiur/pull/10111) include revised heads. Those are handoffs, not nine additional agents.
2. **Place.** At [98f43872](https://github.com/aiur-team/aiur/tree/98f43872a4b34270d4403c279cd9506b7c6aa9b6) a trusted lead supplied current GitHub facts, allowed paths and eligible sessions. Build Order and Scheduler ranked independent work. The first script wrongly waited for every earlier lease. Limiting it to the busy worker and overlapping paths let three assignments proceed. Repeated reservations kept the original receipt. Competing reservations failed.
3. **Prepare.** A temporary host called the real Workspace Manager, then created a local branch separately. It verified the already installed CI dependencies against the project lockfile and versions. Four local worktrees needed no new dependency install. This was shared toolchain reuse, not four seed restores.
4. **Publish.** The lead created five branch refs at the same approved commit and verified one comment each on [#10103](https://github.com/aiur-team/aiur/issues/10103), [#10112](https://github.com/aiur-team/aiur/issues/10112), [#10113](https://github.com/aiur-team/aiur/issues/10113), [#10114](https://github.com/aiur-team/aiur/issues/10114) and [#10115](https://github.com/aiur-team/aiur/issues/10115). No placeholder commit. The lead supervised those GitHub writes.
5. **Deliver.** A local code worker and a remote peer reproduced the same assignment independently. Only the peer accepted that ticket. The peer prepared its own local checkout and compared an answer to a fresh request. The first reply established some previously unknown receipt fields. It did not independently authenticate them.

**Limits.** Five acknowledged assignments include the lead. The lead used native messaging locally and Khala remotely. No automatic provider launch, unattended takeover, cross-machine lock or time and token saving was demonstrated. Use the [current contract](../2026-12-15-aiur-v1-component-review/implementation/launch/DISPATCH.md#before-the-first-turn) for the next comparison. Preserve a failed or held start in the record as well as successful work.
