# Build order and estimates

**Planning update · 20 December 2026.** Focus on one primary component at a time. The first product milestone is a creator requesting changes and seeing a new preview without chasing a worker. No tickets are activated.

## What changes first

Start with a scoped role and the saved order. The [285-ticket sequence](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/launch/ORDER.md) ranks work by usefulness to the next change. The shortest creator pilot below uses the checked files directly.

If those files fall short, follow Runner with the minimum necessary work on plan validation (#9211–#9212), skill pins (#9215) or discovery (#9219–#9220). Skip what you can. Verify funded GitHub reads and pin the existing dashboard behavior before adding views.

1. **Agent Runner** · #9061 → #9062 → #9063 → #9064. Bind the role before a turn. Lose the client, recover the original attempt and verify the output through one packed Node consumer. Keep the benchmark framework and broad distribution for later.
2. **Request** · #9116 → #9117. Accept one authorized Command for the current revision. A retry returns the original receipt.
3. **Message Delivery** · #9251 → #9253. Check listener policy and distinguish queue receipt from worker consumption. Prove the full round separately with the product.

When a missing capability blocks the current result, supply only that operation in the dependency's own package. Check it independently, return to the primary package and rerun the caller. Keep both direct implementation and dependency reuse open for individual review. The research rankings are suggestions.

## What to keep and remove

| Decision | Scope and condition |
| --- | --- |
| Keep | Preserve the working dashboard and its views. Use the packed activity and ticket consumers as regression tests. Keep the current launcher available as a fallback. Avoid porting a tested implementation solely for language consistency. |
| Extract | Put claim validation, review policy, request revision checks and usage accounting behind narrow functions. Keep provider and storage adapters optional. Test each with a consumer outside this checkout. |
| Rewrite selectively | Start the runner at a workspace and prompt. Replace overlapping ticket transition writers with one decision from fresh facts. Keep a separate attempt record and PR facts. Never dual-write the same workflow effect. |
| Consolidate | Project token and cost views from one ledger. Keep provider quota observations independently readable. Use one instruction delivery check for roles and skills. Collapse repository observation and dashboard polling onto one freshness contract. Let search and overlap detection share an index. |
| Use skills | Research, scope clarification, likely duplicates, failure explanation and role selection benefit from judgment. Keep spending, authorization, verification and terminal outcomes in code. |
| Use native tools | Prefer worktrees, platform isolation, provider sessions, GitHub checks, queues and scheduled actions where equivalent. A denial ends the attempt. A missing capability needs a demonstrated consumer before adding a bridge. |
| Delete after proof | Remove duplicate wait loops, stale projections, ad hoc launch monitors and redundant transition writers one owner at a time. Require replay parity, a failed-path test, a migrated last caller and an exercised rollback. Remove redundant internals once a native path passes. Preserve the Aiur package. |
| Defer | A general workflow language, mandatory event infrastructure, SDK umbrella, device apps and new always-on services need their own benefit. Start with a function, a skill, a browser view or a platform action. |

Every component ships through an independently installable Aiur package wrapper. Preserve its features and public interfaces across changes of implementation. A skill can ship as content. An existing Aiur package that meets the contract can serve directly.

## Delivery sequence

| Milestone | Scope, one component at a time | Evidence before expanding |
| --- | --- | --- |
| First handoff | BO-01 with local control and evidence fixtures. | One provider, no ticket, no daemon. Verify recovery before any supervised self-build. |
| Creator review | BO-15 then BO-50 with the existing Open Game Maker host. | Five revisions. Each note reaches the worker verbatim once within two minutes, even after launcher loss. Median verdict to visible preview ≤15 minutes, worst ≤30. Report deliberate pauses separately. |
| Next bottleneck | Consider answer-only chat, then BO-09 attempt recovery and BO-06 main health. | Prefer the step that removes observed waiting. Preview the branch without waiting for merge. |
| One repository | Verify BO-02, BO-07, BO-08, BO-03 and BO-09 at the current revision. Use BO-10 and BO-14 evidence. | One real reviewed change through the existing queue, with no competing dispatch. Retry a lost response. Close on observed merge. |
| Controlled concurrency | BO-22 and BO-28 record separate account and host constraints. Replay BO-23–25 and BO-29–30 against two projects. | No overspend at reset or duplicate commitment. Quantify idle time and wait time separately. |
| Two machines | BO-37 and BO-38 supply optional remote execution. BO-31 and BO-32 supply read-only observations. Test independent hosts before a shared queue. | Lose a host, reassign safely and reconnect. Preserve evidence age. Add a broker only if a strict shared limit cannot be enforced otherwise. |
| Consumer adoption | Reuse BO-47, BO-48 and BO-58–60 with a single Open Game Maker consumer. Repeat the dropped-response test with the full interface. | Same selection and ordering. Confirm one decision and one receipt. Roll back the package independently. |
| Wider library | Select from the remaining proposals by actual blocked time. Run the complete BO-77 proof only for the chosen composition. | Demonstrate a new independent caller and a deletion or a measurable reliability benefit for each addition. |

The dependency graph preserves the research plan's 125 integration links and seven waves. They constrain the combined proof. In particular the long chain through devices to BO-77 cannot sensibly gate the first use of its test fixtures.

## Estimates

**Built** means the current scoped behavior has implementation, a caller and test evidence. **Partial** means a real subset works with identified gaps. **Not built** requires a scoped negative finding. **Unverified** means the available evidence cannot decide. The V1 column applies that standard again to the independent promise, including installation and recovery.

**Released** indicates a distribution was observed. **Source** means the checkout provides a usable path. **Integrated** requires a host. **Experimental** covers prototypes and test paths. **Absent** and **Unknown** distinguish a negative finding from missing evidence. The strongest available path need not cover every capability.

| Band | Work remaining for the recommended path, or the independent greenfield alternative |
| --- | --- |
| None | Reuse verified unchanged, including consumer and failure tests |
| S | One localized change and its regression test |
| M | One isolated boundary, packaging and a consumer |
| L | Several interfaces, state or failure recovery |
| XL | Migration or distributed coordination. Prove the owner, replay and cutover separately. |

High confidence requires a narrow tested boundary. Medium means a concrete implementation or precedent with an integration question. Low reflects an unsettled contract, platform, authority or release path. Read the risk and acceptance test beside each estimate. Bands describe engineering scope. They do not encode a schedule or the probability of success.

### Planning ranges

These original scenarios include tests and packaging for the named slices. Re-estimate after component review. They exclude the new five-round product test and any extra wrapper work outside those slices. They are neither observed velocity nor statistical intervals. One day means one engineer working one normal day. Provider wait time, approval queues and trials are excluded. Assume an experienced team, Linux first, one existing account, one provider and the current GitHub rules.

| Increment | Engineering days | Basis and largest uncertainty |
| --- | ---: | --- |
| Supervised first handoff | 6–12 | 1–2 for the control and fixtures, 2–4 to launch and persist a result, 2–4 for parent loss and cancellation, 1–2 for a single-target Node consumer. Use the existing isolated environment. No new sandbox. |
| Tracked delivery | 14–30 | 2–5 for the existing GitHub reader, 4–8 for claim race and fencing, 3–6 for intake and one next action, 3–6 for review policy, 2–5 for merge evidence and replay. Reuse current CI. |
| Shared release and recovery | 8–18 | 3–7 for remaining distribution targets and clean installation, 3–7 for cap enforcement and restart tests, 2–4 for observing and removing the old route. Assumes native isolation meets requirements. |
| Fleet increment | 22–50 | 6–14 for account and host reservations, 5–12 for deterministic placement, 7–16 for partition and reconciliation tests, 4–8 for two-repository operation and rollback. No consensus service. |
| Dashboard and consumer cutover | 12–28 | 3–7 for read models, 4–9 for packed UI consumers, 3–7 for the revisioned response and delivery path, 2–5 for parity and rollback. Existing visuals and host remain. |

**20–42 days** buys the supervised, single-repository path. **28–60 days** includes broader packaging and recovery. **62–138 days** is the low-confidence total for the recommended replacement through a two-host and one-consumer pilot. Each row is incremental. Contracts, release work, telemetry fixtures and tests are shared across the named components and counted once.

Do not sum the component bands. For example, a new queue, gateway and mobile client all incur the cost of authorization if priced independently. This plan keeps the existing merge service and browser, and avoids those duplicate builds. The estimate does not fund 78 new products, all 14 consumer proposals or a parity port of V0.

Re-estimate after the first disconnected run and the first losing writer. A provider lacking recoverable sessions or a strict global quota that requires a new authority invalidates the upper bound. Keep the supervised path until that choice is costed. Report measured effort by increment and retain failed attempts.

## Why 90 percent needs a denominator

The [December reconstruction](https://github.com/aiur-team/aiur/blob/9fa063c5cc48dc1dc0333765b6e70c56e5f7e7fd/docs/research/2026-12-15-aiur-v1-component-review/archive/architecture.md) estimated 481,663 source lines. The December 16 checkout has 482,834 line feeds under `src/lib`, including 55,353 under `aiur_web`. Retaining that directory alone exceeds a tenth of this denominator. A whole-system reduction of that size has no current evidence.

Measure the named operation before and after. Include all still-required V0 modules, new Bash, Rust and TypeScript, wrappers and configuration logic. Report test, generated, vendored and external code separately. A move earns zero deleted lines. Track request-to-verification time, correctness, stalls, retries, interventions and spend alongside size. Revert a smaller path that delivers worse outcomes.
