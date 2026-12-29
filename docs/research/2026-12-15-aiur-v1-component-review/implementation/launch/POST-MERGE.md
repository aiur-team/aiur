# After a change lands

## Verify after merge

**Proposed V1 contract.** [Merge Queue](../components/BO-11.md#v1-11-c) reports the landed revision on the target branch, including a squash commit. After a partial landing, advance only [independently confirmed members](../integration/QUEUE-PROVIDERS.md#confirm-every-member). Continue monitoring the actual target even when a member is unresolved. A merge alone cannot prove deployment or production behavior. Follow the branch and the deployment independently. Verification can run without continuous deployment.

| Evidence | What it proves | Who acts |
| --- | --- | --- |
| Landing receipt | This change reached the intended branch. | Tickets applies its existing final-merge rule. |
| Current target checks | The tracked branch passed, failed or still lacks evidence. | Branch Health and CI identify actionable failures. |
| Deployment receipt | The chosen target serves the expected build and passes a fresh probe. | Release checks the controller, serving identity and exposure. |
| Product check | The live behavior meets the agreed acceptance criteria. | A scoped verification agent reports what it observed. |

Record these results separately. In the [creator outcome plan](../integration/CREATOR-REQUESTS.md#prove-the-promised-result), check each agreed promise before Aiur closes shared work. A request for a live feature needs evidence for the intended audience. A request limited to landing can finish at merge.

Preserve [LIFE-22](../integration/history/lifecycle.json). A ticket that earned Done stays Done when later delivery is unverified. Keep any unmet creator outcome visible. Link a correction or one follow-up Request to the original evidence. Do not reopen the writer, count the change twice or pretend the release passed.

## Project choices

The two settings belong to [Workflows](../components/BO-19.md#configuration). They use the existing trigger, checkpoint and admission paths. No new daemon, polling loop or merge permission.

```yaml
workflow:
  on_main_failure: notify
  production_check: "off"
```

| Choice | Proposed default | Other choices |
| --- | --- | --- |
| `on_main_failure` | `notify` reports one confirmed regression to the existing incident channel. | `repair` admits a linked repair under an existing grant. `off` records evidence only. |
| `production_check` | `off` leaves Release’s normal deployment verification intact. | `ask` opens one Request for a scoped check. `automatic` uses standing approval for that target and test scope. |

The full example selects `repair` and `automatic` on a trusted project. Setup previews the cost and permissions. Neither switch supplies credentials, removes a hold or grants a worker permission to act. If an otherwise eligible action lacks a grant, request a decision once. Preserve stronger organization, branch and project rules. A denied action remains held.

## Checks on the same commit

The [queue run](https://github.com/aiur-team/aiur/actions/runs/52087117863) and [push run](https://github.com/aiur-team/aiur/actions/runs/52090392573) for `45b42a4a` shared a commit, app, workflow and job name.

| Question | Required source |
|---|---|
| Did the native rule pass? | Use the provider's context and producer. Leave `trigger` unset. |
| Did the target workflow pass after landing? | Also require the workflow ID, event and exact ref, for example `{workflow:"285775630", event:"push", ref:"refs/heads/main"}`. |

Use a distinct policy revision for the target check. Bind each job to its verified workflow run in that repository. Distinguish branches from tags with the same name. An ambiguous short ref leaves the source unverified. Never copy the requested trigger onto a result. Status rules have no workflow trigger.

Count jobs by stable provider identity across pages. A second copy of one job still counts once if its workflow lookup fails. Preserve the provider's total so a missing job leaves a visible gap.

Only order attempts within the required source. A queue pass alone leaves the target missing. Unverified provenance for a possible match, partial coverage or ambiguous retry order keeps it unknown. A later queue success cannot clear a failed push.

## Repair a red build

1. **Follow the actual target.** The [repository mirror](../components/BO-17.md#v1-17-a) feeds check and branch updates to [Events](../components/BO-16.md#v1-16-b). Reconcile missed events from the saved cursor. Use `aiur branch health` for the current tip and policy. For post-merge CI, [match the target run](#checks-on-the-same-commit) before choosing the latest attempt. A stale failure, pending rerun, missing evidence, cancellation or newer pass cannot launch a fixer.
2. **Locate the cause.** [CI](../components/BO-34.md#v1-34-a) compares the failing job with the previous known result, separating product regressions from infrastructure, known failures and unrelated jobs. Do not attribute every failure to the last PR. Attach ambiguous evidence to the incident for diagnosis. Never change required checks to make a red branch appear green.
3. **Reuse the repair.** Reconcile one incident per project, target, check and open failure episode. Carry its identity across a new failing SHA when the same verified fault persists. Use the observed revision and run attempt to reject stale signals. Reuse the current repair owner, claim or PR. A repeated hook, recovery sweep or second gateway cannot launch a competing repair.
4. **Start only authorized work.** For `repair`, [Triggers](../components/BO-18.md#v1-18-a) offers one linked correction to [normal pickup](DISPATCH.md#automatic-pickup). Recheck the live failure, holds, relevant work, claim, role, budget, model and capacity. Recover the original attempt on an uncertain start. A repair goes through tests, independent review when required and the [normal merge policy](REVIEW-CYCLE.md#hand-off-to-the-owner). No direct push to main. Never infer retry, waiver or merge authority from a failure.
5. **Confirm recovery.** Close only the matching incident after the latest applicable checks on the actual target pass. A green PR, superseded run or recovery of a different outage cannot clear the incident. Keep new evidence on the same work if the repair fails. Further attempts require the existing retry policy or a new decision.

## Check a live release

1. **Wait for deployment.** Subscribe to the chosen environment. A tag, build upload, merged PR or elapsed time cannot start QA. [Release](../components/BO-57.md#v1-57-a) ties the landing to the deployed artifact, controller ID, target, serving digest, exposure and a fresh probe. A later build must prove it includes the intended revision. Reconcile by deployment ID after a disconnect. Do not redeploy to learn what happened.
2. **Bind the check.** Use the approved acceptance test, expected outcome and any accepted design revision. Bind authorization to the project, target, deployment ID, artifact digest, selected check, evidence and data access. Recheck the standing grant in `automatic` mode. In `ask` mode only the authorized response for this version permits the check. A note, duplicate event, stale response or superseded deployment grants nothing.
3. **Verify behavior.** Resume one existing checkpoint or admit one independent QA worker for that deployment and scope. Use an isolated test account and read-only checks by default. Require explicit permission for writes or billable actions. Compare the live outcome with the acceptance criteria. In the example, check the interaction against the approved prototype. Record target, serving version, observations, expected result and any gaps.
4. **Act on the result.** Recheck serving identity before recording a pass. A changed target invalidates the observation. An unavailable check remains unverified and creates at most one linked [Request](../components/BO-15.md#v1-15-a). A confirmed regression links a correction and records a failed check. [Rollback](../components/BO-57.md#v1-57-c) requires its own authorization and proof of restored service.

## Joint verification

When a check depends on two deployed products, [Workflow](../components/BO-19.md#v1-19-b) binds the required targets and approved versions to that step. [Release Manager](../components/BO-57.md#v1-57-a) verifies each target under the rule above. Start the joint check only with current, overlapping evidence for **all** targets. Confirm the pair again at the result. Check controller history and exposure over the whole probe. A switch away and back to the same digest invalidates the result. Missing history or access leaves the check unverified.

Test A serving its new digest while B still serves its predecessor despite a completed upload. No joint pass. After B changes, switch A during the probe. Discard that result. Require a fresh probe of the approved pair. [CI input pins](../integration/LANDING.md#pin-inputs-across-repositories) establish what was tested. Only the authorized release policy permits rollout.

## Acceptance examples

| Input | Required result |
| --- | --- |
| Two gateways replay a main failure while its repair is active | One incident, one repair owner, no duplicate launch. |
| A red webhook arrives after a passing rerun | Record history. No repair starts. |
| A writer pushes during review | Reevaluate CI and independent review for the replacement revision. Earlier green checks cannot approve it. |
| A release completes in staging only | No production worker. |
| The same production event arrives twice after restart | One verification for the same deployment and scope. Recover any uncertain attempt before retry. |
| The user approves the previous deployment | No check runs on its replacement under that approval. |
| QA loses access or finds a mismatch | Record unknown or failed respectively. One follow-up, no implicit rollback or change to ticket completion. |
