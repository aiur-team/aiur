# V1 product review handoff

**Resume with [Runner](README.md#runner).** See the [opening discussion](components/runner.md). No sign-offs. Follow the [recording instructions](RECORD.md) and [source index](README.md). Check the latest remote revision before writing.

## Guidance for the researcher across all components

The reviewer is sharing product goals and experience. These comments imply no criticism of the existing research, specifications or components. Check how well the current design meets the goals. Where it already fits, explain why and keep it. Where evidence shows a gap, describe the user impact and propose a proportionate change. The researcher has discretion over implementation details. Treat examples and preferences as context unless the reviewer explicitly makes a decision. No redesign, implementation authorization or sign-off follows from this guidance.

## Current focus

Reading BO-01 at the proposed skill. Minor naming feedback on `/aiur-agent-run run` recorded in [Runner](components/runner.md). Check implementation/integration/SKILLS.md and the main directory if revisiting wording. No rename decided. Latest question resolved at design level — BO-20 #9134/#9135 supports standalone access checks without a launch. BO-01 #9061/#9062 owns launch checks. See Runner log. Latest answer — BO-01 project timeout covers disconnected time. Caller supplies the deadline. Ten minutes is illustrative. Latest clarification — BO-01 #9061 binds a deadline, but worker visibility is unspecified in #9062. See Runner notes. Continue Runner. Keep spoken replies brief.

Runner groups [Agent Runner](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-01.md) and [Capability Routing](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-20.md). The reviewer wants to understand the diagram before discussing failures. A chat app or lead agent can call Runner. Executor (BO-78) is the optional planner and supervisor. The Executor diagram calls the agent Coordinator. Its skill proposes an action. Existing tools enforce claims and permissions before Runner launches. The reviewer found the card vague about Skills versus session checks. Covered V1 design style and the three planned TypeScript units. Now discussing ticket progress and avoiding V0 fleet stalls. Clarification — place state where it can support fast recovery. GitHub is preferred for shared ticket truth. Local work can be ahead or behind. Multi-gateway rationale — recover shared progress from GitHub without a central coordinator. Latest question concerns takeover timing and switching provider profiles. No fixed timeout found. A stale signal cannot authorize replacement. BO-03 #9070 governs transfer. BO-79 under BO-24 is optional and parked. Earlier clarification — B loses contact while GitHub progress continues. BO-09 V1-09-D #9095 explicitly withholds replacement on unknown start even after claim expiry. GitHub activity alone is no renewal. Latest [Runner decision](components/runner.md) — agents should push frequently to the ticket branch. Accept limited loss of unpushed work on safe failover. Skip cross-machine workspace synchronization. Researcher to check BO-01, BO-03, BO-09 and BO-26 for fit, especially prolonged uncertainty. No explicit frequent-push guidance or enforcement found in V1. Reviewer cautions against overengineering. Assess a short instruction in existing worker guidance first (SKILLS.md, HANDOFFS.md, BO-01 #9062). No implementation requested. See Runner log for evidence. Automatic takeover is undecided. Runner log adds BO-07 #9085, BO-03 #9071, BO-26 #9158 and BO-38 #9205. See [Runner](components/runner.md) for BO-03 #9069 and BO-09 #9092–#9095 alongside BO-01 #9061–#9063. See Runner notes for the proposed card clarification, BO-42 and integration/SKILLS.md. No wording approved. Runner remains current. See the Runner log for Executor #9344–#9346. See [affected files and tickets](components/runner.md) for BO-01, BO-20, their guides and the Runner card. Preview access returned 401. No live verification.

## Existing context

- Review against the latest [V1 plan](https://github.com/aiur-team/aiur/blob/v1/V1.md). This review started from [the subscription, messaging and terminal changes](https://github.com/aiur-team/aiur/pull/9392).
- Start with one component. Explain what it does by itself before adding integrations. Minimize time to verified delivery, retries and intervention. Check the direct agent alternative.
- The [cloud study](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/launch/CLOUD.md) distinguishes a provider capability from verified Aiur support. No API key requirement for eligible Claude or Codex subscription users. A missing reply is not permission to launch again.
- The terminal interface remains eligible at the end of the order. Phone and Watch remain on explicit hold.

## Decisions and open work

Use the latest verified branch push as the recovery point once takeover is authorized. No push interval or timeout chosen. No Runner sign-off.

Reviewer direction across Aiur — favor functional design where practical, minimize redundant state and keep authoritative records at the appropriate layer and derive progress from facts. No formal style mandate or sign-off. Add links to each component record and its latest takeaway. Call out cross-component effects, pending evidence and any decision that supersedes an earlier one. Keep the resume point and next question current. The primary agent reconciles changes to the product.

## Return to the primary agent

Share the pushed revision, link to this file at that revision, component records, decisions, exact targets to reconcile and unresolved questions. Never infer sign-off from moving to another component.
