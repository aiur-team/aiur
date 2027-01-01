# Engineering skills for contributors

26 December 2026 · [Contributor route](../../../CONTRIBUTING.md#engineering-skills) · [Earlier comparison](../2026-12-15-aiur-v1-component-review/studies/skill-ecosystem.md)

**Decision.** Keep a small, reviewed set of instructions on the trusted V1 branch. The earlier comparison already covered installation, handoffs and the product skill directory. These guides serve people building Aiur. They add no runtime skills to the catalog.

## Selection

The GitHub snapshot put [Matt Pocock’s library](https://github.com/mattpocock/skills/tree/688f28b1fffc493a91d0d92f4a41ec1a8a853194) at about 358k stars, ahead of [Superpowers](https://github.com/obra/superpowers) at 344k and [ECC](https://github.com/affaan-m/ECC) at 329k. Stars screened candidates. The selection test was whether the instructions improved an existing V1 ticket without adding another tracker, installed dependency or source of policy.

| Need | What we kept | What we left out |
| --- | --- | --- |
| Scope | [Ponytail](https://github.com/DietrichGebert/ponytail/blob/c01848810e995f356b91dfcf5d1d24fa8c5dda67/skills/ponytail/SKILL.md) asks whether reuse solves the whole example first. | [Lifecycle hooks](https://github.com/DietrichGebert/ponytail/blob/c01848810e995f356b91dfcf5d1d24fa8c5dda67/.codex-plugin/plugin.json), session-wide modes and style changes. |
| Delivery | Matt Pocock’s public-interface TDD and separate standards and spec checks. Adaptations include source links and MIT notices. | Extra setup, duplicate work tracking, mandatory subagents and a second approval round for an already approved interface. |
| Familiar workflow | Compound Engineering’s [plan](https://github.com/EveryInc/compound-engineering-plugin/blob/b48030f6d0ca89090377649ef20b0195d43a14a5/skills/ce-plan/SKILL.md), [work](https://github.com/EveryInc/compound-engineering-plugin/blob/b48030f6d0ca89090377649ef20b0195d43a14a5/skills/ce-work/SKILL.md) and [review](https://github.com/EveryInc/compound-engineering-plugin/blob/b48030f6d0ca89090377649ef20b0195d43a14a5/skills/ce-code-review/SKILL.md) map to the existing brief, writer and independent review. | No second workflow or mandatory plugin. |
| TypeScript | [Node 24](../../../.agents/skills/aiur-typescript/SKILL.md) can execute erasable syntax without checking types. Run both the direct test and an explicit type check. | Compiler development and cloud vendor skills do not cover this package boundary. |
| Bash | [Small command wrappers](../../../.agents/skills/aiur-bash/SKILL.md), quoted arguments, syntax and failure checks. | No shell policies for scheduling or shared state. |
| Rust | [Safe APIs and cross-language fixtures](../../../.agents/skills/aiur-rust/SKILL.md) at the actual binding. | Load a specialist unsafe-code guide only for a real unsafe boundary. |

## Source standards

The [Actions SDK](https://actions.optimism.io/) keeps its [engineering principles](https://github.com/ethereum-optimism/actions/blob/7044907b13328c98269a3415fe8700967e797112/CONTRIBUTING.md#engineering-principles) in the contributor guide. We adopted its approach to narrow functions, provider boundaries, extraction at the second real use and caller-facing documentation. The [agent instructions](https://github.com/ethereum-optimism/actions/blob/7044907b13328c98269a3415fe8700967e797112/AGENTS.md) mirror those principles. Aiur links each role to [one local standard](../../../CONTRIBUTING.md#source-standards) instead. Aiur owns its size limits. The SDK’s class hierarchy, blockchain tooling and release process stay upstream.

This fits Ponytail's check for existing owners, Compound Engineering's handoff from plan to verified work, and the separation of behavior and standards in the local review skill. Keep an executable model, its examples and broken variants together when that makes the comparison easier to inspect. A downstream agent follows [the host project’s guidance](../../../CONTRIBUTING.md#use-a-component-from-an-agent).

Reviewed at the linked revisions. [Optimism](https://github.com/ethereum-optimism/actions/blob/7044907b13328c98269a3415fe8700967e797112/LICENSE) and [Every](https://github.com/EveryInc/compound-engineering-plugin/blob/b48030f6d0ca89090377649ef20b0195d43a14a5/LICENSE) use MIT. Their guides are references only. Existing adaptations retain the [Ponytail](../../../.agents/skills/aiur-ponytail/LICENSE) and [Matt Pocock](../../../.agents/skills/LICENSE.mattpocock) notices.

## Worked example

[Runner recovery](https://github.com/aiur-team/aiur/issues/9063) has a caller and a counterexample already. The writer reads the original receipt, replays event 5 once and considers an unknown owner. The reviewer separately checks whether a second launch is possible and whether the contribution stays inside its two allowed files. A successful replay cannot establish provider deduplication.

The static brief also used to present the donor path without explaining separate owner direction. A maintainer can have a scoped assignment while a public offer is paused. Both paths retain the review policy. Neither a local skill nor the brief changes live eligibility.

**Revisit** if a guide prompts an unauthorized action, fails to reach its caller or adds duplicate instructions. Review updates as policy changes. Test checkout discovery and the direct file path before adopting a new upstream revision.
