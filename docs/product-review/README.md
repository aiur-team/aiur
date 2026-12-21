# Aiur V1 product conversations

Read the [handoff](HANDOFF.md) before every session. Keep [one record per component](RECORD.md) on this branch. Each card can cover several tools with separate permissions, installation choices and tickets. The notes capture product intent. They do not change the specification or authorize work.

Use the [current V1 plan](https://github.com/aiur-team/aiur/blob/v1/V1.md), [group boundaries](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/GROUPS.md), [build order](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/launch/ORDER.md), [standalone paths](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/INDEPENDENT.md) and [review guidance](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/REVIEW-NOTES.md). Follow the latest live issue when checking scope. On a V1 checkout use `node docs/v1.mts groups runner` and `node docs/v1.mts 9061` for a bounded example.

The [creator pilot](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/launch/PILOT.md) follows [Runner](#runner), [Request](#request) and [Listeners](#listeners). The index below follows first appearance in the full plan. Terminal appears through Session Launcher. TUI stays last among eligible tools.

Use each card and guide path on the review site. The [website catalog](https://github.com/aiur-team/aiur/blob/main/website/public/directory.json) is a fallback. Each specification includes existing work, alternatives, interfaces, implementation units, tests, risks and open questions. Earlier research records how the proposal evolved.

## Review order

[1. Runner](#runner) / [2. Priorities](#priorities) / [3. Skills](#skills) / [4. Request](#request) / [5. Listeners](#listeners) / [6. GitHub](#github) / [7. Dashboard](#dashboard) / [8. Intake](#intake) / [9. Tickets](#tickets) / [10. Workspaces](#workspaces) / [11. Sandbox](#sandbox) / [12. Tests](#tests) / [13. Contracts](#contracts) / [14. Review](#review) / [15. CI](#ci) / [16. Merge](#merge) / [17. Chat](#chat) / [18. Research](#research) / [19. Setup](#setup) / [20. History](#history) / [21. Analytics](#analytics) / [22. Usage](#usage) / [23. Budget](#budget) / [24. Models](#models) / [25. Events](#events) / [26. Workflows](#workflows) / [27. Alerts](#alerts) / [28. Executor](#executor) / [29. UI](#ui) / [30. Docs](#docs) / [31. CLI](#cli) / [32. SDK](#sdk) / [33. API](#api) / [34. MCP](#mcp) / [35. Artifacts](#artifacts) / [36. Terminal](#terminal) / [37. Gateway](#gateway) / [38. Scheduler](#scheduler) / [39. Fleet](#fleet) / [40. Release](#release) / [41. Voice](#voice) / [42. Devices](#devices) / [43. Experiments](#experiments) / [44. Optimize](#optimize)

## Runner

`/#component/group-runner` / `/docs/?group=runner#component-detail` / [Scope](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/GROUPS.md#runner) / Notes in `components/runner.md`

- **Agent Runner** — [BO-01](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-01.md) / `/docs/components/group-runner` / [Research](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/studies/round-1-run.md#bo-01) / [#9061](https://github.com/aiur-team/aiur/issues/9061) [#9062](https://github.com/aiur-team/aiur/issues/9062) [#9063](https://github.com/aiur-team/aiur/issues/9063) [#9064](https://github.com/aiur-team/aiur/issues/9064)
- **Capability Routing** — [BO-20](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-20.md) / `/docs/components/capability-routing` / [Research](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/studies/round-1-run.md#bo-20) / [#9134](https://github.com/aiur-team/aiur/issues/9134) [#9135](https://github.com/aiur-team/aiur/issues/9135) [#9136](https://github.com/aiur-team/aiur/issues/9136)

## Priorities

`/#component/group-build-order` / `/docs/?group=priorities#component-detail` / [Scope](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/GROUPS.md#priorities) / Notes in `components/priorities.md`

- **Build Order** — [BO-40](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-40.md) / `/docs/components/group-build-order` / [Research](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/studies/round-2-skill.md#bo-40) / [#9211](https://github.com/aiur-team/aiur/issues/9211) [#9212](https://github.com/aiur-team/aiur/issues/9212) [#9213](https://github.com/aiur-team/aiur/issues/9213) [#9214](https://github.com/aiur-team/aiur/issues/9214)
- **Build Queue** — [BO-29](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-29.md) / `/docs/components/group-queue` / [Research](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/studies/round-2-fleet.md#bo-29) / [#9168](https://github.com/aiur-team/aiur/issues/9168) [#9169](https://github.com/aiur-team/aiur/issues/9169) [#9170](https://github.com/aiur-team/aiur/issues/9170) [#9171](https://github.com/aiur-team/aiur/issues/9171)

## Skills

`/#component/group-discovery` / `/docs/?group=skills#component-detail` / [Scope](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/GROUPS.md#skills) / Notes in `components/skills.md`

- **Skill Directory** — [BO-42](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-42.md) / `/docs/components/group-discovery` / [Research](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/studies/round-2-skill.md#bo-42) / [#9219](https://github.com/aiur-team/aiur/issues/9219) [#9220](https://github.com/aiur-team/aiur/issues/9220) [#9221](https://github.com/aiur-team/aiur/issues/9221) [#9222](https://github.com/aiur-team/aiur/issues/9222)
- **Skill Manager** — [BO-41](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-41.md) / `/docs/components/group-skills` / [Research](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/studies/round-2-skill.md#bo-41) / [#9215](https://github.com/aiur-team/aiur/issues/9215) [#9216](https://github.com/aiur-team/aiur/issues/9216) [#9217](https://github.com/aiur-team/aiur/issues/9217) [#9218](https://github.com/aiur-team/aiur/issues/9218)

## Request

`/#component/request` / `/docs/?group=request#component-detail` / [Scope](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/GROUPS.md#request) / Notes in `components/request.md`

- **Request** — [BO-15](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-15.md) / `/docs/components/request` / [Research](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/studies/round-3-embed.md#bo-15) / [#9116](https://github.com/aiur-team/aiur/issues/9116) [#9117](https://github.com/aiur-team/aiur/issues/9117) [#9118](https://github.com/aiur-team/aiur/issues/9118) [#9119](https://github.com/aiur-team/aiur/issues/9119)
- **Attention Inbox** — [BO-36](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-36.md) / `/docs/components/attention-inbox` / [Research](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/studies/round-2-deliver.md#bo-36) / [#9195](https://github.com/aiur-team/aiur/issues/9195) [#9196](https://github.com/aiur-team/aiur/issues/9196) [#9197](https://github.com/aiur-team/aiur/issues/9197) [#9198](https://github.com/aiur-team/aiur/issues/9198)

## Listeners

`/#component/message-delivery` / `/docs/components/message-delivery` / [Scope](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/GROUPS.md#listeners) / Notes in `components/listeners.md`

- **Message Delivery** — [BO-50](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-50.md) / `/docs/components/message-delivery` / [Research](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/studies/round-2-deliver.md#bo-50) / [#9251](https://github.com/aiur-team/aiur/issues/9251) [#9253](https://github.com/aiur-team/aiur/issues/9253) [#9252](https://github.com/aiur-team/aiur/issues/9252) [#9254](https://github.com/aiur-team/aiur/issues/9254)

## GitHub

`/#component/github-access` / `/docs/?group=github#component-detail` / [Scope](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/GROUPS.md#github) / Notes in `components/github.md`

- **GitHub Access** — [BO-02](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-02.md) / `/docs/components/github-access` / [Research](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/studies/round-1-claim.md#bo-02) / [#9065](https://github.com/aiur-team/aiur/issues/9065) [#9066](https://github.com/aiur-team/aiur/issues/9066) [#9067](https://github.com/aiur-team/aiur/issues/9067) [#9068](https://github.com/aiur-team/aiur/issues/9068)
- **Repo Events** — [BO-17](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-17.md) / `/docs/components/repository-mirror` / [Research](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/studies/round-2-deliver.md#bo-17) / [#9124](https://github.com/aiur-team/aiur/issues/9124) [#9125](https://github.com/aiur-team/aiur/issues/9125) [#9126](https://github.com/aiur-team/aiur/issues/9126)

## Dashboard

`/#component/dashboard` / `/docs/?group=dashboard#component-detail` / [Scope](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/GROUPS.md#dashboard) / Notes in `components/dashboard.md`

- **Dashboard** — [BO-48](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-48.md) / `/docs/components/dashboard` / [Research](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/studies/round-3-embed.md#bo-48) / [#9243](https://github.com/aiur-team/aiur/issues/9243) [#9244](https://github.com/aiur-team/aiur/issues/9244) [#9245](https://github.com/aiur-team/aiur/issues/9245) [#9246](https://github.com/aiur-team/aiur/issues/9246)
- **Build UI** — [BO-58](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-58.md) / `/docs/components/build-activity-board` / [Research](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/studies/round-3-embed.md#bo-58) / [#9279](https://github.com/aiur-team/aiur/issues/9279) [#9280](https://github.com/aiur-team/aiur/issues/9280) [#9281](https://github.com/aiur-team/aiur/issues/9281) [#9282](https://github.com/aiur-team/aiur/issues/9282)
- **Ticket Details** — [BO-59](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-59.md) / `/docs/components/ticket-details` / [Research](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/studies/round-3-embed.md#bo-59) / [#9283](https://github.com/aiur-team/aiur/issues/9283) [#9284](https://github.com/aiur-team/aiur/issues/9284) [#9285](https://github.com/aiur-team/aiur/issues/9285)

## Intake

`/#component/group-intake` / `/docs/components/group-intake` / [Scope](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/GROUPS.md#intake) / Notes in `components/intake.md`

- **Request Intake** — [BO-08](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-08.md) / `/docs/components/group-intake` / [Research](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/studies/round-1-claim.md#bo-08) / [#9088](https://github.com/aiur-team/aiur/issues/9088) [#9089](https://github.com/aiur-team/aiur/issues/9089) [#9090](https://github.com/aiur-team/aiur/issues/9090) [#9091](https://github.com/aiur-team/aiur/issues/9091)

## Tickets

`/#component/group-tickets` / `/docs/?group=tickets#component-detail` / [Scope](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/GROUPS.md#tickets) / Notes in `components/tickets.md`

- **Ticket Handling** — [BO-09](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-09.md) / `/docs/components/group-tickets` / [Research](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/studies/round-2-work.md#bo-09) / [#9092](https://github.com/aiur-team/aiur/issues/9092) [#9093](https://github.com/aiur-team/aiur/issues/9093) [#9094](https://github.com/aiur-team/aiur/issues/9094) [#9095](https://github.com/aiur-team/aiur/issues/9095)
- **Work Claims** — [BO-03](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-03.md) / `/docs/components/work-claims` / [Research](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/studies/round-1-claim.md#bo-03) / [#9069](https://github.com/aiur-team/aiur/issues/9069) [#9070](https://github.com/aiur-team/aiur/issues/9070) [#9071](https://github.com/aiur-team/aiur/issues/9071) [#9072](https://github.com/aiur-team/aiur/issues/9072)
- **Issue Tracker** — [BO-07](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-07.md) / `/docs/components/group-tracker` / [Research](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/studies/round-1-claim.md#bo-07) / [#9084](https://github.com/aiur-team/aiur/issues/9084) [#9085](https://github.com/aiur-team/aiur/issues/9085) [#9086](https://github.com/aiur-team/aiur/issues/9086) [#9087](https://github.com/aiur-team/aiur/issues/9087)

## Workspaces

`/#component/workspace-manager` / `/docs/?group=workspaces#component-detail` / [Scope](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/GROUPS.md#workspaces) / Notes in `components/workspaces.md`

- **Workspace Manager** — [BO-26](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-26.md) / `/docs/components/workspace-manager` / [Research](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/studies/round-1-run.md#bo-26) / [#9156](https://github.com/aiur-team/aiur/issues/9156) [#9157](https://github.com/aiur-team/aiur/issues/9157) [#9158](https://github.com/aiur-team/aiur/issues/9158) [#9159](https://github.com/aiur-team/aiur/issues/9159)
- **Workspace Prewarming** — [BO-27](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-27.md) / `/docs/components/workspace-prewarming` / [Research](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/studies/round-1-run.md#bo-27) / [#9160](https://github.com/aiur-team/aiur/issues/9160) [#9161](https://github.com/aiur-team/aiur/issues/9161) [#9162](https://github.com/aiur-team/aiur/issues/9162) [#9163](https://github.com/aiur-team/aiur/issues/9163)

## Sandbox

`/#component/agent-sandbox` / `/docs/components/agent-sandbox` / [Scope](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/GROUPS.md#sandbox) / Notes in `components/sandbox.md`

- **Agent Sandbox** — [BO-13](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-13.md) / `/docs/components/agent-sandbox` / [Research](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/studies/round-1-run.md#bo-13) / [#9109](https://github.com/aiur-team/aiur/issues/9109) [#9110](https://github.com/aiur-team/aiur/issues/9110) [#9111](https://github.com/aiur-team/aiur/issues/9111) [#9112](https://github.com/aiur-team/aiur/issues/9112)

## Tests

`/#component/group-testing` / `/docs/?group=tests#component-detail` / [Scope](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/GROUPS.md#tests) / Notes in `components/tests.md`

- **Component Tests** — [BO-77](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-77.md) / `/docs/components/group-testing` / [Research](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/studies/round-1-learn.md#bo-77) / [#9340](https://github.com/aiur-team/aiur/issues/9340) [#9341](https://github.com/aiur-team/aiur/issues/9341) [#9342](https://github.com/aiur-team/aiur/issues/9342) [#9343](https://github.com/aiur-team/aiur/issues/9343)
- **Code Health** — [BO-12](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-12.md) / `/docs/components/group-code-health` / [Research](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/studies/round-1-learn.md#bo-12) / [#9104](https://github.com/aiur-team/aiur/issues/9104) [#9105](https://github.com/aiur-team/aiur/issues/9105) [#9107](https://github.com/aiur-team/aiur/issues/9107) [#9108](https://github.com/aiur-team/aiur/issues/9108)

## Contracts

`/#component/shared-contracts` / `/docs/components/shared-contracts` / [Scope](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/GROUPS.md#contracts) / Notes in `components/contracts.md`

- **Shared Contracts** — [BO-04](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-04.md) / `/docs/components/shared-contracts` / [Research](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/studies/round-1-surface.md#bo-04) / [#9073](https://github.com/aiur-team/aiur/issues/9073) [#9074](https://github.com/aiur-team/aiur/issues/9074) [#9075](https://github.com/aiur-team/aiur/issues/9075) [#9076](https://github.com/aiur-team/aiur/issues/9076)

## Review

`/#component/pr-evidence-check` / `/docs/?group=review#component-detail` / [Scope](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/GROUPS.md#review) / Notes in `components/review.md`

- **PR Check** — [BO-10](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-10.md) / `/docs/components/pr-evidence-check` / [Research](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/studies/round-2-work.md#bo-10) / [#9096](https://github.com/aiur-team/aiur/issues/9096) [#9097](https://github.com/aiur-team/aiur/issues/9097) [#9098](https://github.com/aiur-team/aiur/issues/9098) [#9099](https://github.com/aiur-team/aiur/issues/9099)
- **Review Policy** — [BO-14](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-14.md) / `/docs/components/review-policy` / [Research](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/studies/round-2-work.md#bo-14) / [#9113](https://github.com/aiur-team/aiur/issues/9113) [#9114](https://github.com/aiur-team/aiur/issues/9114) [#9115](https://github.com/aiur-team/aiur/issues/9115)
- **Branch Health** — [BO-06](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-06.md) / `/docs/components/main-branch-health` / [Research](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/studies/round-2-work.md#bo-06) / [#9081](https://github.com/aiur-team/aiur/issues/9081) [#9082](https://github.com/aiur-team/aiur/issues/9082) [#9083](https://github.com/aiur-team/aiur/issues/9083)

## CI

`/#component/ci-diagnosis` / `/docs/components/ci-diagnosis` / [Scope](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/GROUPS.md#ci) / Notes in `components/ci.md`

- **CI Diagnosis** — [BO-34](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-34.md) / `/docs/components/ci-diagnosis` / [Research](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/studies/round-2-work.md#bo-34) / [#9188](https://github.com/aiur-team/aiur/issues/9188) [#9189](https://github.com/aiur-team/aiur/issues/9189) [#9190](https://github.com/aiur-team/aiur/issues/9190)

## Merge

`/#component/merge-queue` / `/docs/components/merge-queue` / [Scope](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/GROUPS.md#merge) / Notes in `components/merge.md`

- **Merge Queue** — [BO-11](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-11.md) / `/docs/components/merge-queue` / [Research](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/studies/round-2-work.md#bo-11) / [#9100](https://github.com/aiur-team/aiur/issues/9100) [#9101](https://github.com/aiur-team/aiur/issues/9101) [#9102](https://github.com/aiur-team/aiur/issues/9102) [#9103](https://github.com/aiur-team/aiur/issues/9103)

## Chat

`/#component/group-chat` / `/docs/?group=chat#component-detail` / [Scope](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/GROUPS.md#chat) / Notes in `components/chat.md`

- **Shared Chat** — [BO-49](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-49.md) / `/docs/components/group-chat` / [Research](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/studies/round-2-deliver.md#bo-49) / [#9247](https://github.com/aiur-team/aiur/issues/9247) [#9248](https://github.com/aiur-team/aiur/issues/9248) [#9249](https://github.com/aiur-team/aiur/issues/9249) [#9250](https://github.com/aiur-team/aiur/issues/9250)
- **Chat** — [BO-60](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-60.md) / `/docs/components/conversation-widget` / [Research](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/studies/round-3-embed.md#bo-60) / [#9286](https://github.com/aiur-team/aiur/issues/9286) [#9287](https://github.com/aiur-team/aiur/issues/9287) [#9288](https://github.com/aiur-team/aiur/issues/9288)

## Research

`/#component/research-spike` / `/docs/components/research-spike` / [Scope](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/GROUPS.md#research) / Notes in `components/research.md`

- **Research Spike** — [BO-55](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-55.md) / `/docs/components/research-spike` / [Research](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/studies/round-2-skill.md#bo-55) / [#9269](https://github.com/aiur-team/aiur/issues/9269) [#9270](https://github.com/aiur-team/aiur/issues/9270) [#9271](https://github.com/aiur-team/aiur/issues/9271)

## Setup

`/#component/configuration` / `/docs/?group=setup#component-detail` / [Scope](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/GROUPS.md#setup) / Notes in `components/setup.md`

- **Configuration** — [BO-21](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-21.md) / `/docs/components/configuration` / [Research](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/studies/round-1-surface.md#bo-21) / [#9137](https://github.com/aiur-team/aiur/issues/9137) [#9138](https://github.com/aiur-team/aiur/issues/9138) [#9139](https://github.com/aiur-team/aiur/issues/9139)
- **Project Setup** — [BO-54](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-54.md) / `/docs/components/project-setup` / [Research](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/studies/round-2-skill.md#bo-54) / [#9266](https://github.com/aiur-team/aiur/issues/9266) [#9267](https://github.com/aiur-team/aiur/issues/9267) [#9268](https://github.com/aiur-team/aiur/issues/9268)

## History

`/#component/group-telemetry` / `/docs/?group=history#component-detail` / [Scope](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/GROUPS.md#history) / Notes in `components/history.md`

- **Run Telemetry** — [BO-31](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-31.md) / `/docs/components/group-telemetry` / [Research](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/studies/round-1-learn.md#bo-31) / [#9176](https://github.com/aiur-team/aiur/issues/9176) [#9177](https://github.com/aiur-team/aiur/issues/9177) [#9178](https://github.com/aiur-team/aiur/issues/9178) [#9179](https://github.com/aiur-team/aiur/issues/9179)
- **Run Snapshots** — [BO-32](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-32.md) / `/docs/components/run-snapshots` / [Research](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/studies/round-1-learn.md#bo-32) / [#9180](https://github.com/aiur-team/aiur/issues/9180) [#9181](https://github.com/aiur-team/aiur/issues/9181) [#9182](https://github.com/aiur-team/aiur/issues/9182) [#9183](https://github.com/aiur-team/aiur/issues/9183)
- **Agent Transcripts** — [BO-51](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-51.md) / `/docs/components/conversations` / [Research](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/studies/round-2-deliver.md#bo-51) / [#9255](https://github.com/aiur-team/aiur/issues/9255) [#9256](https://github.com/aiur-team/aiur/issues/9256) [#9257](https://github.com/aiur-team/aiur/issues/9257) [#9258](https://github.com/aiur-team/aiur/issues/9258)

## Analytics

`/#component/group-delivery` / `/docs/components/group-delivery` / [Scope](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/GROUPS.md#analytics) / Notes in `components/analytics.md`

- **Analytics** — [BO-33](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-33.md) / `/docs/components/group-delivery` / [Research](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/studies/round-1-learn.md#bo-33) / [#9184](https://github.com/aiur-team/aiur/issues/9184) [#9185](https://github.com/aiur-team/aiur/issues/9185) [#9186](https://github.com/aiur-team/aiur/issues/9186) [#9187](https://github.com/aiur-team/aiur/issues/9187)

## Usage

`/#component/group-usage` / `/docs/?group=usage#component-detail` / [Scope](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/GROUPS.md#usage) / Notes in `components/usage.md`

- **Usage Ledger** — [BO-22](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-22.md) / `/docs/components/group-usage` / [Research](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/studies/round-2-fleet.md#bo-22) / [#9140](https://github.com/aiur-team/aiur/issues/9140) [#9141](https://github.com/aiur-team/aiur/issues/9141) [#9142](https://github.com/aiur-team/aiur/issues/9142) [#9143](https://github.com/aiur-team/aiur/issues/9143)
- **Quota Monitor** — [BO-23](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-23.md) / `/docs/components/group-quota` / [Research](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/studies/round-2-fleet.md#bo-23) / [#9144](https://github.com/aiur-team/aiur/issues/9144) [#9145](https://github.com/aiur-team/aiur/issues/9145) [#9146](https://github.com/aiur-team/aiur/issues/9146) [#9147](https://github.com/aiur-team/aiur/issues/9147)

## Budget

`/#component/spend-limits` / `/docs/components/spend-limits` / [Scope](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/GROUPS.md#budget) / Notes in `components/budget.md`

- **Spend Limits** — [BO-25](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-25.md) / `/docs/components/spend-limits` / [Research](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/studies/round-2-fleet.md#bo-25) / [#9152](https://github.com/aiur-team/aiur/issues/9152) [#9153](https://github.com/aiur-team/aiur/issues/9153) [#9154](https://github.com/aiur-team/aiur/issues/9154) [#9155](https://github.com/aiur-team/aiur/issues/9155)

## Models

`/#component/group-providers` / `/docs/components/group-providers` / [Scope](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/GROUPS.md#models) / Notes in `components/models.md`

- **Model Registry** — [BO-24](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-24.md) / `/docs/components/group-providers` / [Research](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/studies/round-2-fleet.md#bo-24) / [#9148](https://github.com/aiur-team/aiur/issues/9148) [#9149](https://github.com/aiur-team/aiur/issues/9149) [#9150](https://github.com/aiur-team/aiur/issues/9150) [#9151](https://github.com/aiur-team/aiur/issues/9151)
- [Login Profiles annex](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-79.md) shares Model Registry ownership.

## Events

`/#component/event-journal` / `/docs/components/event-journal` / [Scope](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/GROUPS.md#events) / Notes in `components/events.md`

- **Message Bus** — [BO-16](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-16.md) / `/docs/components/event-journal` / [Research](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/studies/round-2-deliver.md#bo-16) / [#9120](https://github.com/aiur-team/aiur/issues/9120) [#9121](https://github.com/aiur-team/aiur/issues/9121) [#9122](https://github.com/aiur-team/aiur/issues/9122) [#9123](https://github.com/aiur-team/aiur/issues/9123)

## Workflows

`/#component/group-workflow` / `/docs/?group=workflows#component-detail` / [Scope](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/GROUPS.md#workflows) / Notes in `components/workflows.md`

- **Workflow Engine** — [BO-19](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-19.md) / `/docs/components/group-workflow` / [Research](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/studies/round-2-work.md#bo-19) / [#9130](https://github.com/aiur-team/aiur/issues/9130) [#9131](https://github.com/aiur-team/aiur/issues/9131) [#9132](https://github.com/aiur-team/aiur/issues/9132) [#9133](https://github.com/aiur-team/aiur/issues/9133)
- **Triggers** — [BO-18](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-18.md) / `/docs/components/group-triggers` / [Research](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/studies/round-2-deliver.md#bo-18) / [#9127](https://github.com/aiur-team/aiur/issues/9127) [#9128](https://github.com/aiur-team/aiur/issues/9128) [#9129](https://github.com/aiur-team/aiur/issues/9129)

## Alerts

`/#component/incident-alerts` / `/docs/?group=alerts#component-detail` / [Scope](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/GROUPS.md#alerts) / Notes in `components/alerts.md`

- **Incident Alerts** — [BO-35](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-35.md) / `/docs/components/incident-alerts` / [Research](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/studies/round-2-deliver.md#bo-35) / [#9191](https://github.com/aiur-team/aiur/issues/9191) [#9192](https://github.com/aiur-team/aiur/issues/9192) [#9193](https://github.com/aiur-team/aiur/issues/9193) [#9194](https://github.com/aiur-team/aiur/issues/9194)
- **Notification Rules** — [BO-66](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-66.md) / `/docs/components/notification-rules` / [Research](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/studies/round-2-deliver.md#bo-66) / [#9305](https://github.com/aiur-team/aiur/issues/9305) [#9306](https://github.com/aiur-team/aiur/issues/9306) [#9307](https://github.com/aiur-team/aiur/issues/9307)
- **Push Relay** — [BO-69](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-69.md) / `/docs/components/push-relay` / [Research](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/studies/round-3-edge.md#bo-69) / [#9315](https://github.com/aiur-team/aiur/issues/9315) [#9316](https://github.com/aiur-team/aiur/issues/9316) [#9317](https://github.com/aiur-team/aiur/issues/9317)

## Executor

`/#component/executor-fallback` / `/docs/components/executor-fallback` / [Scope](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/GROUPS.md#executor) / Notes in `components/executor.md`

- **Executor** — [BO-78](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-78.md) / `/docs/components/executor-fallback` / [Research](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/studies/round-2-work.md#bo-78) / [#9344](https://github.com/aiur-team/aiur/issues/9344) [#9345](https://github.com/aiur-team/aiur/issues/9345) [#9346](https://github.com/aiur-team/aiur/issues/9346)

## UI

`/#component/ui-kit` / `/docs/components/ui-kit` / [Scope](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/GROUPS.md#ui) / Notes in `components/ui.md`

- **UI Kit** — [BO-47](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-47.md) / `/docs/components/ui-kit` / [Research](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/studies/round-3-embed.md#bo-47) / [#9239](https://github.com/aiur-team/aiur/issues/9239) [#9240](https://github.com/aiur-team/aiur/issues/9240) [#9241](https://github.com/aiur-team/aiur/issues/9241) [#9242](https://github.com/aiur-team/aiur/issues/9242)

## Docs

`/#component/documentation-site` / `/docs/components/documentation-site` / [Scope](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/GROUPS.md#docs) / Notes in `components/docs.md`

- **Documentation Site** — [BO-56](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-56.md) / `/docs/components/documentation-site` / [Research](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/studies/round-2-skill.md#bo-56) / [#9272](https://github.com/aiur-team/aiur/issues/9272) [#9273](https://github.com/aiur-team/aiur/issues/9273) [#9274](https://github.com/aiur-team/aiur/issues/9274) [#9275](https://github.com/aiur-team/aiur/issues/9275)

## CLI

`/#component/cli` / `/docs/components/cli` / [Scope](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/GROUPS.md#cli) / Notes in `components/cli.md`

- **CLI** — [BO-45](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-45.md) / `/docs/components/cli` / [Research](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/studies/round-1-surface.md#bo-45) / [#9231](https://github.com/aiur-team/aiur/issues/9231) [#9232](https://github.com/aiur-team/aiur/issues/9232) [#9233](https://github.com/aiur-team/aiur/issues/9233) [#9234](https://github.com/aiur-team/aiur/issues/9234)

## SDK

`/#component/aiur-sdk` / `/docs/components/aiur-sdk` / [Scope](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/GROUPS.md#sdk) / Notes in `components/sdk.md`

- **Aiur SDK** — [BO-44](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-44.md) / `/docs/components/aiur-sdk` / [Research](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/studies/round-1-surface.md#bo-44) / [#9227](https://github.com/aiur-team/aiur/issues/9227) [#9228](https://github.com/aiur-team/aiur/issues/9228) [#9229](https://github.com/aiur-team/aiur/issues/9229) [#9230](https://github.com/aiur-team/aiur/issues/9230)

## API

`/#component/web-api-host` / `/docs/components/web-api-host` / [Scope](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/GROUPS.md#api) / Notes in `components/api.md`

- **Web API Host** — [BO-46](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-46.md) / `/docs/components/web-api-host` / [Research](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/studies/round-1-surface.md#bo-46) / [#9235](https://github.com/aiur-team/aiur/issues/9235) [#9236](https://github.com/aiur-team/aiur/issues/9236) [#9237](https://github.com/aiur-team/aiur/issues/9237) [#9238](https://github.com/aiur-team/aiur/issues/9238)

## MCP

`/#component/mcp-server` / `/docs/?group=mcp#component-detail` / [Scope](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/GROUPS.md#mcp) / Notes in `components/mcp.md`

- **MCP Server** — [BO-53](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-53.md) / `/docs/components/mcp-server` / [Research](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/studies/round-1-surface.md#bo-53) / [#9262](https://github.com/aiur-team/aiur/issues/9262) [#9263](https://github.com/aiur-team/aiur/issues/9263) [#9264](https://github.com/aiur-team/aiur/issues/9264) [#9265](https://github.com/aiur-team/aiur/issues/9265)
- **MCP Builder** — [BO-67](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-67.md) / `/docs/components/mcp-builder` / [Research](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/studies/round-1-surface.md#bo-67) / [#9308](https://github.com/aiur-team/aiur/issues/9308) [#9309](https://github.com/aiur-team/aiur/issues/9309) [#9310](https://github.com/aiur-team/aiur/issues/9310)

## Artifacts

`/#component/artifact-bridge` / `/docs/components/artifact-bridge` / [Scope](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/GROUPS.md#artifacts) / Notes in `components/artifacts.md`

- **Artifact Bridge** — [BO-63](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-63.md) / `/docs/components/artifact-bridge` / [Research](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/studies/round-2-skill.md#bo-63) / [#9295](https://github.com/aiur-team/aiur/issues/9295) [#9296](https://github.com/aiur-team/aiur/issues/9296) [#9297](https://github.com/aiur-team/aiur/issues/9297)

## Terminal

`/#component/tui` / `/docs/?group=terminal#component-detail` / [Scope](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/GROUPS.md#terminal) / Notes in `components/terminal.md`

- **TUI** — [BO-52](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-52.md) / `/docs/components/tui` / [Research](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/studies/round-1-surface.md#bo-52) / [#9259](https://github.com/aiur-team/aiur/issues/9259) [#9260](https://github.com/aiur-team/aiur/issues/9260) [#9261](https://github.com/aiur-team/aiur/issues/9261)
- **Session Launcher** — [BO-65](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-65.md) / `/docs/components/session-launcher` / [Research](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/studies/round-1-run.md#bo-65) / [#9302](https://github.com/aiur-team/aiur/issues/9302) [#9303](https://github.com/aiur-team/aiur/issues/9303) [#9304](https://github.com/aiur-team/aiur/issues/9304)

## Gateway

`/#component/group-gateway` / `/docs/?group=gateway#component-detail` / [Scope](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/GROUPS.md#gateway) / Notes in `components/gateway.md`

- **Machine Gateway** — [BO-38](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-38.md) / `/docs/components/group-gateway` / [Research](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/studies/round-2-fleet.md#bo-38) / [#9203](https://github.com/aiur-team/aiur/issues/9203) [#9204](https://github.com/aiur-team/aiur/issues/9204) [#9205](https://github.com/aiur-team/aiur/issues/9205) [#9206](https://github.com/aiur-team/aiur/issues/9206)
- **Host Capacity** — [BO-28](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-28.md) / `/docs/components/host-capacity` / [Research](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/studies/round-2-fleet.md#bo-28) / [#9164](https://github.com/aiur-team/aiur/issues/9164) [#9165](https://github.com/aiur-team/aiur/issues/9165) [#9166](https://github.com/aiur-team/aiur/issues/9166) [#9167](https://github.com/aiur-team/aiur/issues/9167)
- **Project Runtime** — [BO-37](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-37.md) / `/docs/components/project-runtime` / [Research](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/studies/round-2-fleet.md#bo-37) / [#9199](https://github.com/aiur-team/aiur/issues/9199) [#9200](https://github.com/aiur-team/aiur/issues/9200) [#9201](https://github.com/aiur-team/aiur/issues/9201) [#9202](https://github.com/aiur-team/aiur/issues/9202)
- **Host Actions** — [BO-64](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-64.md) / `/docs/components/host-actions` / [Research](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/studies/round-2-fleet.md#bo-64) / [#9298](https://github.com/aiur-team/aiur/issues/9298) [#9299](https://github.com/aiur-team/aiur/issues/9299) [#9300](https://github.com/aiur-team/aiur/issues/9300) [#9301](https://github.com/aiur-team/aiur/issues/9301)

## Scheduler

`/#component/group-scheduler` / `/docs/components/group-scheduler` / [Scope](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/GROUPS.md#scheduler) / Notes in `components/scheduler.md`

- **Scheduler** — [BO-30](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-30.md) / `/docs/components/group-scheduler` / [Research](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/studies/round-2-fleet.md#bo-30) / [#9172](https://github.com/aiur-team/aiur/issues/9172) [#9173](https://github.com/aiur-team/aiur/issues/9173) [#9174](https://github.com/aiur-team/aiur/issues/9174) [#9175](https://github.com/aiur-team/aiur/issues/9175)

## Fleet

`/#component/fleet-view` / `/docs/components/fleet-view` / [Scope](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/GROUPS.md#fleet) / Notes in `components/fleet.md`

- **Fleet View** — [BO-39](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-39.md) / `/docs/components/fleet-view` / [Research](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/studies/round-3-embed.md#bo-39) / [#9207](https://github.com/aiur-team/aiur/issues/9207) [#9208](https://github.com/aiur-team/aiur/issues/9208) [#9209](https://github.com/aiur-team/aiur/issues/9209) [#9210](https://github.com/aiur-team/aiur/issues/9210)

## Release

`/#component/release-manager` / `/docs/?group=release#component-detail` / [Scope](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/GROUPS.md#release) / Notes in `components/release.md`

- **Release Manager** — [BO-57](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-57.md) / `/docs/components/release-manager` / [Research](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/studies/round-2-fleet.md#bo-57) / [#9276](https://github.com/aiur-team/aiur/issues/9276) [#9277](https://github.com/aiur-team/aiur/issues/9277) [#9278](https://github.com/aiur-team/aiur/issues/9278)
- **Release Automation** — [BO-43](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-43.md) / `/docs/components/release-automation` / [Research](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/studies/round-1-surface.md#bo-43) / [#9223](https://github.com/aiur-team/aiur/issues/9223) [#9224](https://github.com/aiur-team/aiur/issues/9224) [#9225](https://github.com/aiur-team/aiur/issues/9225) [#9226](https://github.com/aiur-team/aiur/issues/9226)

## Voice

`/#component/voice-conversation` / `/docs/?group=voice#component-detail` / [Scope](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/GROUPS.md#voice) / Notes in `components/voice.md`

- **Voice Conversation** — [BO-75](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-75.md) / `/docs/components/voice-conversation` / [Research](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/studies/round-3-edge.md#bo-75) / [#9334](https://github.com/aiur-team/aiur/issues/9334) [#9335](https://github.com/aiur-team/aiur/issues/9335) [#9336](https://github.com/aiur-team/aiur/issues/9336)
- **Speech Transcription** — [BO-72](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-72.md) / `/docs/components/speech-transcription` / [Research](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/studies/round-3-edge.md#bo-72) / [#9324](https://github.com/aiur-team/aiur/issues/9324) [#9325](https://github.com/aiur-team/aiur/issues/9325) [#9326](https://github.com/aiur-team/aiur/issues/9326)
- **Speech Synthesis** — [BO-73](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-73.md) / `/docs/components/speech-synthesis` / [Research](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/studies/round-3-edge.md#bo-73) / [#9327](https://github.com/aiur-team/aiur/issues/9327) [#9328](https://github.com/aiur-team/aiur/issues/9328) [#9329](https://github.com/aiur-team/aiur/issues/9329)
- **Voice Adapters** — [BO-74](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-74.md) / `/docs/components/elevenlabs-adapter` / [Research](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/studies/round-3-edge.md#bo-74) / [#9330](https://github.com/aiur-team/aiur/issues/9330) [#9331](https://github.com/aiur-team/aiur/issues/9331) [#9332](https://github.com/aiur-team/aiur/issues/9332) [#9333](https://github.com/aiur-team/aiur/issues/9333)

## Devices

`/#component/device-pairing` / `/docs/?group=devices#component-detail` / [Scope](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/GROUPS.md#devices) / Notes in `components/devices.md`

- **Device Pairing** — [BO-68](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-68.md) / `/docs/components/device-pairing` / [Research](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/studies/round-3-edge.md#bo-68) / [#9311](https://github.com/aiur-team/aiur/issues/9311) [#9312](https://github.com/aiur-team/aiur/issues/9312) [#9313](https://github.com/aiur-team/aiur/issues/9313) [#9314](https://github.com/aiur-team/aiur/issues/9314)
- **Stream Deck** — [BO-76](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-76.md) / `/docs/components/stream-deck` / [Research](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/studies/round-3-edge.md#bo-76) / [#9337](https://github.com/aiur-team/aiur/issues/9337) [#9338](https://github.com/aiur-team/aiur/issues/9338) [#9339](https://github.com/aiur-team/aiur/issues/9339)

## Experiments

`/#component/group-experiments` / `/docs/?group=experiments#component-detail` / [Scope](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/GROUPS.md#experiments) / Notes in `components/experiments.md`

- **Experiments** — [BO-05](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-05.md) / `/docs/components/group-experiments` / [Research](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/studies/round-1-learn.md#bo-05) / [#9077](https://github.com/aiur-team/aiur/issues/9077) [#9078](https://github.com/aiur-team/aiur/issues/9078) [#9079](https://github.com/aiur-team/aiur/issues/9079) [#9080](https://github.com/aiur-team/aiur/issues/9080)
- **Experiment Statistics** — [BO-61](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-61.md) / `/docs/components/experiment-statistics` / [Research](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/studies/round-1-learn.md#bo-61) / [#9289](https://github.com/aiur-team/aiur/issues/9289) [#9290](https://github.com/aiur-team/aiur/issues/9290) [#9291](https://github.com/aiur-team/aiur/issues/9291)

## Optimize

`/#component/configuration-optimizer` / `/docs/components/configuration-optimizer` / [Scope](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/GROUPS.md#optimize) / Notes in `components/optimize.md`

- **Configuration Optimizer** — [BO-62](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-62.md) / `/docs/components/configuration-optimizer` / [Research](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/studies/round-1-learn.md#bo-62) / [#9292](https://github.com/aiur-team/aiur/issues/9292) [#9293](https://github.com/aiur-team/aiur/issues/9293) [#9294](https://github.com/aiur-team/aiur/issues/9294)

## Deferred

Phone and Watch remain outside the public cards. Keep their specifications and parked tickets for reference until explicitly requested.

- [BO-70](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-70.md) / [#9318](https://github.com/aiur-team/aiur/issues/9318) [#9319](https://github.com/aiur-team/aiur/issues/9319) [#9320](https://github.com/aiur-team/aiur/issues/9320)
- [BO-71](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-71.md) / [#9321](https://github.com/aiur-team/aiur/issues/9321) [#9322](https://github.com/aiur-team/aiur/issues/9322) [#9323](https://github.com/aiur-team/aiur/issues/9323)

## Cross-component evidence

- [Distributed ownership, pauses and blockers](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/STATE.md)
- [Hosting, subscriptions, message routes and recovery](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/launch/CLOUD.md)
- [Channels and listeners](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/KHALA.md)
- [Provider selection and accounts](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/launch/MODEL-REGISTRY.md)
- [Gateway resources](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/HOST-CAPACITY.md)
- [Request and Command](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/REQUEST.md)
- [Converging work and wake-ups](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/HANDOFFS.md)
- [GitHub freshness](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/FRESHNESS.md)
- [Delivery and merge queues](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/QUEUE.md)
- [Historical use cases](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/USES.md)
- [Skills](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/SKILLS.md)
- [Formal verification](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/ASSURANCE.md)
- [TUI priority](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/launch/PRIORITIES.md#tui-comes-last)
