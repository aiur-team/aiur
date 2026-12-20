# Codex Cloud handoff for Aiur V1

**Starting implementation?** Read [V1.md](../../../V1.md) first. It links the current build order and reviewed ticket reader. The earlier handoffs below preserve the research history.

**Current handoff** · [Beyond the launch tickets](implementation/integration/learning/FEATURES.md) · [Keeping decisions current](implementation/integration/learning/README.md) · [Skill hierarchy](implementation/integration/SKILLS.md) · [Updated acceptance and V0 replays](implementation/integration/README.md) · [Implementation research and linked tickets](implementation/README.md) · [Small change rule](implementation/LEAN.md) · [Three ticket states](implementation/STATE.md) · [Shared state across machines](implementation/STORAGE.md)

## Old workspaces

[Workspace Manager owns cleanup](implementation/integration/RETENTION.md). Start with [V0 reporting](https://github.com/aiur-team/aiur/blob/main/website/docs-app/concepts/workspaces.md#find-missed-workspaces). Reproduce the age and size discrepancy before implementing the [V1 plan](implementation/integration/RETENTION.md#proposed-v1-process). The proposed settings do not configure the existing daemon.

## Project guidance and embedded use

Read [how to steer one project](implementation/integration/STEERING.md) and [the evidence](implementation/integration/STEERING-EVIDENCE.md). Use the [component map](implementation/integration/steering/README.md) for a specific ticket. [Two host apps](implementation/integration/EMBEDDED.md) show which responsibilities stay with the product.

## Request decisions

Start with [which choices need to wait](implementation/integration/REQUEST.md) and the [updated skill](implementation/integration/SKILLS.md#aiur-request). Only a required decision can block the affected step. Reuse a correction after delivery. The [tracker receipt](implementation/integration/publication.json) includes the updated visual review conditions.

## Continue from 16 December

The original assignment below records the scope. Start from the [reviewed implementation](https://github.com/aiur-team/aiur/commit/9fa063c5cc48dc1dc0333765b6e70c56e5f7e7fd) for historical claims and use the findings in this branch for the continuation. The [coverage map](TRACEABILITY.md) lists the decisions and remaining proof for each request.

- [Generated matrix](audit/REPORT.md) and [audit records](audit/README.md) cover every proposal. The original inventory is historical. Separate the existence of code, a released entry point and independent readiness.
- [Public docs sources and QA](https://github.com/aiur-team/aiur/blob/main/website/DOCUMENTATION.md) cover the replacement site. The [local library](https://github.com/aiur-team/aiur/blob/main/docs/research/2026-12-15-aiur-v1-component-review/library/README.md) retains the underlying experiments and planning controls.
- [Decisions](DECISIONS.md) and [delivery sequence](ROADMAP.md) set out what could eliminate a component. The [skill study](studies/skill-ecosystem.md) identifies a small handoff test before introducing a manager.
- [Bash and native tools](studies/shell/README.md) compares 11 repositories. Try the direct Git path for BO-26 before building a wrapper. Test a clean borrowed checkout before permitting unattended cleanup.

Read the [December 16 throughput audit](implementation/integration/OGM-THROUGHPUT.md) first for queue growth, the 49 red periods and protected landing requirements. The earlier [Open Game Maker queue follow-up](implementation/integration/OGM.md) separates healthy-base recovery, conditional bisection, runner wait and verified publication. It links the source recount and proposed disproof tests.

### Next evidence

1. Repeat the [interrupted run](audit/run-recovery.md) with a real provider alongside direct delegation. A recovered exit code alone failed to distinguish missing output locally.
2. Repeat the [disconnected writer test](audit/lease-race.md) with two hosts and an isolated publication target. Show how the old owner is excluded at the actual write and how to resolve a lost acknowledgement.
3. Keep the [benchmark](BENCHMARK.md) unrun until a qualifying build and explicit budget approval exist. The scorer's synthetic tests establish no relative delivery result.

No production runtime changed. Recheck the base, dependency checks and release versions at the start of the next session. Follow the normal review rules.

## Original assignment brief

**Historical instructions.** The library viewer and site belong to `main`. Work from [the V1 branch](https://github.com/aiur-team/aiur/tree/v1) for current component specifications and proposals. The active [handoff](../../../V1.md) takes precedence over the original assignment below.

## Assignment

Take over the Aiur Rewrite research and **implement the replacement for the old documentation site** using the detailed Aiur Component Library. Deliver the new public docs under `/docs/`, a source-backed inventory of what works today, and a defensible estimate of the remaining rewrite work for every proposed component. Keep the marketing homepage at `/` and the full interactive research library separate in this repository. Keep shipping useful tools while investigating V1. The target is less time from a request to verified delivery, fewer stranded tickets and less operator intervention than direct delegation.

Work from the current default branch and record its SHA. Check existing work, especially the [earlier component review](https://github.com/aiur-team/aiur/pull/9057) and [simplification handoff](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/docs/research/2026-12-15-core-simplification-handoff/README.md), before creating overlapping files or tasks. Respect the repository and website operating notes. Treat older machine-review prompts as historical evidence. This assignment explicitly asks for research updates and docs implementation. It does not authorize production runtime rewrites, paid trials, live dispatch, changes to OGM or automatic publication of the new docs.

## Reconstruct the work

1. Read [context and decisions](CONTEXT.md), [architecture evidence](archive/architecture.md), [the current review](README.md), [design](DESIGN.md), [roles](AGENT-ROLES.md), [OGM and fleet work](INTEGRATIONS.md) and [rollout](ROLLOUT.md). Start with the four first-round studies in [the research index](studies/README.md). Follow the remaining six studies as their questions arise. The handoff preserves recoverable project context from the Aiur Rewrite conversation and its working files. It is not a verbatim transcript. Continue without a login. If the operator provides additional chat excerpts privately, reconcile new decisions by date and cite public evidence separately.
2. Run the detailed library from the repository root with Node 22 or later.

   ```sh
   R=docs/research/2026-12-15-aiur-v1-component-review
   node "$R/library/preview.mjs" --check
   node "$R/library/preview.mjs"
   ```

   Open the printed local URL. Compare the component detail, configuration, audit, interface, role, skill, research, dependency, example and measurement views. Use [the library source](https://github.com/aiur-team/aiur/tree/main/docs/research/2026-12-15-aiur-v1-component-review/library/src) and its generated `library/dist/{components.json,graph.json,components/}` records. The smaller [homepage directory](https://github.com/aiur-team/aiur/blob/main/website/public/directory.json) omits essential evidence and options. Keep generated review files out of the public build.
3. Read [plan.json](plan.json) and [inventory.json](inventory.json). Match by stable BO ID and component ID across any priority changes. The 78 proposals cover 113 public capabilities plus a separate internal helper in the source catalog. Trace every public member. Keep 14 OGM proposals, 67 historical registry IDs and three nested tasks separate from the component count.

## Implementation and effort audit

Complete a row for **every one of the 78 components**. Put the resulting data in a versioned source that generates both the docs index and the component pages. The starter rows have historical observations and open fields. They are research leads. Use the full repository, public package manifests, release evidence, tests and real callers. Record changed behavior since the pinned revision. A name in a manifest, mockup, working dashboard or planned ticket alone cannot establish standalone availability.

| Field | What to establish |
| --- | --- |
| Existing implementation | **Built**, **Partial**, **Not built**, or **Unverified**. Identify which existing code works, which path a user can invoke and which parts require the running factory. |
| V1 readiness | Apply the same four tags to the promised independent contract. Check clean installation, standalone invocation, a real caller, failure behavior and a repeatable acceptance test. Name missing capabilities individually when they differ. Track released, source-only and experimental availability separately. |
| Evidence | Record the reviewed SHA, file and line or test links, verification command, last check date, observed outcome and remaining evidence gap. Identify a concrete search scope for negative findings. If a test could not run, say why. |
| Approach | Reuse unchanged, extract, wrap, refactor, rewrite, build new, use a native tool or skill, combine, or retire. Explain the cheapest viable choice and a reason it might fail. |
| Rewrite effort | **None** for verified reuse, **S** for a localized change, **M** for an isolated contract and consumer, **L** for several interfaces or durable state, **XL** for a migration or cross-host coordination. Split XL work into testable parts. For a new capability label the work new-build. State the remaining work for the recommended approach and, if different, the cost of a full rewrite. |
| Confidence and dependencies | Give high, medium or low confidence, the main uncertainty, one validation that could change the estimate, hard dependencies and reusable pieces. Add person-day ranges only when supported by comparable work and explicit assumptions. Account for tests, packaging and migration. Avoid double-counting shared work. |

**Built** requires evidence the promised behavior works at the stated scope. **Partial** requires verified behavior plus specific gaps. **Not built** requires documented searches of implementation, tests and releases showing absence. **Unverified** identifies an evidence gap with a next check. Never infer availability from a planning label or convert the old C1–C5 complexity, determinism level, milestone or dependency wave directly into effort.

For example, BO-01's historical launch path required an issue and lease. Check it again at the recorded SHA. Test whether a standalone caller can lose its parent, recover one output and verify delivery. If only the integrated path works, report the distinction and estimate the work to separate it. Apply the same standard to the other 77 components. Include a sortable, filterable coverage table and a count by status and effort. Show the tags, evidence and rationale on every detail page. List remaining unknowns and their impact on the total.

## Replace the docs site

- Work in [website/docs-app](https://github.com/aiur-team/aiur/tree/main/website/docs-app) using its existing publishing path. Inventory current routes, fragments, reference generators, onboarding, search and navigation before replacing the information architecture. Build real, searchable docs pages with stable URLs for all 78 components, organized by the library categories with an all-components index. Provide a clear path from user task to the smallest useful operation and its example.
- Give each page a concise purpose, status and effort, supported usage, configuration and defaults, inputs, outputs, examples, errors, permissions, recovery, native alternative, skill guidance, interfaces, dependencies, tests and sources where applicable. Separate verified operations from proposal-only examples. Mark simulations clearly. Avoid invented install commands. Put long research, uncertainty and detailed tradeoffs under linked design notes.
- Carry forward the judgment spectrum, workflow examples, the Request → Command distinction, roles, capability map, dependency graph, measurement guidance and comparison sources. Keep proposed benchmarks visibly unrun unless genuine results exist. Preserve guides for currently shipped CLI, configuration, lifecycle, API, dashboard and skills. Maintain old paths or add durable redirects with fragment handling. Preserve public agent discovery, machine-readable references and links from the homepage.
- Share public data, tokens and icons. Keep the local review UI, operator notes, private evidence and draft decision controls outside the deploy. A visitor must be able to read the public pages with no account, no client-side review state and no private Site access. Do not embed the hosted prototype as an iframe.
- Establish a generated coverage check. Fail on missing or duplicated BO IDs, orphan capabilities, stale links, invalid status or effort values, unsupported “Built” claims or an estimate missing its rationale. Verify that individual cards and the summary have identical counts. Record a deliberate failing case, then restore it.
- Run the existing website and docs checks in [the workflow](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/.github/workflows/website.yml) plus the local library checks. Build both outputs. Test a direct deep link, search, filters, redirects, keyboard navigation, phone widths, light and dark themes and reduced motion. Verify the marketing root, onboarding, API links, existing supported commands and static fallback after a refresh. Include before/after views and a route map for review.

## Continue the research

Investigate the run, claim, minimal interface and fair baseline first. Recheck scope against existing packages, native capabilities and public alternatives. For each study record one falsifiable conclusion, evidence, counterexample, unresolved question and smallest next test. Then update the component assessments as a result. Preserve old supporting data with its dates. Follow [the controlled trial design](FACTORIES.md) when specifying an experiment. Keep the blank worksheet and pilot examples distinct from production measurements.

Deliver one reviewable docs and research change with the generated inventory, coverage totals summing to 78, unresolved evidence gaps, rewrite priorities, old-to-new URL map, checks actually run and deployment or rollback instructions. Highlight the three changes most likely to shorten verified delivery. Explain what could falsify each recommendation. If permissions or dependencies block part of the work, finish the independent portions and identify the precise remaining gap.
