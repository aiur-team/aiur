# Runner

In discussion · No decisions or sign-off.

## Takeaways

- Agent Runner owns one bounded attempt and its history. Capability Routing is separate guidance for checking a session and selecting an authorized path. A direct supported session needs no bridge.
- Proposed success case — disconnect while an agent reproduces a failing test. Reconnect with the original key, see missed progress, retrieve the report and check it independently. Count one launch.
- Recovery case — if the launch reply disappears, look up the attempt before retrying. If still uncertain, show that uncertainty. Preserve the payer and deadline. A clean exit alone cannot prove delivery.
- The prompt can come from an app or agent. Executor is optional. Open — should follow-ups target the same session by default? No disagreement recorded.

## 2026-12-21 · Opening review

**Prompt.** What does the Runner card promise, and when would it improve on simply asking an agent directly?

**Answer.** The card groups two tools. BO-01 binds limits and tracks progress, answer and exit. BO-20 checks individual operations such as reply and reconnect and can recommend an approved alternative for missing functionality. A lost acknowledgment leaves delivery unknown. Changing routes immediately risks duplicate work. My recommendation is to start with the native session and test whether recovery adds value before adding another channel.

**Evidence and limits.** The card says “Reconnect without starting over.” The V1 guides qualify this by session capability. Both preview endpoints returned 401, so the live rendering is unverified. The seven issues are open. #9061 only reserves an attempt. #9063 and #9064 describe recovery checks. #9136 covers lost message receipts. These are plans, with no live trial or user feedback yet.

**Sources and possible change targets.** See [Runner index](../README.md#runner) for exact spec, study and issue links. At [V1 e5686e9](https://github.com/aiur-team/aiur/tree/e5686e9b2338ff719ac57e93a58d077e51192de7), under `docs/research/2026-12-15-aiur-v1-component-review/` see `studies/round-1-run.md` and within `implementation/` see `launch/CLOUD.md`, `components/BO-01.md` (#9061–#9064), `components/BO-20.md` (#9134–#9136), `guides/01-13.json` and `guides/14-26.json`. Card source on main is `website/public/directory.json` → Runner. Routes are `/#component/group-runner`, `/docs/?group=runner#component-detail`, `/docs/components/group-runner` and `/docs/components/capability-routing`. No changes requested to those sources.

## 2026-12-21 · Reading the prompt arrow

**Question.** Before discussing pain points, the reviewer wanted to test two readings of the diagram. Can a custom chat app start an agent, and can a lead agent delegate several tickets through Runner?

**Answer.** Both are callers. A direct run needs no ticket. For coordinated work, each authorized child has a separate attempt with permission checked again at launch. BO-01 (#9061, #9062, #9064) covers binding and delegation. The arrow represents a task request. A chat message may instead be a follow-up if the session permits it (BO-20 #9134–#9135 and CLOUD.md). Proposed check — one agent handling three independent tickets can track three attempts and reconnect to just one.

**Clarification.** The reviewer asked whether “coordinator” named another component. That was shorthand for the lead agent. The reviewer’s original term matches [Executor](../README.md#executor), a separate optional tool for planning, delegation and supervision (implementation/components/BO-78.md and integration/GROUPS.md under the review root above). An existing lead can call Runner directly. No new component or decision. Open question for the diagram — what should a second message do?
