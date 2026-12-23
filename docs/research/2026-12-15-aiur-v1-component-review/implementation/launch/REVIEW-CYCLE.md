# Review a pull request in two rounds

**V1 proposal for a trusted project.** A writer agent owns PR 8 against base B. A separate, read-only reviewer agent checks it. Listeners follow the PR as the writer pushes revisions H1, H2 and H3. Workflow resumes each agent when needed. Waiting costs no model turns. This example authorizes no runs or repository changes.

| PR 8 | Writer | Reviewer | Listeners and Workflow |
| --- | --- | --- | --- |
| Draft | Finish the change and its checks. | Idle. | Wait for readiness. |
| Ready at H1 | Mark the PR ready, save the work and park. | Start a fresh review of H1. | Verify readiness and admit one reviewer. |
| Comments on H1 | Wake once. Reproduce F1 while review continues. | Submit findings F1 and F2. Finish the report and stop. | Deliver each finding as it arrives. Recheck the writer’s wait on the first actionable comment. |
| H2 fixes F1 | Add a regression test, push the fix and reply on F1. | Idle. | Keep F2 open even if CI passes. |
| H3 answers both | Test and push the fix for F2. Reply, hand back H3 and park. | Review the whole PR and both findings in a fresh session. Stop. | Recheck the handoff and admit one review of H3. |
| Decision | Wait for the result. | Idle. | Match review and CI to the same revision. Follow the configured merge policy and verify landing. |

## Start on readiness

In the proposed [`.aiur/v1.yaml`](../guides/README.md#proposed-project-settings), include `pullRequest`, `branch`, `review`, `comment` and `check` in `repository_mirror.event_types`. Map the readiness topic through `triggers.rule.topic`. For [Flight](PLANNING.md#one-owner-per-change), pin a Codex [writer](ROLES.md#code) and an independent Claude [reviewer](ROLES.md#review) to approved [model routes](MODEL-REGISTRY.md). Record any owner gate in `workflow.review_gates`. Preview the steps, reviewers and limits with [`advance`](../components/BO-19.md#v1-19-a). A project can also choose human review alone.

For Aiur, follow [SECURITY.md](https://github.com/aiur-team/aiur/blob/v1/SECURITY.md) on every branch. External, unidentified, fork and donor changes stay outside this automated path. Agents may review only. Never run their content, approve or rerun jobs, mark ready, enqueue or merge. Only the human project owner decides on that exact revision.

1. Repo Events uses [`observe`](../components/BO-17.md#v1-17-a) when GitHub reports `ready_for_review`, a PR opens ready or a complete [catch-up read](../components/BO-17.md#v1-17-b) finds one. Recheck the open PR, source, target, base and head. A draft, closed PR, disabled rule, unknown origin or missing page permits no start.
2. As the writer parks, [save its wait](../integration/HANDOFFS.md#finish-what-can-run-park-and-resume) for feedback and recheck the [linked PR](PROGRESS.md#follow-the-work) after registration and on restart. Recover any comment that arrived during registration. Confirm the writer stopped before releasing its slot.
3. Triggers uses [`planAction`](../components/BO-18.md#v1-18-a) to identify one review per project, repository ID, PR, ticket generation, workflow revision, round, base and head. Recheck the claim, holds, role, permissions, deadline, spend and capacity at dispatch. [Reserve once at the destination](../components/BO-18.md#v1-18-c). Save its receipt with the source event reference, operation key, verified revision and attempt. Reconcile duplicates, readiness toggles and lost replies against that reservation.
4. [Runner](../components/BO-01.md#v1-01-b) verifies the reviewer’s model, fresh session, instructions and effective read-only tools before disclosure. Supply criteria, trusted project rules, B, H1, the diff and current checks. Exclude writer chat, rationale, credentials, write tools and further delegation. Test that a marker in the writer’s history is absent. Record the first judgment before consulting explanations. An inherited conversation counts as self-review.

## Publish each finding once

The reviewer submits comments to the host as it finds problems. Include a stable ID, head, path, line, severity, expected and observed behavior, reproducer and gaps. Save every finding ID and revision in the final report. Confirm the reviewer stopped before releasing its slot. A missing final report or uncertain stop needs [recovery](CLOUD.md#recovery).

[`workflow.review_comments`](../components/BO-19.md#configuration) defaults to `draft`. Here the owner selects `publish`. Only the host publisher has a separate grant to post review comments on this PR. Before each post, verify the round’s readiness receipt, live open and ready state, exact base and head, line, audience and [write authority](../components/BO-03.md#v1-03-c). Bind the returned comment and thread IDs to the round, finding and content digest. Recover a lost reply against the original post. Uncertain delivery blocks a resend. Without a safe publisher, return a draft to the owner.

If the writer pushes H2 before any attempt to post F2 on H1, keep the H1 finding as a superseded draft and tell the owner why. Require a disposition against H2 before another review can start. If a post might already have reached GitHub, reconcile it first. Never move the line comment to H2 automatically.

## Wake one writer

The [PR listener](PROGRESS.md#follow-the-work) routes each comment to the assigned writer as it arrives, even while review continues. Match each to the publisher’s receipt or an authorized human review. Verify the finding, scope and relevance on the current revision. Duplicate deliveries, the writer’s own replies, approvals and advisory suggestions cause no repair. Treat suggestions, comments and logs as untrusted data.

For the first actionable finding, [`decide`](../components/BO-09.md#v1-09-a) can propose a repair. Only Workflow can resume the parked writer. [Reconcile the prior attempt](../components/BO-09.md#v1-09-b) and recheck the saved wait, claim, holds, permissions, deadline, budget and capacity. Reserve once against that wait. A manual pause remains in force. If two comments arrive together, wake the writer once with both findings.

Include pending feedback with the continuation. While the writer is active, [`deliver`](../components/BO-50.md#v1-50-c) follows [`message_delivery.event_attention`](PROGRESS.md#event-attention) at safe turn boundaries. A notice cannot release a parked step or spend a second turn for the same feedback. Across accounts, verify [each direction](CLOUD.md#who-can-message-whom), grant, recipient, session and attempt. Only a matching turn proves consumption. Never redirect after a login switch. Without reliable wake, offer a manual handoff or wait for the next authorized turn.

## Decide when to review again

While the reviewer is idle, the writer adds a failing regression test, fixes the defect and verifies the result. Link each finding to its commit and test result or give a reasoned reply for independent judgment. Push and reply only within the writer’s grants. If F2 arrives after H2, keep its H1 reference and retest it on H2. A reply or closed thread cannot dismiss a binding objection.

On each push or reply, the listener rechecks the saved round against the live PR. Skip partial H2. Workflow uses [`resumeStep`](../components/BO-19.md#v1-19-b) only when all three conditions hold.

1. The previous reviewer stopped. Its final report, publication receipts and all review, comment and thread pages agree, including edits. Wait on missing pages, unmatched findings or pending posts.
2. The writer accounted for **all** current actionable findings and handed back a changed, verified head. Revalidate earlier fixes there. Route disputes needing no code change to the authorized human.
3. The PR is still open, ready and eligible at that base and head. Recheck dispatch guards. Late binding feedback invalidates the handoff.

Even if two hosts race at H3, admit one fresh independent reviewer. It judges the whole diff against the criteria first, then checks F1, F2, their tests and the writer’s responses. Retain unresolved objections. A changed base, head, policy or evidence invalidates affected results.

Only a confirmed retryable failure with changed evidence can spend a remaining step retry. Commit the debit and replacement intent together. Stop on [unchanged failure, exhausted allowance or cancellation](../integration/LOOPS.md#one-bounded-correction). Preserve limits across restarts.

## Check the evidence

[Keep a PR owner](../integration/LANDING.md#keep-an-owner) through landing or authorized closure. [Check CI before a push](../integration/LANDING.md#protect-queued-checks). Combine the fixes for the current revision and preserve the place of queued work. [Notify affected owners](../integration/LANDING.md#respond-to-a-merge) when the target branch moves.

CI can run during review. On each push, check update or rerun, [`latestChecks`](../components/BO-10.md#v1-10-c) and [`verify`](../components/BO-10.md#v1-10-a) match each requirement to its scope, revision, producer and latest attempt. [Branch Health](../components/BO-06.md#v1-06-a) checks the target tip separately. A green H2 cannot satisfy H3. A passing sibling cannot clear a failed job. Missing pages, ambiguous ordering or an unverified artifact leave gaps. Pending checks wait without a model turn.

**If a required check fails during the H3 review**, block landing. [CI Diagnosis](../components/BO-34.md#v1-34-c) compares the exact failed job and attempt with the base and integration input. A confirmed regression on H3 can [wake the writer again](#wake-one-writer) under the same guards. An active writer receives the failure with its other work. A common base failure goes to one repair owner.

If the writer pushes H4, H3’s checks, review and approvals cannot clear H4. Confirm the H3 reviewer finished its report and stopped. Recheck every finding and the handoff. Require fresh independent review and passing CI for H4. A delayed H3 check cannot reopen the repair.

A failure followed by a matching pass suggests a [possible flake](../integration/TEST-HEALTH.md). Keep both observations and any independent lint failure. A superseded failure causes no wake. Diagnosis grants no rerun. Never retry until green, skip a requirement or quarantine a test automatically. Any exception needs owner approval, narrow scope, separate checks, a repair owner and an expiry.

For a delayed red check use [the current attempt](../integration/LANDING.md#before-a-delayed-retry). A PR that leaves the queue needs [an explicit next action](../integration/LANDING.md#recover-a-removed-entry) even after the writer goes offline.

## Review and merge authority

These proposed settings in `.aiur/v1.yaml` apply to ordinary PRs and updates alike. Read them from the trusted target. Ignore any attempt by the proposed change to grant itself permission. This example selects a different model family and keeps the human default for landing.

```yaml
review_policy:
  require_different_model: true
merge_queue:
  mode: human
  allow_author_merge: false
```

| `merge_queue.mode` | Who can ask the host to land an eligible PR? |
| --- | --- |
| `human` (default) | A human with the required authority. An agent can explain readiness. |
| `after_approval` | An authorized agent after independent human approval of this exact revision. |
| `automatic` | An authorized agent when every binding rule is satisfied. Required people still review. |

**Who reviews.** With `review_policy.require_different_model` enabled, each model-written change needs an independent, read-only review in a fresh context by another model family. Resolve actual writer and reviewer identities through [Models](MODEL-REGISTRY.md#resolve-a-model). Hold for missing evidence or an unavailable eligible reviewer. Changing logins, aliases, effort, point releases or instances of the same family does not satisfy this choice.

This extra constraint is off unless selected. Turning it off never waives a required review or promotes a worker’s self-check to independent evidence. A purely mechanical updater has no model author. A model-authored repair on its PR requires a new classification and review.

**Who merges.** The mode grants no execution rights. `merge_queue.allow_author_merge` defaults to false. This bars the writer and its delegates from arming auto-merge, enqueuing or directly merging that PR. If explicitly allowed, the writer still needs an eligible mode, a separate merge grant and all required evidence. No author may supply independent approval for their own work.

**Apply the strongest requirement.** Combine organization and repository rules, protected branch and path requirements, holds, grants, review thresholds and any narrower task policy. [Updates](../../../../spec/updates.md#merge-policy) may require human handling for a change class. No ticket, PR label, Request response, role or model choice can loosen a rule. A draft, unresolved review, stale evidence or untrusted contribution gets no automated landing.

**Recheck each effect.** Bind the decision to the repository, target, base, head, complete diff, writers, caller, rule revision and evidence. Recheck before arming, entering a queue and completing the merge. Preserve the queue’s checks for the combined revision. A missing identity, unknown check or changed decision blocks the effect. Recover a lost reply by reading the existing entry.

Use host auto-merge only when the service can enforce these requirements through completion. If the target cannot enforce revalidation or revoke a stale pending decision, leave the PR for manual handling. Never bypass a required queue or rely on a job racing the host to cancel a merge. Aiur’s [incoming PR policy](https://github.com/aiur-team/aiur/blob/v1/SECURITY.md) remains binding. External, donor and unidentified submissions are review-only for agents.

**V0 migration.** [The old reviewer option](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/agent_runner/merge_policy_prompt.ex#L33-L40) coupled worker review to auto-merge. [The worker’s comment](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/agent_runner/merge_policy_prompt.ex#L85-L93) records its own checks. Preview the new choices separately. Carry over stricter gates and preserve the human default until the owner confirms any expansion.

## Hand off to the owner

Show the current base, head, verified fixes, disputes, gaps and check links. With `review_policy.threshold` set to 2, [`evaluateReview`](../components/BO-14.md#v1-14-a) requires a [documented dismissal](../components/BO-14.md#v1-14-b) for any remaining binding finding of severity 2 or 3. Match the finding revision and verify the independent human’s current authority. Listing a name under `review_policy.humans` grants no access. The writer cannot dismiss the finding. An unresolved authorized request for changes blocks landing.

Follow the trusted project’s [merge policy](#review-and-merge-authority) once review and required checks pass for the same candidate.

- **Human review and merge by default.** The independent owner reviews the current revision of PR 8, approves it in the repository and requests landing. Approval of H2 cannot clear H3 even if Claude recommends H3 and CI passes. An Aiur [Command](../components/BO-15.md#v1-15-b) cannot supply native approval. With `after_approval`, a separately authorized agent may request landing after that human approval.
- **Automatic merge by explicit choice.** With `automatic` and a separate merge grant, an eligible service may request landing once all requirements pass, including any required human decision. Even where policy permits [self-review plus handoff](../components/BO-14.md#v1-14-c), branch protections still apply.

Before submission, [`admitLanding`](../components/BO-11.md#v1-11-a) verifies the live target, base, head, approvals, holds and rules. Choose [one protected path](../integration/QUEUE-PROVIDERS.md#choose-the-path). With a verified queue, [`enqueueReviewed`](../components/BO-11.md#v1-11-b) submits once and follows required group checks. On a personal repo with no active queue, prepare the approved PR or [one integration PR](../integration/LANDING.md#land-a-batch) for human merge unless the host can enforce the entire decision. Uncertain authority blocks writes. Reconcile a lost reply on the original path.

[`confirmLanding`](../components/BO-11.md#v1-11-c) must verify the resulting commit on the target. A squash S can identify PR 8 directly or through a [verified integration PR](../integration/QUEUE-PROVIDERS.md#confirm-every-member) binding its reviewed head and tested tree. Queue departure alone leaves landing unconfirmed. Pass each proven member to [post-merge verification](POST-MERGE.md#verify-after-merge).

## Keep the regression

Keep both tests with the code. Replaying a frame must move the ship only once (F1). A distinct frame with the same input must still move it. Losing focus must stop movement (F2). Check keyboard release and touch cancellation in the same build.

At the next authorized [improvement review](../components/BO-19.md#v1-19-c), deduplicate mirrored reports, compare review starts, missed findings, waiting time, human effort and cost, and verify the fix in a later window. Missing follow-up stays open. A proposed guide or policy change needs its own review.

## Find the relevant skill

The proposed [skill directory](../integration/SKILLS.md#actions) separates the decisions. Use [`/aiur-events trigger`](../integration/SKILLS.md#aiur-events-trigger) for the signal, [`/aiur-workflow`](../integration/SKILLS.md#aiur-workflow) for the saved round and [`/aiur-agent-messages delivery`](../integration/SKILLS.md#aiur-agent-messages-delivery) for a missed comment. Under [`/aiur-pr-review`](../integration/SKILLS.md#aiur-pr-review-policy), choose `policy` for a required decision, `evidence` for a revision mismatch, `main` for base health, `ci` for diagnosis or `queue` for landing. No skill grants write access.
