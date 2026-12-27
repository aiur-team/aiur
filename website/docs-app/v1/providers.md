# Providers and agent access

A model name alone tells you little about the account that pays, which tools work or what you can recover. Choose the job first. For an existing installation, see [V0 accounts](/guide/claude-accounts) and [routing settings](/reference/configuration-agent#routes-in-agent-priority).

## Use a subscription {#subscriptions}

**V1 proposal** — No developer API key required with an eligible Claude Code or Codex subscription.

| Sign in with | Local work | Cloud work |
| --- | --- | --- |
| Claude | [Claude Code](https://code.claude.com/docs/en/authentication) with an eligible plan | [Claude Code on the web](https://code.claude.com/docs/en/claude-code-on-the-web) requires access to the project and environment. The official CLI can start a session and queue follow-ups. |
| ChatGPT | [Codex](https://learn.chatgpt.com/docs/non-interactive-mode) with an eligible plan | [Codex Cloud](https://learn.chatgpt.com/docs/cloud) requires a permitted workspace and environment. Check the installed CLI for cloud launch support. |

Check who pays before work starts. An existing API key can change the account, and a subscription can use extra credits. To stay within your allowance, ask for **no extra spend**. If Aiur cannot confirm the limit, unattended work waits. You can still read the brief.

**Where the work runs** depends on the task. Choose this computer, another enrolled [Gateway](/components/group-gateway) or a supported cloud environment. Access to a model alone gives an agent no checkout, mailbox or permission to move your files. Separately billed APIs are optional.

## Choose a V1 tool {#from-v0-to-v1}

These are proposed roles for the components.

| What you need | Where to look |
| --- | --- |
| Resume a run after losing a connection | [Agent Runner](/components/group-runner#recovery) |
| Rejoin a named tab on its original machine | [Session Launcher](/components/session-launcher#signature-agentTab) |
| Register models and accounts, set priorities or compare eligible routes | [Model Registry](/components/group-providers) |
| Open a second Claude Code chat or hand off a conversation | [Optional account skills](/components/group-providers#account-workflows) |
| Check whether this session can handle a task | [Capability Routing](/components/capability-routing) |
| Contact one worker or a group | [Message routes](#reach-an-agent) |
| Check whether an agent received a message in the intended turn | [Message Delivery](/components/message-delivery) |

### Choose a model and account

**Supports both subscriptions and API access.** An eligible subscription works without an API key. Approve paid fallback separately.

For example, a project could choose Fable at high effort for a five-point review.
On a ticket tagged `complexity:5`, an authorized `model:claude-opus` tag requests the latest stable Opus.
It means `model:claude-opus:latest`. An approved exact version stays pinned.
Use `effort:medium` to change only the effort when permitted.

Each field starts with the gateway default. Repository settings, authorized ticket tags and a permitted agent override apply in that order. Check each field’s source and the exact model before launch. Conflicting tags, an unverified release or unsupported effort put the choice on hold.

The [route priority list](/components/group-providers#configuration-and-data) sets the order for spending tokens across accounts. Account, role and budget limits still apply.

[Register a route](/components/group-providers#signature-registerRoute) for each approved provider, connection, model and account. Give each route a name such as `review-work`.
Keep credentials with the provider.

[Set your preferred order](/components/group-providers#configuration-and-data)
and ask `/aiur-usage choose` to preview which route qualifies.

**Smart allocation** can favor an eligible account whose allowance expires sooner when readings are fresh.
Raising effort needs a separate boost setting and enough spare quota after reservations.
Retries honor pins, minimum effort and spending limits.
[Spend Limits](/components/spend-limits) reserves funds before the task starts.

### Choose a login for one chat

The optional [account skills](/components/group-providers#account-workflows) start with Claude.ai subscriptions in Claude Code.
Ask `/aiur-login` to choose a local profile. Use `/setup-switch-login` to name a second sign-in on this computer,
then `/new` to open a chat with that account. Other chats keep their original sign-ins.

For a handoff, `/switch-login` would keep the first chat open until you confirm the new one answers.
If Claude cannot resume the conversation, you could [approve a short summary](/components/group-providers#recovery)
for a fresh chat. The destination still needs permission to use the folder.

For an approved artifact, [Artifact Bridge](/components/artifact-bridge#proposed-skill) would offer
`/artifact-bridge` to use it on one account or `/artifact-sync` to copy it between verified logins.
Both are optional. You can switch chats without transferring an artifact.

## What V0 actually routes

Check your installed software and account access against the [V0 setup guide](/v0/).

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

## Reach an agent {#reach-an-agent}

Check both directions because an agent that receives a message may have no way to reply.

| Recipient | First choice | Check before you rely on it |
| --- | --- | --- |
| A local agent in a named tmux tab | Find its ticket or role in [Fleet](/components/fleet-view) | Can [Session Launcher](/components/session-launcher) verify the same worker and your access on the original host? |
| A helper your agent started | The client’s built-in agent tools | Can the helper still receive input? |
| Claude on another machine | [Claude session messaging](https://code.claude.com/docs/en/cross-session-messaging) | Check the account, Remote Control and both permissions. A cloud session cannot reply to a local sender through `SendMessage`. |
| Codex running under a Claude lead | [Runner](/components/group-runner) addresses its own Codex session | Can it steer this turn or only queue a message? A terminal window alone grants no control. |
| An independent cloud worker | A supported session connection | Confirm the exact session and allowed operations. Two cloud tasks may have no direct link. |
| A team or several providers | [Shared Chat](/components/group-chat) in an approved channel | Can everyone in the room see the material? Does the intended agent check for messages? |

**Example** — A reviewer waits for a pull request. [Repo Events](/components/repository-mirror) records the change. [Message Bus](/components/event-journal) saves the event so another machine can catch up. [Triggers](/components/group-triggers) checks the current revision and blockers before resuming work. Chat can stay muted.

## Claude and Khala

A running Claude session can join [Khala](/khala/quick-start). Check the [setup for Claude on the web](https://github.com/aiur-team/khala/blob/main/packages/agent/docs/install-claude-ai.md) separately. A channel member may have several sessions. Confirm which session picked up the message before you depend on a reply.

## When a tool is missing {#implementation-boundary}

V1 can choose an approved alternative before sending. Stop if permission is denied. After a send, check the original attempt. Never resend through another route while delivery is uncertain.
