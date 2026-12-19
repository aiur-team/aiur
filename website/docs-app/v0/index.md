---
title: Aiur V0 documentation
description: Install and operate Aiur V0. Configure your tracker, choose a backend and follow a ticket through review.
aside: false
pageClass: v0-handbook
---
<script setup>
import LegacyStart from '../components/LegacyStart.vue'
</script>

<LegacyStart />

## What Aiur is

Aiur turns tracker work into isolated implementation runs.

| Stage | Aiur does |
| --- | --- |
| Select | Watches labelled tracker tickets. |
| Run | Starts one isolated agent run per dispatched ticket. |
| Prove | Surfaces CI, review feedback, complexity, and walkthrough evidence. |
| Finish | Returns an accepted PR for human-controlled landing. |

## Tracker-driven

Choose a tracker with [`tracker.kind`](/reference/configuration-tracker).

| `tracker.kind` | Source |
| --- | --- |
| `linear` | Linear board. |
| `github` | GitHub issues. |
| `memory` | In-memory tracker. |

On trackers that support labels, Aiur runs a label-based state machine.

## The label lifecycle

| Label | Meaning |
| --- | --- |
| `agent:todo` | Queued work. |
| `agent:in-progress` | Isolated run active. |
| `agent:ci-wait` | Code complete; waiting for terminal CI. |
| `agent:human-review` | CI passed; PR ready for human review. |
| `agent:rework` | CI or review requires another run. |
| `agent:merging` | Accepted PR entering merge. |
| `agent:done` | Work complete. |
| `agent:budget-exhausted` | The ticket reached its configured spend cap and stopped. |

The non-dispatching outcomes are `agent:error`, terminal `agent:cancelled`, and terminal `agent:budget-exhausted`. `agent:watch` marks a PR for monitoring only. Agents keep the Agent Workpad current and send ready PRs for human review. They never merge their own work.

## Complexity routing

Each ticket carries a `complexity:1`–`complexity:5` label. That label routes the model, agent, and skill depth, while the run resolves its backend, model, and effort from the issue labels.

## Backends

Select an allowed backend and model using the [route syntax](/reference/configuration-agent#routes-in-agent-priority).

Compare [accounts by backend](/guide/claude-accounts) and [restart behavior](/reference/cli-operations#which-backends-keep-their-agents) before selecting a transport for remote control.

| Backend | Notes |
| --- | --- |
| `codex` | Codex app-server, default when no route or kind overrides it. |
| `claude` | Headless Claude Code through the [aiur-claude server](/v1/aiur-claude). |
| `claude-repl` | Persistent interactive Claude CLI with hooks and remote control. |
| `muse` | Meta Muse Spark through the Muse CLI with a single native login. |
| `kimi` | Direct Moonshot API using Chat Completions. |
| `deepseek` | Direct DeepSeek API using Responses. Off by default. An explicit priority entry can select it. |
| `openrouter` | Brokered Chat Completions. Specify a model or model set explicitly. |

Kimi, DeepSeek and OpenRouter have separate credentials and defaults. This example gives direct DeepSeek priority. See [priority and enablement](/reference/optional-optimizations) before changing an active workflow.

```yaml
agent:
  priority:
    - deepseek
```

The registry reads `MOONSHOT_API_KEY`, `DEEPSEEK_API_KEY` and `OPENROUTER_API_KEY`. OpenRouter's balance meter also uses `OPENROUTER_MANAGEMENT_KEY`. See the [provider comparison](/v1/providers) for route limitations, Antigravity research and Google Neon through OpenRouter.

## Browse the docs

| Goal | Page |
| --- | --- |
| Install and start | [Quick start](/guide/quick-start) |
| Stream Deck controls | [Operate the Stream Deck](/guide/stream-deck) |
| Configure a workflow | [Configuration](/reference/configuration) |
| Run and control Aiur | [CLI](/reference/cli) |
| Understand the driver | [Executor](/concepts/executor) |
| Read the build | [Continuous build history](/concepts/build-history) |
| Read fleet work | [Units](/concepts/units) |
| Resolve agent issues | [Commands](/concepts/commands) |
| Follow large features | [Build Orders](/concepts/build-orders) |
| Follow ticket state | [How a ticket flows](/concepts/ticket-lifecycle) |
| Choose workflows | [Skills](/skills) |
