# Accounts by backend

Account profiles are machine-local; they do not belong in repository
configuration. Claude and Codex support isolated profile directories. Kimi,
DeepSeek, and OpenRouter support named API keys. Muse uses its native single
login and does not support isolated accounts.

The Stream Deck server detail model shows each Claude account’s 5h and weekly
windows; see [Read provider accounts](/guide/stream-deck#read-provider-accounts) for the Fleet entry and rollout status.

## Add an account

Create a Claude or Codex profile and sign in interactively:

```sh
aiur login claude work
aiur login codex work
```

To adopt a profile that already exists elsewhere:

```sh
aiur login claude work --dir "$HOME/Claude-work"
```

Claude profiles link shared settings, instructions, plugins, skills, and
project memory. Claude identity files, transcripts, sessions, history, remote
settings, and policy limits stay private.

Codex profiles link only `config.toml` and `skills`; `auth.json` and state
databases are never shared. The existing `~/.claude` and `~/.codex` directories
remain the `default` accounts and are not copied or moved.

For API-key backends, add a named key to `~/.aiur/.env`, for example
`DEEPSEEK_API_KEY__WORK=...`, then register the account with `aiur login`:

```sh
aiur login deepseek work
```

Use the provider's base variable name followed by `__` and the uppercase
account name. Keys remain in the env file; the machine account registry stores
only the variable name. Per-key identity and usage are unavailable for these
backends and are shown as unavailable.

The compatibility command `aiur accounts` now prints the shared provider usage
summary and is deprecated. Use `aiur usage` or `aiur usage claude --json` for
provider-level readings. Account-level identities remain available from the
authenticated endpoint below; credentials are never returned:

```sh
aiur usage
aiur usage claude --json
```

Usage percentages and freshness come from the daemon's last poll. The usage
command requires the daemon and does not make a separate provider request.

The daemon polls Claude usage every `polling.usage_interval_seconds` while
agents run or a dashboard is in focus, in any `account_selection` mode. A
shorter `agent.headroom_reading_max_age_seconds` clamps that cadence down to
the provider's 120-second polling floor. A max age below 120 seconds can become
stale between probes. Older readings show as `stale`.

When polls fail, Claude rows show `last_error` and `last_error_at`, the time
of the latest failed poll. After an earlier good reading the row is `stale`
with that reading's age.

A signed-out profile (no OAuth token, an expired token, or a 401/403 from the
usage endpoint) also gets `fix`, such as `aiur login claude work`. The `aiur
usage` and `aiur status` commands print a failure line for each account.

Three failures in a row raise
`system.claude_account.<name>.usage_probe_failing`. The next good poll
resolves the alert.

With two or more Codex accounts, the daemon also reads each one under its own
`CODEX_HOME`: the accounts in `agent.accounts.codex`, or every registered one
when none are listed. Their rows, failures and alerts
(`system.codex_account.<name>.usage_probe_failing`) work as Claude's do.

The Codex provider summary then names the most used account. A single `default`
Codex account is still read from the usage ledger.

A running daemon serves the same rows over HTTP, behind dashboard basic auth:

| Endpoint | Returns |
| --- | --- |
| `GET /api/v1/usage` and `GET /api/v1/usage/<provider>` | The provider snapshot with one row per registered account. Each row includes the account email in `identity`, so any read-scoped token can see account emails. |
| `GET /api/v1/usage/accounts` | `{contract: "aiur.usage.accounts", contract_version: 1, observed_at, accounts: [...]}`. Per-account rows are limited to an allowlist: identity labels, `weekly_percent`, `five_hour_percent`, `remaining_percent`, `weekly_resets_at` and `five_hour_resets_at` (on rows with a reading), `freshness`, `observed_at`, `age_ms` and, on per-account meter rows, `last_error`, `last_error_at` and `fix`. Duplicate rows add `duplicate_of`, and duplicate or `not_configured` rows of any harness add `fix`. |
| `GET /api/v1/usage/accounts?harness=codex` | The same envelope, limited to one harness. |

Every row has a `freshness` value:

| `freshness` | Numbers |
| --- | --- |
| `fresh`, `cached` | Current per-account meter reading. |
| `stale` | Meter reading older than `agent.headroom_reading_max_age_seconds`; numbers are kept and `age_ms` shows how old they are. A failing poll after an earlier good reading is also `stale`, with numbers `null`. |
| `ledger` | Read from the usage ledger (a backend with one account). |
| `stale_ledger` | Ledger reading past the max age; numbers are `null`, `age_ms` is kept. |
| `usage_not_observed` | Metered account the daemon has not polled yet. |
| `usage_not_polled` | Backend without a per-account meter or a usable ledger reading. |
| `usage_unavailable` | API-key account; no per-key meter. |
| `duplicate` | A later profile of a login another account already uses; `duplicate_of` names it. |
| `not_configured` | Registered account missing from `agent.accounts.<harness>`, so it is not used or polled. With no Claude list, only `default` is configured. |
| other | Reason the last poll failed, for example `no_oauth_token`. |

A missing reading is `null`, never `0`. Each row carries only the listed
fields, and `identity` carries only `email`, `organization`, `seatTier` and
`account_id`. Responses are `Cache-Control: no-store` and never include
credentials, API keys or profile paths.

## Duplicate and unconfigured accounts

Two profiles signed in as one login share one quota. Aiur keeps the one listed
first in `agent.accounts.<harness>` (otherwise `default`, then by name) for
polling and selection, and marks the others `duplicate_of`. `aiur login` warns
when a profile uses a login that is already registered.

A signed-out or failing
Claude profile never hides a working one, and stays polled until it recovers. An `agent.priority`
entry naming a duplicate has no effect.

`aiur usage`, `aiur usage claude` and `aiur usage codex` print an `ACCOUNT`
line with the fix for each duplicate or unconfigured account. Their `--json`
form lists `fields.accounts` for each of those two providers: `name`,
`freshness`, `remaining_percent` and, when they apply, `duplicate_of` and `fix`.

## Enable accounts for dispatch

Add account names to the repository's `.aiur/config`. Names in the list are
priority order:

```yaml
agent:
  accounts:
    claude: [default, work]
    codex: [default, work]
    deepseek: [default, work]
  account_selection: priority
```

`balance` selects the account with the lowest weekly utilization, using
five-hour utilization to break ties. `priority` uses the first configured
account. Usage-aware selection currently applies to Claude and Codex.

Removing an account from `agent.accounts` takes effect at the next session
start once the hot reload is accepted. A session already running stays on its
account until its run ends, because the agent process holds that profile's
credentials. The ticket's next session, a new run or a retry, selects again
among the accounts still configured.

`headroom` looks across backends as well as accounts: each new ticket goes to
the backend and account with the most usage left, within the routes its
complexity level allows. See
[Headroom dispatch](/concepts/headroom-dispatch).

## Continue a session after a usage limit

When a resumable Claude REPL session reaches its account's usage limit, Aiur
selects another configured Claude account using the same `account_selection` rule.

Only these resumable `claude-repl` sessions can hand off. Headless `claude`
sessions use the aiur-claude app-server, whose in-memory thread map cannot be
recreated from a moved transcript: `thread/start` cannot seed a prior session.
Those sessions keep waiting for the current account to reset.

If one is available, Aiur moves the inactive session transcript and related
session artifacts to that profile. It then resumes from the original working
directory under the new account, and status shows the account now running the
session.

If no other configured account has room, Aiur keeps the existing
wait-for-reset behavior.

The dashboard shows a named weekly remaining bar for each Claude account, with
freshness and observation age. A full bar is 100% left; an empty bar is
unusable until reset. Missing readings remain unknown.

The CLI and Stream Deck summary selects the highest weekly utilization, falling
back to the highest reported window when weekly usage is absent. The displayed
bars and percentages show the remaining share, so the summary names the least
remaining account when all weekly readings are available.

If an account could not be read, the summary names the selected account and the
observed account count instead.

API-key accounts have unavailable usage, so use `priority` when those backends
have multiple keys. The chosen account stays fixed for that ticket's session.

Claude usage includes weekly and five-hour account readings. Codex identities
come from auth metadata, never token contents; its usage probe reads the
selected `CODEX_HOME`. API-key accounts currently have no per-key identity or
usage reading, so Aiur reports usage unavailable for those rows.

Remove an account from the registry while keeping its files:

```sh
aiur logout claude work
```

Add `--purge` only when you also want to delete that named profile directory.
Aiur never removes `default`.

## Langfuse via OpenRouter Broadcast

OpenRouter agents attach identity by default through
`agent.backend_configs.openrouter.quirks.openrouter_trace`. Set it to `false`
to disable. Other backends do not receive these fields.

Create a Langfuse project and API key pair. In OpenRouter **Settings →
Observability**, enable Broadcast and add a Langfuse destination with that
key pair and the project's region/base URL.

Enable **Cost**, **Identity** and
**Request context**, turn **Privacy Mode** on, and filter the destination to
Aiur's OpenRouter API key. Test the connection and save.

Credentials stay in
OpenRouter; Aiur uses no Langfuse SDK or credentials. See the
[OpenRouter Langfuse setup](https://openrouter.ai/docs/guides/features/broadcast/langfuse)
and [Broadcast settings](https://openrouter.ai/docs/guides/features/broadcast).

Aiur sends the following identity fields:

| Request field | Langfuse meaning | Aiur value |
| --- | --- | --- |
| `session_id` | Session per ticket | `github:owner/repo#number`; `unscoped:identifier` when repository identity is unavailable; max 256 characters |
| `user` | Account filter | `instance/account_name`, max 128 characters; unnamed account is `default` |
| `trace.trace_id` | Trace per turn | `<thread_id>:<turn_seq>` |
| `trace.trace_name` | Trace name | `#<identifier> turn <n>` |
| `trace.generation_name` | Generation per request round | `round <n>` within the turn |
| `trace.environment` | Environment filter | Instance key, or `default` when absent |
| `trace.release` | Release | Aiur version plus build commit when available |
| Other `trace` keys | Metadata | `issue_identifier`, `backend`, `model`, `complexity`, `dispatch_id`, `thread_id` |

The thread ID includes a random dispatch identifier, so a fresh dispatch
cannot reuse a turn's trace ID. A `restart --keep-agents` handoff preserves
the interrupted turn's trace and round number at the saved checkpoint.
An in-flight request is replayed with the same round number. Turns and rounds
start at 1. Failed and paused turns consume a turn number.

Identity fields never copy titles, prompts
or workspace paths. Privacy Mode excludes prompt/completion content while
retaining identity, usage, cost and timing.

Aiur's usage ledger does not yet
store these trace IDs; use the ticket and thread identifiers for correlation.

After deploying, dispatch an OpenRouter ticket with multiple tool rounds and
turns. In Langfuse, confirm one session for the ticket, separate traces for
turns, generations named by round, and filtering by environment. Record the
result on the originating issue.
