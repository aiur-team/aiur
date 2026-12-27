# What must work outside a test?

[Original tasks and 200 failure scenarios](../../../2026-12-27-v0-outcomes/README.md) · [Walkthrough](../launch/FACTORY-REFERENCE.md) · [V0 UI sources](../launch/V0-REUSE.md#dashboard)

**A closed ticket describes the slice that passed.** Claim a usable outcome only after another caller exercises the installed package with the same controls an operator needs. Name the remaining simulations. A package can be useful on its own while its factory integration is still open.

## What to record

| Evidence | What another engineer should be able to reproduce |
| --- | --- |
| Component | Call the real entry and distinguish a correct result from a specific wrong one. State the model bounds. |
| Installed caller | Install the selected exports outside the source tree. Reuse the same receipt, decision and owner data through the consumer. An operation implemented inside a test counts as a simulation. |
| Operator | Run the workflow, interrupt it, reopen it and recover. Compare the result with the original feature and the direct alternative. Include an inaccessible neighbor and a late result. |
| Live service | Identify the authorized provider or host, versions, date, effective controls and observable outcome. Keep credentials, message bodies and machine identifiers out of reports. Record unavailable checks separately. |

Keep the revision, command, setup cost, first useful result, failure, recovery and cleanup with each feature. For a claimed improvement, repeat the direct and proposed paths on the same inputs. Measure waiting, duplicate attempts, calls, token use when observable and operator interventions. Do not estimate spend from the number of edits.

## Follow a build from one screen

Use the original [Build home and dashboard](../launch/V0-REUSE.md#dashboard). [#9906](https://github.com/aiur-team/aiur/issues/9906) owns operator acceptance. A prototype or documentation example can demonstrate a design. Only a working consumer can establish delivery.

1. **Open Build.** Exercise both routes, desktop and phone, both themes and keyboard navigation. Match the V0 shell, fonts, density, contrast, controls, scroll position and sidebar behavior. Mount an unrelated panel alongside it. Removing either panel must preserve focus and theme in the other.
2. **Plan the next change.** With five open tickets, put three in the ready queue. Verify rank, two backlog rows and the difference between missing and empty planning information. Reorder while one viewer is offline. Require the current revision and preserve edited shares. Exercise filters, List, Kanban, Timeline, Build Order and the supplied schedule.
3. **Inspect live work.** Check a running attempt, gateway, usage, blocked work and a progress correction. Distinguish an unknown reading from zero. Compare two repositories that both contain ticket 42. Reopen the ticket under a new generation. No old panel, history page or late reply may attach.
4. **Intervene.** Open the selected worker's transcript. Page back, send a reply, answer one Request and ask for another revision. Check the intended worker's receipt and continued work. Revoke access mid-read. Clear protected rows and cancel callbacks. Reconnect without spending a tracker read on each panel.

[BO-48](../components/BO-48.md) owns the page and navigation. [BO-47](../components/BO-47.md) owns scoped controls. [BO-58](../components/BO-58.md) renders authorized projections. [BO-40](../components/BO-40.md) owns graph order and [BO-29](../components/BO-29.md) owns queue order. [BO-59](../components/BO-59.md) and [BO-60](../components/BO-60.md) own the selected ticket and composer. The page may never infer write permission from visibility.

## Follow the same ticket across interruptions

| Handoff | The caller must prove | Owner and acceptance work |
| --- | --- | --- |
| Missed tracker event | Miss two revisions, replay a signed duplicate and recover with one funded sweep. Lose an edit response, then recover on another host. A replacement grant cannot read the old receipt or trigger a second write. | [GitHub Access](../components/BO-02.md) budgets upstream reads. [Repo Events](../components/BO-17.md) receives notices. [Issue Tracker](../components/BO-07.md) owns conditional intent and saved pages · [#9920](https://github.com/aiur-team/aiur/issues/9920) |
| Pickup and repair | Omit prerequisite enumeration, supply an unknown status, then prove delivery. Recheck the exact step at claim and wake. Keep unrelated steps moving. A proposed PR repair cannot by itself start a turn. | [Ticket Handling](../components/BO-09.md) consumes explicit tracker coverage · [#9910](https://github.com/aiur-team/aiur/issues/9910) |
| New worker | Check model and effort, role guides and current claim. Repeated starts with an oversized mandatory guide yield one actionable hold. At zero reminders a voluntary milestone still reaches the right attempt. A progress report never proves delivery. | [Runner](../components/BO-01.md) → [Telemetry](../components/BO-31.md) → [Snapshots](../components/BO-32.md) · [#9912](https://github.com/aiur-team/aiur/issues/9912) |
| Interrupted checkout | Kill the host on both sides of stage, purge and restore. Detect edited files, replaced markers and an occupied destination. Leave uncertainty inspectable. Count only confirmed removal once. | [Workspace Manager](../components/BO-26.md) · [#9903](https://github.com/aiur-team/aiur/issues/9903) |
| Mixed decision | Approve A and request changes to B. Restart, deliver late B1, submit B2 and verify who acts next. Wake once for the right step. Keep A's result. | [Request](../components/BO-15.md) → [Workflow Engine](../components/BO-19.md) · [#9911](https://github.com/aiur-team/aiur/issues/9911) |
| Uncertain delivery | Drop the reply after queueing. Reconcile the original target even if a new session took over. Conflicting evidence stays visible. A later turn alone cannot confirm reading or acceptance. | [Message Delivery](../components/BO-50.md) · [#9253](https://github.com/aiur-team/aiur/issues/9253) |
| Cost after host loss | Show measured usage, reported charges and estimates separately. Swap model assignments while keeping totals equal. Require the per-attempt comparison to fail. | [Usage Ledger](../components/BO-22.md) · [#9919](https://github.com/aiur-team/aiur/issues/9919) |
| Review and landing | Change the head, revoke a review, or supply a second login from a disallowed family between admission and landing. Recheck the current decision at the write. Read queue membership after a lost response. | [Review Policy](../components/BO-14.md) → [Merge Queue](../components/BO-11.md) · [#9904](https://github.com/aiur-team/aiur/issues/9904), [#9921](https://github.com/aiur-team/aiur/issues/9921) |
| Remote access | Preview a private dashboard and a separate signed webhook. Expire credentials, lose the tunnel and revoke the route. Preserve localhost access. Public exposure requires a distinct decision. | [Project Setup](../components/BO-54.md) and [Repo Events](../components/BO-17.md) · [#9907](https://github.com/aiur-team/aiur/issues/9907) |

These checks extend the [existing order](../launch/PRIORITIES.md). They add no runtime dependency or rollout permission. The supervised launch, Phone and Watch holds remain in force. A missing external check leaves that outcome open.
