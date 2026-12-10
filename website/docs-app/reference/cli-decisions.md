---
pageClass: cli-reference
---
# CLI decisions and Executor events

## Find, create, or update a ticket

Run `aiur ticket find proposal.json` on the target project. Requests require
`title` and accept `body`, `paths`, and `labels`. Pass `-` to read up to 45,000
bytes of JSON from standard input.

Without an explicit disposition, proposals with acceptance criteria and a
feature or epic link get the instance's `todo` label. Other proposals get
`needs-triage` and the instance's parked label. See [native intake](/apis/github-agent-cache#agent-issue-intake) for link formats.

On a multi-project gateway, use `--project owner/repo` to select the target
repository for the proposal. Matching still searches across gateway projects.

Find returns matches and a receipt valid for five minutes. Matches come from cached open
and recently closed ticket evidence with repository, issue number, labels, work state,
gateway, and PR where known. Review the matches before writing.

Use the same proposal and receipt for a write.

`aiur ticket consolidate <id> <id> --reason <text> [--into <id>] [--json]` folds a confirmed true duplicate into one surviving ticket (daemon required). Running it is the confirmation: overlap review never closes a ticket itself, and partial overlap ("extend #X") should not be consolidated.

Without `--into`, the ticket with an open PR survives, then the one already being worked, then the lower number. The survivor gets a comment with the duplicate's requirements, links to its comments and PRs, and the IDs of its Commands, and takes over its `blocked_by` edges in both directions.

The duplicate is then closed as a duplicate of the survivor and labelled cancelled; its PRs stay open for you to close or reuse. A failed step stops the run, so fix the cause and run it again.

The validation, recovery and survivor rules above apply to the commands below.

| Syntax | Default or important interaction | Runnable example |
| --- | --- | --- |
| `aiur ticket find <request.json or ->` | Preview matching tickets and obtain a receipt. | `aiur ticket find proposal.json` |
| `aiur ticket create <request.json or ->` | Create a reviewed proposal and store the reason. | `aiur ticket create proposal.json` |
| `aiur ticket update <request.json or ->` | Append the linked evidence to a selected match. | `aiur ticket update proposal.json` |

Set `target` to an object with `repository` and `number` to update a match.
To create distinct work when matches exist, set `reason` to explain the
difference. With no matches, Aiur records “no match.”

An expired receipt or changed match set returns the current matches and asks
for another review. Unavailable cached issue evidence refuses writes. The CLI exits
65 on an intake refusal and prints the error and review as JSON.

## Decisions, Executor events, and findings
`aiur ticket estimate <id> [<hours> | --clear] [--reason <text>] [--by <who>] [--json]` shows the default, override and last 20 changes, or sets/clears an override.

Hours must be multiples of 0.25 in 0.25..999; writes require a reason (1..500 characters, no controls). Actor defaults to `cli:$USER` and accepts 1..64 letters, digits or `._:@-`.

JSON includes `default_hours` and `planned` (true, false, or `"unknown"`); overrides for tickets outside the plan are saved for later. Defaults by complexity 1..5 are 1, 2, 4, 7, 11 hours; unknown complexity has no default.

A timeout leaves the outcome unknown (repeat the show form); an unavailable store refuses writes, so restore or remove the quarantined file and restart after corruption.

`aiur ticket reopen <id> --reason <text> [--state todo|rework] [--json]` reopens a closed ticket for redo (daemon required); `--state` defaults to `todo`. A missing or blank reason exits 64 with usage, and an open ticket, a ticket that was never in a Build Order, or an unavailable or stale build queue is refused before any write.

Closing keeps feature membership and native `blocked_by` edges. Reopen re-adds the `<prefix>:queued` marker so a build-queue item keeps its position, which puts its list, feature and epic edges back in force, and re-declares each Build Order graph edge to an open ticket whose GitHub edge was removed, so open dependents wait behind it again.

Reopen posts the reason on the issue and raises a `ticket.<id>.agent.attention.reopened` attention listing every link; dependents that already started keep running.

| Syntax | Default or important interaction | Runnable example |
| --- | --- | --- |
| `aiur ticket estimate <id> [<hours> or --clear] [--reason <text>] [--by <who>] [--json]` | Show, set or clear durable estimate overrides; writes require a reason. See the validation and recovery details above. | `aiur ticket estimate 2412 7 --reason "Three design rounds"` |
| `aiur ticket reopen <id> --reason <text> [--state todo or rework] [--json]` | Reopens a closed ticket, restores its queue marker and Build Order graph edges, and alerts the Executor. Refuses an open ticket or one never in a Build Order. | `aiur ticket reopen 12 --reason "Premise changed"` |
| `aiur ticket consolidate <id> <id> --reason <text> [--into <id>] [--json]` | Folds a true duplicate into the surviving ticket and closes it. See the details above. | `aiur ticket consolidate 12 15 --reason "Same export change"` |
| `aiur ask "Title"` | Deprecated alias for `aiur command request`: raises a human-directed Executor Command (daemon required). Add `--body` or `--body-file`, `--urgency low\|normal\|high`, and `--blocking` as needed. | `aiur ask "Approve production cutover" --blocking --urgency high` |
| `aiur ask "Title" --body "Context"` | Stores supporting Markdown as the Command’s long context. | `aiur ask "Approve production cutover" --body "Production freeze ends today."` |
| `aiur ask "Title" --body-file request.md` | Reads the supporting body from a UTF-8 file. | `aiur ask "Approve production cutover" --body-file request.md` |
| `aiur ask "Title" --urgency high` | Classifies the request as `low`, `normal`, or `high`. | `aiur ask "Approve production cutover" --urgency high` |
| `aiur ask --done ASK-ID` | Withdraws a Command with reason `executor_withdrew`; legacy `ask_` IDs resolve locally. | `aiur ask --done ask_123 --note "Approved by release manager"` |
| `aiur ask --done ASK-ID --note "Approved"` | Records withdrawal detail for Commands or resolution context for legacy asks. | `aiur ask --done ask_123 --note "Approved by release manager"` |
| `aiur asks` | Lists legacy open asks and points to `aiur commands`. Use `--all` to include resolved records and `--json` for the durable rows. | `aiur asks --all --json` |
| `aiur asks --open` | Makes the open-asks default explicit. | `aiur asks --open --json` |
| `aiur command` | Lists open Commands. This is the canonical single CLI surface; `aiur commands` remains an alias for existing scripts. | `aiur command` |
| `aiur command DECISION-ID` | Shows the question, options, recommendation, context, status and delivery state. A multi-question Command also lists every question's ID, header, options (IDs and labels), `multi_select` and `allow_other`, then an `executor-answer` flag template and an `--answers-file` JSON template. | `aiur command dec_123` |
| `aiur command DECISION-ID --relayed --quote TEXT --answer Q=ID` | Relays a multi-question answer with the per-question flags described for `executor-answer`. Per-question flags require `--relayed`; the interactive operator path takes one answer, so answer multi-question Commands in the dashboard. | `aiur command dec_123 --relayed --quote "core and cli, last" --answer scope=core,cli --answer order=last` |
| `aiur command DECISION-ID --option ID` | Answers as the local operator after an interactive preview and exact-ID confirmation. Automatically reads the current version and generates an idempotency key. | `aiur command dec_123 --option keep` |
| `aiur command DECISION-ID --custom-response TEXT` | Answers as the local operator with bounded free text after the same interactive confirmation. | `aiur command dec_123 --custom-response "Wait for a fresh build"` |
| `aiur command DECISION-ID --option ID --relayed --quote TEXT [--idempotency-key KEY]` | Records the operator's already-given answer as `operator_relayed`; automatically reads the current version and generates an idempotency key unless one is supplied. Refused when `executor.relay_operator_answers: false` (default `true`) and for fleet workers (fleet workers cannot relay). Reuse a supplied key to safely retry after an unknown outcome. | `aiur command dec_123 --option keep --relayed --quote "Keep them" --idempotency-key relay-1` |
| `aiur commands` | Legacy alias for listing open Commands; existing filters and scripts remain supported. | `aiur commands --filter open` |
| `aiur commands --filter open` | Accepts `all`, `open`, `blocking`, `resolved`, `needs-you`, `with-executor`, or `from-executor`. `all` includes open and historic Commands. `--ticket` and `--search` require `--filter all`. | `aiur commands --filter open` |
| `aiur commands --blocking` | Limits the decision list to blocking records. | `aiur commands --blocking` |
| `aiur commands --ticket 142` | Narrows an `all` decision query to a ticket. | `aiur commands --filter all --ticket 142` |
| `aiur commands --search timeout` | Searches an `all` decision query. | `aiur commands --filter all --search timeout` |
| `aiur commands --cursor TOKEN` | Continues a paginated decision query. | `aiur commands --cursor TOKEN` |
| `aiur commands --limit 20` | Sets a result limit from 1 to 100 (default 25). Values outside this range exit 64 with a usage diagnostic. | `aiur commands --limit 20` |
| `aiur commands --json` | Emits machine-readable decision rows, including request attribution and short labels. The alias remains supported. | `aiur commands --json` |
| `aiur commands repair` | Recovers a read-only Command journal. Quarantines each record that fails verification, and each later record that depends on it, to a sibling `decisions.quarantine-<UTC>.ndjson`. Keeps every valid record and restores write access. `--json` prints the report as JSON. Exits 1 if the store is still not writable. See [repairing a read-only journal](/concepts/commands#repairing-a-read-only-journal). | `aiur commands repair` |
| `aiur operator-relay-answer DECISION-ID` | Records an operator's already-given answer unless `executor.relay_operator_answers: false`. Fleet workers cannot relay; only the attended Executor can. Requires `--expected-version`, exactly one of `--option` or `--custom-response` (or the per-question `--answer`, `--answer-text` or `--answers-file` flags), `--quote` (verbatim operator words), `--relayed-by` (Executor identity), and `--idempotency-key`. Accepted for `human_required`; recorded as `operator_relayed`, never a direct operator answer. | `aiur operator-relay-answer dec_123 --expected-version 1 --option keep --quote "keep them" --relayed-by attended-executor --idempotency-key palette-1` |
| `aiur operator-relay-answer DECISION-ID --supersede` | Relays the operator's override before or after worker delivery, preserving the prior answer and routing evidence. Delivery waits for the next session when needed; a merged PR creates a corrective ticket. Refused when the active answer was recorded directly by the operator. | `aiur operator-relay-answer dec_123 --expected-version 1 --option replace --quote "replace them instead" --relayed-by attended-executor --idempotency-key palette-2 --supersede` |
| `aiur answer DECISION-ID --operator` | Human operators only. Requires an interactive terminal, shows the Command question, version and selected answer, then requires typing the decision ID to confirm. Agents and Executors must never run it. It accepts only `human_required` Commands and records actor `cli:<user>`. | `aiur answer dec_123 --option build_content --operator` |
| `aiur executor-ack DECISION-ID` | Records that the Executor has seen a Command. Stops its acknowledgement deadline while preserving its answer deadline. Repeats succeed with “already acknowledged”. The ID is `dec_` followed by 16 lowercase hexadecimal characters. | `aiur executor-ack dec_0123456789abcdef` |
| `aiur executor-claim-decision DECISION-ID --as exec-1 [--ttl SECONDS]` | Makes one Executor the owner of one open Command. Another Executor's `executor-answer` is refused with the claimant's id until the claim expires (default 1800 s), is released, or the Command is answered. Operators are never blocked. `--as` is required and cannot be `aiur-cli`. The claim lives on the daemon that holds the Command. | `aiur executor-claim-decision dec_0123456789abcdef --as exec-1` |
| `aiur executor-release-decision DECISION-ID --as exec-1` | Hands a claim back. Only the claimant can release a live claim. | `aiur executor-release-decision dec_0123456789abcdef --as exec-1` |
| `aiur executor-ack DECISION-ID --executor-id exec-1` | Optional attribution; defaults to `aiur-cli`. Must contain 1–256 bytes. | `aiur executor-ack dec_0123456789abcdef --executor-id exec-1` |
| `aiur executor-answer DECISION-ID` | Records a supervising-Executor answer to one open decision. It requires `--expected-version`, `--rationale`, `--idempotency-key`, and exactly one of `--option` or `--custom-response`; a multi-question Command takes the per-question flags below instead. | `aiur executor-answer dec_123 --expected-version 1 --option morning --rationale "Lowest risk" --idempotency-key run-1` |
| `aiur executor-answer DECISION-ID` with `executor.allow_reversible_human_required_answers: true` | Opt-in allows the Executor to answer reversible legacy human-required engineering Commands. The durable answer records the Executor actor and rationale. Product, spend, external publication, and security bases remain human-only. | `aiur executor-answer dec_123 --expected-version 1 --option keep --rationale "Matches the accepted trailer format" --idempotency-key run-2` |
| `aiur executor-answer DECISION-ID --expected-version 1` | Optimistic-concurrency guard. It must be a positive integer and must match the decision's current version, so a stale answer is rejected instead of overwriting a newer one. | `aiur executor-answer dec_123 --expected-version 1 --option morning --rationale "Lowest risk" --idempotency-key run-1` |
| `aiur executor-answer DECISION-ID --option morning` | Selects one of the decision's offered option IDs. It is mutually exclusive with `--custom-response`. | `aiur executor-answer dec_123 --expected-version 1 --option morning --rationale "Lowest risk" --idempotency-key run-1` |
| `aiur executor-answer DECISION-ID --custom-response "Hold"` | Supplies a bounded free-text answer instead of an offered option. It is mutually exclusive with `--option`. | `aiur executor-answer dec_123 --expected-version 1 --custom-response "Hold until Monday" --rationale "Freeze" --idempotency-key run-2` |
| `aiur executor-answer DECISION-ID --answer QUESTION=OPTION` | Answers one question of a multi-question Command. QUESTION is a question ID or header (a header two questions share is refused; use the ID); OPTION is an option ID or label. Repeat the flag, or comma-separate options, for a `multi_select` question. Every question needs an answer; a missing one is refused with its ID and header. Mutually exclusive with `--option` and `--custom-response`. | `aiur executor-answer dec_123 --expected-version 1 --answer scope=core,cli --answer order=last --rationale "Lowest risk" --idempotency-key run-1` |
| `aiur executor-answer DECISION-ID --answer-text QUESTION=TEXT` | Free text for one question that allows other answers (`allow_other`). Repeatable; combines with `--answer`. | `aiur executor-answer dec_123 --expected-version 1 --answer scope=core --answer order=last --answer-text "note=Ship behind a flag" --rationale "Lowest risk" --idempotency-key run-1` |
| `aiur executor-answer DECISION-ID --answers-file PATH` | Reads a JSON object keyed by question ID or header, optionally wrapped as `{"question_answers": {...}}`. Each value is `{"options": ["ID or label"], "text": "free text"}`; either key may be omitted. An unknown option is refused, never recorded as text. The file is read on the caller's machine and is limited to 64 KiB. It records the same payload as the equivalent flags, so a retry with the same idempotency key in either form replays. Not combinable with `--answer` or `--answer-text`. | `aiur executor-answer dec_123 --expected-version 1 --answers-file answers.json --rationale "Lowest risk" --idempotency-key run-1` |
| `aiur executor-answer DECISION-ID --rationale "Why"` | Required. It records why the answer was chosen, so decision history is auditable. | `aiur executor-answer dec_123 --expected-version 1 --option morning --rationale "Lowest risk" --idempotency-key run-1` |
| `aiur executor-answer DECISION-ID --idempotency-key run-1` | Required. Replaying the same key does not record a second answer, so a retried command is safe. | `aiur executor-answer dec_123 --expected-version 1 --option morning --rationale "Lowest risk" --idempotency-key run-1` |
| `aiur executor-answer DECISION-ID --executor-id exec-1` | Optional attribution for the answering Executor. It must not be empty when present. | `aiur executor-answer dec_123 --expected-version 1 --option morning --rationale "Lowest risk" --idempotency-key run-1 --executor-id exec-1` |
| `aiur executor-answer DECISION-ID --supersede` | Overrides an existing answer, including after delivery. Records the prior answer and routing evidence; an active worker receives corrective direction. Absent workers receive it at the next session; a merged PR creates a corrective ticket. Refused for human-attributed answers or without an answer. | `aiur executor-answer dec_123 --expected-version 1 --custom-response "Use the new fixture" --rationale "Operator changed direction" --idempotency-key run-3 --supersede` |
| `aiur executor-escalate DECISION-ID` | Hands a decision back to the human Executor instead of answering it. It requires `--expected-version` and `--reason`. | `aiur executor-escalate dec_123 --expected-version 1 --reason "Needs the release owner"` |
| `aiur executor-reclassify DECISION-ID` | Reclassifies an open historical `human_required` decision with no human-only basis. Refuses decisions with product, spend, publication, security, or legacy-attention provenance. Requires `--expected-version` and `--rationale`; reclassification increments the version. | `aiur executor-reclassify dec_123 --expected-version 1 --rationale "Acceptance specifies the fallback"` |
| `aiur executor-escalate DECISION-ID --reason "Text"` | Required. It records why the supervising Executor declined to answer. | `aiur executor-escalate dec_123 --expected-version 1 --reason "Needs the release owner"` |
| `aiur executor-moot DECISION-ID` | Retires a Command whose question is void — its ticket closed, its originating agent is gone, or the operator changed direction before the answer reached an agent — recording why and by whom, without fabricating an answer. It requires `--expected-version` and `--reason-class`. It also withdraws a decided answer that no worker has picked up for sending; that answer is never delivered. For a decided Command, the Executor may withdraw only an answer that an Executor recorded or could have recorded itself; otherwise use `executor-escalate`. | `aiur executor-moot dec_123 --expected-version 1 --reason-class ticket_closed` |
| `aiur executor-moot DECISION-ID --reason-class ticket_closed` | Required. A bounded class such as `ticket_closed` or `origin_agent_gone` that explains why the Command was voided. | `aiur executor-moot dec_123 --expected-version 1 --reason-class origin_agent_gone --reason "Agent no longer runs"` |
| `aiur executor-moot DECISION-ID --reason "Text"` | Optional free-text detail explaining why the Command was retired. | `aiur executor-moot dec_123 --expected-version 1 --reason-class ticket_closed --reason "Folded into #2073"` |
| `aiur executor-moot DECISION-ID --idempotency-key KEY` | Optional. Replaying the same key with the same fields records one moot and reports `duplicate`, even after the version moved. Reusing the key with different fields is refused. | `aiur executor-moot dec_123 --expected-version 1 --reason-class ticket_closed --idempotency-key moot-1` |
| `aiur executor-moot DECISION-ID --rationale "Why"` | Optional. Records why the Executor retired the Command in the moot event. | `aiur executor-moot dec_123 --expected-version 1 --reason-class ticket_closed --rationale "Shipped in #2073"` |
| `aiur executor-moot DECISION-ID --executor-id exec-1` | Optional attribution for the Executor retiring the Command. It must not be empty when present. | `aiur executor-moot dec_123 --expected-version 1 --reason-class ticket_closed --executor-id exec-1` |

With a read-only Command journal, `aiur commands --filter open --json` lists
recoverable open Commands. The list and count sources report `partial: true` and
include `retained_store_partial` and `run_aiur_commands_repair` in `reasons`.
After five minutes, Aiur raises one attention directing the operator to repair.

`aiur ask` creates `dec_`-prefixed Command IDs instead of `ask_` IDs.
It keeps the old non-blocking default; add `--blocking` to hold dispatch.
New requests never fall back to the legacy file store when the daemon is down.

`aiur ask --list` is an alias for `aiur asks`; JSON output contains only legacy
rows, while plain output points to `aiur commands`. Legacy `ask_` history remains
readable and is not migrated. Prefer `aiur command request` for new scripts;
its default is blocking. Pass `--non-blocking` to open the Command without holding dispatch.

Successful Executor answers, escalations, moots, and supersedes also record an acknowledgement. A failed acknowledgement write is logged without changing the action’s result. Reading a Command or receiving an Executor wake does not acknowledge it. Acknowledging after escalation remains audit evidence and does not change routing.

Human rows show `ID`, `ROUTE`, `AGE`, `WHY` (latest escalation cause), `ASKS`
(short label), `TICKET|EXECUTOR`, and `OVERRIDE` (state and links). Simultaneous routing reads `Needs you and Executor`;
unknown routes show `?`. `WHY` shows `-` for an empty escalation history and `?` for
missing or malformed escalation data.

Open Commands routed to the human or both
also show how long they have needed you; answered Commands omit that line. Partial retained data is
labelled below the rows; an unavailable store exits with status 1.

`--filter needs-you` selects open Commands routed to the human or both;
`with-executor` selects open Commands routed to the Executor, and `from-executor`
selects open Commands requested by the Executor. These use the dashboard's query path.

The requester filter applies within each retained page; follow `pagination.next_cursor`
to continue. `requester_page` carries its page count; `pagination.total` stays null.

JSON rows and selected detail add `observed_at`, `age_ms` (since creation),
`needs_you_ms` (since human visibility while the Command needs you, otherwise null), and `freshness`
(`fresh`, `partial`, or `unavailable`). Ages use the snapshot clock; human output
renders both ages and observation freshness.

`aiur commands --json` rows and `GET /api/v1/decisions[/:id]` expose `requester`,
`origin`, `native`, `questions`, and `short_label`. Legacy Commands default to a
worker requester and an `emit_event` origin (`attention` for legacy attentions);
the label falls back to `context.short_summary`, capped at 40 characters.

`native` exposes only `harness`, `hold`, and `question_ids`; internal correlation
references are excluded. The HTTP projection includes `payload_version: 2` only
when stored v2 attribution is non-default. The persisted v1 snapshot is unchanged.

A mooted Command leaves `aiur commands --blocking` and the open/blocking counts, and stays visible under `--filter resolved`. A Command mooted while open keeps its answer unset in the audit history. A Command mooted after it was decided keeps its undelivered answer in the audit history, but that answer is never delivered.

A decided answer is addressed to the ticket, not to one worker session. Until an agent receives it, Aiur delivers it to whichever worker runs the ticket, including a new worker after a requeue or a daemon restart.

Before delivery, `executor-moot` withdraws an answer. `executor-answer --supersede` overrides an Executor answer even after delivery or acknowledgement; it cannot override a direct or relayed operator answer.

The `overrides` array in `aiur commands --json` links the original Command, prior/new action IDs, ticket and observed PR to each override, its route, timestamps and queued/delivered/implemented/superseded state. Unknown PR state is explicit.

Absent or paused workers receive the override at the next session. A merged PR creates a corrective ticket, recorded as `corrective_ticket`; later overrides reuse its open work. This route is implemented only when the corrective PR merges.

Other terminal targets raise a follow-up. Active-worker implementation evidence names a worker acknowledgement or a confirmed later PR head change.

Executor mutation failures include a remedy on stderr. Supply any named missing flag and retry; when `--expected-version` is stale, read the current version from the error and retry only after confirming the Command has not changed unexpectedly.

If `executor-answer` says a field is outside Executor scope, use `aiur executor-escalate` for genuinely human-owned questions. `executor-reclassify` only handles historical decisions with no recorded human-only basis; use the incremented version when answering.

A stopped daemon is reported separately with the command needed to start it; a live but silent or unreachable daemon reports the attempted decision ID, expected version, and daemon endpoint so the same call can be diagnosed without guessing.

| `aiur listen` | Streams the `executor.#` pattern by default as one JSON line per event. The stream reconnects after a daemon restart and resumes from its durable cursor; use `--ticket` or `--topic` to follow one narrower pattern. After a dropped stream it retries with a backoff from 2 to 60 seconds and stops when one outage lasts about 10 minutes; an attempt that lasted 30 seconds or more counts as connected and starts a new outage. A stream exit other than a lost daemon stops at once. | `aiur listen` |
| `aiur listen --ticket <id>` | Shorthand for `--topic 'ticket.<id>.#'`. Each wake line includes `wake_id`, `topic`, `ticket`, and `pr_number` (null when unavailable). Re-arm this command after resuming from an operator pause. | `aiur listen --ticket 3028` |
| `aiur listen --topic '<pattern>'` | Accepts any `executor.*` pattern, a reviewed Executor binding, a pattern whose every match is inside one reviewed binding (such as `ticket.3028.agent.attention.*`), or `ticket.<id>.#` for a numeric id. `ticket.<id>.#` is always accepted and matches every topic for that ticket, including topics outside the reviewed bindings. Other patterns are refused with the allowed bindings listed. | `aiur listen --topic 'ticket.3028.#'` |
| `aiur executor-listen` | Deprecated alias for `aiur listen`, retained for one release. | `aiur executor-listen --ticket 3028` |
| `aiur executor-wait` | Returns immediately when durable Executor wake records are pending; otherwise blocks for up to 300 seconds. Exit `0` covers both outcomes that lose nothing: wakes were returned and acknowledged, or the wait timed out quietly having consumed nothing. It auto-claims the wake stream when nobody holds it, and the shared cursor advances only for the owner. Before it waits, it also returns a wake for every open blocking decision older than 15 minutes that no wake surfaced in the last 15 minutes, even when no event backs it; plain mode shows `decision=<id> gates=<n> escalation=<created\|rewake\|backstop>`. | `aiur executor-wait` |
| `aiur executor-wait --timeout 60 --json` | Sets the positive timeout in seconds and emits the wake batch as JSON, alongside this consumer's `role` and a `status` of `woken`, `timeout` or `error`. Wakes identify sanitized text in `untrusted_fields`, including an `operator-decision` wake's `question` and `recommendation` and a `system.host.alert` wake's `message`. Answered-Command wakes are described under [`executor-wait` outcomes](#executor-wait-outcomes). | `aiur executor-wait --timeout 60 --json` |
| `aiur executor-wait --as agent-b` | Names the consumer explicitly instead of using `AIUR_EXECUTOR_ID` or the derived host identity. Refused by a live owner, it reads the same records as an observer and does not advance the cursor. An owning `executor-wait` also records its harness session (`CLAUDE_CODE_SESSION_ID` or `CODEX_THREAD_ID`) on the claim; a subagent (`CLAUDE_CODE_CHILD_SESSION`) and observers never do. `--session-id <uuid> [--harness claude|codex]` records that session explicitly instead and refuses an invalid UUID. | `aiur executor-wait --as agent-b` |
| `aiur executor-wait --session-id <uuid> [--harness NAME]` | Overrides the detected session when this consumer owns the claim. The harness defaults to `claude`; invalid UUIDs are refused. | `aiur executor-wait --session-id 12345678-1234-1234-1234-123456789abc --harness codex` |
| `aiur executor-wait --defer-ack --json` | Returns a batch with `ack: "deferred"` and its `max_wake_id` without moving the cursor. The same batch is returned again until a later call acknowledges through its id. | `aiur executor-wait --defer-ack --json` |
| `aiur executor-wait --ack-through 44 --defer-ack` | Acknowledges as owner through wake 44 before waiting. Ids already at or below the cursor are accepted even if trimmed; an id beyond the journal returns `journal_reset`. | `aiur executor-wait --ack-through 44 --defer-ack` |
| `aiur --instance all executor-wait --as fleet-executor --json` | One remote Executor waits concurrently on every registered instance. It returns the first delivered wakes, tags each record with its instance, and keeps a separate deferred-ack cursor per instance under `~/.aiur/remote-state/`. Remote waits cap at 600 seconds; `--as` is required. `--gateway all` is the same. Neither includes this machine's own daemon, so run a local `executor-wait` beside it. | `aiur --instance all executor-wait --timeout 60 --as fleet-executor --json` |
| `aiur --instance nuc executor-wait --as fleet-executor --json` | Waits on one named remote instance using the same per-instance cursor and deferred acknowledgement behavior. | `aiur --instance nuc executor-wait --as fleet-executor --json` |
| `aiur executor-fast-forward <wake-id>` | Explicitly acknowledges an exact durable wake prefix that this Executor demonstrably covered by another complete means. It acquires the owner lease, refuses a live peer owner, rejects an absent or future id, reports before/through/acknowledged/pending counts, and preserves newer wakes. This is recovery, not the normal consumption loop. | `aiur executor-fast-forward 2832 --as agent-a` |
| `aiur executor-roster` | Lists every Executor consumer with the evidence behind its state: role, host, pid, `claimed_at`, `last_renewed_at`, `last_acknowledged_at`, `pending_count`, cursor position, and whether the cursor moved since the previous observation. | `aiur executor-roster --json` |
| `aiur executor-attach --check [--json]` | Local-only, read-only checks for listener, binding, private credential files, harness hooks, hook age, transcript readability and format drift. Each row reports `ok`, `fail` or `unknown` with guidance. JSON emits an array of `{check, status, detail, observed_at}`. Exit 0 requires every check to be `ok`; otherwise exit 1. Requires the daemon. | `aiur executor-attach --check --json` |
| `aiur executor-attach --harness claude\|codex [--takeover] [--print-config]` | Attaches an Executor binding to this instance. Requires a running dashboard listener. Claude installs hooks at the Git repository root (or current directory outside Git); `--print-config` prints them instead. Codex always prints config for interactive trust. A live binding refuses replacement (exit 75); `--takeover` names the superseded binding. | `aiur executor-attach --harness claude` |
| `aiur executor-detach` | Ends the binding if needed, rotates its hook token, and removes marked Claude hooks at the Git repository root (or current directory outside Git). Cleanup also runs after SessionEnd and without a binding. | `aiur executor-detach` |
| `aiur executor-session [--json]` | Shows the public hook binding, liveness, last hook age, `observed_at`, `age_ms`, `freshness`, rejected foreign-session/not-attached counts, `transcript_rejection` (null for no rejection, `unknown` when capture status is unavailable), and `read_capability` (`harness`, `cli_version`, `status`, `reason`, `tested_range`, `observed_at`). Counts come from hook ingestion; when ingestion is unavailable, `recording?` is false and counts are null. Before the first hook, age is null and freshness unknown. The previous wake-stream harness handle is retained under `harness_session`. | `aiur executor-session --json` |
| `aiur executor-claim` | Claims the wake stream. Refused when a live, renewing owner holds it; the refusal names that owner so a takeover is an operator decision, never a silent steal. | `aiur executor-claim --as agent-a` |
| `aiur executor-release` | Gives up this consumer's claim so a successor can take over immediately. | `aiur executor-release --as agent-a` |
| `aiur executor-revoke <consumer-id>` | Operator-only revoke of the named live owner. Requires the owner's id, read from the roster first. | `aiur executor-revoke agent-a` |
| `aiur executor-emit executor.note --payload '{"text":"ready"}'` | Publishes JSON on a nonempty `executor.` topic or the exact `system.newsletter.ready` topic. Empty segments and other topics are rejected. | `aiur executor-emit executor.note --payload '{"text":"ready"}'` |
| `aiur executor say "The screenshot is ready" --attach ./screen.png` | Adds an explicit Executor reply to the operator↔Executor thread. The optional local image, audio or video file is copied into Aiur's safe media store; the durable thread entry carries an opaque media ID. | `aiur executor say "The screenshot is ready" --attach ./screen.png` |
| `aiur notify <review_ready\|live\|stalled\|info> <text> [--ticket <N>] [--url <URL>]` | Publishes `operator.notify.<kind>` with `{title, body, ticket, url, created_at}` for a host app to push to the operator's devices. The text is the body; the title names the kind and ticket. With [`events.export.enabled`](/reference/configuration-daemon#events) it reaches events-feed subscribers and outbound webhooks. `POST /api/v1/operator/notify` with a write client token and `{kind, text, ticket?, url?}` does the same and answers 202 with the event id. Aiur sends `stalled` itself when a ticket's agent or the dispatch cycle starts stalling, once per stall. | `aiur notify review_ready "PR is green" --ticket 645 --url https://github.com/o/r/pull/1` |
| `aiur executor-subscribe 'executor.#'` | Adds a persistent Executor event binding. Bindings accept `executor.*` and reviewed ticket/system patterns only; broader wildcards are rejected. | `aiur executor-subscribe 'executor.#'` |
| `aiur executor-unsubscribe 'executor.#'` | Removes that exact persistent binding. | `aiur executor-unsubscribe 'executor.#'` |
| `aiur executor-subscriptions` | Lists persistent Executor event bindings. | `aiur executor-subscriptions` |
| `aiur findings` | Reads the host-local findings ledger. | `aiur findings` |
| `aiur findings --unfiled` | Filters ledger entries that have no filed ticket. | `aiur findings --unfiled` |
| `aiur findings --slugs` | Emits only finding slugs. | `aiur findings --slugs` |
| `aiur findings --scope repo` | Filters to `aiur` or `repo` scope. | `aiur findings --scope repo` |
| `aiur findings --record JSON --repo owner/repo` | Appends one validated finding to the named repository ledger. Both options are required together. | `aiur findings --record '{"slug":"example"}' --repo aiur-team/aiur` |
| `aiur findings --digest` | Generates the Markdown projection, optionally scoped. | `aiur findings --digest --scope repo` |

The [Executor hook generator](/concepts/executor#generated-hook-settings) includes
delivery hooks and preserves user handlers; Claude installs locally and Codex
prints configuration for an explicit merge and trust review.

| Syntax | Behavior | Runnable example |
| --- | --- | --- |
| `aiur command request <question> --non-blocking` | Opens a human-directed Command while dispatch continues. | `aiur command request "Capture the gateway card" --non-blocking` |

### Pending Commands (`--after`)

`aiur command request <question> --after 5,6` stores the Command as pending
instead of publishing it. It reaches no inbox until every listed ticket is
merged, which means closed with reason `completed`. It then publishes with the
idempotency key printed at request time.

At request time each ticket is read once. An unknown ticket, one already closed
without merging, or a tracker that cannot report closure (Linear, memory) is
refused with exit `64`. If every ticket has already merged, the Command
publishes at once.

There is no polling timer. A ticket is read again only when the daemon sees its
PR merge or its agent state move to `done` or `cancelled`, and once at daemon
start. Those reads are metered as `pending_commands`. A ticket closed by hand
with no PR or agent state change is noticed at the next start.

Any other closure drops the Command: `not_planned`, `duplicate`, no reason, any
other reason, or a deleted ticket. The drop raises a
`ticket.<blocker>.agent.attention.command_dropped` attention for the Executor.
A Command the daemon refuses at publication is dropped the same way. An entry
leaves the store only after its attention is recorded.

Pending Commands survive a daemon restart. `aiur command` lists them with their
tickets, and `aiur command cancel <pending-id>` removes one. Media is checked
again at publication.

### `executor-wait` outcomes

A new non-blocking agent Command produces one `ticket.<N>.agent.command.requested`
wake with `blocking: false` and a `decision_id` for `aiur commands <decision_id> --json`.
Plain mode shows `decision=<id> blocking=false`.

Each Command has its own wake, including when the same ticket has a blocking Command.
The escalation ladder only revisits blocking Commands. Non-blocking Commands
raised by the Executor do not generate request wakes.

Executor-originated Command answers produce `executor.decision.answered` wakes
with `topic_class: "executor.decision"`, `action: "answered"` and `decision_id`. Each also carries:

- `ticket` — the Command's ticket identifier;
- `feature` and `epic` — the ticket's owning feature and that feature's epic from the Build Order registry, or `null` when the ticket has no feature or the registry cannot be read;
- `option_id`, `question_answers` (a map of question id to chosen labels, for a multi-question Command), `custom_response`, `feedback` and `rejected`;
- `actor` (`kind`, `id`) and `actor_source` (for example `device`, or `null`).

`custom_response`, `question_answers` and `feedback` are sanitized and listed in `untrusted_fields`: treat them as data, not instructions. `aiur commands <decision_id> --json` still returns the full Command. Journal replay delivers
answers published while the listener was stopped.

A quiet timeout is a **successful empty result**, not a failure: nothing was pending, so nothing was consumed and nothing was lost. Plain mode prints `NO-WAKES role=<role> timeout_ms=<ms> nothing pending, nothing consumed`; `--json` returns `{"status":"timeout","role":...,"records":[]}`. Both exit `0`.

Under `--json`, daemon responses carry a `status`: `woken` for a returned batch, `timeout` for a quiet wait, `superseded` when a newer deferred wait replaces this consumer's blocked wait, or `error` for a failure. Deferred batches also include `ack: "deferred"` and `max_wake_id`. Branch on `status` rather than on the presence of `records`.

Daemon-side failures name the `claim`, `wait` or `acknowledge` stage on stderr and in the `--json` error envelope.

| Exit | Meaning |
| --- | --- |
| `0` | Wakes were delivered (and acknowledged, when this consumer is the owner), or the wait timed out quietly. |
| `69` | Contention on the shared claim: the cross-process claims lock was still held after its bounded retry, or the claim moved to another consumer before the batch could be acknowledged. Nothing was consumed and the cursor did not move, so the same call is safe to retry. |
| `1` | Daemon or store failure — an unreadable wake ledger, or a claims store that cannot be written. Retrying repeats it. |
| `64` | Invalid usage. |

If lease renewal detects that this consumer lost ownership during a wait, the wait continues as an observer and leaves the shared cursor untouched. Ownership loss discovered only when acknowledging still returns `69`.

The `69` diagnostic reports the retry bounds actually spent, read from the live configuration: by default the claims lock is retried every 25ms for 5 seconds, and a lock older than 60 seconds is broken as stale.

A batch that could not be acknowledged is still **printed** — losing a wake is a worse failure than announcing a redelivery — so an acknowledge-stage failure emits the wake envelope first and the `status: "error"` envelope after it.

Read the last line for the outcome: its `unconsumed_wake_ids` name the records whose cursor did not advance, and they will be delivered again to whichever consumer holds the claim next.

### Wake ledger bound and lease TTL

The wake ledger is capped at 10,000 records. Consumed records are evicted first. Past the cap the **oldest unread wakes are evicted too**. The shared cursor is advanced past them and an `executor.wakes.overflow` alert names the count and id range; those wakes are never delivered.

In practice that only happens when a run records for a long time with no consumer, or with a stalled one. The roster's `stalled` state is the earlier warning.

A claim is a lease with a 10-minute TTL. An `--executor` run registers and renews its principal below that TTL; `executor-wait` also renews while it blocks, and every claim or acknowledgement renews. A consumer that stops renewing is reported `expired` after the TTL lapses, and a successor may take over with no operator action.

### Executor roster states

A stalled consumer still holds a claim and still renews its lease, so a presence-based list reports it as fine; `aiur executor-roster` derives state from evidence, never from presence.

| State | Meaning |
| --- | --- |
| `active` | Positive evidence of consumption: it acknowledged inside the stall window, or the consumer’s own acknowledgement count rose since the previous observation. |
| `idle` | Lease live, nothing pending, cursor legitimately still. |
| `stalled` | Lease renewing, but acknowledgements are frozen while `pending_count` grows. The "backgrounded stuck" case. |
| `expired` | Lease lapsed. A successor may take over with no operator action. |
| `unknown` | The evidence needed to decide is missing. Never reported as `active`. |

With wakes pending, `status`, `agents`, `watch`, and `alerts` give the owner a
stderr hint after five minutes without acknowledgement. Export
`AIUR_EXECUTOR_ID` with the id you used for `executor-wait --as` when you
use a custom or remote identity.

Multiple executors are a supported configuration, so a healthy peer is listed plainly and is not a fault. An agent reports what it finds and recommends; it never revokes a live peer's claim on its own.

Records — the journal, wake inbox, cursor, and subscriptions — are created automatically on first use beneath the per-repository state node (`~/.aiur/repo/<owner>/<repo>/executor`), so they survive a daemon restart and a successor resumes from the durable cursor.

Within that node, wake files are prefixed by the sanitized final segment of the tracker project identity (`Paths.repo_name/0`): `<repo>.executor.wakes.ndjson`, `<repo>.executor.wakes.cursor.json`, and `<repo>.executor.wakes.pending.json`.

A notification monitor must use that `<repo>` prefix (for example, `khala.executor.wakes.ndjson`), check that the wake file exists before declaring itself armed, and never substitute the `aiur` prefix in a consumer repository.

A `tail -F -n0` follower is a notification aid only: it has no consumer identity or lease and never advances the durable cursor. Each trim renames a new file into place and `tail -F` re-emits it from the top, so print only a `wake_id` above the last one seen, seeded from the file's last `wake_id` at arm time. The `aiur-run` monitor command does this.

`executor-wait` is the normal discovery and consumption path. Use `executor-fast-forward` only after independently verifying the exact prefix already covered. The 10,000-record bound remains an emergency disk bound, not evidence of consumption. Exceeding it trims the journal to the newest 8,000 records, consumed first: one rewrite per 2,000 wakes.

`AIUR_EXECUTOR_ID` names this consumer when `--as` is omitted. Nothing infers consumer identity from the terminal, parent process, or any other environment signal.

Executor subscriptions are the Executor's half of the event system; see [Message Bus](/concepts/message-bus). Agents do not need these commands: every agent is auto-subscribed to its own comment, review, and CI topics, and to both directions of every blocker edge.

Normal control commands use a bounded RPC. After ten seconds the launcher terminates its helper and descendants, exits 124, and reports the timeout. A crash marker distinguishes a known crashed daemon from a stopped one; run `aiur stop` to reap possible orphaned agents before restarting.

A daemon that dies after becoming ready restarts with backoff, raising one `system.daemon.down` alert per outage, then `system.daemon.restarted`. It keeps the first and latest timestamped crash dumps. After over five crashes in ten minutes (`AIUR_DAEMON_MAX_RESTARTS`) it raises `system.daemon.gave-up` and stays down. `aiur stop` stops it for good.

An open **blocking** ask is also printed by plain `aiur status`; no extra flag is required. That keeps a durable request in the normal operating view instead of hiding it in a ledger that nobody reads. `--blocking` and `--filter blocking` mean *dispatch is held until you answer this*, which is also what the dispatch gate reads.

An agent attention is a visibility signal rather than a gate — the agent keeps running after it opens one — so attentions are listed by `aiur commands` but are not counted as blocking.

Answering a Command dismisses duplicate unanswered Commands on the same ticket, including deferred ones. A blocking Command is not swept up, since the waiting agent needs its answer. Dismissing a Command closes it; a live agent is told to use its judgement, while a gone agent gets no notice.

Attach and detach operate locally on the daemon and the repository you run them from;
remote instance RPC does not permit these file-writing commands.

No listener returns
exit 69 with restart instructions; missing or invalid flags return 64. If Claude
settings cannot be written, attach keeps its `awaiting_first_hook` binding and
returns 73 naming the settings path.

Use `--takeover --print-config` to replace
that pending binding and print config for manual installation.

Attached Claude sessions capture their validated JSONL transcript into the durable
Executor conversation, including history from the first record. Capture resumes
from a saved byte offset after daemon restarts.

The Executor view hides reasoning rows. Journal capture retains the original
text; history reads mask known credentials and URLs by default. Explicit raw
reveal remains restricted to a writable loopback session.

Typed prompts and Remote Control
prompts appear as Executor operator messages; Remote Control retains its origin.

Only the attached session file is read; Aiur does not scan provider directories.
A missing or rejected source records a conversation gap. Clear opens a new
session, truncation opens a fork, and detach ends capture while preserving history.

`executor-session` reports stored-path rejection reasons such as `not_regular`
when a file has been replaced by a symlink. Provider flush latency can delay live
entries beyond the 400 ms poll interval.

If capture is busy with a large backfill or unavailable, `executor-session`
retains the hook-derived binding and age and reports `transcript_rejection: "unknown"`.

### Executor session JSON

`aiur executor-session --json` includes the shared Executor snapshot and retains
the top-level binding fields and recording diagnostics. The snapshot includes
`attached`, `binding`, `harness_state`, `read_capability`, `background_agents`,
`blockers`, `wakes`, `roster`, and `observed_at`.

The wake-stream `harness_session.config_dir` records the profile in use when
`executor-wait` registers the session. It comes from `CLAUDE_CONFIG_DIR` for
Claude Code or `CODEX_HOME` for Codex, and is null when the profile is unset.

The binding and harness state report their own hook age and freshness. Failed
or timed-out snapshot reads return `"unavailable"` for the affected field.
Background agents return
`{"status":"ok","agents":[…]}` or `{"status":"unsupported","reason":…}`. Blockers
include per-source availability alongside the items read successfully.

`executor-session --json` includes `transcript_format`: generation totals by record
class (`mapped`, `ignored_known`, `unknown`) and version (`tested`, `untested`,
`absent`), the last untested version, and an alert latch.

Counters checkpoint
with the transcript cursor (at most every two seconds while polling), survive
restarts, and reset on a new attachment generation. Older bindings have null
diagnostics until capture starts.

Tested versions are 2.1.287–2.1.299. After at
least 200 records, more than 2% unknown records or any untested version emits
one `system.executor.transcript.drift` attention per generation.

Missing versions
alone do not alert. Diagnostics contain counts and version numbers, never content.
