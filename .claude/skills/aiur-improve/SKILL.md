---
name: aiur-improve
description: "Use when a user, retrospective or measurement suggests changing how Aiur or another software factory works. Choose what belongs in a skill, native tooling, configuration or code before planning. Skip routine product work, status reads and individual incident response."
---

# Design a factory improvement

Use once when shaping a change to the factory. A direct user idea needs no prior Analytics report. Work from the request and the smallest relevant evidence. Reuse a current decision when nothing material changed.

## Start with one real case

Name the caller, desired result and current path. Find the existing owner, skill, setting and overlapping work. Check a real input or failure if available. Separate measured cost and affected volume from assumptions. If the current path already meets the need, give the evidence and usage in one sentence and stop here.

## Place each decision on the determinism spectrum

Choose the lightest level that preserves the guarantee. Explain what requires judgment and what must hold through retries, model changes or a lost machine.

| Level | Use when |
| --- | --- |
| 1 · Skill only | Instructions and existing tools can answer the question. |
| 2 · Skill-led | An agent chooses the action and a small helper supplies a repeatable check. |
| 3 · Shared | Judgment is essential and software independently validates the result or controls effects. |
| 4 · Code-led | The operation completes on its own. An agent can explain exceptions. |
| 5 · Code | A fixed rule or native guarantee suffices without a model. |

For example, a skill can suggest a queue change. Code counts distinct attempts. The authorized queue enforces order. Never entrust permissions, exclusive claims or duplicate prevention to a prompt alone.

## Choose the smallest design

- Compare doing nothing, direct delegation and native tools with one candidate. Reuse or remove work first. Name the owner, callers and smallest interface. Keep a standalone path. Avoid new polls, services, states and model calls on routine events.
- For skill changes, put each rule in one owned reference. Link to a relevant action with a short “when” cue. A direct user can skip the menu. Follow a link only for an unresolved question, reuse shared content once and stop when answered. Preserve required policy and flag unresolved conflicts.
- Share general guidance as a skill, subskill or short reference. Ask what fails if the other component is absent. If only advice disappears, add no install, import or ticket prerequisite. Pin required content separately. For a real dependency, name the exact operation, data or guarantee and test its absence.
- Identify the work that disappears. For new Aiur code, use TypeScript for composition or Rust for a demonstrated constraint. Keep shell glue local and bounded. Justify added dependencies, storage or cross-machine coordination against the simpler path.
- Start with **no new setting**. When valid choices differ, show one example value, default, scope, owner, precedence, bounds, effective revision and rollback. Distinguish proposed keys from supported ones. Policy limits bind every override.
- Compare time to verified delivery on equivalent inputs, including setup, waiting, retries, human work, tokens and cost. Specify a useful gain and a failure or recovery test before timing. Count unfinished work. Keep the simpler path if the gain is uncertain or a guarantee weakens.

## Hand off briefly

For a proposed change, give the decision and reason, levels by operation, configuration or “none”, and the smallest test that could overturn it. For a new guarantee, show the failing case and bound the extra cost. Label unmeasured benefits as hypotheses.

Reuse the affected skill and existing plan. Optimize can evaluate a trial against Analytics evidence. In V1 an authorized agent opens a Request only for an outstanding decision. The user or authorized Executor answers with a Command. This design review grants no permission to install, modify settings, file tickets or run trials.
