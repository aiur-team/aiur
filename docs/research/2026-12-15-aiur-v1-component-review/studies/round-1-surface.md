[Study index](README.md) · Round 1 · 9 briefs · Research draft, 15 December 2026

# What travels between packages?

**BO-04 Shared Contracts leads this study.** Read quota and request one rework from a clean Node project, then a disconnected host. Which parts belong in the component?

**Return one shared result.** Two typed examples with versioned errors, optional settings and a capability check. Keep business rules in their owner. Use normal Cargo and Node dependency declarations.

**Compare** · [OpenHands](alternatives.md#hands) · [Warp Open Factory Spec](alternatives.md#warp) · [Vercel skills CLI](alternatives.md#skillscli)

The first method is primary. Other methods are checks. Peers share a question. Only the integration plan sets build prerequisites. The observations below describe the cited snapshots. The checks are proposed, and availability and performance remain unverified.

| Brief | Component | Lead method |
| --- | --- | --- |
| [BO-04](#bo-04) | Shared Contracts | Settle interfaces |
| [BO-21](#bo-21) | Configuration | Settle interfaces |
| [BO-43](#bo-43) | Release Automation | Trace existing behavior |
| [BO-44](#bo-44) | Aiur SDK | Settle interfaces |
| [BO-45](#bo-45) | CLI | Trace existing behavior |
| [BO-46](#bo-46) | Web API Host | Settle interfaces |
| [BO-52](#bo-52) | TUI | Trace existing behavior |
| [BO-53](#bo-53) | MCP Server | Settle interfaces |
| [BO-67](#bo-67) | MCP Builder | Test a skill first |

## BO-04

**Shared Contracts** · Settle interfaces · Define fresh scope

What is common to a quota read and a rework request? Keep transport code and method semantics out of the shared types.

**Starting evidence** · [Code or test](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/packages/aiur-contracts/src/command-dismiss.ts#L6-L32) · The existing contracts package includes an HTTP client that posts a dismissal to the V0 Commands endpoint.

**Failure to test** · Introduce an external command without editing the hosts, then reject a second owner claiming its ID.

**Direct alternative** · Generate shared data definitions from native types when both languages pass the same compatibility examples. Remove duplicate handwritten types.

**Peers** · [BO-23](round-2-fleet.md#bo-23), [BO-44](round-1-surface.md#bo-44), [BO-53](round-1-surface.md#bo-53), [BO-09](round-2-work.md#bo-09)

**Compare** · [OpenHands](alternatives.md#hands) · [Warp Open Factory Spec](alternatives.md#warp)

## BO-21

**Configuration** · Settle interfaces · Compare Gas City & Beads

Compose settings for one, two and several packages. Can the caller explain the winner and ignore an uninstalled package without importing it?

**Starting evidence** · [Code or test](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/src/lib/aiur/config/schema.ex#L112-L138) · The root schema embedded default structures for the tracker, workspace, worker, agent, dashboard and several other features.

**Failure to test** · Change a model preference, resume one worker and leave another offline. Distinguish desired settings from each worker’s confirmed revision.

**Direct alternative** · Use a native settings resolver if it preserves component defaults, override provenance and enforced limits with missing packages.

**Peers** · [BO-04](round-1-surface.md#bo-04), [BO-41](round-2-skill.md#bo-41), [BO-54](round-2-skill.md#bo-54)

**Compare** · [Gas City](alternatives.md#city) · [Warp Open Factory Spec](alternatives.md#warp)

## BO-43

**Release Automation** · Trace existing behavior · Settle interfaces

Release a changed skill, its shared reference and one Rust package in a dry run. Which consumers actually need new versions on a repeated nightly?

**Starting evidence** · [Code or test](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/packages/nightly-release/lib.mjs#L100-L115) · The nightly planner skips an existing daily package tag or unchanged paths since the previous package tag.

**Failure to test** · A Rust release succeeds while npm publishing fails, so the next run repairs only npm without a second version bump.

**Direct alternative** · Let standard release tools publish artifacts when they handle the chosen channels, version policy and partial retries. Reuse their receipts.

**Peers** · [BO-04](round-1-surface.md#bo-04), [BO-41](round-2-skill.md#bo-41), [BO-56](round-2-skill.md#bo-56), [BO-57](round-2-fleet.md#bo-57)

**Compare** · [Vercel skills CLI](alternatives.md#skillscli)

**Prior skills** · [skill-sync](https://github.com/its-everdred/skills/blob/d79730a0b7015c0bcd617c5889cb782e1d161e13/skill-sync/SKILL.md)

## BO-44

**Aiur SDK** · Settle interfaces · Define fresh scope

Can an OGM caller request rework without composing a language expression? Compare a generated client with thin calls to the native package.

**Starting evidence** · [Code or test](https://github.com/its-everdred/open-game-maker/blob/f95eea7beb6947613df485895b0691c7da965efb/packages/aiur-client/src/client.ts#L317-L355) · The OGM TypeScript client constructs an Elixir rework expression and checks a text marker for completion.

**Failure to test** · From a clean Node project without Cargo, submit one keyed rework request and compare its receipt with the CLI result.

**Direct alternative** · Remove a handwritten wrapper when a generated or upstream client exposes the same typed operation and error behavior with a small install.

**Peers** · [BO-04](round-1-surface.md#bo-04), [BO-09](round-2-work.md#bo-09), [BO-46](round-1-surface.md#bo-46)

**Compare** · [OpenHands](alternatives.md#hands) · [Mastra Factory](alternatives.md#mastra)

## BO-45

**CLI** · Trace existing behavior · Settle interfaces

Trace quota and rework from command to handler. Which behaviors survive after removing the shell, and which belong solely to formatting?

**Starting evidence** · [Code or test](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/src/lib/aiur/commands_cli.ex#L1-L18) · The CLI imports a web decision provider and formats successful results as JSON or readable output.

**Failure to test** · Install a second component with the same shortcut and verify the original qualified command still returns identical JSON without a daemon.

**Direct alternative** · Use a component’s own command directly if it supports the selected operation, stable structured output and expected exit codes.

**Peers** · [BO-04](round-1-surface.md#bo-04), [BO-23](round-2-fleet.md#bo-23), [BO-44](round-1-surface.md#bo-44)

**Compare** · [OpenHands](alternatives.md#hands)

## BO-46

**Web API Host** · Settle interfaces · Trace existing behavior

Host one installed operation locally, then remotely. What minimal mapping preserves streaming, errors and cancellation without importing Dashboard?

**Starting evidence** · [Code or test](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/src/lib/aiur_web/router.ex#L270-L292) · The router explicitly lists usage and conversation endpoints in separate blocks using the same read pipeline.

**Failure to test** · Expose usage alone and verify a client cannot reach transcript routes even if transcripts are installed.

**Direct alternative** · Skip the API host for direct calls. Prefer a native remote endpoint if it preserves authorization, revisions and operation receipts.

**Peers** · [BO-04](round-1-surface.md#bo-04), [BO-44](round-1-surface.md#bo-44), [BO-48](round-3-embed.md#bo-48), [BO-53](round-1-surface.md#bo-53)

**Compare** · [OpenHands](alternatives.md#hands) · [Mastra Factory](alternatives.md#mastra)

## BO-52

**TUI** · Trace existing behavior · Settle interfaces

Load just one quota view and navigate with the keyboard. Can a pane reopen without a daemon, global registry or dashboard session?

**Starting evidence** · [Code or test](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/src/lib/aiur/pane_manager.ex#L237-L254) · Aiur’s pane manager refocuses a visible conversation by identifier instead of opening a second attachment.

**Failure to test** · Open one saved graph offline, attach a session panel, disconnect it and retain the selected ticket.

**Direct alternative** · Use native terminal sessions when they expose the needed controls. Keep the composed TUI for mixed tools and remote terminal use.

**Peers** · [BO-04](round-1-surface.md#bo-04), [BO-23](round-2-fleet.md#bo-23), [BO-32](round-1-learn.md#bo-32), [BO-51](round-2-deliver.md#bo-51)

**Compare** · [OpenHands](alternatives.md#hands)

## BO-53

**MCP Server** · Settle interfaces · Measure against native

Give a remote agent only quota and ticket usage. Match direct results without a CLI and verify an unavailable operation is reported clearly.

**Starting evidence** · [Code or test](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/src/lib/aiur/agent_tools/mcp.ex#L25-L46) · The existing MCP endpoint validates the session binding before invoking the tool through its execution ledger.

**Failure to test** · Expose a saved graph reader alone and confirm an unlisted worker launch is refused even when requested by name.

**Direct alternative** · Prefer a direct authorized feature, established endpoint or native connector when it gets an equally reliable result at least as fast. Use MCP where it makes access possible or materially simpler.

**Peers** · [BO-04](round-1-surface.md#bo-04), [BO-22](round-2-fleet.md#bo-22), [BO-23](round-2-fleet.md#bo-23), [BO-67](round-1-surface.md#bo-67)

**Compare** · [OpenHands](alternatives.md#hands) · [GitHub MCP Server](alternatives.md#githubmcp)

## BO-67

**MCP Builder** · Test a skill first · Settle interfaces

Try exposing an existing typed read with a skill and a conformance fixture. What missing step, if any, warrants a separate generator?

**Starting evidence** · [Code or test](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/src/lib/aiur/agent_tools/dispatch.ex#L19-L42) · Aiur’s dispatcher already derives tool specifications and resolves calls using the same list of handler modules.

**Failure to test** · Expose one read operation, verify the same direct and MCP results and confirm an unselected write remains unavailable.

**Direct alternative** · Use a native tool generator when its output passes the same schema, permission and behavior checks. Keep the recipe and contract examples.

**Peers** · [BO-04](round-1-surface.md#bo-04), [BO-53](round-1-surface.md#bo-53), [BO-77](round-1-learn.md#bo-77)

**Compare** · [Agent Skills specification](alternatives.md#agents) · [OpenHands](alternatives.md#hands)
