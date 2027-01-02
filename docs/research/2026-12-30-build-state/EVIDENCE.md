# What Verify can establish

[Discussion guide](README.md) · [Component index](#component-index) · [Lean and TLC](#where-lean-and-tlc-fit) · [A rule that changed](#when-the-reference-falls-behind)

**Keep checking stable rules now. Let live experience shape the next statements.** Losing a reply must never create a second authorized launch. That is worth specifying before a pilot. Which provider can reliably recover the original session is an empirical question. Test the adapter before assuming that capability in a proof.

## Four different questions

| Question | Evidence at this snapshot | Main limit |
| --- | --- | --- |
| Does every component have a decision model? | [81 model routes](../../formal/INDEX.md) across 48 groups, plus [Dispatch](../../formal/flows/Dispatch.mts), [Landing](../../formal/flows/Landing.mts) and [Resume](../../formal/flows/Resume.mts). | A route is an entry point. A model can exist before its package. |
| Do those models pass the selected checks? | On [4f5b2206](https://github.com/aiur-team/aiur/commit/4f5b2206fefd2915fb7f19094a40344869971e2c), all 84 model digests matched the earlier snapshot. All 838 named checks passed. The contracts declare 623 invariant entries. | Several checks can exercise one rule and vice versa. Counted entries can overlap. This is an executable reference, with finite examples and explicit exclusions. |
| Does actual code agree in the cases we tried? | 14 selected comparisons ran again, covering 3,524 cases in six groups. The independent [installed package checks](../../../TESTING.md#check-a-package) also passed for 67 private packages, 128 typed consumers and 39 handoffs. | The six groups describe this selection only. 2,724 cases are in Setup. Other packages have tests outside this comparison. Do not extrapolate a percentage of correctness. |
| Does the factory work in the field? | [One Sandbox profile](https://github.com/aiur-team/aiur/issues/9112#issuecomment-8202818589) qualified. [OGM replayed a plan assembled from 119 real steps](https://github.com/aiur-team/aiur/issues/10231#issuecomment-8216630675) in a read-only comparison. The [development trial](OGM.md#what-the-two-projects-tried) covered eight actual tickets. | The check on an active game’s own ranked plan remains open. Runner [#9064](https://github.com/aiur-team/aiur/issues/9064) and the fleet exercise [#9343](https://github.com/aiur-team/aiur/issues/9343) remain open. |

**What ran against the code?** On the same clean revision, the [component suite](../../../scripts/test-components.mts) passed **3,957 tests in 356 files**, with no skips or cancellations. The [1,770 V0-related tests](PARITY.md#fresh-check-on-december-30) are a subset. A test can exercise many comparison inputs. Keep these counts separate.

**My assessment.** The model inventory is complete for the current catalog. Evidence linking individual rules to installed code is selective. The live factory still needs end-to-end tests. There is no approved denominator for every possible rule, so a “percent formally verified” or completion date would be misleading. The January target in [#10291](https://github.com/aiur-team/aiur/issues/10291) is a delivery checkpoint. It has no whole-program proof milestone.

## Who owns the answer?

1. The **component or consuming project** fixes the statement, input domain, assumptions and an observable effect.
2. **[Verify](../../spec/verify.md)** supplies a [skill](../../../components/verify/SKILL.md), tools and a read-only [proof view](../../../components/verify/src/page.ts). Look for a permitted case, a violation, a deliberately wrong alternative that the check catches, and the limits.
3. **[Tests](../../../components/group-testing/src/assess.ts)** matches evidence to the exact artifact and required case. Missing or contradictory evidence stays unverified. **[Review](../../../components/review-policy/policy.ts)** and **[Merge](../../../components/merge-queue/src/enqueue.ts)** retain their existing decisions. An example on a web page grants no permission.

[#9544](https://github.com/aiur-team/aiur/issues/9544) and [#9553](https://github.com/aiur-team/aiur/issues/9553) closed their scoped work. The reader can replay a saved result. It does not invoke a solver in the browser. See the [visual review study](../2026-12-26-proof-review/README.md), [Dashboard slots](../../../components/dashboard/design/slots.md) and [docs tracker](https://github.com/aiur-team/aiur/issues/10332). The V1 package is private. A website preview and a public npm release are different milestones.

## Where Lean and TLC fit

| Tool | Good use | Boundary |
| --- | --- | --- |
| TypeScript reference and test tables | Check allowed transitions, replays, wrong grants, corrections and a deliberately weaker rule. Exercise the actual exported operation too. | Passing examples cover the tested inputs. CI [selects affected models](../../formal/README.md#what-ci-checks). |
| **Lean 4** | Prove a small mathematical property for all inputs satisfying the stated hypotheses, such as adding links never weakening required human review. | The theorem concerns the formal definition. Matching TypeScript, authorized inputs and real storage all need separate checks. |
| **TLA+ with TLC** | Explore interleavings such as simultaneous claims, lost replies and reordered recovery in a finite model. | Record caller count, actions, bounds and assumptions about progress. Safety within a bound cannot promise eventual delivery. |
| Rust or Bash | Consider Kani for a bounded Rust function. For shell commands test actual exit, interruption, cleanup and host effects. | Tool choices are conditional. There is no mandatory second runtime, Lean install or shell theorem prover for contributors. |

The [method map](../2026-12-15-aiur-v1-component-review/implementation/integration/METHODS.md), [tool decision](../2026-12-15-aiur-v1-component-review/implementation/integration/ASSURANCE.md) and [language survey](../2026-12-17-reuse-options/VERIFIERS.md) explain which question merits another tool. Verified delivery of an editor change still needs a person or probe using that version.

**What was planned?** The [earlier method selection](../2026-12-15-aiur-v1-component-review/implementation/integration/METHODS.md#by-implementation-choice) names 78 candidate operations. For 58, a direct check was the recommended starting and stopping point unless evidence changed. For 20, it proposed extra work if warranted. Six were Lean candidates, 13 TLC and one Kani. The Lean shortlist covers PR evidence, review, spending, scheduling, build order and test results. This is a design list with a different scope from the 84 executable models above. A candidate is neither a completed proof nor a requirement to rewrite a component in that language.

### What the proof research actually covered

The [December 25 study](../2026-12-25-component-proofs/README.md) targeted [0a8fda60](https://github.com/aiur-team/aiur/tree/0a8fda60bb0e36b2e47de4289494104b6395d7c0). The original comparison counts below belong to that pin. They are separate from the 3,524 cases above.

| Original rule | Method and trusted assumptions | Historical code comparisons |
| --- | --- | ---: |
| [Review Policy](../2026-12-25-component-proofs/ReviewLinks.lean) · adding a ticket link cannot remove required human review | Lean. Fixed policies, roles, identities and exceptions. | 791,280 |
| [Component Tests](../2026-12-25-component-proofs/AssessRows.lean) · passing requires the exact latest successful observation | Lean. Validated rows, authenticated producers and trustworthy order. | 694,333 |
| [Runner](../2026-12-25-component-proofs/AttemptAdmission.tla) · one admission, recoverable after a lost reply | TLC, 5,200 states. Three callers and two calls each. Admission alone cannot establish a single external launch. | 11,556 |
| [Work Claims](../2026-12-25-component-proofs/ClaimGrants.tla) · active leases never share a file | TLC, 92,608 states. Atomic store, bounded time and requests. A backward clock breaks the assumption. | 926,080 |

Earlier Lean probes cover [evidence scope](../2026-12-17-reuse-options/probes/EvidenceScope.lean), [quarantine](../2026-12-17-reuse-options/probes/Quarantine.lean), [ticket impact](../2026-12-17-reuse-options/probes/TicketImpact.lean) and [grouped impact](../2026-12-17-reuse-options/probes/GroupedImpact.lean). A proof about scoring does not authorize a queue policy.

## When the reference falls behind

**An older disputed attempt can change today’s verdict.** Give one approved producer three passing observations of the same case. Their observation IDs are distinct, their order is 0, 1, 2 and their attempts are A, A, B. All carry evidence.

| Input | December TypeScript | Current TypeScript |
| --- | --- | --- |
| Two distinct observations of A, then B | Passed | Unverified |
| Exact redelivery of A with the same ID, then B | Passed | Passed |
| The two A observations belong to different producers, then B | Passed | Passed |

The [Lean reference](../2026-12-25-component-proofs/AssessRows.lean#L41-L52) tests for other rows sharing the **latest** attempt. [Current code](../../../components/group-testing/src/assess.ts#L30-L41) checks every previous attempt as well. Its [regression test](../../../components/group-testing/src/assess.test.ts#L50-L57) explicitly requires this stricter behavior. The old implication about a pass can remain true even when the two decision procedures disagree.

**Fresh comparison, December 30.** I verified the two archived source digests against the original report and compared the old and new TypeScript functions on the [same generated inputs](../2026-12-25-component-proofs/compare.mts#L22-L74) using Node 24.22.3. Review produced zero changes in 791,280 comparisons. Of 694,333 assessment comparisons, **1,500 passes and 2,160 failures became unverified**. None moved the other way. The counts describe synthetic inputs. They give no estimate of production failures.

To reproduce, keep the report’s generator and compare `requiresHuman` and the absence of review reasons for both revisions. For assessment compare the single verdict for each empty, one-row, two-row, three-row and repeated-ID case. Use the archived [policy](https://github.com/aiur-team/aiur/blob/0a8fda60bb0e36b2e47de4289494104b6395d7c0/components/review-policy/policy.ts) and [assessment](https://github.com/aiur-team/aiur/blob/0a8fda60bb0e36b2e47de4289494104b6395d7c0/components/group-testing/src/assess.ts) only in a trusted isolated checkout.

All four implementation digests differ from the original study. **No new Lean or TLC run is claimed here.** The two-version replay compares TypeScript behavior. Runner and Claims still need their own fresh comparisons.

## What to do next

1. **Now** · Preserve the stricter behavior. Have a reviewer approve the duplicate-attempt rule, update the independent reference for the rule introduced in [#9340](https://github.com/aiur-team/aiur/issues/9340), recheck the theorem and a weakened alternative, then compare the current package on the original grid and the three examples. Preserve the historical report.
2. **Before broader dispatch** · Repeat the Runner and Claims comparisons with current grants, store time and cancellation. Exercise a lost receipt, delayed result and revoked authority through actual hosts. Treat a missing worker as unknown until reconciled.
3. **During OGM use** · Turn the first real disagreement into a regression before generalizing. Good candidates include a reopened ticket with an older merge and a changed grant during a read. Wait on sweeping proofs of design taste, ideal scheduling or fluid UI behavior. Measure those outcomes in the product.

## Component index

Open the model for its assumptions and exclusions. Each row illustrates one rule.

- **Checks** counts named model checks. These 799 checks plus Dispatch (14), Landing (19) and Resume (6) total 838.
- **Inputs** counts selected comparisons against real code. A dash means that group is outside this sample.
- **Tests** counts passing tests by the directory containing the test file. It does not credit every component a test touches. The 356 files cover 40 groups by location. A dash means no file in this particular suite. For instance, [Donate](../../../checks/donate.test.mjs) passed 37 tests in a separate repository check.

To repeat, run `node scripts/test-components.mts --require-managers` with the [trusted V1 toolchain](../../../TESTING.md). Match each result to a selected file and its digest, then group by the [directory owners](../2026-12-15-aiur-v1-component-review/implementation/integration/groups.json). Include `components/verify` under Verify. Tests vary greatly in scope and are a poor way to rank components.

| Component | Models | One example rule | Checks | Inputs | Tests |
| --- | --- | --- | ---: | ---: | ---: |
| Aiur | [Aiur](../../formal/Aiur.mts#L13) | Setup includes only selected components and their required dependencies. | 8 | — | — |
| Alerts | [BO-35](../../formal/BO-35.mts#L26) · [BO-66](../../formal/BO-66.mts#L20) · [BO-69](../../formal/BO-69.mts#L20) | An old failure can’t reopen an incident after recovery. | 35 | — | 104 |
| Analytics | [BO-33](../../formal/BO-33.mts#L21) | Delivery figures keep open, cancelled and unconfirmed tickets in the count. | 11 | — | 114 |
| API | [BO-46](../../formal/BO-46.mts#L15) | Unauthorized calls can’t reach the owner or expose a result after access changes. | 11 | — | 41 |
| Artifacts | [BO-63](../../formal/BO-63.mts#L19) | A rejected artifact request can’t switch to a helper to bypass the refusal. | 6 | — | — |
| Budget | [BO-25](../../formal/BO-25.mts#L19) | New reservations must fit every limit, including work still open across a reset. | 9 | — | 63 |
| Chat | [BO-49](../../formal/BO-49.mts#L15) · [BO-60](../../formal/BO-60.mts#L17) | Losing thread access clears its messages and member list. | 19 | — | 67 |
| CI | [BO-34](../../formal/BO-34.mts#L24) | A failed job can’t be diagnosed from a different run or commit. | 13 | — | — |
| CLI | [BO-45](../../formal/BO-45.mts#L19) | Help loads no handlers. A command name can’t silently select a conflicting owner. | 6 | — | 41 |
| Contracts | [BO-04](../../formal/BO-04.mts#L19) | A second package can’t take over an existing operation or command. | 10 | — | 14 |
| Dashboard | [BO-48](../../formal/BO-48.mts#L18) · [BO-58](../../formal/BO-58.mts#L17) · [BO-59](../../formal/BO-59.mts#L16) | Switching projects or accounts can’t expose the previous view or its actions. | 26 | — | 488 |
| Devices | [BO-68](../../formal/BO-68.mts#L21) · [BO-76](../../formal/BO-76.mts#L16) | One approval pairs one device with one gateway before expiry. | 17 | — | 40 |
| Docs | [BO-56](../../formal/BO-56.mts#L20) | An install example needs evidence for that exact package and operation. | 8 | — | 39 |
| Donate | [Donate](../../formal/Donate.mts#L15) | Donated work needs spare allowance in both windows and can’t switch to paid credits. | 9 | — | — |
| Events | [BO-16](../../formal/BO-16.mts#L19) | A repeated event can’t notify the same subscribers twice while it’s retained. | 10 | — | 82 |
| Executor | [BO-78](../../formal/BO-78.mts#L20) | A coordinator can’t launch an unauthorized task or retry one with an unknown outcome. | 7 | — | — |
| Experiments | [BO-05](../../formal/BO-05.mts#L18) · [BO-61](../../formal/BO-61.mts#L19) | Every assigned trial counts, even if it never reports a result. | 18 | — | 64 |
| Fleet | [BO-39](../../formal/BO-39.mts#L19) | Conflicting ownership reports stay visible as a conflict. | 8 | — | 24 |
| Gateway | [BO-38](../../formal/BO-38.mts#L23) · [BO-28](../../formal/BO-28.mts#L22) · [BO-37](../../formal/BO-37.mts#L23) · [BO-64](../../formal/BO-64.mts#L18) | A retried action runs at most once and only on its intended machine. | 40 | — | 171 |
| GitHub | [BO-02](../../formal/BO-02.mts#L19) · [BO-17](../../formal/BO-17.mts#L19) | A late cache response can’t undo a newer GitHub edit. | 18 | — | 93 |
| History | [BO-31](../../formal/BO-31.mts#L19) · [BO-32](../../formal/BO-32.mts#L20) · [BO-51](../../formal/BO-51.mts#L14) | A live event and an imported copy count once. | 26 | — | 109 |
| Intake | [BO-08](../../formal/BO-08.mts#L23) | Similar wording alone can’t make two requests duplicates. | 18 | — | 155 |
| Listeners | [BO-50](../../formal/BO-50.mts#L18) | Only a current, eligible listener can wake a worker. | 30 | — | 94 |
| MCP | [BO-53](../../formal/BO-53.mts#L19) · [BO-67](../../formal/BO-67.mts#L18) | Clients can discover only authorized reads in supported versions. | 13 | — | 33 |
| Merge | [BO-11](../../formal/BO-11.mts#L29) | Only the reviewed revision can enter the queue. A lost reply can’t submit it twice. | 22 | [126](#selected-code-comparisons) | 62 |
| Models | [BO-24](../../formal/BO-24.mts#L18) · [BO-79](../../formal/BO-79.mts#L15) | One route must match the whole model request. Retries can’t silently switch payers. | 18 | — | 48 |
| Optimize | [BO-62](../../formal/BO-62.mts#L19) | A worker-count change needs comparable evidence. | 6 | — | — |
| Priorities | [BO-40](../../formal/BO-40.mts#L18) · [BO-29](../../formal/BO-29.mts#L22) | A hard prerequisite appears in an earlier build wave. | 21 | — | 126 |
| Release | [BO-57](../../formal/BO-57.mts#L20) · [BO-43](../../formal/BO-43.mts#L20) | A healthy status alone can’t confirm a release. | 14 | — | 37 |
| Request | [BO-15](../../formal/BO-15.mts#L19) · [BO-36](../../formal/BO-36.mts#L22) | Only one authorized response can decide a request revision. | 23 | — | 126 |
| Research | [BO-55](../../formal/BO-55.mts#L19) | Repeated weak evidence can’t settle a research question. | 5 | — | — |
| Review | [BO-10](../../formal/BO-10.mts#L20) · [BO-14](../../formal/BO-14.mts#L19) · [BO-06](../../formal/BO-06.mts#L20) | A passing check on an older commit can’t clear the current PR. | 34 | [154](#selected-code-comparisons) | 95 |
| Runner | [BO-01](../../formal/BO-01.mts#L21) · [BO-20](../../formal/BO-20.mts#L21) | A lost launch reply can’t start a second worker for the same attempt. | 26 | [256](#selected-code-comparisons) | 292 |
| Sandbox | [BO-13](../../formal/BO-13.mts#L18) | Workers can start only when every required restriction covers the whole process tree. | 8 | — | 51 |
| Scheduler | [BO-30](../../formal/BO-30.mts#L26) | Dispatch requires eligible work, a free slot and enough budget on the chosen host. | 13 | — | 163 |
| SDK | [BO-44](../../formal/BO-44.mts#L21) | One call sends at most one request. Invalid input sends none. | 6 | — | 28 |
| Setup | [BO-21](../../formal/BO-21.mts#L22) · [BO-54](../../formal/BO-54.mts#L19) | A run override wins only inside its project and lifetime. | 16 | [2,724](#selected-code-comparisons) | 102 |
| Skills | [BO-42](../../formal/BO-42.mts#L18) · [BO-41](../../formal/BO-41.mts#L22) | A search alias can’t redirect a lookup for an exact operation. | 14 | — | 49 |
| Terminal | [BO-52](../../formal/BO-52.mts#L20) · [BO-65](../../formal/BO-65.mts#L20) | Reading a saved plan doesn’t start a worker or require a network. | 15 | — | 3 |
| Tests | [BO-77](../../formal/BO-77.mts#L18) · [BO-12](../../formal/BO-12.mts#L22) | A passing result must match the exact artifact, environment and required check. | 20 | — | 54 |
| Tickets | [BO-09](../../formal/BO-09.mts#L40) · [BO-03](../../formal/BO-03.mts#L21) · [BO-07](../../formal/BO-07.mts#L20) | Resuming a ticket clears only the named pause. | 45 | [256](#selected-code-comparisons) | 398 |
| UI | [BO-47](../../formal/BO-47.mts#L16) | A panel’s settings can’t change a neighboring panel or the page. | 9 | — | 39 |
| Updates | [Updates](../../formal/Updates.mts#L15) | A partial scan can’t hide a pending update or advance the saved position. | 15 | — | — |
| Usage | [BO-22](../../formal/BO-22.mts#L22) · [BO-23](../../formal/BO-23.mts#L20) | Replaying usage from another host can’t charge the same event twice. | 15 | — | 69 |
| Verify | [Verify](../../formal/Verify.mts#L14) | A saved example can’t report a passing result for the current PR. | 8 | — | 48 |
| Voice | [BO-75](../../formal/BO-75.mts#L17) · [BO-72](../../formal/BO-72.mts#L15) · [BO-73](../../formal/BO-73.mts#L15) · [BO-74](../../formal/BO-74.mts#L15) | Only the confirmed draft can be sent. An interrupted reply can’t resume speaking. | 33 | [8](#selected-code-comparisons) | 127 |
| Workflows | [BO-19](../../formal/BO-19.mts#L23) · [BO-18](../../formal/BO-18.mts#L20) | A delayed workflow step can’t start on replaced input or during a hold. | 22 | — | 87 |
| Workspaces | [BO-26](../../formal/BO-26.mts#L20) · [BO-27](../../formal/BO-27.mts#L20) | A fresh workspace must start clean at the requested commit. | 15 | — | 117 |

## Selected code comparisons

These are the named Verify comparisons included in the documentation snapshot. Run the cited test on the pinned tree. Check the table inputs and expected outcome, including its negative control. Counts do not include every test in that file.

| Group | Exact comparison | Cases |
| --- | --- | ---: |
| Runner | [A turn receives the required guides only when all eight assignment checks pass.](../../../components/group-runner/test/profile.test.mts#L309) | 256 |
| Tickets | [A missing heartbeat alone can’t requeue work or trigger a notice.](../../../components/group-tickets/src/promises.test.ts#L345) | 256 |
| Merge | [Queue insertion rechecks the approved batch and the writer’s current authority.](../../../components/merge-queue/src/enqueue.test.ts#L216) | 24 |
| Merge | [Permission to self-review doesn’t confer permission to merge.](../../../components/merge-queue/src/enqueue.test.ts#L299) | 72 |
| Merge | [The same PR number in a different repository can’t prove a landing.](../../../components/merge-queue/src/observe-landing.test.ts#L205) | 30 |
| Review | [A narrower rerun can’t borrow an older passing result.](../../../components/pr-evidence-check/src/verify.test.ts#L158) | 60 |
| Setup | [Approving one connection can’t authorize changes to another.](../../../components/project-setup/src/access.test.ts#L254) | 1,536 |
| Setup | [A port change can move only the approved installation.](../../../components/project-setup/src/access.test.ts#L302) | 576 |
| Setup | [A revoked grant can’t authorize a remote handoff.](../../../components/project-setup/src/access.test.ts#L489) | 96 |
| Setup | [Only a unique, current machine that still meets the requirements can be selected.](../../../components/project-setup/src/destinations.test.ts#L354) | 512 |
| Review | [A different login or display name can’t establish a different reviewer model family.](../../../components/review-policy/test/family.test.ts#L118) | 24 |
| Setup | [A blocked upgrade leaves the existing settings alone.](../../../components/verify/test/handoff.test.ts#L60) | 4 |
| Voice | [An out-of-order speech segment can’t change the draft or cursor.](../../../components/verify/test/segment.test.ts#L38) | 8 |
| Review | [Passing the merge queue can’t replace a required check on main.](../../../components/verify/test/target.test.ts#L47) | 70 |

To refresh the model count in a trusted checkout, run `node checks/verify-models.mjs --all`. To inspect one example use `node components/verify/tools/check.mts 9061`. This selects the whole Runner model, so do not credit every check to that individual ticket. The [catalog](../../formal/INDEX.md) maps design names to owners.

[Back to the guide](README.md) · [Component capabilities](COMPONENTS.md) · [OGM](OGM.md)
