---
pageClass: cli-reference
---
# CLI

Choose a topic below. Use `aiur command` to list, inspect, or answer Commands; `aiur commands` and the explicit answer verbs remain supported for compatibility. Existing section links lead to the same reference content. `--instance <name>` selects a remote daemon; `--gateway` also selects one, see [selecting by gateway](./cli-options#selecting-by-gateway).

- [CLI launch and setup](./cli-launch)
- [CLI operations](./cli-operations)
- [CLI decisions and Executor events](./cli-decisions)
- [CLI development commands](./cli-development)
- [Global launch options](./cli-options)
- [Build history commands](./build-history-commands)
- [Gateway permissions](./cli-gateways)

## What the CLI does

[Read this section](./cli-launch#what-the-cli-does).

## Start, initialize, and queue

[Read this section](./cli-launch#start-initialize-and-queue).

### Commands

[Read this section](./cli-launch#commands).

## Inspect and operate a running daemon

[Read this section](./cli-operations#inspect-and-operate-a-running-daemon).

## Retention

[`aiur retention report` and `aiur retention apply`](./cli-operations#retention).

### Executor status

`aiur status` includes an `EXECUTOR` line with the harness state, age of the last
harness-state observation in seconds, read capability, and blocker count. The
count reads `unavailable` if any blocker source could not be read. Without an
attachment, the line shows the `aiur executor-attach` command.

See [Executor session JSON](./cli-decisions#executor-session-json) for the full snapshot.

### Restart semantics

[Read this section](./cli-operations#restart-semantics).

### Saved uncommitted work

[Read this section](./cli-operations#saved-uncommitted-work).

## Build history commands — [epic, feature, lane and history export commands](/reference/build-history-commands)

[Read this section](./cli-operations#build-history-commands-—-epic-feature-lane-and-history-export-commands), including [confirming unconfirmed classifications](./build-history-commands#review-unconfirmed-classifications).

## Dashboard page commands

[Read this section](./cli-operations#dashboard-page-commands).

### Output contract

[Read this section](./cli-operations#output-contract).

## Workflows

Inspect and start [workflows](../concepts/workflows) on the running daemon using JSON output.

| Command | Behavior | Example |
| --- | --- | --- |
| `aiur workflows list` | List validated workflow types. | `aiur workflows list` |
| `aiur workflows instances` | List workflow instances with their current stages. | `aiur workflows instances` |
| `aiur workflows start <type> <ticket-id> [--skip <stages>] [--review final\|stages]` | Start a workflow on an existing ticket, skipping optional stages listed with commas. `--review final` lets the Executor judge earlier product gates; the default `stages` keeps every gate with the requester. | `aiur workflows start request-ladder 123 --review final` |
| `aiur workflows show <ticket-id>` | Inspect the pinned definition and stage history. | `aiur workflows show 123` |

## Experiments

[Read this section](./cli-operations#experiments).

## Decisions, Executor events, and findings

[Read this section](./cli-decisions#decisions-executor-events-and-findings).

### `executor-wait` outcomes

[Read this section](./cli-decisions#executor-wait-outcomes).

### Wake ledger bound and lease TTL

[Read this section](./cli-decisions#wake-ledger-bound-and-lease-ttl).

### Executor roster states

[Read this section](./cli-decisions#executor-roster-states).

## Operational facts that change an incident response

[Read this section](./cli-operations#operational-facts-that-change-an-incident-response).

## `aiurdev`, for developing Aiur itself

[Read this section](./cli-development#aiurdev-for-developing-aiur-itself).

### Which checkout `aiurdev` targets

[Read this section](./cli-development#which-checkout-aiurdev-targets).

### aiur queue

[Read this section](./cli-operations#aiur-queue).

## `pr merge`

[Read this section](./cli-operations#pr-merge).

## Offline experiment statistics

[Read this section](./cli-operations#offline-experiment-statistics).

## Voice transcripts

| Command | Behavior | Example |
| --- | --- | --- |
| `aiur voice transcripts [<conversation_id>] [--target <ticket>\|executor] [--limit N] [--json]` | List voice sessions or show a complete transcript in file order. | `aiur voice transcripts --target executor --json` |
| `aiur voice transcripts <conversation_id> --delete --confirm <conversation_id>` | Delete a whole ended session after confirming its id. | `aiur voice transcripts vc_aaaaaaaaaaaaaaaaaaaaaa --delete --confirm vc_aaaaaaaaaaaaaaaaaaaaaa` |

Requires a running daemon, including headless runs without a dashboard. Listing defaults
to 100 sessions (maximum 100); `--target` filters by ticket id or `executor`.

Rows show id, target, local start time, duration, end reason, user turns and draft counts
(sent/proposed/discarded/stale). Open sessions have unknown duration and end reason.

An empty list prints “No voice conversations recorded.” and exits successfully.

Pass a `vc_` conversation id to show all turns, context with observation age at recording,
tool calls, drafts and delivery outcomes in stored order. Embedded line breaks are escaped.

`--target` and `--limit` apply
only to listing. An unknown id exits 1 with “No such conversation”.

A torn final record
is omitted and reported as “(last record incomplete)”; invalid interior records are reported
by line number.

`--json` returns index records for a list and raw complete records for a
single conversation, without human-readable warnings. No summaries are generated.
