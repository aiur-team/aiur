# Providers and agent access

A model name alone tells you little about the account that pays, which tools work or what you can recover. Choose the job first. For an existing installation, see [V0 accounts](/guide/claude-accounts) and [routing settings](/reference/configuration-agent#routes-in-agent-priority).

## Choose a V1 tool {#from-v0-to-v1}

These are proposed roles for the components.

| What you need | Where to look |
| --- | --- |
| Run a task in a workspace and reconnect | [Agent Runner](/components/group-runner#recovery) |
| Compare eligible accounts, costs and effort | [Provider Selection](/components/group-providers) |
| Check whether this session can handle a task | [Capability Routing](/components/capability-routing) |
| Contact someone already working | [Shared Chat](/components/group-chat) |
| Check whether an agent received a message in the intended turn | [Message Delivery](/components/message-delivery) |

## What V0 actually routes

Check the [V0 guide](/v0/) for setup. Installed software and account access determine availability.

| Coding route | What runs |
| --- | --- |
| `codex` | Codex app server. Resuming a thread can start a new turn. |
| `claude` | Headless Claude Code via the [Claude App Server](/v1/aiur-claude). |
| `claude-repl` | Interactive Claude Code in a terminal session. |
| `muse` | Meta Muse Spark with one login. |
| `kimi` | The Moonshot API with its own account. |
| `deepseek` | The DeepSeek API when selected explicitly. |
| `openrouter` | A model obtained and billed through OpenRouter. |

After an interruption, [check how the selected backend resumes](/reference/cli-operations#which-backends-keep-their-agents). Repeating an unanswered API call can incur another charge.

## Google routes

[Gemini voice](/apis/gemini) covers speech. Coding through OpenRouter uses a separate account. Direct access through Google Antigravity requires its own supported client and login. The V0 coding routes above do not include a native Antigravity connection.

### Select Neon explicitly

For a V0 project that intends to prioritize [Gemini 4 Neon on OpenRouter](https://openrouter.ai/google/gemini-4-neon), the route is `openrouter:google/gemini-4-neon`. Check the model, tool support, account limits and price first. Changing `agent.priority` affects dispatch. Preserve the project’s other approved routes.

## Claude and Khala

A running Claude session can join [Khala](/khala/quick-start). Check the [setup for Claude on the web](https://github.com/aiur-team/khala/blob/main/packages/agent/docs/install-claude-ai.md) separately. A channel member may have several sessions. Confirm which session picked up the message before you depend on a reply.

## When a tool is missing {#implementation-boundary}

V1 would look for an approved alternative when a feature is missing. Stop on a permission refusal. If delivery is uncertain, check the original attempt before trying another route.
