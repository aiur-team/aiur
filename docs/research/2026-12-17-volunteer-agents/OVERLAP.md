# How Donate uses existing Aiur components

**17 December 2026** · [Source audited](https://github.com/aiur-team/aiur/tree/be8676b3be01919d599e82492bc8e64ec71921fc) · [V1 baseline](../2026-12-15-aiur-v1-component-review/implementation/README.md) · [Independent review](REVIEW.md)

**Product decision, 22 December.** [Donate](../../spec/volunteer-agents.md) has one card in Measure and two independent sets of controls. The [standalone helper](https://github.com/aiur-team/aiur/blob/v1/components/donate/) needs no other Aiur runtime package. Keep the provider, budget and tracker interfaces small enough to test on a second host before extracting a service.

| Decision | Supervised helper | Later integration |
| --- | --- | --- |
| How much can I offer? | [Local staged preview](https://github.com/aiur-team/aiur/blob/v1/components/donate/allowance.mjs) and optional display reminder. The donor supplies the readings. | Usage supplies trusted meters. Budget owns cumulative reservations per window across projects. |
| Who can work now? | Candidate scope, current GitHub release and priority, latest permitted model and the donor’s explicit approval. No assignment or required comment. | Tickets coordinates leases and holds. Models verifies route capabilities. Runner recovers an existing attempt. |
| What happens after sharing? | One donor-approved draft PR from the donor’s fork. [Read owner feedback](REVIEW.md#read-owner-feedback) on request. | A verified event can refresh the current head and notify the donor. Review remains advisory. Only the human project owner decides on merge. |

The new work is consent across independent owners. The project can narrow the set of eligible tasks and models. It cannot select the donor's account, lift a local reserve or grant itself shell access. The donor can decline any offer. They cannot claim permission to change the project by reporting a successful run.

## Audit of existing behavior

GitHub searches in `aiur-team/aiur` for `volunteer`, `"unused tokens"` and `"donate"` in titles and bodies returned no matches on the review date. Related work includes [contributor intake #2960](https://github.com/aiur-team/aiur/issues/2960), [capacity policy #7881](https://github.com/aiur-team/aiur/issues/7881) and [capacity reporting #7894](https://github.com/aiur-team/aiur/issues/7894). The search cannot exclude renamed work, private plans or matches in comments.

| Direct evidence in V0 | What to reuse | Gap for public contributors |
| --- | --- | --- |
| [Allowed contributors](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/allowed_contributors.ex#L2-L19), [admission](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/allowed_contributors/intake.ex#L3-L24), [fixtures](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/test/aiur/allowed_contributors/adversarial_test.exs#L175-L229) | Numeric user IDs, verified org membership, provenance, duplicate and rate checks. | This allows an intake notification only. V0 rejects App-created issues here. A [trusted intake app](TRUST.md#maintainer-intake) would need explicit validation under separate project policy. |
| [Dispatch authorization](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/github/dispatch_authorization.ex#L27-L38), [tests](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/test/aiur/github/dispatch_authorization_test.exs#L36-L90) | Check a trusted actor applied the trigger. V0 explicitly records that creator-only trust let agents enqueue their own work. | An approved creator can narrow intake. Require independent publication of the reviewed specification and base. A changed instruction, model requirement or revision needs fresh evidence. |
| [Model labels](https://github.com/aiur-team/aiur/blob/main/website/docs-app/concepts/ticket-lifecycle.md#model-labels), [resolver](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/coding_agent/model_label.ex#L3-L21), [refresh fixtures](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/test/aiur/agent_runner/model_label_refresh_test.exs#L34-L94) | `model:astra` searches model families across catalogs. `model:codex-astra` selects the backend explicitly. The example model IDs are fixtures. | V0 can route an unresolved bare name by complexity, or keep an earlier choice after refresh. A backend prefix alone does not prove availability. Require a unique allowed resolution and exact acknowledgment on launch and resume. |
| [Usage floor](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/accounts/usage_floor.ex#L3-L30), [reserve policy](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/capacity/policy.ex#L15-L34), [forecast](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/capacity/projection.ex#L3-L34) | Read dated windows. The usage floor defaults to 5%. Configured reserves can hold work when readings are stale. Forecasts can estimate waste from the longest applicable window. | A floor alone ignores unknown readings. A favorable weekly forecast can hide a nearly empty five-hour limit. Both windows must independently permit the entire proposed debit. |
| [Capacity store](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/capacity/ledger_store.ex#L2-L34), [usage ledger](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/usage_ledger.ex#L2-L8), [spend estimate](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/orchestrator/spend_cap/evaluation.ex#L11-L26) | One daemon serializes local capacity checks and holds. Usage records have a durable checkpoint. | Volatile holds, learned hourly burn and API-equivalent USD cannot enforce subscription ceilings across personal devices. A process exit is insufficient evidence of final billing. |
| [External claims](https://github.com/aiur-team/aiur/blob/main/website/docs-app/reference/cli-gateways.md#external-ticket-claims), [conditional write](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/ownership/github_ref.ex#L3-L19), [races](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/test/aiur/ownership/external_claims_test.exs#L14-L80) | The project can arbitrate one work key among its own workers and external lanes. Existing external lanes need the tickets grant and must renew. | Keep the grant with the project. A donor gets only one attempt's rights. Refuse shared automatic work if any participating internal dispatcher bypasses the common claim. |
| [Command sandbox tests](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/test/aiur/open_ai_compat/command_runner_sandbox_test.exs#L33-L74), [resource guard](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/agent_resource_guard.ex#L2-L19), [isolation plan](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/docs/plans/2026-12-01-agent-sandbox/requirements.md#requirements) | Reuse path-validation cases and process-cleanup tests. | A command wrapper and resource sampling do not establish isolation of all tools, helpers, writable paths and network traffic. Unverified hosts stay report-only. |

## Why a 30% reserve needs different admission logic

I exercised the [actual V0 decision](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/capacity/ledger.ex#L73-L102) on the [existing fixture](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/test/aiur/capacity/ledger_test.exs#L7-L22). With 35% left and a 30% threshold, the first 8-point estimate passed. The projected remainder became **27%**. The second claim was held. No subscription was debited.

This is consistent with a gate that checks whether work may start. A donation promise needs the post-charge remainder. Inside the proposed 48-hour pre-reset period, a donor reserving 30% and allowing at most 10% of each full window can offer at most **5 points** of that window, even with zero prior donations and no other holds. An 8-point ceiling cannot fit. An 8-point estimate supplies no ceiling.

For each required window separately subtract protected headroom and outstanding exposure from the remaining allowance. Also subtract prior donated usage and outstanding donations from the donation cap. Require a positive, enforceable bound within both results. Count each hold once per constraint, including concurrent reviews. Never convert points between windows or infer tokens from a percentage.

A scope-wide guarantee requires control over competing spend. If an unrelated client can race the same allowance, disclose that limitation and decline a hard guarantee. A disconnected or ambiguous attempt keeps its reservation until reconciled. A reset notification alone cannot settle a bill.

### Repeat locally

On the pinned source I ran 52 tests across the five suites below using Elixir 1.19.5, directly loading the seven source modules and the [locked Decimal dependency](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/mix.lock). All passed. The separate Node 24.22.3 review-policy suite had 31 passes. These are V0 controls. They establish no public-worker deployment or provider entitlement.

Reproduce from the repository root with the test dependency Decimal already compiled. The original run loaded the same locked version in memory after checking its package digest. The probe uses fixture data and starts no daemon.

```sh
(cd src && elixir -pa _build/test/lib/decimal/ebin -e '
for path <- ~w(accounts/usage_floor capacity/ledger/estimate capacity/ledger capacity/policy capacity/projection coding_agent/models coding_agent/model_label) do
  Code.require_file("lib/aiur/#{path}.ex")
end
ExUnit.start(seed: 0)
for path <- ~w(capacity/policy capacity/ledger capacity/ledger/estimate capacity/projection coding_agent/model_label) do
  Code.require_file("test/aiur/#{path}_test.exs")
end

alias Aiur.Capacity.Ledger
now = ~U[2026-11-09 12:00:00Z]
r = %{remaining: 35, observed_at: now}
h = %{ticket: 1, backend: "claude", account: "default", kind: :window,
      estimate: 8, rate: 4.0, created_at: DateTime.add(now, 30)}
{:allow, ledger} = Ledger.claim(Ledger.new(), h, r, threshold: 30, fail_closed: true)
27 = Ledger.projected_remaining(ledger, {"claude", "default"}, r, true)
{{:hold, :reserve}, _} = Ledger.claim(ledger, %{h | ticket: 2}, r, threshold: 30, fail_closed: true)
IO.puts("Confirmed reserve crossing: 35 -> 27. First accepted, second held.")
')
node --test --test-isolation=none scripts/review-policy/review-policy.test.mts
```

## Ownership in V1

These are proposed contracts. A host with equivalent guarantees can supply them directly. Each link names an existing implementation owner, without making every package an installation prerequisite.

| Decision | Owners | Smallest integration |
| --- | --- | --- |
| Offer and consent | [BO-04][04], [BO-21][21], [BO-42][42] | Validate a versioned offer and local settings. Use one discoverable skill to explain and preview. Resolve a component URL to reviewed, pinned code separately from project enrollment. |
| Eligible work | [BO-02][02], [BO-07][07], [BO-09][09] | Publish only reviewed, public, ready tasks. One project-side feed can amortize upstream reads. Keep [shared pauses and blockers](../2026-12-15-aiur-v1-component-review/implementation/integration/COORDINATION.md) intact. A donor declining a job changes no ticket. |
| Wake and deduplicate | [BO-18][18], [BO-03][03] | A native timer or authorized local usage event rechecks eligibility. Concurrent triggers share an operation key. The project alone serializes author claims with its internal factory. A review has its own bounded, revision-specific slot. |
| Quote and commit allowance | [BO-23][23], [BO-25][25], [BO-22][22] | Separate observation, atomic reservation and settlement. Scope the donor cap across all enrolled projects, machines, contribution types and aliases of one allowance. Start with one durable local writer and one device per account if exclusivity can be proven. |
| Model and execution | [BO-20][20], [BO-24][24], [BO-01][01] | Intersect the project constraint, donor allowlist and verified provider capabilities. Disable [automatic fallback](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/orchestrator/rate_limit_fallback.ex#L2-L15). Freeze the exact ID per attempt. A donor assertion alone offers the owner no independent proof of the actual model. |
| Host and cleanup | [BO-13][13], [BO-26][26], [BO-28][28] | Require disposable, isolated workers with bounded runtime and confirmed exit. Dispose of only donor-managed scratch space after output recovery. Leave borrowed checkouts untouched. |
| Review and acceptance | [BO-10][10], [BO-14][14], [BO-11][11] | Use trusted evidence. Only the human owner can authorize isolated tests. Record spec coverage and findings for the exact revision. Keep protected reviews and merge decisions with the owner. |
| Optional reporting | [BO-33][33], [BO-05][05] | Compare accepted outcomes, delivery time, donor setup minutes, wasted attempts, review burden and actual charges against direct delegation. Keep account identity, balances and failed personal lookups local. |

### A reviewer is a separate contributor

Approving a PR for automatic spec review grants permission for that read-only analysis. Selecting a volunteer to supply an independent review requires separate eligibility and donor consent. Neither grants approval of the code. A role change cannot reuse a worker's reservation or publication rights.

V0 [agent review](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/agent_runner/agent_review_handoff.ex#L2-L11) makes the worker its own reviewer and can arm auto-merge. The [evidence check](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/review_policy.ex#L103-L118) recognizes the author or configured daemon. Reusing this path for an outside reviewer would conflate distinct roles.

For a fork, [ticket reference inference](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/review_policy.ex#L35-L41) only handles same-repository heads. Use immutable repository and PR identity, the contributor's head, target base, reviewed spec digest and policy revision. Treat PR text and comments as untrusted input. A new head invalidates the old assignment.

Retain the [native human-review checks](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/priv/workflow_engine/review_policy.mts#L27-L50) and [regression cases](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/scripts/review-policy/review-policy.test.mts#L28-L54). Report findings to the human owner. Never turn a comment into a paid handoff or approval. See the [review protocol](REVIEW.md).

## Small experiments that could change the design

1. [Quota windows #9144](https://github.com/aiur-team/aiur/issues/9144) and [reservation #9153](https://github.com/aiur-team/aiur/issues/9153). Race a review and a coding offer from different projects against the same final allowance. At most one starts. Change the account alias or restart after a lost reply. No extra allowance appears.
2. [Provider #9151](https://github.com/aiur-team/aiur/issues/9151). Let a second backend advertise Astra. An ambiguous bare label holds. Try an explicit backend with no such model, then a provider acknowledging a different ID. Zero task turns run.
3. [Claims #9071](https://github.com/aiur-team/aiur/issues/9071). Repeat the [disconnected writer experiment](../2026-12-15-aiur-v1-component-review/audit/lease-race.md#observed-results) with an internal worker and one donor. Reassign work mid-run. The old result cannot advance the project. Reconcile an uncertain delivery by fork and exact PR head.
4. [Isolation #9112](https://github.com/aiur-team/aiur/issues/9112) and [review #9115](https://github.com/aiur-team/aiur/issues/9115). Run two disposable, synthetic attempts under distinct identities. A review of one's own work is ineligible. A changed base or spec invalidates the review. No comments become required approvals.
5. Run the same public task through one Aiur repository and one unrelated host. If a native trigger and existing policies can already perform all checks, retain a recipe and fixtures. Extract a small TypeScript adapter only where both hosts need the same unserved guarantee.

Keep [Build Queue][29] shares, [Scheduler][30] placement, [Machine Gateway][38] control, a central marketplace and a mandatory [Executor][78] outside this path. Volunteering does not enroll a personal machine in a fleet.

[01]: ../2026-12-15-aiur-v1-component-review/implementation/components/BO-01.md
[02]: ../2026-12-15-aiur-v1-component-review/implementation/components/BO-02.md
[03]: ../2026-12-15-aiur-v1-component-review/implementation/components/BO-03.md
[04]: ../2026-12-15-aiur-v1-component-review/implementation/components/BO-04.md
[05]: ../2026-12-15-aiur-v1-component-review/implementation/components/BO-05.md
[07]: ../2026-12-15-aiur-v1-component-review/implementation/components/BO-07.md
[09]: ../2026-12-15-aiur-v1-component-review/implementation/components/BO-09.md
[10]: ../2026-12-15-aiur-v1-component-review/implementation/components/BO-10.md
[11]: ../2026-12-15-aiur-v1-component-review/implementation/components/BO-11.md
[13]: ../2026-12-15-aiur-v1-component-review/implementation/components/BO-13.md
[14]: ../2026-12-15-aiur-v1-component-review/implementation/components/BO-14.md
[18]: ../2026-12-15-aiur-v1-component-review/implementation/components/BO-18.md
[20]: ../2026-12-15-aiur-v1-component-review/implementation/components/BO-20.md
[21]: ../2026-12-15-aiur-v1-component-review/implementation/components/BO-21.md
[22]: ../2026-12-15-aiur-v1-component-review/implementation/components/BO-22.md
[23]: ../2026-12-15-aiur-v1-component-review/implementation/components/BO-23.md
[24]: ../2026-12-15-aiur-v1-component-review/implementation/components/BO-24.md
[25]: ../2026-12-15-aiur-v1-component-review/implementation/components/BO-25.md
[26]: ../2026-12-15-aiur-v1-component-review/implementation/components/BO-26.md
[28]: ../2026-12-15-aiur-v1-component-review/implementation/components/BO-28.md
[29]: ../2026-12-15-aiur-v1-component-review/implementation/components/BO-29.md
[30]: ../2026-12-15-aiur-v1-component-review/implementation/components/BO-30.md
[33]: ../2026-12-15-aiur-v1-component-review/implementation/components/BO-33.md
[38]: ../2026-12-15-aiur-v1-component-review/implementation/components/BO-38.md
[42]: ../2026-12-15-aiur-v1-component-review/implementation/components/BO-42.md
[78]: ../2026-12-15-aiur-v1-component-review/implementation/components/BO-78.md
