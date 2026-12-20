[Study index](README.md) · Round 2 · 8 briefs · Research draft, 15 December 2026

# Who advances a ticket?

**BO-09 Ticket Handling leads this study.** A review arrives twice while CI changes and an agent resumes. Can the ticket finish without the Executor?

**Return one shared result.** One transition table with a writer, trigger, revision, retry limit, exit and operator escape for each step. Test a straight path plus rework.

**Compare** · [Symphony](alternatives.md#sym) · [Tencent LoopForge](alternatives.md#loop) · [Fabro](alternatives.md#fabro) · [Stripe Minions](alternatives.md#stripe) · [LangGraph](alternatives.md#langgraph)

The first method is primary. Other methods are checks. Peers share a question. Only the integration plan sets build prerequisites. The observations below describe the cited snapshots. The checks are proposed, and availability and performance remain unverified.

| Brief | Component | Lead method |
| --- | --- | --- |
| [BO-06](#bo-06) | Main Branch Health | Trace existing behavior |
| [BO-09](#bo-09) | Ticket Handling | Define fresh scope |
| [BO-10](#bo-10) | PR Evidence Check | Trace existing behavior |
| [BO-11](#bo-11) | Merge Queue | Trace existing behavior |
| [BO-14](#bo-14) | Review Policy | Test a skill first |
| [BO-19](#bo-19) | Workflow Engine | Compare Gas City & Beads |
| [BO-34](#bo-34) | CI Diagnosis | Test a skill first |
| [BO-78](#bo-78) | Executor | Test a skill first |

## BO-06

**Main Branch Health** · Trace existing behavior · Measure against native

Replay an incomplete status refresh after a green result. Can a check at an older commit ever qualify the new head?

**Starting evidence** · [Code or test](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/src/lib/aiur/main_watch/state.ex#L12-L21) · The watcher retains the prior state after expiry processing when a new observation is incomplete.

**Failure to test** · Record a green commit, push another with one pending test and verify that the new tip cannot authorize a merge.

**Direct alternative** · Read a native required-check verdict directly when it identifies the exact target commit and distinguishes missing from successful checks.

**Peers** · [BO-10](round-2-work.md#bo-10), [BO-11](round-2-work.md#bo-11), [BO-17](round-2-deliver.md#bo-17)

**Compare** · [Agent Orchestrator](alternatives.md#ao)

## BO-09

**Ticket Handling** · Define fresh scope · Compare Gas City & Beads · Settle interfaces

Draw the smallest ticket state graph. Which old states become facts, which require a person, and what event wakes each remaining wait?

**Starting evidence** · [Code or test](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/src/lib/aiur/pr_lifecycle/rework_requeue.ex#L278-L308) · The rework worker separately handles changed contributions and base-only merges, including a dedicated alert for unchanged work.

**Failure to test** · Replay a merge event against a stale review label and reconcile once without relaunching a worker or requesting rework.

**Direct alternative** · Let a native task runtime resume its own work. Keep cross-tool reconciliation until an interrupted launch or merge can be recovered once.

**Peers** · [BO-03](round-1-claim.md#bo-03), [BO-07](round-1-claim.md#bo-07), [BO-18](round-2-deliver.md#bo-18), [BO-19](round-2-work.md#bo-19), [BO-78](round-2-work.md#bo-78)

**Compare** · [Symphony](alternatives.md#sym) · [Gas Town](alternatives.md#town) · [Cole Medin’s factory](alternatives.md#cole)

## BO-10

**PR Evidence Check** · Trace existing behavior · Settle interfaces

Bind the proof to the current revision. After a rebase, which checks must run again and which evidence still applies?

**Starting evidence** · [Code or test](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/src/lib/aiur/pr_merge/checks.ex#L12-L25) · The pull request reader matches the expected head and rejects incomplete or mismatched GitHub observations.

**Failure to test** · Attach an excellent screenshot from the previous commit and flag it as stale even if the change seems harmless.

**Direct alternative** · Use repository checks that verify the same head revision and required proof. Keep review judgment separate from evidence presence.

**Peers** · [BO-06](round-2-work.md#bo-06), [BO-14](round-2-work.md#bo-14), [BO-15](round-3-embed.md#bo-15)

**Compare** · [GitHub Agentic Workflows](alternatives.md#ghaw) · [Stripe Minions](alternatives.md#stripe)

**Prior skills** · [branch-cascade](https://github.com/its-everdred/skills/blob/d79730a0b7015c0bcd617c5889cb782e1d161e13/branch-cascade/SKILL.md)

## BO-11

**Merge Queue** · Trace existing behavior · Compare Gas City & Beads · Measure against native

Reproduce a base change during landing. Which queue rules can the repository host already enforce and who owns retry or withdrawal?

**Starting evidence** · [Code or test](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/src/lib/aiur/local_merge_queue/worker.ex#L23-L63) · The local queue worker checks for a prior candidate and rereads the head, base and plan before landing.

**Failure to test** · Lose the response after a successful merge and verify the landed commit before allowing the next approved change.

**Direct alternative** · Use a repository’s own merge queue when it checks the tested revision and reports the landed result. Avoid a second queue.

**Peers** · [BO-06](round-2-work.md#bo-06), [BO-10](round-2-work.md#bo-10), [BO-14](round-2-work.md#bo-14)

**Compare** · [Gas Town](alternatives.md#town) · [Agent Orchestrator](alternatives.md#ao)

**Prior skills** · [branch-cascade](https://github.com/its-everdred/skills/blob/d79730a0b7015c0bcd617c5889cb782e1d161e13/branch-cascade/SKILL.md)

## BO-14

**Review Policy** · Test a skill first · Settle interfaces

Use the same disputed finding in a routine review and a deep audit. Who can dismiss it, and when does a human have to decide?

**Starting evidence** · [Code or test](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/src/priv/workflow_engine/review_policy.mts#L118-L129) · The reviewed policy checked human approval or worker self-review and handoff against the current commit, then listed pending checks.

**Failure to test** · Have an agent mark a defect minor after the branch changes and verify an earlier approval cannot satisfy the new revision.

**Direct alternative** · Delegate severity assessment to native review. A required human approval must still be enforced outside the model’s opinion.

**Peers** · [BO-10](round-2-work.md#bo-10), [BO-12](round-1-learn.md#bo-12), [BO-15](round-3-embed.md#bo-15)

**Compare** · [gstack](alternatives.md#gstack) · [Compound Engineering](alternatives.md#compound)

**Prior skills** · [full-review-audit](https://github.com/its-everdred/skills/blob/d79730a0b7015c0bcd617c5889cb782e1d161e13/full-review-audit/SKILL.md)

## BO-19

**Workflow Engine** · Compare Gas City & Beads · Define fresh scope · Measure against native

Run mock → prototype → implementation with an approval and a branch retry. Which gaps survive native workflows? Can a saved run resume across providers?

**Starting evidence** · [Code or test](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/src/priv/workflow_engine/engine.mts#L73-L99) · The workflow engine hashed its validated definition and determined the reviewer for each active gate at startup.

**Failure to test** · Complete two parallel checks, restart before a human gate and verify neither check repeats and the agent cannot approve publication.

**Direct alternative** · Run a single-provider workflow natively when dependencies, approval gates and restart behavior match. Keep only unsupported cross-model steps in Aiur.

**Peers** · [BO-01](round-1-run.md#bo-01), [BO-15](round-3-embed.md#bo-15), [BO-18](round-2-deliver.md#bo-18), [BO-40](round-2-skill.md#bo-40)

**Compare** · [Gas City](alternatives.md#city) · [Fabro](alternatives.md#fabro) · [Tencent LoopForge](alternatives.md#loop) · [Warp Open Factory Spec](alternatives.md#warp) · [Temporal and Open Workflow](alternatives.md#temporal)

**Prior skills** · [meta-improve](https://github.com/its-everdred/skills/blob/d79730a0b7015c0bcd617c5889cb782e1d161e13/meta-improve/SKILL.md)

## BO-34

**CI Diagnosis** · Test a skill first · Measure against native

Can a short review of the failed check identify the cause and the right worker? Compare a targeted retry with the original loop.

**Starting evidence** · [Code or test](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/src/lib/aiur/ci/failure_digest.ex#L3-L31) · The failure digest ties evidence to a commit and check identities and separates known intermittent failures from incomplete reports.

**Failure to test** · Show a familiar intermittent failure in a truncated log. Allow a tentative diagnosis but never certify the entire check as flaky.

**Direct alternative** · Start with native CI diagnosis. Keep log extraction only where the agent cannot identify the failing revision and cite the evidence.

**Peers** · [BO-06](round-2-work.md#bo-06), [BO-10](round-2-work.md#bo-10), [BO-17](round-2-deliver.md#bo-17), [BO-50](round-2-deliver.md#bo-50)

**Compare** · [Agent Orchestrator](alternatives.md#ao) · [Stripe Minions](alternatives.md#stripe)

## BO-78

**Executor** · Test a skill first · Compare Gas City & Beads

Remove the coordinator midway through a run. Which exceptions benefit from a command-center agent, and which transitions should proceed unaided?

**Starting evidence** · [Code or test](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/src/lib/aiur/executor_listener.ex#L171-L188) · The Executor listener replayed subscribed events from a watermark and halted replay when delivery failed.

**Failure to test** · Close the supervising session after delegation, let a listener continue the task and verify reconnecting starts no second worker.

**Direct alternative** · Use an existing agent session as command center. Remove special supervisory machinery when delegation, handoff and recovery work with shared records.

**Peers** · [BO-03](round-1-claim.md#bo-03), [BO-09](round-2-work.md#bo-09), [BO-15](round-3-embed.md#bo-15), [BO-18](round-2-deliver.md#bo-18)

**Compare** · [Gas Town](alternatives.md#town) · [Gas City](alternatives.md#city) · [Anneal](alternatives.md#anneal)

**Prior skills** · [status-report](https://github.com/its-everdred/skills/blob/d79730a0b7015c0bcd617c5889cb782e1d161e13/status-report/SKILL.md) · [standup](https://github.com/its-everdred/skills/blob/d79730a0b7015c0bcd617c5889cb782e1d161e13/standup/SKILL.md)
