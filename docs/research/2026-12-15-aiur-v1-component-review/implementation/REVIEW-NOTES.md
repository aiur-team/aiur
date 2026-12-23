# How to review a component

[Choose a component](REVIEW.md) · [Existing implementations](../audit/REPORT.md) · [Dependency options](../../2026-12-17-reuse-options/REPORT.md) · [Agent start](../../../../V1.md)

**Design review · 20 December 2026.** Keep all 78 stable IDs discoverable. They name capabilities people can ask for. Most need no resident process. No new component, permanent coordinator, proof language or execution permission follows from this review.

## Write for the reader

| Reader | Answer this question | Agent Runner example |
| --- | --- | --- |
| Visitor on the homepage | What can I do? Show the result, three features and one diagram. | Run an agent and share its progress and results with the rest of your factory. |
| Developer in the docs | What happens, when can I use it, and how does it fail? Explain a scenario, availability, controls, integrations and recovery. Put detailed guidance in Agent mode. | A V1 caller could ask another agent to reproduce a failure and return for its answer. An uncertain launch requires a lookup. V0 still dispatches from a ticket. |
| Implementer in the spec | What must remain true? Define the operation, scope, facts, decision owner, side effects, errors, recovery, alternatives and counterexample. | [BO-01](components/BO-01.md#interfaces) binds intent before preparation. The same key cannot accept changed input. Only a confirmed start counts. A saved answer and an exit report are distinct evidence. |
| Agent assigned one ticket | Which small part may I touch? Name the caller, missing behavior, allowed files, one result and one refusal. Link the exact spec unit. | [#9061](https://github.com/aiur-team/aiur/issues/9061) reserves one attempt. Two matching calls return it with zero launches. A different intent conflicts. Leave provider execution outside the change. |

Each homepage card takes its sentence from [sources](sources/) and its three features and diagram from the [component guides](guides/README.md). Show input at the left, the component in the middle, work below it, any live signal above and one to three results on the right. Leave out a direction when the component has no such exchange.

Keep human docs scannable when fully expanded. Show skill decisions beside code rules, concrete settings and the effect of each, precise interfaces and a recovery step. Agent mode adds operating detail, permissions and integration behavior. Keep implementation issues, proofs, research and dependency selection in this repository. Qualify optional integrations. Keep implementation choices and safeguards in the specification. For example, Dashboard lets people track tickets, monitor builds and answer Requests. The optional [Chat](components/BO-60.md) panel handles drafts and attachments. The ban on GitHub reads while rendering belongs in the Dashboard checks.

The specification owns intended behavior. The live ticket bounds authorized work. Reconcile conflicts in the affected step. Archived proposals and original packets explain the history. A page or a preview never proves a feature has shipped.

## Pick the smallest owner

Use `node docs/v1.mts review 9061` for a short recommendation, `node docs/v1.mts BO-01` for the alternatives, `node docs/v1.mts 9061` for the working brief and `node docs/v1.mts reuse 9061` for V0 sources. All four are read-only.

- **Own** the essential rule if adopting a tool would leave the same decision to Aiur. Reuse existing code and skills. A proposed TypeScript owner can be a single function. [Ticket Handling](components/BO-09.md#design) derives blockers from shared facts without an actor runtime.
- **Hybrid** applies where an existing tool removes substantial work but cannot make the final decision. A provider can run an agent. [Agent Runner](components/BO-01.md#design) still has to distinguish a lost reply from a failed start.
- **Delegate** the operation when a native tool meets the caller's test. Keep only the small Aiur package, support check and receipt. [Merge Queue](components/BO-11.md#design) can explain a failure without running another queue. Withhold writes if the destination cannot protect them.

The reuse table prices a specific candidate and an in-house route. A prototype priced in the table can remain deferred. Cost estimates exclude follow-on features, hardware and hosted migrations. A plug-in can save initial effort yet add a second writer or a difficult exit. Do not total these estimates across components.

For a dependency decision, record the selected version, license, shipped bytes, required runtime, maintenance, update risk, fixture that survives replacement and failure that would force a change. Compare against retaining the current path. Approve one path at a time. A new transitive dependency is a reason to inspect that change, never a reason to freeze unrelated work.

## Combine implementation before changing IDs

| Proposed boundary | What stays small | What would change the decision |
| --- | --- | --- |
| [Main health](components/BO-06.md) and [PR evidence](components/BO-10.md) | Share one pure rule for source and attempt order. Tip policy and PR artifacts stay separate. | If the provider proves coverage and newest attempts for the exact target, discard duplicate aggregation. |
| [Contracts](components/BO-04.md), [SDK](components/BO-44.md), [CLI](components/BO-45.md) and [directory](components/BO-42.md) | One owner declaration. Consumers select supported operations. A guide can exist without an executable. | A second transport warrants generation only after it removes repeated mapping and preserves typed refusals. |
| [Tracker](components/BO-07.md), [ticket](components/BO-09.md), [claims](components/BO-03.md) and [Request](components/BO-15.md) | Separate source facts, eligibility, publication authority and human decisions. No fourth lifecycle state. | A single backing service may host several operations if it preserves scoped recovery and independent access. Share storage before merging policies. |
| [Host capacity](components/BO-28.md), [sandbox](components/BO-13.md) and [scheduler](components/BO-30.md) | One machine budget. Reserve a heavy step separately. Scheduler ranks work. Sandbox proves the process tree stopped. | Drop local reservations only if native admission covers every launcher and recovers a lost reply. |
| [Dashboard](components/BO-48.md), [board](components/BO-58.md), [details](components/BO-59.md), [composer](components/BO-60.md) and [phone](components/BO-70.md) | Preserve the [shipped UI](launch/V0-REUSE.md#dashboard). Reuse navigation on phones, lazy load panels and keep viewer activity off GitHub. | A real device navigation failure can justify a small adapter. Rebuilding views needs a reproducible failure in the retained path. |
| [Workflow](components/BO-19.md), [configuration](components/BO-21.md) and [Executor](components/BO-78.md) | Use the current host, typed package options and a briefing. Defer a durable engine or a shared resolver. | Add only the operation a real caller lacks, such as preserving a verified sibling across restart or resolving two settings sources. |

A split separates responsibilities within a package. A shared implementation removes duplicate behavior. Neither adds a required install, ticket edge or new package. Deferral applies to the extra machinery. Existing standalone capabilities remain available. Start with the [named pilot](launch/PILOT.md) and stop after the approved example.

## Use the right evidence

**Language.** Keep the [Bash proposals](../studies/shell/selection.md) for narrow Unix composition. Use TypeScript for new multi-step adapters and pure decisions. Retain the existing Rust fleet reducer only with a prebuilt Node path and exact conflict handling. Keep tested JavaScript views in place. The language label guides the next edit and never orders a rewrite.

**Determinism.** Rate the particular decision on the [scale](README.md#directory). An agent can propose dependencies at level three while [ticket impact](integration/IMPACT.md) must produce the same answer for every caller. A human can select an exception but cannot make missing evidence current.

**Loops and graphs.** Prefer direct execution. Permit a bounded repair only after new evidence. Use a graph for independently checkable outputs, one continuation owner for durable waits and the [handoff rule](integration/HANDOFFS.md) for late dependencies. The [saved plan](../../2026-12-17-reuse-options/probes/GRAPHS.md) needed a deterministic rule for tied paths. A local change fixed it.

**Verification.** Start with a failing example and one success. The [method map](integration/METHODS.md) identifies optional models for interleavings, general laws and bounded Rust behavior. Keep the reference independent of the implementation. A counterexample changes the spec or the code. A bounded pass never proves an unmodeled provider or host.

**Competition.** Keep ordinary evidence local to the change. A dependency comparison owner identifies who could evaluate a tool after approval. It never schedules an experiment. [A/B/C/D](../benchmark/ABCD.md) is a separate, dormant demonstration. No data exists to call Aiur faster.

## Keep the views together

Edit the [operation and presentation](sources/), [guide](guides/README.md), [interface declarations](integration/interfaces.json), [language choice](../../2026-12-17-reuse-options/languages.json) or [review record](../../2026-12-17-reuse-options/records/) that owns the decision. Preserve historical claims. [Clarifications](integration/clarifications.json) apply exact edits to current ticket text, briefs and specs while preserving prior receipts.

Run `node tools/receipt.mts` from this directory to verify the [issue records](integration/issue-links.json) offline. Each amendment preserves the prior digest. Compare `beforeLanding` with `beforeProviders` for the 33 [landing and handoff examples](integration/LANDING.md), then `beforeProviders` with `sha256` for ten [provider checks](integration/QUEUE-PROVIDERS.md). Native evidence can settle research. Verify package delivery with an independent consumer. A local match cannot confirm publication.

```sh
R=docs/research/2026-12-15-aiur-v1-component-review
node docs/research/2026-12-17-reuse-options/report.mts --write
node "$R/implementation/integration/surfaces.mts" --write
node "$R/implementation/tools/pack.mts" --write
node --test checks/*.test.mjs
```

Verify the issue before and after a wording change. Never overwrite another editor. Land on `v1`, then publish the reviewed inputs from `main` following [the website guide](https://github.com/aiur-team/aiur/blob/main/website/DOCUMENTATION.md). Verify the same behavior is discoverable at the appropriate depth in each view.
