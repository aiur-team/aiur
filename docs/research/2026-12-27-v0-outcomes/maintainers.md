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

## From assignment to merge

The lead checked each return, requested independent review and released the original assignment after landing. Each merge passed V1 verification again on the target.

| Work | What the exercise established |
| --- | --- |
| [Peer receipt](https://github.com/aiur-team/aiur/pull/10116) | A [second live check](https://github.com/aiur-team/aiur/issues/10112#issuecomment-8153214936) matched a prior assignment across machines after the lead reopened the journal. The channel carried the lines manually. |
| [Workspace](https://github.com/aiur-team/aiur/pull/10118) and [Prewarming](https://github.com/aiur-team/aiur/pull/10117) | The checkout can start on its assigned branch. A repeated attempt preserves edits. Each restored checkout has to pass its own tool check. |
| [Ticket branch](https://github.com/aiur-team/aiur/pull/10119) | Tickets owns the public ref and notice. The comment identifies the work. The claim still decides who may write. |
| [Worker report](https://github.com/aiur-team/aiur/pull/10121) | The lead reproduced the digest and matched the PR head. The worker flagged an outdated API index already on the base. A green component run alone could not establish that the published reference was current. The return preserves that open point. |

## Second pickup

At [f6eaba1c](https://github.com/aiur-team/aiur/tree/f6eaba1c57b33d815c5e5d6d0080e00980315428) the lead tested the [combined preparation example](https://github.com/aiur-team/aiur/blob/a5938684acba68fc21c967edf413b4ace9b2b2a2/components/group-scheduler/examples/README.md#prepare-before-handoff) against two real issues.

- **Prepared by code.** Scheduler selected two workers. Work Claims reserved separate paths. Each managed worktree started on its own branch at the same pinned target. Both ran the installed toolchain. No fresh install.
- **Supervised.** The lead verified the target, scope and current claim before each GitHub action. Each issue received one link after readback — [Tickets](https://github.com/aiur-team/aiur/issues/10122#issuecomment-8153852127) and [Dashboard](https://github.com/aiur-team/aiur/issues/10123#issuecomment-8153859578). The lead connected the upstreams and sent the prepared instructions to existing sessions.
- **Replayed.** Repeating the same batch returned two recovery holds, no new assignments, branches or comments. Both workers regenerated the exact packet and acknowledged before editing. A separate regression test expired one worker's capacity sample during setup. Only its handoff waited.
- **Review.** The [Tickets writer](https://github.com/aiur-team/aiur/pull/10127) and [Dashboard writer](https://github.com/aiur-team/aiur/pull/10128) each returned their own changes. Each received the other PR’s read-only review packet. Work Claims kept the two writing assignments live. The lead used separate review reservations. Testing that same case in the planner exposed [a placement gap](https://github.com/aiur-team/aiur/issues/10125).
- **Tested offline.** Two disposable Git worktrees restored private copies of one build. The local bare remote received both branches. Simulated notice delivery and a deliberately lost reply exercised recovery without another push.

**Limits.** The first five acknowledged assignments include the lead. The lead used native messaging locally and Khala remotely. No automatic provider launch, unattended takeover, cross-machine lock or time and token saving was demonstrated. Use the [current contract](../2026-12-15-aiur-v1-component-review/implementation/launch/DISPATCH.md#before-the-first-turn) for the next comparison. Preserve a failed or held start in the record as well as successful work.

## Third pickup

At [dba848f1](https://github.com/aiur-team/aiur/tree/dba848f13f6e0550b81aa20952fedb89e3932a0d), Scheduler prepared two worktrees at one base, checked the installed tools and held both attempts on replay. Each ticket got one branch notice — [PR Evidence](https://github.com/aiur-team/aiur/issues/10129#issuecomment-8155618761) and [Runner](https://github.com/aiur-team/aiur/issues/10130#issuecomment-8155610320). The remote worker regenerated the same instructions as the lead and confirmed the live reservation before editing.

| Step | Evidence |
| --- | --- |
| Stop at the scope boundary | The first Runner return at `fa1264e9` reported a failed focused check. Two CI input files were outside the assignment. The worker stopped. The lead checked the return, released the first claim and included those files in a new assignment on the same branch. The notice stayed in place. |
| Verify the correction | Independent review of [Runner #10134](https://github.com/aiur-team/aiur/pull/10134) prompted corrections before landing. A clean caller on the merged revision accepted four cases and refused eleven. Approved original tickets now use the same handoff as follow-ups. The pilot and donor restrictions still apply. |
| Protect existing CI | [PR Evidence #10131](https://github.com/aiur-team/aiur/pull/10131) keeps an active check visible alongside a stale rerun. A separate reviewer checked the change. After landing, 80 installed-package cases and a local branch test with two advances checked when to push or wait. |

**Still manual.** The lead relayed the assignment and verified each GitHub action. The worker reported preparing a second checkout, copying two messages, checking repeat deliveries and typing the upstream and test results. A matching return digest establishes what the worker reported. The lead checked GitHub separately. Track [worker pickup](https://github.com/aiur-team/aiur/issues/10137) and [hosted results](https://github.com/aiur-team/aiur/issues/10136) separately from [live launch](https://github.com/aiur-team/aiur/issues/9064).

## December 29

**From a second machine.** For [project selection](https://github.com/aiur-team/aiur/issues/10178), the peer used the [worker pickup example](https://github.com/aiur-team/aiur/blob/a5938684acba68fc21c967edf413b4ace9b2b2a2/components/group-scheduler/examples/README.md#pick-up-work-on-another-machine). The lead had already reserved the paths, pinned the assignment and checked the public branch. The worker checked the live reservation and reproduced the same instructions before accepting. A prepared worktree does not start a model.

| Before | What changed | What the lead still checked |
| --- | --- | --- |
| Prepare a second checkout by hand | [Pickup](https://github.com/aiur-team/aiur/pull/10142) creates a local writer and checks the installed tools. A repeated delivery stops at the existing operation. | Correct reader, repository, tools, scope and recipient |
| Type the hosted verdict | [Work Claims](https://github.com/aiur-team/aiur/pull/10139) reads the branch and check from GitHub. The peer sent the original report. | Recompute the digest, confirm the exact files and head, independently read the hosted result and confirm the worker stopped |
| Assume a clean handoff means a correct change | The first [project picker](https://github.com/aiur-team/aiur/pull/10189) return at `226a7d98` had no open points. Review still found ways to use an ended session. | Return the first claim, issue a fresh assignment for the correction and review each revision |

**Avoid a wrong checkout.** The clean reader supplies the program. The writing clone supplies the worktree. On hosts with GNU `env`, keep their locations distinct with absolute paths and the [documented private inputs](https://github.com/aiur-team/aiur/blob/a5938684acba68fc21c967edf413b4ace9b2b2a2/components/group-scheduler/examples/README.md#pick-up-work-on-another-machine).

```sh
env -C "$reader" node components/group-scheduler/examples/pickup.mts "$state" "$delivery" "$branch" "$writer"
```

Use [the original reservation](https://github.com/aiur-team/aiur/blob/a5938684acba68fc21c967edf413b4ace9b2b2a2/components/work-claims/examples/README.md#check-the-assignment-from-another-machine) to answer the live challenge. If a reply is lost, preserve the first writer. A refreshed claim needs its own acknowledgement. A GitHub comment does not change who holds it.

### Which revision did CI test?

[Two earlier PRs](https://github.com/aiur-team/aiur/blob/a5938684acba68fc21c967edf413b4ace9b2b2a2/components/work-claims/examples/README.md#check-a-peers-return-without-their-checkout) reported a base older than the actual checkout. The same split appeared during project selection.

| Observation | Revision |
| --- | --- |
| Worker’s original assignment | `6eb050ed` |
| GitHub PR and event base | `2cce3176` |
| Current V1 and first tested parent | `7d786c39` |
| Submitted head and second tested parent | `b4b0e9f4` |
| [Hosted checkout](https://github.com/aiur-team/aiur/actions/runs/52464459566/job/162300959999) | `abc05253` |

The hosted check passed. Independent review found an earlier click could replace a newer project choice during a list read. A [second passing checkout](https://github.com/aiur-team/aiur/actions/runs/52466080900/job/162306302155) at `1d12c7eb` preserved the newer choice when both remained available. Review asked what happens when the second project disappears before either opens. Each new revision needs its own evidence.

Keep the original report unchanged. The ordinary handoff stays on hold when the bases disagree. [PR Evidence](https://github.com/aiur-team/aiur/pull/10175) checks the current proposal and actual ordered parents. [Work Claims](https://github.com/aiur-team/aiur/pull/10186) returns that observation separately without changing the claim. The lead compared the live Git objects and checkout directly for this sensitive change. Neither a passing job nor the receipt authorizes a merge.

**Still supervised.** The lead and worker relayed the challenge over Khala, checked GitHub actions and coordinated each new revision. The existing agent sessions predated the assignments. No provider launch, failover across machines or token saving was measured.
