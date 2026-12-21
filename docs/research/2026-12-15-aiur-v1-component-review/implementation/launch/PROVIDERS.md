# Providers and agent access

[Cloud and session matrix](CLOUD.md) · [Claude App Server](AIUR-CLAUDE.md) · [First runnable adapter](PROVIDER.md) · [Khala integration](../integration/KHALA.md) · [Pilot](PILOT.md) · [Agent Runner](../components/BO-01.md)

<!-- #region public -->
**A subscription-only path is required.** Keep provider sign-in in the official client. Use a local or cloud session only when the requested operation and payer are supported. Offer a manual handoff for a missing operation. Never silently switch to a developer API.

**Pick the operation first.** Running Claude Code, posting to an existing Claude session and buying a Claude model through OpenRouter use different software. A model name alone cannot tell you which login pays, which tools work or whether a disconnected caller can recover the result.

## From V0 to V1

| What you want | Entry point | Smallest dependency |
| --- | --- | --- |
| Give a local Claude Code instance an app-server interface | Claude App Server · `aiur-claude` | The existing executable and authenticated Claude CLI. No Runner required. |
| Run one task and recover its result | Agent Runner · BO-01 | One approved execution route. A supplied workspace and explicit provider can bypass ranking and scheduling. |
| Choose among accounts, providers or models | [Model Registry](MODEL-REGISTRY.md) · BO-24 | Register permitted routes and choose by priority or Smart allocation. Reuse the eligibility check in Capability Routing · BO-20. |
| Ask an existing agent in another project for input | Capability Routing · BO-20 | Check the [authorized native route or owned Runner handle](CLOUD.md#who-can-message-whom) in both directions. Never launch a worker just to relay a message. |
| Discuss the result with a shared audience | Shared Chat · BO-49 | Check Khala membership on that host and permission to share the content with everyone in the channel. |
| Find out whether that worker acted on the message | Message Delivery · BO-50 | Evidence from the intended session and turn. Keep completion and verification separate. |

**One reusable package, several consumers.** A wrapper is a small product when someone can install it and accomplish a job independently. Its protocol and capability reporting are shared across the components that use it. Give each provider fact one owner. Consumers that only need a result should receive that result without installing the provider.

For example, the Claude package adapts a tool request. Runner associates it with the current attempt. Request handles any necessary decision. The dashboard displays saved evidence. Sharing the Claude protocol does not require a global provider service, one SDK per consumer or a package per model.

## What V0 actually routes

The [V0 coding registry](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/coding_agent/registry.ex#L4-L16) and [HTTP registry](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/open_ai_compat/registry.ex#L8-L148) define **seven coding backends across six families**. These are code paths at the reviewed revision. Availability still depends on the installation. No live V1 recovery is certified by this table.

| V0 route | Current path | What V1 must preserve or check |
| --- | --- | --- |
| [`codex`](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/coding_agent/providers/codex.ex#L22-L38) | Codex app-server over stdio. Supports thread resume. | Prove the accepted turn and terminal result even if the client missed the thread ID. Resuming a thread may start another turn. |
| [`claude`](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/coding_agent/providers/claude.ex#L24-L54) | Headless Claude Code via `aiur-claude`. A live server can cross a planned restart. | Preserve the existing server. Its thread map is process-local. Do not promise recovery after server loss. |
| [`claude-repl`](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/coding_agent/providers/claude.ex#L109-L147) | Persistent interactive Claude CLI, tmux and hooks. Remote control selects this transport. | Rebind the exact pane or verify the CLI session. A fallback to headless loses interactive guarantees. |
| [`muse`](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/coding_agent/providers/muse.ex#L14-L36) | Meta (Facebook) Muse Spark, native MSP over stdio, one login. Supports session resume without live process handoff. | Retain native tool events and model discovery. Reject unsupported account isolation and remote placement. A fresh session is a fresh attempt. |
| [`kimi`](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/open_ai_compat/registry.ex#L11-L36) | Direct Moonshot API using Chat Completions. | Keep required reasoning replay, tool order and account attribution in the existing HTTP adapter. |
| [`deepseek`](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/open_ai_compat/registry.ex#L37-L70) | Direct DeepSeek API using Responses. Excluded from default dispatch. [Explicit priority can select it](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/config/agent_settings.ex#L68-L75). | Preserve provider-specific tool handling, concurrency limits and billing. Do not silently substitute an OpenRouter model. |
| [`openrouter`](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/open_ai_compat/registry.ex#L71-L114) | Brokered Chat Completions with explicit model or model set and optional upstream preferences. | Keep requested and returned model, route, billed account and observed upstream distinct. Preserve provider restrictions on retry. |

The [restart guide](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/website/docs-app/reference/cli-operations.md#which-backends-keep-their-agents) distinguishes handing over a running process from resuming a conversation. Kimi, DeepSeek and OpenRouter can restore a daemon checkpoint. A replayed HTTP request can spend again. Require independent evidence before repeating an ambiguous submission.

## Google routes

| Target | Evidence | Decision |
| --- | --- | --- |
| Google Antigravity CLI | [Native ACP work #2888](https://github.com/aiur-team/aiur/issues/2888) records a separate server authentication problem. The reviewed coding registry has no Antigravity entry. | Preserve the earlier harness requirement. Verify an authenticated session, approval, scoped tools, follow-up, cancel and exact resume separately. A working `agy` login or headless stream proves less. |
| Google Gemini 4 Neon | [OpenRouter model](https://openrouter.ai/google/gemini-4-neon) · [parked follow-up #9354](https://github.com/aiur-team/aiur/issues/9354) | Use the existing OpenRouter route. No dedicated Neon adapter. Verify availability, restrictions, tools and cost before claiming live support. |
| Gemini Live or cascade | [Voice configuration](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/website/docs-app/apis/gemini.md) depends on the installed voice adapter. [Gemini CLI research](https://github.com/aiur-team/aiur/blob/b3002a53197f3555f21cb97009633af7a956727b/docs/plans/2026-09-29-001-feat-native-gemini-cli-plan.md) is a separate proposal. | Keep voice capability and coding access independent. Neither establishes Antigravity ACP support. |

### Select Neon explicitly

This is a **V0 configuration example** for a project intentionally prioritizing Neon. It illustrates the existing routing grammar. Replacing a priority list changes dispatch. Preserve existing approved order and account controls unless a change is intended.

```yaml
agent:
  priority:
    - openrouter:google/gemini-4-neon
```

The [public catalog](https://openrouter.ai/api/v1/models) listed `google/gemini-4-neon` with `tools` and `tool_choice` on 17 December 2026. The floating alias `~google/gemini-neon-latest` and batch variant are different entries. Use the explicit interactive slug with an approved OpenRouter account. No Google login is needed for this route.

[Check the catalog without starting a turn](https://openrouter.ai/api/v1/models) and compare the exact ID with the account's allowed models. A public listing cannot establish entitlement, current price or end-to-end tool use. If unavailable, explain the failure. Do not silently change model, provider, account or cost limit.

## Claude and Khala

A creator asks an existing Claude session to review a prototype. The agent can receive a Khala message without being launched by Aiur. Conversely a headless Claude worker can finish without joining Khala. Treat the following paths separately.

| Host | Reuse | Evidence still required |
| --- | --- | --- |
| Interactive Claude Code | [Khala plugin, MCP and hooks](https://github.com/aiur-team/khala/blob/8976644782a667ea4f0872ab1a8b45724b703ba0/packages/agent/docs/install-claude.md#behaviour). Check channel status and `watcherArmed` separately. | Verify that the intended turn consumes the message. Recheck after reconnect or a change of account. |
| Headless Claude | [Claude App Server print mode](https://github.com/aiur-team/aiur-claude/blob/123b5f5a446cc4fd8fa6d243277db5f6b9bd8849/src/claude-args.ts#L3-L38). Khala [skips interactive wake for SDK CLI](https://github.com/aiur-team/khala/blob/8976644782a667ea4f0872ab1a8b45724b703ba0/packages/agent/hooks/claude-wake.ts#L91-L101). | A plugin must not hold the worker open after completion. Queuing a future message proves no mid-turn delivery. |
| Claude Cloud or web | [Khala now documents two setups](https://github.com/aiur-team/khala/blob/e502a8486a52f4d90f9eeb36a721e0ad9515a9b2/packages/agent/docs/install-claude-ai.md). Claude Code on the web uses the plugin with allowed network access. The claude.ai connector uses an operator-hosted MCP server that holds channel keys. | **Unverified here.** Check join, read, send, authenticated consumption, reconnect and idle wake per host. A connector pairing proves none of the later steps. |
| Managed Codex Cloud | Khala documents [turn-based reads](https://github.com/aiur-team/khala/blob/8976644782a667ea4f0872ab1a8b45724b703ba0/packages/agent/README.md#L86-L96) without idle wake. | A working Cloud bridge here supplies no guarantee for Claude Cloud. |

**Identity matters.** Khala can [reuse one agent identity across sessions in a folder](https://github.com/aiur-team/khala/blob/8976644782a667ea4f0872ab1a8b45724b703ba0/packages/agent/src/folder-agent.ts#L8-L28). A member seen online could be another login. Keep the channel and message ID alongside the intended account reference, session and attempt when targeting a worker. If an acknowledgement cannot be tied to that turn, leave delivery pending.

**Smallest Claude Cloud experiment** · Use an approved test channel and one harmless, unique review request. Have a second session in the same folder read it first. Check that the intended session still sees pending work. Confirm one consumption after reconnect. Test idle notification separately with no active reader. If only active reads work, describe that limit and leave the message queued.

## Implementation boundary

1. **Resolve** a concrete route, model, account reference, host, transport and version. Test only needed operations. Distinguish missing software, unsupported operation, denied access and unverified evidence. Invalidate a capability result on a host, version, account or session change.
2. **Execute** through one selected adapter. Prefer the existing executable, native provider, Khala connector or shared HTTP loop. Keep exceptional protocol behavior with its owner. A single implementation should handle the common Kimi, DeepSeek and OpenRouter lifecycle while preserving each wire format.
3. **Recover** by original attempt after caller loss. Preserve accepted, answered, exited and verified as separate observations. Without enough evidence return uncertainty. Never use a fresh turn to test whether an old turn succeeded.
4. **Challenge new dependencies** with one missing guarantee. Add only that operation to its owner's package if independently needed. Start with a fixture, compare identical outcomes, then report install cost, time to verified result, duplicate submissions, account errors, tokens and spend. No automatic promotion of a fixture to live support.

**Scope** · One primary component and one selected execution route at a time. The first reservation launches nothing. The Codex SDK remains one candidate for the initial comparison. None of the other routes, Khala, model catalogs or a monorepo transfer becomes a mandatory prerequisite.
<!-- #endregion public -->

## Two local Claude Code sign-ins

[Model Registry’s account guide](../components/BO-79.md) explains how to select and verify the effective account on one host. Follow [the setup or handoff skill](../additions/login-profiles/SKILLS.md). Native Claude Code owns authentication. A chat handoff cannot move a running attempt, reservation or claim. API routes, quotas and terminal reattachment retain their own owners. Another provider joins only after demonstrating equivalent isolation and recovery.
