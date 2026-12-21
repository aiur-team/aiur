# Donate

**21 December 2026** | [Measure](../research/2026-12-15-aiur-v1-component-review/implementation/integration/GROUPS.md#donate) | [Donor guide](../research/2026-12-17-volunteer-agents/GUIDE.md) | [Research](../research/2026-12-17-volunteer-agents/README.md) | [Helper #9400](https://github.com/aiur-team/aiur/issues/9400)

Help build Aiur with unused subscription time. Run one task locally and decide whether to share the result.

## First release

[Start with the prompt](https://github.com/aiur-team/aiur/tree/v1/components/donate) or [review the instructions](https://github.com/aiur-team/aiur/blob/v1/components/donate/SKILL.md). A clean V1 checkout, Node 24, Git and GitHub CLI are sufficient for the helper. No factory install, package dependencies or account delegation.

| Who | Required decision |
| --- | --- |
| Maintainer | Select issues, callers and eligible families in [project.json](https://github.com/aiur-team/aiur/blob/v1/components/donate/project.json). The launch graph supplies order, allowed files and prerequisites. Mark the issue `donate:open` and assign one volunteer. Remove the label to pause. |
| Donor | Approve setup and a local session check. Check the provider screen for included usage, no spendable credits or paid overflow, and only spare capacity left. Confirm the earliest reset and approve one supervised task. |
| Helper | Compare fresh local model evidence against the current vendor catalog. Accept exact Codex Astra, Claude Fable or Claude Opus releases. Stop on uncertainty, changed session, issue, upstream, open blocker or overlapping PR. Check again before edits and publication. |
| Reviewer | Inspect the offered diff and run the named tests independently. A donor approves publication from their own fork to a draft PR against `v1`. A separate maintainer decides whether to merge. |

Only [#9061](https://github.com/aiur-team/aiur/issues/9061) is released. The local Node caller needs `reserveAttempt` and its test with zero worker launches. The volunteer can stop at any time. Permission expires after 15 minutes or ten minutes before reset, whichever comes first. Start only in the final 48 hours. No next task follows automatically.

The helper checks at explicit checkpoints. It cannot meter, interrupt or attest an independent agent, guarantee a balance, or withhold a manual push. The first prompt itself uses the donor’s subscription. If an enforceable reserve or independent provider proof is required, stop at preview. No automated host, recurring work, billing changes or account sharing. [Provider evidence](https://github.com/aiur-team/aiur/blob/v1/components/donate/PROVIDERS.md).

## Decision

**Donate is a top-level product component in Measure.** Keep the original Volunteer Agents research key `volunteer-agents`, URLs and offer format. The standalone Node helper needs none of the planned services below. The following design describes later integration, subject to separate approval and enforceable provider limits.

| Donate owns | Other components own |
| --- | --- |
| Present a trusted project offer, the required model, expected output and expiry. | Tickets checks readiness and assigns a claim. Models resolves the permitted model and route. |
| Ask what to protect and how much to offer. Explain the limiting window or a reminder. | Usage reports dated readings. Budget reserves and settles allowance across all projects. |
| Bind one local choice to the offer and the result the donor may share. Support pause and revocation. | Runner identifies the original attempt on recovery. Sandbox limits the worker. Review checks the exact revision against the owner’s spec. |

**Code-led, 4 of 5.** A skill helps the donor choose a task and interpret a refusal. Code checks grants, expiry, identity, limits and duplicate submissions. An agent can suggest a change. The project verifies it independently. Approving recurring contributions never authorizes a merge, a paid fallback or an unrestricted export.

Use a small TypeScript reader behind the product interface. Reuse [existing owners](../research/2026-12-17-volunteer-agents/OVERLAP.md#ownership-in-v1). Keep the 78 historical assessments, 76 active tools and 285 baseline briefs intact. Test the exchange on a second host before splitting out another package or running a shared service. A repository, an open problem catalog or an embedded app can publish offers.

| Surface | Proposed responsibility |
| --- | --- |
| Skill | `/aiur donate` explains a match and sets up a local offer of help. An owner reaches the same guide through `/aiur donate host`. Follow existing quota, model, claim or review skills only for an unresolved question. |
| CLI | `aiur donate preview PROJECT --component URL`, `status`, `once`, `watch`, `pause`, `resume`, `revoke` and `history`. Mutating actions require an enrollment ID and local authority. Starting once requires explicit consent. |
| SDK | Proposed TypeScript functions `inspect(project, tool)`, `explain(policy, facts, offer)` and `attempt(enrollment, offerId, key)`. The host supplies providers and policy, never code from the work item. Distribute through Node without Cargo. |
| Discovery and MCP | Publish the guide under the skill directory. Offer a read-only sanitized explanation on demand. No remote trigger, shell, billing change, permission grant or account enumeration through MCP. |
| Views | Donor-local status with next check, spend, stop and receipts. The existing project dashboard can show eligible, held, claimed, submitted and verified counts, latest reason and spec coverage from local events. Opening it starts no upstream request. |

### Example

A project asks for a check of an empty CSV export. The donor has 35 of 100 weekly units left, protects 30 and offers at most 10. With no other holds, at most five are available. A task capped at eight cannot start. Explain the five-unit limit and offer a reminder. A later run still requires fresh evidence across *every* window, an eligible provider and explicit consent. Present the same result to two simultaneous listeners without duplicating a claim or debit.

## One prompt to first value

1. The donor names a project URL and a preferred component URL. Treat both as references. Display the canonical project, owner, public task, required model, approved release and destinations before consent. An unknown component gets inspection instructions. Never execute fetched instructions or install from a prompt.
2. Resolve a locally trusted installed release or a reviewed immutable distribution. Inspect public opt-in data without claiming, spending, invoking an LLM or posting. A new host, transferred project, changed recipient, package publisher or privilege expansion needs new consent.
3. Show **Remind me**, **Run one**, **Automate within limits** and **Cancel**. Start with report only. Explain a disabled action in one sentence and offer a smaller available option. Confirm the exact account locally, terms, payer, schedule, maximum exposure, permitted exports and expiry. Do not ask for a pasted key.
4. A one-time choice stores no recurring grant. A reminder or repeating choice installs one donor-local wake through the host. Show its next eligible time and removal action. Group notifications per reset with a link to details. Avoid daily reconfirmation for unchanged scope.
5. On completion report the artifact, reviewer status, verified outcome, actual charge or pending amount and remaining authorization. Allow manual export after inspection. Revoke cancels future starts and submissions, requests stop for running work and removes the wake. Show unresolved charges. Published contributions cannot be recalled by disconnecting.

## Settings and authority

These names are design examples. No V0 executable reads them. The donor saves this **local** profile outside any target checkout. Identity bindings and grants come from the local confirmation flow. Project files cannot edit it.

```yaml
donate:
  mode: report
  projects: ["https://example.org/projects/orbit"]
  kinds: [docs]
  trigger_before_hours: 48
  reserve_percent: 30
  maximum_percent: 10
  max_attempts_per_reset: 1
  max_minutes: 15
  stop_before_minutes: 10
  idle_minutes: 10
  on_battery: pause
  allow_paid_usage: false
  models: [astra]
  return: confirm
  attribution: private
```

| Choice | Proposed default, limits and effect |
| --- | --- |
| Mode and targets | Off without consent. Report on preview, then `remind`, `once` or `auto` by local choice. Empty target or model lists allow nothing. Pin immutable IDs behind URLs. Require separate enrollment for each project. |
| Time | Last 48 hours of the designated reset window. Positive integer up to the provider period. Accept “two days” as 48 hours. Zero disables recurring work. Require 1–60 minutes per attempt and a positive stop margin under one hour. |
| Buffer and donation | Reserve 30% and donate at most 10% of each entire binding allowance. Whole percentages 0–100. Reject a sum above 100. Zero maximum disables starts. Optional absolute reserve and maximum in a documented native unit tighten both. |
| Attempts | One in flight, one start per designated reset across enrolled projects by default. Allow an explicit 1–10 starts. Count failed starts with possible charges. Increasing it cannot expand the cumulative allowance. |
| Device | Idle for 10 minutes and on external power. Local policy may add working-hour exclusions, CPU, memory, disk, network and data limits. Give personal work priority. Pause new calls when the donor returns. |
| Money and model | Paid usage is disabled and enabling it is unsupported in the pilot. No fallback, delegated model choice or unmetered child agents. Set an explicit model list and verified route. |
| Sharing | Confirm before sending. Optional `inbox` sends only the approved result to one verified endpoint. Choosing automation alone does not enable automatic export. Private attribution suppresses public credit, not mandatory disclosure or an existing GitHub identity. |
| Lifetime | Recommend one reset first. Repeating consent lasts at most 30 days in the pilot. Narrowing takes effect on the next check and before side effects. Expiry or changed authority requires consent. |

A donor can divide a single cap with optional project subcaps and an order of preference. Start with one project. Later consider rotation among equal eligible projects, blackout periods and a morning reserve. Forecasts can reduce an allowance only. Never treat a model's guess at spare capacity as authorization.

### Project example

```yaml
volunteer:
  enabled: true
  issue_creators: [1001]
  labelers: [1002]
  publishers: [1003]
  nominate: "aiur:volunteer"
  kinds: [docs]
  allowed_paths: ["docs/public/"]
  max_changed_lines: 80
  max_open: 2
  max_active_per_donor: 1
  model_label: "model:astra"
  model_evidence: provider
  result: inbox
```

Default disabled. The example adds a **proposed** nomination label to Aiur's [existing model labels](https://github.com/aiur-team/aiur/blob/main/website/docs-app/concepts/ticket-lifecycle.md#model-labels). Use immutable numeric identities on GitHub. A public suggestion can be curated into an issue created by an authorized account. A dedicated intake app requires separate validation. Existing V0 contributor intake alone cannot authorize it.

All identity lists default empty. Verify current issuer authority, label provenance, protected base, owner-approved spec, paths, task kind, model, validator and expiry before publishing a digest. Bound result size and concurrent assignments before opening the feed. Changes to bound fields invalidate the offer. Standard holds, blocks and review rules continue to apply.

**Astra example.** Interpret `model:astra` as an owner-defined family with an exact versioned model allowlist from a fresh trusted catalog. `model:codex-astra` also constrains the backend. Resolve one compatible ID or skip. Pass the exact model before every turn, resume and permitted child. Require a no-substitution route when strict use is mandatory. Quarantine a reroute and account for any debit.

A local check proves what the controller requested. A donor signature alone cannot prove which model executed. With `provider` evidence require a trusted execution record binding model, attempt and artifact, or a trusted project runner. Do not claim such a record exists on a particular plan. A project can explicitly accept declared provenance for advisory work only. Show the difference.

Enforce the intersection of provider conditions, donor approval, local host constraints and project requirements. A changed release, lost authority, unsupported mandatory field or empty intersection yields a named refusal. A project cannot trigger paid review by changing a label. See [independent review grants](../research/2026-12-17-volunteer-agents/REVIEW.md).

## When a listener may start

A local timer wakes once near the next documented reset or on resume. Prefer a trusted local usage-change event where available. No paid balance probes or central polling of individual accounts. Before eligibility, read only local state and necessary first-party status. Coalesce wakes and bound retries. An idle daemon and a constant stream of model turns are unnecessary.

For each required window use its native integer units. Compute ceilings conservatively. Never convert a percentage into tokens by guessing the plan size. For a verified exact capacity `C`, remaining lower bound `R`, spent donations `D`, unsettled donation reservations `H` and other unsettled exposure `P` not yet reflected in `R`:

```text
reserve = max(absolute_reserve, ceil(C × reserve_percent / 100))
ceiling = min(absolute_max_if_set, floor(C × maximum_percent / 100))
available = max(0, min(R - reserve - H - P, ceiling - D - H))
```

An absent absolute maximum imposes no extra limit. Deduplicate the observed debits against reservations by identity or conservatively retain unresolved exposure. For every window the credible worst-case debit, including input, output, tools and cancellation lag, must fit that window. A calibrated forecast is insufficient. No summing percentages across windows.

The project cannot set the debit estimate. Require an enforceable maximum from a trusted adapter, no paid overflow and reliable accounting for competing usage. When personal clients can race the same bucket without a common guard, do not promise a hard buffer. Stay in reminder mode. A fully bounded offline model can use an explicit local recurring compute budget instead of pretending it has a subscription.

**Example** · A 100-unit week has 46 left. The donor reserves 30, allows 10 per week, already donated 3 and has 2 held outside that reading. Headroom is 14. The donation cap leaves 5. A separate 20-unit session has 7 left and no prior donation. Its reserve is 6, cap 2 and availability 1. A job costing up to 4 weekly and 2 session units waits. A job bounded at 4 and 1 fits the arithmetic.

Use verified server time and reset identity. The lead time applies to the designated window. Finish plus margin must fit every relevant window, grant and lease, or refresh a renewable lease before starting. A reset needs fresh evidence. Never double-spend unsettled exposure at rollover. Skip missed windows on wake. Do not run a week's backlog to catch up.

## Small project interface

Implement these operations behind an existing trusted project adapter. GitHub is one possible tracker. A static file alone supports discovery only. [Trust requirements](../research/2026-12-17-volunteer-agents/TRUST.md) apply equally to non-GitHub hosts.

| Operation | Minimum input and result |
| --- | --- |
| Discover | Canonical project identity and revision yield issuer, supported version, public work kinds, terms, contact and permitted endpoint identities. Return no tasks on missing opt-in. |
| List | Cursor and last revision yield a bounded set of approved offers or unchanged. One host reads the tracker on behalf of the project. No donor budget or account fingerprint is sent. |
| Claim | Project, work incarnation, offer digest, contributor identity and attempt key yield a conditional lease, generation, expiry or conflict. Use the same authority as internal workers. Review work uses its own PR revision key. |
| Confirm or release | Revalidate the exact revision and generation, authorizations and holds. Lost contact blocks new effects. On release or timeout, an obsolete writer cannot publish. |
| Deposit | Conditional on current lease and immutable offer. Accept one bounded patch or finding set, disclosure, required model evidence and digest. Same key and bytes return the receipt. Conflicting content or stale generation is refused. |
| Read status | Lookup by attempt and digest yields pending, verified, declined or unknown with reason. Reconcile an uncertain response before retry. A deposit never establishes delivery. |

The approved offer binds protocol version, issuer, project and original owner IDs, work key, issue incarnation, base revision, selected input digests, criteria and validator version, scope and size limits, requested output kind, model mapping and evidence, publication destination, grant revision and expiry. Bind approvals to the exact issued bytes. Preserve the original snapshot. Do not follow arbitrary references in its body.

A return contains offer digest, attempt ID, claim generation, result type, result digest, bounded artifact, criterion references and agreed provenance. Keep account details, raw prompts, transcripts and budget data local. The recipient verifies scope and recomputes digests. Provide a private receipt by default. Honor contributor agreements and mandatory attribution before accepting work.

## Crash and trust boundaries

1. Inspect without reservation. Choose the smallest eligible high-priority unclaimed task whose validator can run and whose owner has review capacity. Avoid work already in a PR. A donor may decline for any reason.
2. Serialize against the donor's account windows and project subcaps. Reserve locally, then acquire the project claim. Release only on a confirmed loss before launch. Independent machines need one conditional spend authority, provider-enforced disjoint allowances or a single enrolled host.
3. Persist launch intent. Recheck the grant, model, offer and budget. Use a disposable tool-free worker on supplied public text with no home directory, repository credentials or arbitrary network access. Only a trusted local adapter handles provider traffic. Persist the attempt receipt outside scratch storage.
4. Stop on expiry, revocation, user activity or changed authority. Preserve unknown costs. [Recover the original turn](../research/2026-12-15-aiur-v1-component-review/implementation/launch/PROVIDER.md#a-saved-thread-can-still-lose-a-turn) by key before any retry. An empty replacement session leaves the reservation in place. A disconnected host cannot publish. Cancellation may still incur charges. Report what remains unresolved.
5. Check output locally before disclosure. If manual confirmation outlives the lease, reacquire authority for that exact artifact or leave it local. Recheck at the inbox. The owner validates independently against the trusted spec, never using a volunteer's claim of passing tests. Use normal PR protections for publication.
6. Record measured debits independently of acceptance, recover by key on restart, release the claim and retire only owned disposable storage. Unverified results are excluded from delivered work. No new ticket lifecycle states.

[Issue #9400](https://github.com/aiur-team/aiur/issues/9400) covers the supervised first release. The [delivery plan and acceptance probes](../research/2026-12-17-volunteer-agents/PLAN.md) identify what must be true before automating any part of the donor’s session.
