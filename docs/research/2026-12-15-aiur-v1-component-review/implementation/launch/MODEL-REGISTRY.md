# Model Registry

**[Subscription access](CLOUD.md#subscription-only).** Include Claude Code and Codex users who have no API keys. A plan grant and proof of remaining included allowance are separate. Route priority cannot change the requested principal, placement or billing source. Prefer an authorized native handoff over an unavailable automation.

[BO-24 specification](../components/BO-24.md) | [Provider routes](PROVIDERS.md) | [Account skills](../additions/login-profiles/SKILLS.md) | [Implementation scope](#implementation-scope)

**Proposed V1 design, 20 December 2026.** One place to connect a model, choose which account pays and explain a decision before starting work. Keep the existing `group-providers` package. The [Login Profiles brief](../components/BO-79.md) describes optional actions inside it. No extra service, project database or login package.

## One decision a user can see

A team review can use either of two approved Claude accounts at medium effort. Both have enough for the review. Team is first in the saved order. Work has an allowance that will expire tonight. The caller has marked these routes interchangeable for this review.

| Choice | Proposed result | Why |
| --- | --- | --- |
| Ordered, the default | Team at medium | Honor the first eligible route. |
| Smart | Work at medium | Fresh estimates show work allowance would go unused. |
| Smart with a team pin | Team at medium, or wait | A pin restricts the eligible set. |
| Smart with a stale forecast | Team at medium if independently funded | Ignore the forecast. An unknown hard limit blocks that route. |
| Smart and boost enabled | Work at high only if all windows cover it | An optional increase requires proof of spare capacity and support for high. |
| Work chat already running | Keep its original login | Allocation applies to new work. A switch requires an explicit handoff. |

Show the model, login label, billing source, requested and effective effort, exclusion reasons and observation age. The same answer appears in the dashboard, `/aiur-usage choose` and `aiur provider choose`. A signed-in account can be visible but ineligible. A recommendation cannot spend anything.

## Register a route

A route is one allowed combination of provider, transport, model, account and billing source. A provider catalog can suggest model IDs. It cannot authorize an account, attest a session or make an unpriced model free. A caller that already has an approved route can skip discovery and ranking.

```json
{
  "id": "review-work",
  "provider": "claude",
  "transport": "claude-repl",
  "model": "review-model",
  "accountRef": "work",
  "billingRef": "work-plan"
}
```

These are illustrative references. Resolve a host-local alias to a verified provider identity and binding generation before use. Keep login material and local paths with the native client. Two hosts can call different identities `work`. Two names for the same identity share a meter.

**Evaluate each candidate on a verified host.** The caller supplies the placement. Runner binds it to the [attempt](CLOUD.md#recovery). A matching route ID on a second gateway cannot satisfy a host pin. A hosted client and its remote execution environment need separate checks.

1. The owner selects an exact provider route and billing source. Check the catalog and the local provider. Never run a sign-in, start a process or inspect credential contents during a preview.
2. [`registerRoute`](../components/BO-24.md#interfaces) returns a new list and a change flag. A repeat is a no-op. Reject an incomplete route or a reused ID with a different binding. Preserve the old list on failure. The caller owns persistence and any explicitly approved replacement.
3. Keep one ordered list of route IDs. [Project settings](../components/BO-24.md#configuration) may narrow the permitted routes. They cannot create or import local credentials. Reject duplicates and unresolved IDs. An absent list preserves caller order. An explicit empty list allows none.
4. Revoke a route by removing the approval. Invalidate affected previews. Keep the provider's data and the evidence for previous runs. A new grant or a changed identity requires a fresh choice. A revoked login cannot receive more work.

No fallback from direct billing to a broker, or from interactive to headless execution, unless the task explicitly allows that route. An explicit model request resolved through OpenRouter still needs current catalog evidence. [Existing provider constraints](PROVIDERS.md) apply.

## Choose without spending

Use one pure TypeScript decision for a supplied snapshot. No provider polling in the ranker. Use the native client for sign-in and the [optional local skills](../additions/login-profiles/CONTRACT.md) for supervised setup and chat handoff.

1. **Filter first.** Check grants, route and billing pins, host, model class, supported operations, effort floor, health and applicable spend limits. Keep a reason for every exclusion. The model from one route and account from another cannot satisfy a single pin.
2. **Order the survivors.** Ordered mode takes the first. Smart prefers eligible interchangeable subscription routes with measured surplus that would expire unused, earliest reset first. Break ties by configured order. Do not mix raw tokens from different models, assume a paid fallback or invent a weekly reset.
3. **Test effort separately.** Boost defaults off. Preserve the requested minimum. If enabled, a higher supported level requires a fresh forecast and the full incremental cost in every overlapping window after grants, reservations and protected shares. Missing or stale forecasts never justify a boost.
4. **Reserve and verify.** Recheck the current identity, generation and policy. Spend Limits admits the exact proposal once per attempt. On a lost response, recover the existing decision first. Match the provider acknowledgement to the funded route and effort. Quarantine a mismatch for reconciliation before retrying.

A forecast can be missing while a fresh hard limit proves that the requested floor is affordable. If the floor itself is uncertain, wait. A host that loses the last boost can re-evaluate the same permitted choices at the floor with fresh evidence. Never lower a minimum or repurpose a reservation.

## Where the boundaries fall

| Job | Owner | What Model Registry uses |
| --- | --- | --- |
| Connect a model, bind a login, explain route priority | [Model Registry](../components/BO-24.md) | Local route list and an optional verified profile. |
| Determine what the actual session can do | [Capability Routing](../components/BO-20.md) | Current operation and effort support for this transport. |
| Resolve owner and project preferences | [Configuration](../components/BO-21.md) | Effective policy and revision. A preference cannot override a limit. |
| Attribute cost and report remaining capacity | [Usage Ledger](../components/BO-22.md), [Quota Monitor](../components/BO-23.md) | Observations keyed by real provider account, limit and reset. |
| Protect one project's weekly share | [Build Queue](../components/BO-29.md) | The protected amount, including work still owed to other projects. |
| Approve actual spend | [Spend Limits](../components/BO-25.md) | An atomic decision across all affected windows, shared by competing hosts. |
| Place and run an attempt | [Scheduler](../components/BO-30.md), [Agent Runner](../components/BO-01.md) | A chosen host and the exact accepted route. No automatic chat migration. |
| Copy a user-selected artifact | [Artifact Bridge](../components/BO-63.md) | Source and target references. Verify each operation and reconcile unknown writes at the bridge. |

## Implementation scope

Keep the original four issue numbers and file boundaries. The registration sketch describes an immutable update to the candidate list. Validate that list in the selector proof. No extra CLI, persistence mechanism or independent package is assigned. Expose a separate helper only when a consumer needs to edit the list.

| Filed unit | Case for the implementation agent |
| --- | --- |
| [#9148 · choose](../components/BO-24.md#v1-24-a) | Replay the same registration, reject an ID rebound to different billing, then compare ordered and Smart with boost off. A pin to A/M holds when only A/N and B/M exist. Give A/M two billing routes and pin one ID. Hold if only the other is funded. Repeat without the optional shortcut. |
| [#9149 · health](../components/BO-24.md#v1-24-b) | Alias a limited account and verify a second name grants no extra allowance. Change login identity without changing auth mode and reject the stale selection. |
| [#9150 · effort](../components/BO-24.md#v1-24-c) | Try Smart and ordered with boost on and off. A stale five-hour forecast blocks uplift even with spare weekly quota. Preserve a different project's reserved share. |
| [#9151 · dispatch](../components/BO-24.md#v1-24-d) | Race two hosts for the last grant. Revoke the losing route. A late acknowledgement permits neither duplicate execution nor a silent switch to paid credits. |

Use fixture routes with no real logins. The [four optional account briefs](../components/BO-79.md#implementation-units) stay parked until a named caller needs them. Keep their IDs for lookup. Run `node docs/v1.mts model-registry`, `node docs/v1.mts 9148` or `node docs/v1.mts login-profiles`.

## Evidence and alternatives

- The V0 [provider descriptors](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/coding_agent/providers_view.ex#L13-L27) distinguish headless and interactive effort support. [Discovery](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/model_discovery.ex#L11-L35) retains useful catalog facts offline.
- [First matching priority](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/coding_agent/priority_order.ex#L3-L26) and the [account schema](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/config/schema/priority_accounts.ex#L7-L22) explain why V1 identifies an exact route.
- Reuse the [expiring allowance example](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/test/aiur/accounts/smart_test.exs#L20-L71) and [identity change cases](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/test/aiur/provider_account_generation_test.exs#L78-L96). V0 behavior is evidence, not V1 readiness.
- [Paperclip, Vercel AI Gateway and OpenRouter](../../../2026-12-17-reuse-options/guide/14-26.md#bo-24) offer useful effort checks or provider ordering. A provider preference alone cannot prove which local login pays. Test any dependency against the same pin, identity change and lost reservation before adopting it.
- A separate login package could isolate OS-specific code. Keep that code behind an optional adapter first. Reconsider a split only if importing the selector pulls in native login dependencies or an independent host demonstrably needs a different release cycle.

## Effort

The [2–4 day selector option](../../../2026-12-17-reuse-options/guide/14-26.md#bo-24) assumes caller-supplied facts. Add 1–2 days for registration, conflicting IDs and replay. **3–6 engineering days** covers this first useful slice with medium confidence. This excludes building quota observation, spend settlement or a provider.

Adding [supervised Claude workflows](../additions/login-profiles/RESEARCH.md) gives a **7–14 day** planning range with lower confidence. Count shared packaging once and spend the profile packaging allowance on isolation and recovery checks. Re-estimate if identities cannot be verified through supported native access. No change to the initial Runner pilot.
