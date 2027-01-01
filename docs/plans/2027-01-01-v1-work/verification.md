# What the proof work establishes

**January 1, 2027 · [#10405](https://github.com/aiur-team/aiur/issues/10405) · Lead reconciliation**

[Ticket studies](README.md) · [Current order](../../product-review/queue/README.md) · [Readiness ranking][rules] · [Pilot and costs][pilot] · [Independent reading][reader]

The original ordering of 48 candidates helps choose what to check. Keep it as research evidence. Use the shared queue to assign work. A model result, an observation of a real function with invented data and a field observation answer three different questions.

## Dated evidence

| Rule and reference | Evidence | Result to carry forward | Limit or remaining action |
|---|---|---|---|
| [48 groups][rules] · Dec 31 | Risk and stability review | Runner, Tickets and Review come first in the comparison. The [Jan 1 check][reader] reports 45 of 48 referenced files unchanged since the ranking. | Check Usage, Listeners and Fleet against their later inputs. A changed file alone cannot establish a changed rule. |
| [Pilot][pilot] · Dec 31 | Model, actual component comparison and deliberately changed copies | One refresh took **251.75 s** over the shared sequence. Direct comparisons took 1.75 s for Runner, 33.23 for Tickets, 1.24 for Review and 1.05 for the Tests control. | The direct intervals are included in the sequence. No independent elapsed cost for a behavior change. |
| [Retained comparisons][retained] · 93d41116 | Offline Tests and Work Claims studies | 191,042 test batches and 5,476,275 work-claim steps. The lead verified the 13 returned files and 23 focused checks. | Zero field observations. The lead did not independently rerun Lean. Keep ordinary Runner regressions separate. The desk recorded the handback. |
| [Earlier 20 checks][formerly] · 72712664 | Reported comparisons on existing material | Findings about Intake, Inbox and Message Delivery went to their existing owners. That batch is complete. | Do not count them as 20 delivered components or reuse the retired list for assignment. |
| [BO-02][pool] · 448b501f | Actual admission versus a one-unit, same-pool model | 792 in-domain comparisons agreed. Of 1,584 deliberately different inputs, 54 two-unit calls waited longer and 12 calls to another pool could proceed earlier. | One unit can start at second 15, two at 20. Preserve the bound. No provider was involved. |
| [BO-18][triggers] · b4dd4ab9 | Missed-window model compared to runCheck and auditChecks | 8,536 states and 81,363 steps with no reported differences. 6,000 longer walks also agreed. | The host still needs to wake an independent checker when the original process has disappeared. See [#10239](https://github.com/aiur-team/aiur/issues/10239). |
| [BO-40][order] · 6337b7f9 | Three-ticket examples, runtime and independent rule | Delivering A can remove the last prerequisite for B and C. If those two share a resource, only one can run at a time. | An impact count does not measure starts. Re-read holds, rank and permissions. |
| [BO-28][capacity] · 9cf619d4 | Local SQLite and two workers | The arithmetic preview could show one disk worker fitting after a release. The reservation still needed a current sample. | Use the transaction when deciding placement. No evidence that a user-facing caller promised the previewed slot. |
| [#10696](https://github.com/aiur-team/aiur/issues/10696#issuecomment-8286845187) · b2f87abf | Installed packages fed synthetic reports | The landed check uses an unordered failure and a prior disputed report. Inspect the result of both checks for that history. | No field data. A passing reply to one check cannot replace the other result. |
| [#10768](https://github.com/aiur-team/aiur/issues/10768) · #10772 open | Proposed recovery of a failed pair | Losing the first result for AB with two tests left should require AB again. Keep CD, A and B unresolved. | Keep the draft separate from the installed evidence. Require the failure and order to match before narrowing. |
| [CI](https://github.com/aiur-team/aiur/issues/10153#issuecomment-8291572684) · Jan 1 | Hosted timing observations | A full run on 4e9b6cd3 took 355 s. Both recorded #10792 attempts stopped after only 77 of 413 files. | A cancellation gives no completed duration. Comparing test selection and timing the complete run require separate results. |

## What is still unknown

Human review time, provider spend, tokens and the cost of a genuine behavior change remain **unknown**. The [reported example][reader] of a 59-second job on a changed Runner input left the actual reservation rule alone. Do not count it as the cost of changing that rule. On the next independently necessary policy change record before and after revisions, interface assumptions, exact command, wall time, queue time, human time, skipped cases, an intentionally wrong control and a completed check. This study adds no new release gate.

## All 48 source checks

Compared the first linked rule file on each row of the [original table][rules] from fe1a9760 with the [current V1 snapshot][head]. The result below is a file comparison. Recheck referenced consumers and dependency changes even when that file stayed identical. No proof or live process ran for this comparison.

| Original position | Group | Linked rule at the current base | File comparison |
|---:|---|---|---|
| 1 | Runner | [reserveAttempt](https://github.com/aiur-team/aiur/blob/383e2f9fda8e382c58abc36acb3d7fb35ffadf5b/components/group-runner/src/attempt.ts) | Same file |
| 2 | Tickets | [claim](https://github.com/aiur-team/aiur/blob/383e2f9fda8e382c58abc36acb3d7fb35ffadf5b/components/work-claims/src/claim.ts) | Same file |
| 3 | Review | [evaluateReview](https://github.com/aiur-team/aiur/blob/383e2f9fda8e382c58abc36acb3d7fb35ffadf5b/components/review-policy/policy.ts) | Same file |
| 4 | Tests | [assess](https://github.com/aiur-team/aiur/blob/383e2f9fda8e382c58abc36acb3d7fb35ffadf5b/components/group-testing/src/assess.ts) | Same file |
| 5 | Budget | [reserve](https://github.com/aiur-team/aiur/blob/383e2f9fda8e382c58abc36acb3d7fb35ffadf5b/components/spend-limits/reserve.ts) | Same file |
| 6 | Merge | [confirmLanding](https://github.com/aiur-team/aiur/blob/383e2f9fda8e382c58abc36acb3d7fb35ffadf5b/components/merge-queue/src/observe-landing.ts) | Same file |
| 7 | API | [dispatchScoped](https://github.com/aiur-team/aiur/blob/383e2f9fda8e382c58abc36acb3d7fb35ffadf5b/components/web-api-host/dispatch.ts) | Same file |
| 8 | Models | [chooseProvider](https://github.com/aiur-team/aiur/blob/383e2f9fda8e382c58abc36acb3d7fb35ffadf5b/components/group-providers/choose.ts) | Same file |
| 9 | GitHub | [classifyRead](https://github.com/aiur-team/aiur/blob/383e2f9fda8e382c58abc36acb3d7fb35ffadf5b/components/github-access/src/access.ts) | Same file |
| 10 | Usage | [usage.ticket](https://github.com/aiur-team/aiur/blob/383e2f9fda8e382c58abc36acb3d7fb35ffadf5b/components/group-usage/ticket.ts) | Changed · recheck |
| 11 | Verify | [checkTable](https://github.com/aiur-team/aiur/blob/383e2f9fda8e382c58abc36acb3d7fb35ffadf5b/components/verify/src/table.ts) | Same file |
| 12 | Priorities | [compareOrder](https://github.com/aiur-team/aiur/blob/383e2f9fda8e382c58abc36acb3d7fb35ffadf5b/components/group-build-order/planner/compareOrder.ts) | Same file |
| 13 | Events | [bindSubscriptions](https://github.com/aiur-team/aiur/blob/383e2f9fda8e382c58abc36acb3d7fb35ffadf5b/components/event-journal/subscriptions.ts) | Same file |
| 14 | SDK | [bindOperation](https://github.com/aiur-team/aiur/blob/383e2f9fda8e382c58abc36acb3d7fb35ffadf5b/components/aiur-sdk/bind.ts) | Same file |
| 15 | MCP | [serveReads](https://github.com/aiur-team/aiur/blob/383e2f9fda8e382c58abc36acb3d7fb35ffadf5b/components/mcp-server/src/reads.ts) | Same file |
| 16 | CLI | [invokeCommand](https://github.com/aiur-team/aiur/blob/383e2f9fda8e382c58abc36acb3d7fb35ffadf5b/components/cli/invoke.ts) | Same file |
| 17 | Listeners | [deliver](https://github.com/aiur-team/aiur/blob/383e2f9fda8e382c58abc36acb3d7fb35ffadf5b/components/message-delivery/receipts.ts) | Changed · recheck |
| 18 | Workflows | [resumeStep](https://github.com/aiur-team/aiur/blob/383e2f9fda8e382c58abc36acb3d7fb35ffadf5b/components/group-workflow/instance.ts) | Same file |
| 19 | Scheduler | [place](https://github.com/aiur-team/aiur/blob/383e2f9fda8e382c58abc36acb3d7fb35ffadf5b/components/group-scheduler/src/place.ts) | Same file |
| 20 | Request | [normalize](https://github.com/aiur-team/aiur/blob/383e2f9fda8e382c58abc36acb3d7fb35ffadf5b/components/request/request-service/review.ts) | Same file |
| 21 | Setup | [previewSetup](https://github.com/aiur-team/aiur/blob/383e2f9fda8e382c58abc36acb3d7fb35ffadf5b/components/project-setup/src/preview.ts) | Same file |
| 22 | Contracts | [validateOperation](https://github.com/aiur-team/aiur/blob/383e2f9fda8e382c58abc36acb3d7fb35ffadf5b/components/shared-contracts/src/declaration.ts) | Same file |
| 23 | Release | [observeTarget](https://github.com/aiur-team/aiur/blob/383e2f9fda8e382c58abc36acb3d7fb35ffadf5b/components/release-automation/observe.ts) | Same file |
| 24 | Workspaces | [restoreSeed](https://github.com/aiur-team/aiur/blob/383e2f9fda8e382c58abc36acb3d7fb35ffadf5b/components/workspace-prewarming/src/restore.ts) | Same file |
| 25 | History | [snapshot](https://github.com/aiur-team/aiur/blob/383e2f9fda8e382c58abc36acb3d7fb35ffadf5b/components/run-snapshots/src/snapshot.ts) | Same file |
| 26 | Alerts | [incidentTicket](https://github.com/aiur-team/aiur/blob/383e2f9fda8e382c58abc36acb3d7fb35ffadf5b/components/incident-alerts/src/ticket.ts) | Same file |
| 27 | Skills | [planSkills](https://github.com/aiur-team/aiur/blob/383e2f9fda8e382c58abc36acb3d7fb35ffadf5b/components/group-skills/manifest.ts) | Same file |
| 28 | Experiments | [defineStudy](https://github.com/aiur-team/aiur/blob/383e2f9fda8e382c58abc36acb3d7fb35ffadf5b/components/group-experiments/src/study.ts) | Same file |
| 29 | Analytics | [idleSlotHours](https://github.com/aiur-team/aiur/blob/383e2f9fda8e382c58abc36acb3d7fb35ffadf5b/components/group-delivery/src/idle.ts) | Same file |
| 30 | Devices | [resolvePress](https://github.com/aiur-team/aiur/blob/383e2f9fda8e382c58abc36acb3d7fb35ffadf5b/components/stream-deck/src/binding.ts) | Same file |
| 31 | Donate | [notice](https://github.com/aiur-team/aiur/blob/383e2f9fda8e382c58abc36acb3d7fb35ffadf5b/components/donate/notice.mjs) | Same file |
| 32 | Docs | [resolvePublicRoutes](https://github.com/aiur-team/aiur/blob/383e2f9fda8e382c58abc36acb3d7fb35ffadf5b/components/documentation-site/src/routes.ts) | Same file |
| 33 | UI | [confirmChoice](https://github.com/aiur-team/aiur/blob/383e2f9fda8e382c58abc36acb3d7fb35ffadf5b/components/ui-kit/dialog.ts) | Same file |
| 34 | Intake | [checkPickup](https://github.com/aiur-team/aiur/blob/383e2f9fda8e382c58abc36acb3d7fb35ffadf5b/components/group-intake/src/pickup.ts) | Same file |
| 35 | Gateway | [bindAttempt](https://github.com/aiur-team/aiur/blob/383e2f9fda8e382c58abc36acb3d7fb35ffadf5b/components/project-runtime/src/launch.ts) | Same file |
| 36 | Sandbox | [bindWorker](https://github.com/aiur-team/aiur/blob/383e2f9fda8e382c58abc36acb3d7fb35ffadf5b/components/agent-sandbox/src/binding.ts) | Same file |
| 37 | Fleet | [readFleet](https://github.com/aiur-team/aiur/blob/383e2f9fda8e382c58abc36acb3d7fb35ffadf5b/components/fleet-view/client/read.ts) | Changed · recheck |
| 38 | Dashboard | [ticketActivity](https://github.com/aiur-team/aiur/blob/383e2f9fda8e382c58abc36acb3d7fb35ffadf5b/components/dashboard/src/build-ticket-activity.ts) | Same file |
| 39 | Voice | [advanceTurn](https://github.com/aiur-team/aiur/blob/383e2f9fda8e382c58abc36acb3d7fb35ffadf5b/components/voice-conversation/src/turn.ts) | Same file |
| 40 | Chat | [/aiur-khala](https://github.com/aiur-team/aiur/blob/383e2f9fda8e382c58abc36acb3d7fb35ffadf5b/components/group-chat/SKILL.md) | Same file |
| 41 | Executor | [/aiur-executor](https://github.com/aiur-team/aiur/blob/383e2f9fda8e382c58abc36acb3d7fb35ffadf5b/components/executor-fallback/SKILL.md) | Same file |
| 42 | CI | [/aiur-ci-diagnosis](https://github.com/aiur-team/aiur/blob/383e2f9fda8e382c58abc36acb3d7fb35ffadf5b/components/ci-diagnosis/SKILL.md) | Same file |
| 43 | Artifacts | [/aiur-artifact-bridge](https://github.com/aiur-team/aiur/blob/383e2f9fda8e382c58abc36acb3d7fb35ffadf5b/components/artifact-bridge/SKILL.md) | Same file |
| 44 | Terminal | [tmux reconnect](https://github.com/aiur-team/aiur/blob/383e2f9fda8e382c58abc36acb3d7fb35ffadf5b/components/session-launcher/references/tmux.md) | Same file |
| 45 | Research | [/aiur-research-spike](https://github.com/aiur-team/aiur/blob/383e2f9fda8e382c58abc36acb3d7fb35ffadf5b/components/research-spike/SKILL.md) | Same file |
| 46 | Optimize | [/aiur-config optimize](https://github.com/aiur-team/aiur/blob/383e2f9fda8e382c58abc36acb3d7fb35ffadf5b/components/configuration-optimizer/SKILL.md) | Same file |
| 47 | Aiur | [decide](https://github.com/aiur-team/aiur/blob/383e2f9fda8e382c58abc36acb3d7fb35ffadf5b/docs/formal/Aiur.mts) | Same file |
| 48 | Updates | [step](https://github.com/aiur-team/aiur/blob/383e2f9fda8e382c58abc36acb3d7fb35ffadf5b/docs/formal/Updates.mts) | Same file |

[rules]: https://github.com/aiur-team/aiur/blob/383e2f9fda8e382c58abc36acb3d7fb35ffadf5b/docs/research/2026-12-30-readiness/RULES.md
[pilot]: https://github.com/aiur-team/aiur/blob/383e2f9fda8e382c58abc36acb3d7fb35ffadf5b/docs/research/2026-12-30-readiness/PILOT.md
[retained]: https://github.com/aiur-team/aiur/issues/10415#issuecomment-8281394362
[reader]: https://github.com/aiur-team/aiur/issues/10405#issuecomment-8291572915
[formerly]: https://github.com/aiur-team/aiur/issues/10405#issuecomment-8272587711
[pool]: https://github.com/aiur-team/aiur/issues/10405#issuecomment-8280021934
[triggers]: https://github.com/aiur-team/aiur/issues/10405#issuecomment-8282583462
[order]: https://github.com/aiur-team/aiur/issues/10405#issuecomment-8283585509
[capacity]: https://github.com/aiur-team/aiur/issues/10405#issuecomment-8283752035
[head]: https://github.com/aiur-team/aiur/tree/383e2f9fda8e382c58abc36acb3d7fb35ffadf5b
