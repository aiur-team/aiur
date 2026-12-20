# What survives a disconnected claim and a lost reply?

**BO-03 Work Claims · BO-11 Merge Queue · 16 December 2026**

Use one authority for a contested action. If the destination cannot check ownership at the instant of publication, a valid claim at the start leaves a gap during handback. A worker can finish a patch offline. It must hold publication until it can safely reconcile with the destination.

The [earlier local race](../DECISIONS.md#local-claim-experiment) isolated the gap in one repository. This [executable fixture](lease-race.mts) adds two independent journals, disconnected reads, a returned owner and a reply lost after success. It exercises Git semantics only. It makes no changes to the Aiur runtime.

## Repeat the experiment

From the repository root on Linux with Node 24 and Git, run one trial or repeat with fresh repositories.

```sh
probe=docs/research/2026-12-15-aiur-v1-component-review/audit/lease-race.mts
node "$probe"
for trial in $(seq 1 12); do node "$probe" || exit 1; done
```

Each trial creates three temporary bare repositories with empty templates. Each worker has its own local repository and a symlink to the destination. Removing a worker's link models disconnection. The fixture checks that Git fails to read through that path before reconnecting it. It contacts no remote, installs no packages and removes the temporary directory on exit.

## Observed results

All 12 fresh trials passed on Linux with Node 24.22.3 and Git 2.56.1. Across 24 disconnected local claims, 24 succeeded. There was one shared winner per trial. The unprotected path accepted 12 stale writes. The protected path accepted zero. All 12 lost replies resolved from the destination after handback. These controlled cases establish a counterexample without estimating its frequency in production.

## What the checks distinguish

| Situation | Required observation |
| --- | --- |
| Both workers disconnect | Both local create-only claims succeed. The destination still has no owner. |
| Both race for the same shared ref | Exactly one Git process wins. The other reports a conflicting ref. Process start order can vary. |
| The winner checks ownership, disconnects and another worker takes over | The first worker still sees its own local claim. After reconnection an independent create on an unprotected ref accepts its stale output. |
| The former owner tries protected publication | Git rejects the old generation. Neither the protected result nor the operation receipt exists. |
| A publish fails before reaching the destination | On reconnect, both refs are absent and the generation still matches. A conditional retry is eligible. |
| Publication succeeds, but the caller loses the reply | The test observer checks success. The caller gets no return value. Its reconciliation lookup fails while disconnected, preserving uncertainty. |
| Ownership returns to the original worker | The old generation still fails verification. The previous publisher reconnects and finds successful delivery despite no longer owning the work. |
| The new owner reuses the same operation key | Different bytes conflict. An attempted overwrite fails. Identical bytes resolve to the existing receipt and preserve the original publisher. |

## Why the recovery works

The operation key is a fixed destination ref scoped to a synthetic project, issue and delivery revision. Each worker writes its intended bytes and owner generation to its own Git object store and saves a journal ref before the attempt. Staging copies the blobs. It cannot by itself publish a result.

One [Git reference transaction](https://git-scm.com/docs/git-update-ref) verifies the expected owner and creates both the result and receipt. The receipt names the original publisher and output digest. The effect in this model is the creation of the result ref itself. A second delivery cannot replace the result.

After a timeout, read the original receipt before deciding whether to retry. A changed owner can recover matching delivery and a changed input must conflict. If a lookup fails or the observed refs disagree, retain the intent and hold. Separate reads can straddle a write. Only another conditional transaction can authorize a retry.

For this fixture the entire input is a fixed one-shot delivery of exact bytes. A real key must include the destination, project, logical action and input revision. Compare all semantic inputs, including any required approval revision. Retain receipts across the full retry horizon. Mint a fresh generation on each transfer even when the same worker returns.

## Where this evidence stops

A symlink simulates reachability. It provides no process isolation. Reopening a journal simulates lost caller state. The trial does not kill a host, corrupt storage, inject clock skew, test lease expiry or exercise GitHub. A short trial retains loose Git objects. A production journal must keep every referenced artifact reachable across garbage collection or store the bytes separately. The transfer order is deliberate. Only the initial shared claim is concurrent.

[Aiur's ownership record](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/ownership/github_ref.ex) and [pre-action check](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/ownership/fence.ex) inform the scenario. This fixture neither reproduces a live defect nor proves that a GitHub merge, process launch or downstream API can be included in a Git transaction. A separately written receipt can lose the race with a remote action.

The next test for each real destination is a controlled transfer between validation and effect, followed by a dropped success response. Require zero stale effects, a retrievable outcome and no duplicate attempt. If the destination cannot enforce the generation, keep transfer and publication under one authorized writer that holds transfers while an effect is unresolved. If the outcome cannot be recovered, require reconciliation before continuing shared work.
