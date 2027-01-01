# Verify

[Review study](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-26-proof-review/README.md) · [Ship](../research/2026-12-15-aiur-v1-component-review/implementation/integration/GROUPS.md#verify) · [Skill](https://github.com/aiur-team/aiur/blob/v1/components/verify/SKILL.md) · [#9544](https://github.com/aiur-team/aiur/issues/9544) · [Reference model](https://github.com/aiur-team/aiur/blob/v1/docs/formal/Verify.mts)

Check one rule in Aiur or in a project built with it. Follow the evidence from the approved statement to a result, its limits and a concrete way to break the rule.

## Boundaries

| Owner | Decision |
| --- | --- |
| Project or component | Approves the rule, candidate, checker, input domain, limits and required evidence. Keeps native reports and private examples. |
| Verify | Selects a method, challenges the checker, captures a scoped example and explains what was checked. |
| [Tests](../research/2026-12-15-aiur-v1-component-review/implementation/components/BO-77.md#interfaces) | Matches authenticated observations to required cases. Counts missing, disputed and skipped evidence separately from failures. |
| [Dashboard](https://github.com/aiur-team/aiur/blob/v1/components/dashboard/design/slots.md) | Provides the scoped reader, navigation and lifetime of the Verify page, alongside Build Order. |
| [PR Check](../research/2026-12-15-aiur-v1-component-review/implementation/components/BO-10.md) | Selects the authenticated, current attempt for each required producer and job at the proposed head. A report from an earlier attempt stays historical. |
| [Review Policy](../research/2026-12-15-aiur-v1-component-review/implementation/components/BO-14.md) and [Merge Queue](../research/2026-12-15-aiur-v1-component-review/implementation/components/BO-11.md) | Establish the required approvals and recheck the actual candidate before landing. No diagram grants approval. |
| [Release Automation](../research/2026-12-15-aiur-v1-component-review/implementation/components/BO-43.md) and [Release Manager](../research/2026-12-15-aiur-v1-component-review/implementation/components/BO-57.md) | Publish the eligible artifact and check what actually reached the target. |

This replaces the 20 December decision to put formal checks inside Tests. The old `/aiur-component-test formal` reference and `node docs/v1.mts formal` point to [one procedure](../research/2026-12-15-aiur-v1-component-review/implementation/integration/VERIFICATION.md#one-procedure-for-any-repository). The entry point is now `/aiur-verify`. Existing consumer tests and [per-component rules](../research/2026-12-15-aiur-v1-component-review/implementation/integration/METHODS.md) keep their owners and build order.

## Interfaces

| Surface | Use |
| --- | --- |
| [Skill](https://github.com/aiur-team/aiur/blob/v1/components/verify/SKILL.md) | Pick the smallest sufficient check. Stop at a direct example when it answers the question. |
| [`caseFor(plan)`](https://github.com/aiur-team/aiur/blob/v1/components/verify/src/evidence.ts) | Bind project, subject, digest, operation, environment, rule, method, checker, harness, producer, assumptions, bounds, exclusions and expected count to a Tests case. |
| [`checkTable(table, run)`](https://github.com/aiur-team/aiur/blob/v1/components/verify/src/table.ts) | Compare a trusted TypeScript decision with independent rows. Return the first mismatch. The caller owns completeness of the declared domain. |
| [`inspect(plan, captures, selection)`](https://github.com/aiur-team/aiur/blob/v1/components/verify/src/evidence.ts) | Use the Tests result for that case. Show a positive result only with a complete check, reachable witness and successful negative control. Keep failures visible even after a partial run. |
| [Verify page](https://github.com/aiur-team/aiur/blob/v1/components/verify/src/page.ts) | Read project-scoped summaries. Follow a checked path or a counterexample. Clear the view on access changes. |
| `aiur verify show` | Proposed read-only CLI binding to the saved result. Never run a checker by opening a view. |

These types are a local adapter. A project can retain its own reports, CI and approved tools. A trusted reader authenticates the producer, resolves the immutable harness and checks the project grant **before** projecting evidence. The trusted adapter checks the actual input identities before claiming completion. Classify an unreachable optional helper as an advisory only after review. An unresolved premise remains a warning and blocks a positive result. A digest distinguishes inputs. It cannot establish who supplied them.

**Defaults.** Read only. No scheduled work, downloads, solver on the install path or new merge requirement. No second reporting database. Keep unrelated projects and logins separate. An absent verifier or unverifiable statement remains unverified. A failed check never retries a release or rewrites a requirement.

## Contributor quick start

Use a trusted V1 checkout with Node 24. No package install is required. The repository skill entry points to the same [procedure](https://github.com/aiur-team/aiur/blob/v1/components/verify/SKILL.md) for Codex and Claude.

```sh
node components/verify/tools/check.mts --list
node components/verify/tools/check.mts 9061
node --test components/verify/test/handoff.test.ts
```

The [local command](https://github.com/aiur-team/aiur/blob/v1/components/verify/tools/check.mts) resolves a ticket number, packet ID or model name. It prints the hash of the reference model and test count. When a model uses a sibling directory with the same name, the hash binds the entry and the relative names and contents of its helper files. The tool refuses process-level test filters because they can hide a failed check. Empty, skipped or changed inputs remain unverified. Exit 1 indicates a failure. Exit 2 means the check is unavailable or incomplete. The Setup example compares the real preview with an independent four-case rule and checks the reporting path through Tests. No project files are changed.

## Language tools

### TypeScript

[Run the truth-table example](https://github.com/aiur-team/aiur/blob/v1/components/verify/test/table.test.ts) with `node --test components/verify/test/table.test.ts`. Two independent requirements give four combinations. The forbidden variant admits work with only one requirement met. Labels identify inputs for replay. Two labels for the same input cannot count as two cases.

The positive row (`both` → `go`) and the row targeted by the faulty control (`first only` → `hold`) must have different expected outcomes. Other rows can agree. For an access rule, check that one of the two outcomes means refusal. Two different successful answers would also meet the structural check. The control must reproduce the wrong answer, preserve the positive result and give a correct answer different from the wrong one (here, `neither` → `hold`). A failed control blocks success without hiding a mismatch in the subject. A generated sample or a type check alone cannot establish exhaustive coverage.

**[Branch Health](https://github.com/aiur-team/aiur/blob/v1/components/verify/test/target.test.ts)** · Run `node --test components/verify/test/target.test.ts` from a trusted V1 checkout. The [queue and push](../research/2026-12-15-aiur-v1-component-review/implementation/launch/POST-MERGE.md#checks-on-the-same-commit) can share a commit and job name. Removing the trigger requirement lets a queue pass fill the gap before the push check appears. Compare both paths under Build Order → Verify → Branch Health. The saved comparison covers the indicated revision. A local run checks the current reducer using simulated job evidence.

### Rust

For a trusted standalone harness, run `bash components/verify/tools/native.bash rust /path/to/check.rs proof_name` with a pinned Kani on PATH or an absolute `KANI` path. Include actual source by absolute path from the approved checkout. Use the full harness path, e.g. `orders::two_claims`. Only an exact match qualifies. Use the project's existing pinned job for a crate.

[Aiur’s V0 example](../research/2026-12-17-reuse-options/probes/FORMAL.md) pins source blob `07feb05fae203664281380161d5ff42740eb98dc`. Set `AIUR_ROOT` to the trusted V0 tree. Use [fleet_owner.rs](../research/2026-12-17-reuse-options/probes/fleet_owner.rs) and run `two_claims` then `false_always_has_owner`. The latter must fail on equal generations. Two fixed owners, two symbolic 64-bit counters, both orders and an unwind bound of four. This says nothing about V1 network behavior or parsing.

### Bash

Use `bash components/verify/tools/native.bash bash /path/to/fixture.bash "two words"`. The fixture runs in a fresh directory with literal arguments and a minimal environment. Check its files before exit. A missing tool, bad syntax or failure propagates as a nonzero exit. Check the exact expected failure. [The smoke test](https://github.com/aiur-team/aiur/blob/v1/components/verify/test/native.test.ts) covers a failing command, a spaced path and cleanup. These are observations of a shell boundary. The helper executes trusted code and provides **no security isolation**.

A table control must reproduce its declared fault, preserve the positive example and give a correct answer different from the fault somewhere in the domain. A constant can pass the first two tests. When a two-row table leaves no contrast, add a meaningful input that should still be refused or use a different control. Otherwise the check stays unverified.

## PR review

Pass the full history of **one job** at a time. Resolve contradictory observation IDs before filtering producers. Choose the latest authenticated attempt **before** matching its inputs to the rule. For a PR, pass the observation ID and the authenticated run and attempt identity from PR Check. A retry number alone can recur across jobs. Two different reports for one producer, case and attempt leave the history disputed, even after a later success. Reconcile duplicate uploads against the authoritative job record and reread the complete history. Keep the original evidence for audit. The same commit can qualify once the source establishes one canonical report per attempt. An unexplained conflict stays unverified.

Missing pages, disputed order, a changed domain or an unconfirmed rerun leave the current check unverified. The default history view makes no claim about the current PR.

[Example from #9555](https://github.com/aiur-team/aiur/pull/9555) · [Revisions](https://github.com/aiur-team/aiur/compare/01dae92b9a02d2768f5bcee699c11d9e1b47ab4b..65b0cea5ae92d1f37305aca4b3406348a7c3eb4f)

Compare the two recorded revisions directly. If a host drops an old revision, retain the saved trace and mark a fresh comparison unavailable.

A queued worker could start after its deadline. In the revised model the same input is refused. The saved report covers 8,172 reachable states inside the declared bounds. A reviewer still needs to check that the implementation reads the current grant at the point of action.

## Dashboard

Offer a [separate reader entry](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-26-component-packaging/README.md#verify-reader-check). Reading a saved report loads only the page and its view. Select styles explicitly when mounting. Keep the Node evaluator, its required Tests binding and optional proof tools outside the browser bundle and the reader’s public types.

Use a read-only page contribution with `id: verify`. Mount on selection using the [existing slot contract](https://github.com/aiur-team/aiur/blob/v1/components/dashboard/design/slots.md). The scoped reader supplies only authorized summaries with project-approved display labels. A selected rule, comparison and focus belong to the route. A new grant or repository retires the old mount and removes its listeners. Never render source markup, raw payloads, secrets or executable commands from evidence.

The public example contains a reviewed snapshot. Each rule names its origin, revision, method, bound and uncovered behavior. Display a counterexample as a separate trace of a failed variant when the approved rule passed. A reader must never confuse that trace with a defect in the current revision. [#9244](https://github.com/aiur-team/aiur/issues/9244) and [#9245](https://github.com/aiur-team/aiur/issues/9245) own the live host integration.

## Acceptance

- Change only one plan field or replace an observation’s producer. The old report cannot qualify or expose its private example.
- Challenge all 256 combinations of scope, outcome, completeness, reachability, control, coverage and evidence for one bounded rule. Exactly one combination permits a positive verdict.
- Show a real counterexample and a valid case, then switch projects. No content, event or navigation from the old project survives.
- Use the same procedure for a downstream product without installing Dashboard, Runner or a solver service.
