# Can another person or machine trust the result?

**V1 design review · 20 December 2026.** Give one worker one test to reproduce. The worker returns the right file, but also edits the test. If the system accepts that outcome, changing the prompt is a weak remedy. Preserve the original case and have the caller compare the actual changes and result.

Use the following questions to review an existing handoff. They do **not** prescribe seven sequential steps, a service, new state, mandatory reviewer or universal CI gate. The first application is the [Runner pilot](../launch/PILOT.md#one-runner-example). This is a proposal. None of the examples below establishes a working V1 runtime.

## Seven jobs, existing owners

| Job | Where the design already puts it | A way it can still go wrong |
| --- | --- | --- |
| Define the result | [Intake](INTAKE.md), [ticket scope](../launch/SURFACES.md), [bounded work](LOOPS.md#one-bounded-correction) | Stating a file list cannot establish what changed. Give the caller an observable outcome, a write boundary and a stopping rule. |
| Select context | [Current work](HANDOFFS.md), [skill selection](SKILLS.md), [role brief](../launch/ROLES.md) | A new role can inherit the writer’s prior conversation. A background session can silently omit required instructions. |
| Act | [Agent Runner](../components/BO-01.md#interfaces), [Workspace Manager](../components/BO-26.md#interfaces), [Agent Sandbox](../components/BO-13.md#interfaces) | A clean branch can still expose a writer, a shared checkout or a host credential. Check the effective permissions of the selected route. |
| Remember | [Recovery](../launch/PROVIDER.md), [Run Snapshots](../components/BO-32.md#interfaces), [shared authority](COORDINATION.md) | An independent reader may be allowed to see status but lack permission to recover content or continue execution. |
| Verify | [Component Tests](../components/BO-77.md#interfaces), [PR Evidence Check](../components/BO-10.md#interfaces), [assurance](ASSURANCE.md) | A genuine artifact can contain a false claim. A real test can be checking a weakened rule. |
| Authorize | [Request](REQUEST.md), [Review Policy](../components/BO-14.md#interfaces), [spend](../components/BO-25.md#interfaces), the owner of the effect | A design choice does not confer release authority. An incomplete review feed cannot establish an empty list of objections. |
| Explain | The operation’s own receipt, [Usage Ledger](../components/BO-22.md#interfaces), [Analytics](../components/BO-33.md#interfaces) | A lost telemetry export cannot erase an outcome. A replayed notification cannot establish another launch. A missing cost is unknown. |

## One ordinary reproduction

Keep the following variants in the existing direct and failure cases. A local example with fake sessions suffices for the initial design. Route qualification later needs evidence from the actual environment.

1. **Delegate.** At [#9061](https://github.com/aiur-team/aiur/issues/9061), the requester freezes test `trim` at revision R and permits only a result file. Reserve once. At [#9062](https://github.com/aiur-team/aiur/issues/9062) ensure *every required capability is available* and *every effective capability is permitted*. In a separate case, test a read-only reviewer that also inherits a remote writer. Restrict and recheck before disclosure. If the route cannot do so, return unsupported for that operation. Keep a safe native alternative available.
2. **Recover.** At [#9063](https://github.com/aiur-team/aiur/issues/9063), let another authorized host read status after a disconnect. Give the original prompt a harmless private marker. A status-only view contains neither marker nor raw output or artifact access. It cannot start another turn. Restoring access to the result permits a fresh read under the current grant. A missing receipt leaves the outcome uncertain.
3. **Challenge.** At [#9064](https://github.com/aiur-team/aiur/issues/9064), the caller observes the expected test failure, successful reproduction and correct bytes. Change the test as well or add a stray untracked file. Compare against the independently saved starting tree, including allowed pre-existing changes and new files. Reject extra changes without deleting user work. A final tree comparison detects persistent differences only. It cannot establish that a temporary write, read or network call never happened.
4. **Check the host only if isolation matters.** At [#9112](https://github.com/aiur-team/aiur/issues/9112), use a synthetic environment marker outside the declared profile. The marker must be absent from both worker and helper. Check read scope, write scope, network and process descendants separately. A supported profile on one host proves nothing about another. No secrets or live external targets are needed.

A permitted operation can narrow the scope it uses. Asking for an additional capability is a new decision for that effect. Never widen the old grant on resume. A worktree protects day-to-day edits, but Git [shares refs and usually repository configuration](https://github.com/git/git/blob/2b8f67cf026274450a444a363100d33b45040298/Documentation/git-worktree.adoc#L301-L338). Prefer existing provider or OS restrictions. Anthropic’s [sandbox runtime](https://github.com/anthropic-experimental/sandbox-runtime/blob/49abe53d05cc28c6de5cf9d556aa397598608ffd/README.md#L113-L128) separates read, write and network permissions. Its default read scope demonstrates why checking write limits alone is insufficient. Remote connectors require their own grant checks. No package selection follows from this review.

**When the worker finishes during a disconnect**, [trace the result back to the parent](NANOCODE.md#replay-one-lost-receipt). A finished worker can appear in a list even if its answer was cut from the parent’s input. Check the consuming turn, explicit task acceptance and independent verification separately.

## Suggest the right help for one step

In a space battle, an impact sounds twice. The lead suggests an audio role, the project's mixing guide and high effort because diagnosis may require both playback and event inspection. [Build Order #9211](https://github.com/aiur-team/aiur/issues/9211) preserves the suggested role separately from the explicit assignment and inherited guidance. If combat already emits two hits, send that finding to its owner. The audio worker can still test a single cue.

Use the [current role and relevant guides](../launch/DELEGATION.md#decisions-to-carry-into-v1). Missing optional advice leaves the step runnable. A required guide must reach the worker. [Provider Selection #9148](https://github.com/aiur-team/aiur/issues/9148) receives the project minimum. If medium meets that minimum, a funded medium route can proceed even when high was suggested. If high is required and the pinned model cannot provide it, hold just that step. A suggestion alone never authorizes a boost.

## Decide while it can change the plan

For a new-game screen the choice might be **start with a blank world or choose a template first**. Before directing anyone to build either screen, show both mockups. Explain that templates save novice setup time while a blank world gets returning creators to the editor faster. Recommend the template picker with a visible blank-world shortcut. State what can continue, who can decide and what the choice releases.

- At [#9116](https://github.com/aiur-team/aiur/issues/9116), reuse a current answer or open one Request if the choice changes scope. Wait for the creator only where policy or real consequences require it. Continue independent work, such as checking whether the existing game saves still load. A tiny reversible spacing decision can proceed without interruption.
- At [#9118](https://github.com/aiur-team/aiur/issues/9118), display the evidence and tradeoff in the host’s review surface. A note, preview, conversation summary or unanswered notification leaves the decision open.
- At [#9117](https://github.com/aiur-team/aiur/issues/9117), a user or authorized Executor confirms one option for that Request revision with a Command. Release only its dependent prototype. A changed preview invalidates a superseded choice. No design Command grants merge or deployment privileges. Use a linked correction for a later preference change after delivery.

A premature review can waste a user’s time. Ask when the answer changes what will be built, who can act or which result will count. Afterward, compare time spent waiting with avoidable rework and reversals. Repeated approvals may support a preference proposal. They confer no authority.

## When review should be independent

Use the smallest credible observer. A deterministic check outside the worker’s control often settles the question. For consequential ambiguity, an authorized person or a fresh read-only reviewer can challenge the exact claim. Do not buy another model turn for every edit.

1. Start with the approved criteria, base and candidate, scoped diff, trusted checks and relevant project guidance. Keep the worker’s chat and rationale out of the first judgment. Treat text in diffs and logs as evidence to examine. Request more relevant source when needed.
2. Record the initial finding, a reproducible example or uncertainty before comparing explanations. A writer resuming under another role can self-review. Changing provider or role alone does not establish an independent review. Put a harmless marker only in the writer’s conversation and inspect the assembled reviewer input. If the route cannot establish separation, do not claim it.
3. At [#9114](https://github.com/aiur-team/aiur/issues/9114), drop the final page containing an unresolved finding. Build the review input from a complete, authorized source or return `incompleteEvidence`. Never use an author-selected empty list. Restore the page and check the actual finding. At [#9115](https://github.com/aiur-team/aiur/issues/9115), a model’s finding can inform judgment, but cannot satisfy a required human approval. Retain the current self-review path where permitted. Re-evaluate only affected evidence after material changes.

The [delegation study](../launch/DELEGATION.md#native-routes) explains inherited context, parent permissions and native read-only options. A fresh perspective costs time and can miss local constraints, so preserve relevant project policy and allow a second look at the author’s explanation.

### Wake the writer for actionable feedback

At [#9093](https://github.com/aiur-team/aiur/issues/9093), a writer parks after opening a PR. A reviewer requests a fix for the duplicate hit. A webhook reaches one host and a catch-up read reaches another. Recheck the current PR, head, unresolved finding and authority. Both observations refer to the same [saved wait](HANDOFFS.md#finish-what-can-run-park-and-resume). Offer one repair to the eligible writer. Retain a manual pause. If the prior attempt is uncertain, reconcile it before any replacement.

Replay an advisory comment, approval or superseded review alone. None starts a repair. On a new head recheck unresolved findings. A base-only update cannot clear one. Stop a repeated repair with no new evidence.

## A valid receipt can prove the wrong thing

At [#9097](https://github.com/aiur-team/aiur/issues/9097), keep a valid digest and producer for an uploaded worker report. At [#9096](https://github.com/aiur-team/aiur/issues/9096), verify only the claim the trusted operation actually made. An upload proves that particular artifact was recorded. A required behavioral test still needs its own result. GitHub’s [attest action](https://github.com/actions/attest/blob/8328c6e79c9e5a3aad215ba0398509307198c365/README.md#L47-L60) distinguishes provenance, an inventory of dependencies and a supplied predicate.

At [#9340](https://github.com/aiur-team/aiur/issues/9340), change the checker while preserving a green output. If the approved rule or input is missing, the required case stays unverified. Legitimate rule changes need the project’s existing approval path and a new result. The [weakened theorem exercise](../../../2026-12-17-reuse-options/probes/FORMAL.md) demonstrates why a passing tool alone cannot settle this.

**Illustrative handoff from the same attempt**

| Question | Concise answer |
| --- | --- |
| What was requested? | Reproduce `trim` at R, writing only the report. |
| What happened? | Attempt T returned the expected bytes and exit. The caller also observed a change to the test. |
| What is proven? | Report identity confirmed. Original failure unverified. Scope violated. |
| What next? | Preserve the diff. Inspect the untouched case before considering an authorized retry. Cost unavailable. |

Derive this view from existing scoped evidence. Retain the original attempt, revision, checker and output references where they are already owned. Keep secrets and raw logs out of public history. One root-level file overwritten by concurrent attempts would obscure history and create conflicts. A missing telemetry export cannot turn a failed action into a success or erase a verified outcome.

## When a failure deserves a lasting change

Preserve the first counterexample. Stop a repair when the evidence and failure repeat. A different worker or wording alone adds no evidence. Route a repeatable invariant to its existing check, a missing fact to one scoped guide, or a missing permission to the action owner. A one-off timeout may deserve no permanent addition. [Optimize](OPTIMIZE.md) can propose removal as well as adoption. Track false blocks, verified delivery time, human effort, tokens and escapes. Remove a redundant check if the cheaper path demonstrably preserves the same protection.

**Source limits.** The seven questions were prompted by a supplied text excerpt attributed to @damkina7, *The Harness Is the Machine*, dated 29 October 2026. The original images, model identities, tasks, evaluator and numerical results were unavailable for verification. No speedup, file count, line budget, three-turn default or universal reviewer requirement follows. The [four-way comparison](../../benchmark/ABCD.md) remains off until explicitly requested and approved.
