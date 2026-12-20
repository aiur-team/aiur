# The A/B/C/D test

**On hold · no runs approved · no results.** The owner can ask for “the A/B/C/D test” or “the four-way demo.” From a V1 checkout, `node docs/v1.mts abcd` prints this plan. It has no launch mode.

One question matters. **Does a working Aiur feature help the same agent deliver a small change sooner, at acceptable cost and quality?** Pick one decision that a result could change. An attractive demo alone cannot establish superiority, consistency or causation.

## During ordinary implementation

Build the authorized change once. Run its ordinary correctness and recovery checks. Keep a useful small input and expected output if one already exists. Stop. Skip comparison work, readiness polling, budget reservations and approval requests. No extra ticket, job, service or required field.

Implementation approval, a merge, green checks, unused quota, a weekly allocation and a date never authorize an experiment. Neither an Executor nor a worker can approve on the owner's behalf. There is no component-count threshold or automatic start.

## When the owner asks

1. **Prepare only.** Name one feature, its working V1 revision and a caller who could actually use it. Trace just the prerequisites it exercises. Require evidence that the feature, its dependencies and the verification path work together. If any are missing, describe the gap and leave the study on hold.
2. **Pick one tiny gadget.** Use a fresh neutral starter, one visible outcome and one failure case. All entrants build that gadget independently. The feature being evaluated is already available to B. Never ask the four entrants to rebuild the factory component or a whole product.
3. **Freeze the card below.** Use existing evidence to check comparability and budget feasibility. List unknowns. Do no trial setup, warm-up, model call or practice run. If the prerequisites cannot be verified, defer. Send the owner the proposed card and wait for a separate, explicit decision.
4. **Require owner sign-off.** Record the owner's affirmative instruction naming the exact frozen card and its limit. An agent may open a blocking Request for the experiment alone. Silence, an ambiguous “go ahead”, a previous study or an unfilled field grants nothing. Independent work continues.
5. **Check again immediately before spending.** Match approval, expiry, revisions and remaining budget. Stop on revocation, changed inputs, a lost meter or an unenforceable cap. A replacement entrant, repeat, retry or larger scope requires new approval. Never schedule a recurring comparison.

## Four fixed approaches

| Arm | What the agent gets | What to verify before proposing it |
| --- | --- | --- |
| A · Direct agent | One fresh coding session with the base tools. No factory, orchestration skill, shared history or prepared solution. | Same worker, model, effort, permissions, base and user prompt as the other arms. |
| B · Aiur V1 | The smallest working Aiur route that uses the selected feature. Executor off unless explicitly under study. | A receipt identifies the exact packages and operation actually used. A fallback to direct counts as a mismatch. |
| C · gstack | One local crew lane with its normal instructions. | Pin the harness and include lane preparation and any controller use. |
| D · Gas City | One rig and one worker assigned the same task. | Pin the provider, effort and host restrictions. Count setup, coordination and every additional model call. |

**Same worker, different scaffolding.** Use one worker per arm, equivalent disposable isolation, no product secrets, fresh caches, equal hardware, the same offline tools and the same permitted effects. Keep each arm blind to the other solutions, verifier internals and prior output. Freeze the accounting boundary and randomize the order before starting.

If an entrant cannot operate safely under those conditions, report the incompatibility. Do not silently substitute another tool, give one arm wider permissions or omit a contestant. An offline gadget can use fixture data. A missing Aiur feature cannot be simulated and counted as an Aiur win.

## Example proposal only

**A ticket badge that never hides a blocker.** Use this example only if the decision concerns verified handoff of a small UI change. Select another gadget for a different question.

> In the supplied local preview, render the two facts on the current ticket card. Display “Paused” for a hold and “Blocked” for an unmet prerequisite. Show both when both apply. With neither, show “Ready”. Use “Unknown” for incomplete information. Update in place when the fixture changes. Use text as well as color.

Supply an identical one-file starter, a local preview command and a read-only fixture selector. No server, live tracker, account setup or workflow engine. Freeze an independent check of all five outputs and a transition from both causes to a single remaining cause. Check readable text and no stale badge on a narrow screen.

Show one frame per arm for the same transition and a compact scorecard. The failure case is missing evidence rendered as “Ready”. This tiny change illustrates how each route handled the work. It cannot establish that the underlying coordination system works across machines.

## Owner approval card

Copy this once into the private review of a proposed study. Blank means **unapproved**. Leave sensitive context and approval messages out of public reports.

| Freeze before sign-off | Proposal |
| --- | --- |
| Decision, feature, caller, one gadget and excluded work | — |
| Aiur build, dependencies and readiness evidence | — |
| Base commit, prompt, fixture, verifier and rubric digests | — |
| Four tool revisions, model, effort, isolation, access and meters | — |
| Primary metric, minimum useful change, quality floor and stop rules | — |
| One assignment per arm, frozen IDs, seed, order and expiration | — |
| Per-arm and total ceilings for wall time, input and output tokens, cost and human time | — |
| Enforcement, pricing source, cache treatment, in-flight headroom and failure policy | — |
| Card digest, owner confirmation reference, time and withdrawal channel | — |

Hash the filled proposal excluding the final row. Sign-off binds that digest and one set of four attempts. Reserve the maximum possible charge including setup and verification within the authorized total. Never spend an allowance twice after a restart. Unknown exposure requires reconciliation before any further work.

## What to record if approved later

Start at release of the common request. Stop on the first independently verified artifact, including any review or repair within the allowed attempt. Keep cold setup and active work visible separately. Only use preinstalled tools if the card treats every arm alike.

| Observation | A · Direct | B · Aiur | C · gstack | D · Gas City |
| --- | --- | --- | --- | --- |
| Assignment, actual tool and evidence link | — | — | — | — |
| Verified, failed, timed out, missing or unissued | — | — | — | — |
| Elapsed to verification or cutoff and setup time | — | — | — | — |
| Input including cache hits, cached subset and output tokens | — | — | — | — |
| Total cost and human interventions with duration | — | — | — | — |
| Agent starts, tool retries and recovery outcome | — | — | — | — |
| Checks passed / required and independent correctness | — | — | — | — |
| Blind review, unnecessary surface and maintenance concerns | — | — | — | — |
| Feature measure, artifact and stopping reason | — | — | — | — |

- Include controller, worker, helper and verification usage. Keep missing meters unknown. Never add cached reads to an inclusive input count. Record cache writes and prices separately where billed. A subscription does not imply zero cost.
- Keep an assignment ledger distinct from results. Every issued assignment stays in the denominator even after a crash. Unissued arms remain visible and preclude a complete comparison. No free replacement of a failed arm. Use the same acceptance checks and a blinded rubric for correctness, readability, unnecessary dependencies and recovery.
- A single four-way demonstration is descriptive. Show failures alongside time and spend. Mark consistency unknown. A causal feature claim needs a separately approved comparison with that feature disabled. Repeatability needs separately approved independent tasks and counterbalanced rounds, uncertainty and a plan for multiple comparisons.
- Preserve raw records privately. Share only reviewed, redacted artifacts. Report the tested workload and revisions. A small win cannot rank all factories. Keep the simpler route if the difference is unclear or quality suffers.

## Evidence and ownership

[Experiments](../implementation/components/BO-05.md#v1-05-d) owns assignment and descriptive reporting. [Experiment Statistics](../implementation/components/BO-61.md) accepts independent two-group samples only. Never run its test on four outcomes for the same task. Use [the build guide](../implementation/LEAN.md) for ordinary evidence.

The [earlier pilot](../BENCHMARK.md) has five entrants, two historical tasks and its own blank worksheet. Preserve it separately. Its Rust review exercise and TypeScript routing exercise are frozen controls. Current V1 proposes TypeScript for review policy and a skill for capability routing.

The following December 20 source review explains why defaults need checking. It establishes no measured performance.

- [gstack’s Codex lane](https://github.com/garrytan/gstack/blob/ec10f54671f1d97c79c4933e3393202dd7867395/docs/captain-without-capy.md#L20-L36) pins high effort and observes spend at turn completion. Its internal limit cannot alone bound an in-flight turn. Require enforceable provider limits or a conservative independent reservation.
- [Gas City’s provider tests](https://github.com/gastownhall/gascity/blob/77fde84e822c3c59d5b1741d57413aae5d684f85/cmd/gc/codex_default_model_test.go#L45-L85) leave model and effort to local settings by default and assume broad permissions. Verify effective restrictions independently. Include [rig setup](https://github.com/gastownhall/gascity/blob/77fde84e822c3c59d5b1741d57413aae5d684f85/README.md#L66-L109).
- GitHub metadata on 2026-12-20 around 01:30 UTC showed [gstack](https://api.github.com/repos/garrytan/gstack) at 145,019 stars and 21,471 forks and [Gas City](https://api.github.com/repos/gastownhall/gascity) at 1,681 stars and 512 forks. Both were active. Gas City is the architectural comparator. This is no popularity ranking.
