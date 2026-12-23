# One landing path per target

**V1 decision, 23 December 2026.** Keep [Merge Queue](../components/BO-11.md) small. Ask the host which rules actually apply to this repository and branch. Use the existing queue when possible. A personal repository can prepare and test a protected PR without buying a queue service. Keep a human in charge wherever the destination cannot enforce the complete decision.

[What to wrap](QUEUE-RESEARCH.md) compares Zuul, SubmitQueue and alternatives. [Landing](LANDING.md) owns admission pressure, PR ownership and recovery. [Review Policy](../launch/REVIEW-CYCLE.md#review-and-merge-authority) decides who may act. This decision adds acceptance cases to existing work. It enables no provider or write.

## Choose the path

[V1-11-A](../components/BO-11.md#v1-11-a) takes a trusted target identity, effective rules, installed providers, active writers and grants. Return the route, evidence revision, permitted operations and reason for any limit. Resolve separately for each target, including different branches of the same repo. Never infer a grant from a plan, public visibility, an agent prompt or a successful read.

| Verified target | Proposed behavior |
| --- | --- |
| Enabled GitHub merge queue | Keep GitHub in charge of ordering, group checks and landing. Follow the actual group SHA. Honor required queues even if paused or unhealthy. |
| Another recognized queue already owns landing | Observe its entries. Only a configured, tested adapter may submit to that same queue. A required GitHub queue plus a tool that only submits to it is still one writer. |
| No active queue confirmed after checking all writers, including on a personal GitHub repo | Use the existing protected PR flow. Prepare a singleton or, when policy permits, one integration PR. No organization transfer required. |
| Queue is available but off | Preserve the protected PR route. Recommend native setup to the administrator if repeated base updates justify it. Never change branch rules. |
| Missing coverage, competing writers, unknown rules, insufficient protection or an unrecognized service | Observe only. Name the gap and owner. A permission error, timeout or incomplete inventory cannot establish absence. |

**Settings.** `merge_queue.provider` defaults to `auto` for discovery. `observe` prevents writes. `native`, `protected_pr` or a trusted registered adapter ID pin a route and fail closed on mismatch. Provider selection grants no authority. Reject arbitrary URLs and plugins from a PR. Treat `mode` (default `human`), `allow_author_merge` (false), method and required review as independent constraints. A project may narrow the host policy. Existing [outside contributor restrictions](../launch/ROLES.md#review) always apply.

**What a personal repo gets.** An existing external service can own a personal repository. Confirm its absence before choosing the protected PR route. Check [branch protection availability][rules] for the actual plan and visibility. Preparation alone yields a private preview. Require separate grants to publish a PR, consume CI, post results or request a review. Include CI or notifications triggered indirectly by publishing. With those grants, preserve approved heads, test on the precise base and request the owner’s final review. The owner merges through the host. A singleton can use the existing PR. A batch needs permission to compose and publish, a reviewable diff, links to members and any new approvals required on the integration PR itself. Without that permission give a private preview. With no enforceable protection report the gap and perform no write. Never install a bypass app, push directly to the target, or close member PRs to simulate landing.

## Verify the candidate

Use two linked records. Keep the original operation key and proof references across gateways. Mutation of any binding invalidates dependent evidence. Preserve the author's branch when only the target moves.

1. **Admission.** Freeze host, repository ID, target ref, observed base, submitted PR IDs and reviewed heads, method, required checks and their trusted producers, policy and grant revisions, decisions, provider and generation. For a stack, include every change the operation could submit. A native queue can accept a reviewed PR before assigning a group. Keep its entry while waiting. A missing group cannot justify a second enqueue.
2. **Validation.** Bind the actual base, ordered members, approved heads and candidate tree to their evidence. For an integration PR, freeze the composition before publication and verify its returned ID and candidate head. For a native queue, bind the group SHA and ordered entry IDs when the provider forms it. Match every member to its own admission and recheck authority. Follow replacement groups without carrying over stale results. Lacking group evidence blocks validation and confirmation. Recompose protected PRs at the front only after holds clear.

- **[PR Evidence Check](../components/BO-10.md#v1-10-c)** must reject a matching job title on another head, event, app, workflow or attempt. GitHub Actions needs [`merge_group`][native] for group validation. A dispatched workflow or green PR check alone cannot establish required group results. For a protected PR require checks that actually satisfy the host rules on that candidate. Verify that mandatory tests ran. A skipped or neutral result can satisfy [host status rules][checks] without proving execution. Never run contributor code with writer secrets.
- **[Review Policy](../components/BO-14.md#v1-14-c)** tests a revoked approval, new hold, changed target, expired grant and a writer acting through a delegate between admission and commit. If enforcement ends before the effect, restrict automation to preparation. A stale candidate cannot inherit authority.
- **[Merge Queue](../components/BO-11.md#v1-11-a)** distinguishes host build concurrency, the number of PRs the host can land together, and the number sharing one validation. A green final prefix cannot stand in for missing individual results where every prefix is required. Never relax required checks to fit a provider.

## Submit once

[V1-11-B](../components/BO-11.md#v1-11-b) persists intent before calling the selected adapter. Bind one request to the reviewed revision and generation. Check the destination’s expected head. Validate the returned repository and either the queue entry or the protected PR identity, matching the original intent. Serialize writes per target. Receipt, pending, refused, unsupported and uncertain are separate outcomes. Read, prepare, submit, cancel and merge are separate grants.

**GitHub queue only.** Prefer the existing expected-head enqueue. If using [asynchronous merge][request], pin `merge_action=merge_queue`, `bypass_rules=false` and the reviewed `sha` before dispatch. The default action can merge directly if the queue disappears. GitHub includes all open PRs below a stacked PR. Reject any unbound member or an operation that cannot enforce the authorized set. A 202 UUID is pending before rule evaluation. Save it with the original intent. On 409 compare the existing request and options with the full binding. A mismatch or unverifiable association stays unresolved. A 200 still requires independent verification of its reported status.

**Race test.** GitHub’s [merge endpoint][write] can constrain the PR head. Suppose H descends from A which descends from base B. Main advances from B to A. H still matches and contains main, even with strict freshness. The original base changed. A candidate with only parent B can remove that intermediate commit risk on a protected, forward-only target. It does not bind the target ref, member approvals, holds or authority. Require enforcement through the actual write or stop at human handoff. Never present a last read as an atomic precondition.

**Lost response.** A timeout, duplicate request response, changed entry ID or absent result leaves the operation uncertain. Reconcile the original key, provider history and target before considering further work. GitHub's [asynchronous result][async] may stay `enqueued` after landing and expire after 24 hours. A missing result supplies no permission to retry. Never submit through another path to recover a missing reply.

## Confirm every member

[V1-11-C](../components/BO-11.md#v1-11-c) verifies target ancestry and the integrated tree at the relevant commit. For a singleton or native queue, verify each reviewed PR through the host's change or group association. For a combined squash, the host may associate S only with integration PR 20. Require S → PR 20 → the authenticated, frozen ordered list of approved heads for PRs 8 and 9, the exact base and matching tested tree. Verify the composition independently. Those member PRs may still be open. A claim in a PR body, branch name, empty queue or provider's “merged” flag is insufficient.

**Partial result.** A service lands A before B fails. Confirm A only if its own result has valid evidence. If only the combined tree was tested, record the observed partial write, hold dependent work and investigate. Never replay A. Reconcile B, refresh its base and authority, then validate a new candidate. Keep missing mappings unresolved. Release only proven members to [post-merge checks](../launch/POST-MERGE.md). Tickets separately verifies completion. A multi-target change uses explicit dependency order and recovery per target.

## Recover and switch

[V1-11-D](../components/BO-11.md#v1-11-d) restores the generation, operation keys, ordered membership and debit ledger after a restart. Reconcile old entries including delayed completions and cancellations. When switching providers, freeze new submissions to that target, drain or account for existing work and fence the old writer at the destination. Verify it cannot act again before advancing the generation. A stale callback may settle its original receipt but cannot admit work to the new generation. If fencing or reconciliation fails, retain the hold and notify the owner. Other targets continue.

Test native queue activation during a protected PR, lost machine after submit, disabled rules after restart and cancellation that affects an entire batch. A failed prefix invalidates suffixes depending on it. Preserve unrelated work and charge every attempt. Follow [bounded diagnosis](BISECT.md) on a healthy base. If passing halves fail together, preserve the interaction. Fully check the recomposed survivors before admission.

## Budget speculative checks

[Scheduler](../components/BO-30.md#v1-30-a) limits new work by the [measured landing and CI rates](LANDING.md#measure-capacity). The number of workers, providers or gateways never multiplies shared capacity. Start ready singletons immediately. Keep `batch_size` at two compatible members by default, bounded by the existing landing-rate rule and host policy. Independent targets and read-only preparations can run concurrently.

- `max_speculative_builds` defaults to **0** extra Aiur validations. It never changes a host's concurrency. When enabled, cap extra predictions by the configured limit, available whole job sets after required work and repair reserves, and eligible future entries within the measured landing horizon. Admit none on unknown capacity. Validate variable job costs against the shared minute budget. Prefer spare capacity for the next required result.
- [CI Diagnosis](../components/BO-34.md#v1-34-b) may order a previously failing, relevant test first in an authorized check. A green probe skips nothing. Unknown or stale coverage widens selection. A failing diagnostic cannot evict an entry. Preserve the recipe, failure class, attempt budget and [base comparison](TEST-HEALTH.md).
- [Repo Events](../components/BO-17.md#v1-17-a) deduplicates attempts reported through webhooks and refreshes. [Analytics](../components/BO-33.md#v1-33-a) accounts by provider, generation, group and attempt ID, including cancellation lag, failed checks and invalidated prefixes. Rebuilding A+B after A changes counts both attempts. Keep build wait, usable results, discarded runner-minutes, jobs per confirmed member and oldest actionable PR visible by target. Distinguish review time from validation and final landing.

**Trial gate.** Use recorded inputs and mock writes first. Then compare read-only predictions with a matched control, normalized by host rules, exposure, demand, CI allocation and job mix. Measure request-to-land and PR-to-land p50/p90, useful runs, fallbacks, starvation, stale decisions and unresolved members. Any duplicate write, missed required result or stale grant disqualifies automation. Prefer the simpler route if speed, cost or recovery do not improve. Roll back by draining and fencing, never by enabling a second writer.

[native]: https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/configuring-pull-request-merges/managing-a-merge-queue
[rules]: https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches
[write]: https://docs.github.com/en/rest/pulls/pulls#merge-a-pull-request
[checks]: https://docs.github.com/en/pull-requests/collaborating-with-pull-requests/collaborating-on-repositories-with-code-quality-features/troubleshooting-required-status-checks
[request]: https://docs.github.com/en/rest/pulls/pulls#merge-a-pull-request-asynchronously
[async]: https://docs.github.com/en/rest/pulls/pulls#get-the-result-of-an-asynchronous-merge
