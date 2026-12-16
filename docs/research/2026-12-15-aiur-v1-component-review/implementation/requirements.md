# V1 requirements and evidence

**Scope at 16 December 2026.** [Decision record](../../product-decisions.md#keep-each-v1-change-small-and-measurable) · [Planning directory](README.md) · [Validation](validation.md)

## Decided

- Preserve all 78 research identities and 113 capabilities as the evaluation set. Audit real code, callers, tests, release evidence and independent usability. Challenge each boundary before creating a deployable. No V0 compatibility obligation. Preserve the dashboard experience.
- Keep new code in TypeScript or Rust. Supply native artifacts to Node users without Cargo. Compare with direct delegation and native tools. An agent can use a component without the factory or an Executor.
- An agent opens a Request. A user or authorized Executor responds with a Command. Keep the original names solely for historical evidence.
- Use a future V1 branch for implementation. This work creates linked, parked tickets. Leave runtime, backlog, live queue and production alone. No paid trials.
- Carry simplicity and regression learning into [future features](integration/learning/FEATURES.md). Preserve engineering judgment and keep unrelated work moving when a decision is blocked.
- Reduce lifecycle states, repeated work and shared edits. Stop at the lightest working path. Require a measured improvement to justify optimization.

## Proposed defaults

| Question | Recommendation and evidence | What would change it |
| --- | --- | --- |
| Which ticket facts are persisted? | [Three dispositions](STATE.md). Keep holds and dependencies independent. | An adverse trace that cannot resolve the next action from the observations. |
| How do machines share work? | [Storage and contested decisions](STORAGE.md). One authoritative writer per effect. | A failed recovery or atomic reservation test. |
| What deserves code? | [Shell and startup study](../studies/shell/README.md) and each component's design. Try a native proof before adding a wrapper. | Native tool lacks a required guarantee on a supported target. |
| How much should we borrow? | [Import constraints](LICENSES.md). Original code only, use existing Aiur assets where proven. | Verified license, actual parity and lower ownership cost. |
| What can remain intact? | [Audit](../audit/REPORT.md) and [prior ownership](OVERLAP.md). Try existing implementations with the adverse case. | A reproducible failure in the independent client. |
| How do we earn overhead? | [Review rule](LEAN.md) and [controlled trials](../BENCHMARK.md). Compare time to verified output including stalls, retries and cost. | Remove any layer without a useful gain or required safety property. |
| How do agents share guidance? | [Skill hierarchy](integration/SKILLS.md). Start with the action or use the directory. Each conditional link answers one unresolved question. | Reuse one rule across roles. Reject conflicting pins without loading siblings. |
| How does the factory suggest improvements? | [Analytics and Optimize](integration/OPTIMIZE.md). Reuse the component skill, compare one option with the current setup and bring a supported proposal to the user via Request. | Withhold weak recommendations. Retire review steps that fail to improve decisions. |

## Open before activation

Which single provider can prove durable recovery? Which targets enforce conditional effects? Which real caller warrants the first cross-host limit? Which device and release environments are available? What latency or cost floor would change the customer's decision? Start from the smallest local case. Keep unobserved capabilities disabled and expensive trials unrun. No live queue placement or cutover date is implied.

## Method and limitations

The [research-spike](https://github.com/its-everdred/skills/blob/d79730a0b7015c0bcd617c5889cb782e1d161e13/research-spike/SKILL.md) and [build-order](https://github.com/its-everdred/skills/blob/d79730a0b7015c0bcd617c5889cb782e1d161e13/build-order/SKILL.md) methods informed the evidence and graph. Use the [repository planning contract](../../../../.claude/skills/aiur-build/references/planning-contract.md) for handoff. Compound Engineering supplied the brainstorm, plan and review structure. [Superpowers](https://github.com/obra/superpowers/blob/522986dabe61efd8bee711a6ffe30df679cf6195/skills/dispatching-parallel-agents/SKILL.md) informed independent source ownership.

Six parallel research assignments handled 13 components each. Each ticket has a specific example and an anchored unit within a shared component study. This batches the per-ticket investigations so neighboring operations use the same terminology and evidence. The secondary Anthropic deep-research skill was unavailable. Direct inspection of [pinned repositories](../studies/shell/pins.json), the [historical audit](../audit/README.md), local experiments and separate cross-contract review supplied the evidence. Links prove location. The proposed interfaces and acceptance checks remain hypotheses.
