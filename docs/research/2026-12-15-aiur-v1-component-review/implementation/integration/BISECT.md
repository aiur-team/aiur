# Bisect a failing merge batch

**Proposed V1 behavior for [Merge Queue](../components/BO-11.md).** When an admitted batch repeatedly fails a required check, test smaller ordered subsets to find a reproducer. Leave the [selected protected path](QUEUE-PROVIDERS.md#choose-the-path) in charge of landing. A diagnostic pass never authorizes a merge. This is a research specification. No live queue or CI jobs were changed.

Start with [GitHub queue behavior and the combined-build comparison](QUEUE.md) and the [merge bottleneck review](OGM.md). The [current Core implementation](OGM-BATCH.md) probes a retained prefix. The independent-halves proposal below is a comparison candidate. Keep the simpler existing method if it satisfies the same tests at lower cost.

## Why split only confirmed batches?

- [Open Game Maker’s retrospective](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/docs/research/2026-12-03-aiur-retrospective/voice-handoff.md#L39-L41) recommended keeping bisection. [Gas Town’s Refinery](https://github.com/gastownhall/gastown/blob/94cc82289d2ead275a62e1db4ef1d4ada4a1f98e/README.md#L651-L661) describes it. The [earlier code study](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/docs/research/2026-12-03-yegge-factory/gastown.md#L92-L97) found one retry before splitting, alongside [uncertain rollout status](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/docs/research/2026-12-03-yegge-factory/gastown.md#L141-L143). Neither establishes a speedup for Aiur.
- GitHub tests [cumulative queue prefixes](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/docs/research/merge-policy/dynamic-queue.md#L7-L11). Raising a landing limit does not create independently testable halves. In the [recorded sample](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/docs/research/merge-policy/dynamic-queue.md#L45-L57), a failed tip landed alongside a successful descendant and every Actions membership array was empty. [Two manual removals disrupted the queue](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/docs/research/2026-12-03-aiur-retrospective/04-merge-queue-and-ci.md#L35-L40) and [15 runs were cancelled](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/docs/research/2026-12-03-aiur-retrospective/04-merge-queue-and-ci.md#L14-L17).
- V0 [extracts PR numbers from branch names](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/src/lib/aiur/landing_watch/merge_group_failure_processor.ex#L475-L494) and [routes failures by classification and paths](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/src/lib/aiur/landing_watch/merge_group_failure_processor.ex#L155-L174). [Path attribution tests](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/src/test/aiur/landing_watch/merge_group_blame_test.exs#L8-L20) supply useful counterexamples. These signals alone cannot establish membership, order or causality.

## One bounded decision

1. **Freeze the failed group.** [V1-11-A](../tickets/V1-11-A.md) requires the selected provider and generation, repository, target, exact base, tested tree and ordered list of approved PRs with their head SHAs. For a queue, require the group SHA and ordered entry IDs. For a protected integration PR, require its PR ID and candidate head instead. Never infer queue entries. Bind policy, required checks, workflow, environment, test inputs and attempt IDs. Try the [known failure first](QUEUE-PROVIDERS.md#budget-speculative-checks) within an authorized recipe. A quick pass cannot clear the group. Unknown members, changing order or missing permission stop diagnosis.
2. **Check the controls.** [V1-06-A](../tickets/V1-06-A.md) must show a healthy exact base. [V1-34-B](../tickets/V1-34-B.md) identifies the first independent failed jobs by source, check and test identity. A matching base failure goes to branch health. Runner loss, cancellation, missing tests, mixed causes or incomplete logs remain separate findings with no automated split. A timeout alone proves no culprit.
3. **Reproduce before splitting.** Reuse matching native observations first. Allow at most one confirmation of a failing input, including the original group. Require the same failure on unchanged inputs. A pass on repeat suggests intermittence under the [V0 flake rule](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/src/native/flake_policy.rs#L7-L32). A different failure leaves attribution open. Neither waives the original required check.
4. **Split in the original order.** For a reproducible group of size n, take the first floor(n/2) entries and the rest. Test both separately against the same frozen base, preserving internal order and the original recipe. Visit left then right, breadth first. Confirm each failure before visiting its sibling. Run one probe at a time. Split each half that reproduces the same failure twice. A failing singleton shows a reproducer in that context. Two passing halves suggest an interaction. Keep their parent unresolved. A missing prerequisite, conflict or changed test selection makes that comparison inconclusive.
5. **Stop within budget.** A full binary tree has at most 2n−2 child groups. One root confirmation plus at most two tests per child gives a ceiling of 4n−3 additional attempts. Apply the lower project cap, shared compute budget and deadline across retries and restarts. Default to zero new jobs without explicit authority. Keep the remaining ordered work visible if any limit binds.

## Execution and recovery

Use the protected provider’s own split or test results where identity and ordering match. Otherwise [V1-11-B](../tickets/V1-11-B.md) may use an explicitly granted, isolated test operation that cannot publish, alter protection or write to the target. Keep the [local single-candidate lane](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/src/lib/aiur/local_merge_queue/worker.ex#L38-L65) separate. If neither path can test an equivalent subset, report unsupported, preserve native recovery and show the missing evidence. Never remove entries to manufacture a test.

Key each probe by immutable group identity, ordered subset, check inputs and attempt ordinal. Reserve against the shared budget and record intent before dispatch. Recheck authorization, current claim, holds and the same group or integration PR identity at the effect. [V1-11-D](../tickets/V1-11-D.md) looks up an interrupted call by key. An unknown result blocks another submission. On a changed head, base, policy or membership, discard the plan and keep earlier results as history.

Show every original entry in order with its evidence or unresolved reason. Offer a reproduced case to the existing repair owner. Only the protected queue or an explicitly authorized operator can set a candidate aside. Record the reason and original position, preserve the relative order of survivors and hold dependents. Require fresh admission, current review and full required checks on the new combination. For a queue retain [expected-head enqueue](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/src/lib/aiur/pr_merge/queue.ex#L5-L25) on submission. For either path require [per-PR landing proof](../tickets/V1-11-C.md) on the target.

## Proposed fixture for four admitted heads

Use a fake queue and a fake test operation. Start with one failed ABCD run and a verified green base. Each letter stands for a distinct approved SHA. Record all probes, remaining budget and queue mutations.

| Input | Required observation |
| --- | --- |
| Protected integration PR without queue IDs | Accept a complete protected PR receipt. Change its head or ordered membership. Invalidate the probe and never enqueue it. |
| Only C reproduces | Probe ABCD, AB, CD, CD, C, C, D in that order. Seven additional attempts. Report C. If the native queue later excludes C, retain A, B, D for fresh validation. |
| B and C fail only together | ABCD repeats red. AB and CD pass. Preserve ABCD as a possible interaction. Assign no individual fault. |
| A and D fail independently | Both halves reproduce. With sufficient budget, retain both singleton findings. With a cap of three, stop after ABCD, AB, AB. No fourth attempt on reconnect. |
| Base red, lost runner, or root retry passes | Run these separately. Report branch failure, infrastructure loss or suspected flake respectively. Issue no subset jobs. |
| Native AB already passed, reply for CD lost | Reuse AB only with matching inputs. Resume CD by key on a fresh machine. Count one dispatch for that ordinal. Missing lookup leaves it uncertain. |
| C changes, base advances, permission expires, or membership is absent | Inject each change before the next probe. Dispatch nothing from the old plan. Preserve the original order for reconciliation. No direct merge, requeue or automatic closure. |

## Reproduce the split arithmetic

Run the [in-memory check](batch-check.mts) from this directory using either runtime. No installation or repository access is needed once a runtime and the script are available.

```sh
node batch-check.mts
bun batch-check.mts
```

Node 24.22.3 and Bun 1.4.2 passed the same 2,046 cases for batch sizes 1 through 10. Each size n has 2ⁿ−1 nonempty fault sets and one passing control. The 2,036 failing cases found exactly the expected singletons when a subset failed if and only if it contained a faulty head. The ten green controls issued zero probes. Each all-failing batch reached the 4n−3 bound.

Additional checks cover the probe order, budget exhaustion, a passing retry and a failure requiring B and C together. A counterexample shows why a passing half cannot authorize a merge. A fails alone but B masks it. C fails independently, so bisection of ABCD finds only C. If B later leaves, AD fails. The script models no native permissions, queue writes, CI infrastructure or durable recovery.

Compare against native recovery on the same saved failures. Measure time to the first verified unaffected landing, additional job-minutes, incorrect attribution, manual actions and unresolved groups. Prefer native recovery alone if the split cannot improve time within budget while preserving correctness.
