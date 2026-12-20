# Quality & contracts

[Review instructions](README.md) · [Common checks](DESIGN.md#common-checks) · [Registry map](REGISTRY.md)

These are draft boundaries. Evidence describes the cited revision. The checks are proposals for future verification.

- [BO-04 · Shared Contracts](area-14.md#bo-04)
- [BO-12 · Code Health](area-14.md#bo-12)
- [BO-77 · Component Tests](area-14.md#bo-77)

## BO-04

**Shared Contracts** · `shared-contracts` · `/aiur-component-test contract` · Wave 1 · Impact rank 3

Define how Rust and TypeScript exchange data and how components describe their operations to clients.

**Integration prerequisites**  —
**Direct dependents**  [BO-19](area-05.md#bo-19), [BO-15](area-02.md#bo-15), [BO-16](area-09.md#bo-16), [BO-22](area-07.md#bo-22), [BO-29](area-03.md#bo-29), [BO-21](area-13.md#bo-21), [BO-40](area-03.md#bo-40), [BO-53](area-01.md#bo-53), [BO-44](area-01.md#bo-44), [BO-43](area-06.md#bo-43), [BO-45](area-01.md#bo-45), [BO-47](area-10.md#bo-47), [BO-41](area-12.md#bo-41), [BO-42](area-12.md#bo-42), [BO-46](area-01.md#bo-46), [BO-52](area-01.md#bo-52), [BO-76](area-11.md#bo-76)

Agree on the smallest exchange formats, a component manifest and fixtures for Rust and TypeScript. This lets teams build in parallel without importing the old application.

Publish the format and reusable examples for operation declarations, events, errors and receipts. Each feature owns its definitions and compatibility tests. A conforming host can use a new feature without importing the factory or waiting for a central service. Derive the interface from existing types where possible. Keep package requirements in their native source and publish only extra operational requirements alongside the operation. Keep shared types small. A quota or ledger operation is declared with its owner. Only the common format and test helpers belong here.

**Earlier evidence**  The contracts package defines shared client data types. Add an operation signature beside each implementation and derive bindings from it.

**Example**  Introduce a new operation from an outside repository. CLI help, a TUI form and an API client can use the supplied example without editing the hosts.

**Skill guidance**  Validate wire schemas and compatibility with the supported client versions.

C12 Config · Wire contracts · Registry [aiur-contracts](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/aiur-contracts.json)

[Source](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/components/aiur-contracts.json)

**Judgment and code** · 5/5 · Code

- **Agent**  Use the skill to find the operation owner, inspect an example and choose a compatible client.
- **Code**  Validate unique operation identities, input and result shapes, versions and shared examples across Rust and TypeScript.
- **Proposed change**  Keep shared code to formats and fixtures, generate clients beside each operation and reuse native package metadata.
- **Native alternative**  Generate shared data definitions from native types when both languages pass the same compatibility examples. Remove duplicate handwritten types.
- **MCP**  Share typed operation examples with hosts. Publish the formats as package data.
- **Risk**  A shared abstraction can become a mandatory installation.

**[Audit finding](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/packages/aiur-contracts/src/command-dismiss.ts#L6-L32)**  The existing contracts package includes an HTTP client that posts a dismissal to the V0 Commands endpoint.

**Review checks**

- Validate one declaration from Rust and TypeScript. Reject a duplicate ID. Test a compatible addition and an incompatible version in isolation. Verify an external component can load with no host source change.
- Introduce an external command without editing the hosts, then reject a second owner claiming its ID.
- Pin only the shapes needed by the first consumers. Share examples for run, attempt, claim generation, revision and observation time. Keep a single contract editor and run Rust and TypeScript consumers against the same fixtures.
- Reuse the metric pack format. Support versioned definitions, units, identity, revisions and missing evidence. No mandatory package or runtime for producers.
- The native package manifest owns install dependencies, optional features and version ranges. Leave resolution to that ecosystem. Consumers pin working combinations with their usual lockfiles. A build-order edge, a test partner or an available skill is never evidence of an install dependency.
- Only add facts the native package cannot express. Identify which operation needs a tool, service or host feature, when it is needed, and what still works without it. Omit this metadata entirely when the package and its example are sufficient.
- Demonstrate the same operation metadata in two independent hosts. Omit every optional contribution and call the owner directly. No plugin daemon or second manifest.
- Derive the operation report from feature exports and contract tests. Resolve aliases to one owner. Record an intended caller and the reason for a deliberate omission.

[Back to build order](README.md#build-order)

---

## BO-12

**Code Health** · `group-code-health` · `/aiur-simplify` · Wave 1 · Impact rank 7

Check changed code for dependency violations, repeated logic and unnecessary growth.

**Integration prerequisites**  —
**Direct dependents**  [BO-77](area-14.md#bo-77)

Catch duplicate operations, new cycles and unexplained growth from the first changes. Use the checks in Aiur and in downstream projects.

**Why group these capabilities**  Both checks need the same change set, repository policy and exception history. One report lets a reviewer see when removing a duplicate would introduce a new dependency.

Run either check alone. Use project-specific thresholds and count deleted code. Flag one-off exceptions for review instead of embedding rules in every component. Check operation ownership and reject dependencies between interface implementations. Track deliberate local-only behavior explicitly.

**Example**  Detect a second copy of an existing operation in a CLI handler. Link the original implementation and report how the change affects dependencies.

**Judgment and code** · 3/5 · Shared

- **Agent**  Judge whether similar code expresses the same business rule, explain necessary exceptions and propose one owner.
- **Code**  Check declared ownership, forbidden dependencies, generated-file drift and measurable growth on each change.
- **Proposed change**  Block objective violations and send semantic duplication findings for review until a precise rule can catch them reliably.
- **Native alternative**  Let models suggest simplifications. Replace custom checks with existing linters and CI rules where they catch the same known regressions.
- **MCP**  Expose findings from a selected comparison with file references. Keep project scanning close to the checkout.
- **Risk**  A shared abstraction can become a mandatory installation.

**[Audit finding](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/scripts/check-components.py#L234-L262)**  The repository checker reports unowned files, equally specific competing owners and stale path patterns.

**Review checks**

- Compare direct review and automated checks on labeled changes. Measure review time, missed violations and false positives. Verify the checks in a non-Aiur project. Detect a duplicated dependency list that has drifted from the native source. Permit distinct requirements for different operations.
- Reject a second declared owner for one operation, but let an agent justify two similar functions with different purposes.
- Check every V1 and OGM trial for duplicate capabilities, growing adapter policy, import cycles and unnecessary dependencies. Compare the smallest direct implementation. Budget exceptions need a reason and an owner.
- Reject a conflicting metric owner or unit change at the same version. Run a producer-to-reader fixture. Keep metric calculation out of presentation code.
- Fail examples with two operation owners, a feature importing a host, a CLI calling a web controller or an unowned entry point. Permit a presentation-only action and a justified local-only operation.

### Dependency Checks · `dependency-checks`

Catch circular dependencies, forbidden imports and competing owners of shared data.

Supply a project’s component boundaries and the proposed code change. The checker traces newly added dependencies, shows the path behind each violation and identifies the rule it breaks. A team can apply the same check to Aiur or any product it builds. Reject feature-specific imports in generic hosts and operations that call through the CLI or Dashboard. Allow explicit adapters owned by the feature. Detect drift in generated support summaries and contradictory requirements in the same scope. Leave package resolution to the ecosystem. Compare operation ownership with observed entry points and fail on unexplained gaps or stale exceptions.

**Earlier evidence**  Aiur already checks file ownership, declared settings and cross-component dependencies. Extend those checks to operation owners and generated clients. The site checks its own proposal mapping separately.

**Example**  Flag a dashboard import that makes a standalone runner depend on the web app.

**Check**  Use a labeled set with known failures and clean cases. Compare caught defects, false alarms and time to resolution.

**Skill guidance**  Check ownership, allowed imports and changes to exceptions against the base revision.

C12 Config · Boundary and language guards in CI DRY single source of truth canonical owners duplicate code · No direct registry match

[Source](https://github.com/aiur-team/aiur/blob/9ebb7c9c08d872c27281db10d98caa0212d76210/docs/research/2026-12-15-component-library-review.md) · [Aiur structure checks](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/website/docs-app/skills.md#agent-workspace-skills) · [Source owners](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/scripts/check-components.py#L234-L262) · [State writers](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/src/test/aiur/orchestrator/state_owners_test.exs#L15-L50)

### Duplication and Growth · `duplication-and-growth`

Find repeated logic and track how much production code a change adds or removes.

Compare a proposed change with its starting revision and group the results by component. Reviewers see related implementations, additions and deletions, with generated files counted separately. Each project chooses when a change deserves a closer look at reuse or simplification.

**Earlier evidence**  Aiur has file-size and brand duplication checks. OGM has size and UI reuse checks. Shared detection of copied business rules across Rust and TypeScript is proposed.

**Example**  Spot a third copy of the same retry rule before merging a new client.

**Check**  Use a labeled set with known failures and clean cases. Compare caught defects, false alarms and time to resolution.

**Skill guidance**  Identify new copies and net production growth. Compare with extending the existing owner.

C12 Config · Boundary and language guards in CI DRY single source of truth canonical owners duplicate code · No direct registry match

[Source](https://github.com/aiur-team/aiur/blob/9ebb7c9c08d872c27281db10d98caa0212d76210/docs/research/2026-12-15-component-library-review.md) · [Aiur structure checks](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/website/docs-app/skills.md#agent-workspace-skills)

[Back to build order](README.md#build-order)

---

## BO-77

**Component Tests** · `group-testing` · `/aiur-component-test verify` · Wave 7 · Impact rank 78

Check a clean installation, compare behavior or run the fleet acceptance suite.

**Integration prerequisites**  [BO-50](area-02.md#bo-50), [BO-12](area-14.md#bo-12), [BO-08](area-03.md#bo-08), [BO-19](area-05.md#bo-19), [BO-78](area-09.md#bo-78), [BO-17](area-06.md#bo-17), [BO-18](area-05.md#bo-18), [BO-30](area-05.md#bo-30), [BO-24](area-07.md#bo-24), [BO-39](area-09.md#bo-39), [BO-27](area-04.md#bo-27), [BO-53](area-01.md#bo-53), [BO-33](area-08.md#bo-33), [BO-11](area-06.md#bo-11), [BO-34](area-06.md#bo-34), [BO-36](area-02.md#bo-36), [BO-44](area-01.md#bo-44), [BO-45](area-01.md#bo-45), [BO-48](area-01.md#bo-48), [BO-46](area-01.md#bo-46), [BO-52](area-01.md#bo-52), [BO-58](area-10.md#bo-58), [BO-59](area-10.md#bo-59), [BO-60](area-10.md#bo-60), [BO-54](area-13.md#bo-54), [BO-56](area-12.md#bo-56), [BO-57](area-06.md#bo-57), [BO-51](area-02.md#bo-51), [BO-55](area-12.md#bo-55), [BO-62](area-08.md#bo-62), [BO-63](area-12.md#bo-63), [BO-64](area-04.md#bo-64), [BO-65](area-04.md#bo-65), [BO-67](area-12.md#bo-67), [BO-69](area-11.md#bo-69), [BO-71](area-11.md#bo-71), [BO-74](area-11.md#bo-74), [BO-75](area-11.md#bo-75), [BO-76](area-11.md#bo-76)
**Direct dependents**  —

Start the test harness with the first component. This final checkpoint closes the full library review with independent installs, two real machines, a themed OGM consumer and direct-agent comparisons. The suite spans all lanes, so partial evidence cannot establish a release verdict.

**Why group these capabilities**  Each suite needs reproducible inputs, expected outcomes and an evidence report. Reuse that harness while keeping the cases specific to the component under test.

Run a single suite locally with no fleet. The optional fleet suite still requires two real machines for its live verdict. Speed comparisons remain experiment recipes. Compare each promised interface against the direct operation on the same snapshot and permissions.

**Example**  Replay the same run error through two implementations. Keep a missing live gateway test visibly unverified.

**Judgment and code** · 4/5 · Code-led

- **Agent**  Use the skill to suggest missing cases and explain unexpected differences without changing the recorded verdict.
- **Code**  Install actual artifacts in clean consumers, compare effects against fixed expectations and label missing or partial evidence explicitly.
- **Proposed change**  Reuse existing package checks. Require new evidence before a skipped compatibility or two-machine case can count as passing.
- **Native alternative**  Delegate test execution to existing CI when it verifies the actual artifacts in clean consumers. Preserve evidence of failures and skipped checks.
- **MCP**  Expose versioned results for a selected component and client. Running the suite is a separate potentially costly action.
- **Risk**  Missing observations can be mistaken for success or zero cost.

**[Audit finding](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/packages/aiur-contracts/scripts/check-package.mjs#L8-L44)**  The contracts check installs a packed npm artifact in a temporary consumer and runs TypeScript and runtime probes.

**Review checks**

- Use a fresh consumer with one component, several and the full set. Add an external operation, remove a view and supply an incompatible version. Confirm only affected actions change. Include failed and skipped checks in the report.
- Pass a local package check with one gateway offline. The local verdict stays green and the two-machine case remains unverified.
- Record OGM’s V0 imports, callers, runtime dependencies and write owners. Prove the last cutover with no V0 checkout, daemon or compatibility service. Rehearse rollback to the verified direct path and link the before/after evidence.
- Check one feature alone and a non-Aiur consumer. Test resource use on two instances, replay, authorized scope, degraded collection, no idle audit wakes and a verified follow-up.
- The native package manifest owns install dependencies, optional features and version ranges. Leave resolution to that ecosystem. Consumers pin working combinations with their usual lockfiles. A build-order edge, a test partner or an available skill is never evidence of an install dependency.
- Only add facts the native package cannot express. Identify which operation needs a tool, service or host feature, when it is needed, and what still works without it. Omit this metadata entirely when the package and its example are sufficient.
- Install the native package alone. In clean Node projects run the same example through npm, pnpm and Yarn with no native compiler. Compare results, errors and events. Withhold one optional provider and then one required service. Verify exactly which operation becomes unavailable and why.
- Install each read on its own, then compare the selected CLI, TUI, HTTP, MCP, SDK and embedded dashboard paths on a fixed clock. Check errors, access, freshness and comparable completion time. Close or explicitly retire each old entry point before removing it.
- If the Unread proposal is approved, combine a selected bus update, its authorized Khala copy and one open Request. Show the update once, preserve unknown gaps on reconnect and keep the decision open until answered.
- Check the library in a fresh environment, on two gateways and in OGM. Demonstrate the migrated consumer, a rollback and a clean reinstall without the legacy factory.

### Consumer Tests · `consumer-tests`

Prove that a published component and its skill work in a clean project.

Install the exact release in an empty project, find its skill and follow the documented example. Check that every referenced script is present and the example runs with only the declared dependencies. Report the failing step and versions when something is missing. For a visual feature, run the operation without UI dependencies, then load its view alone and beside another component. Check that a failed view cannot break its neighbor. For each interface, test a single component, a mixed subset and a complete selection. Fail if adding a feature requires editing a host to register its commands. Run the examples against the actual published artifacts on a clean machine. Report verified package managers, platforms, versions and missing evidence. Replay the same scoped fixture through each promised interface and compare semantic results, errors, authorization and effects.

**Earlier evidence**  Some packages have consumer checks. Add a test that runs the same operation from each supported client and compares results, errors and effects.

**Example**  Catch a command that only works because a developer already has Aiur running.

**Check**  Use a labeled set with known failures and clean cases. Compare caught defects, false alarms and time to resolution.

**Skill guidance**  Install the release in a clean consumer and exercise its smallest supported operation.

C12 Config · Conformance harness / differential oracle · No direct registry match

[Source](https://github.com/aiur-team/aiur/blob/9ebb7c9c08d872c27281db10d98caa0212d76210/docs/research/2026-12-15-component-library-review.md)

### Behavior Comparison · `behavior-comparison`

Replay the same cases against two implementations and inspect where results differ.

Give the tool recorded inputs, the existing implementation and a proposed replacement. It runs each case against both and highlights differences in results, errors and observable actions. Reviewers can mark an intentional change and investigate the remaining mismatches before switching.

**Earlier evidence**  Proposed for testing replacements against Aiur or a compatible reference.

**Example**  Replay a worker timeout and check that both runners record one terminal outcome.

**Check**  Use a labeled set with known failures and clean cases. Compare caught defects, false alarms and time to resolution.

**Skill guidance**  Run the same fixtures through both implementations and explain any changed results.

C12 Config · Conformance harness / differential oracle · No direct registry match

[Source](https://github.com/aiur-team/aiur/blob/9ebb7c9c08d872c27281db10d98caa0212d76210/docs/research/2026-12-15-component-library-review.md)

### Fleet Verification · `fleet-verification`

Prove a multi-project rollout with evidence from each participating machine.

Run isolated acceptance cases for ownership, remote control and combined operation. Record revisions, machine roles, expected results and observed events. Keep unrun and partial cases visible. A rehearsal cannot mark a physical two-machine case complete.

**Earlier evidence**  The plan has runbooks and proof commands. The single-machine observation left the combined live suite open.

**Example**  Compare both run journals for a shared repository after 30 minutes. Flag any second worker for the same claim.

**Check**  Give both paths the same two-machine observations, including missing cases. Require the correct verdict and evidence without false passes.

**Skill guidance**  Plan a test against authorized disposable instances and report evidence per case.

C10 Gateways view · MPG-701 multi repo multi machine live rollout verification MPG-109 #7666 #7612 MPG-210 #7667 #7593 MPG-701 #7669 #7602 · No direct registry match

[Acceptance criteria](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/docs/plans/2026-11-06-multi-project-gateways.md#L143-L164) · [Live evidence](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/docs/research/MPG-701-evidence.md#L23-L36) · [Combined proof #7669](https://github.com/aiur-team/aiur/issues/7669)

[Back to build order](README.md#build-order)
