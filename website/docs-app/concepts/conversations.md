# Conversations

A conversation is the transcript for one worker ticket. Retries and provider
sessions belong to the same conversation; each session marks a separate period
of work. The journal also defines an Executor conversation identity, for the
[Executor](/concepts/executor) integration to use.

Each stored entry has an increasing position (`pos`). A position identifies an
entry within one conversation, across sessions and daemon restarts. It is not a
line number in a provider's log.

## Resolve a worker conversation

`GET /api/v1/conversations/resolve?subject=worker&owner=OWNER&repository=REPOSITORY&identifier=ID`
returns the matching `conversation_id`. Use `subject=executor` to resolve the
current Executor conversation. Worker resolution checks the current run first,
then the cached durable subject index.

An unreadable `subject.json` is skipped and logged, so it does not prevent
other workers from resolving. A missing subject returns 404, duplicate matches
return 409, and an unavailable conversation index returns 503.

The route uses the dashboard's read authorization.

## Ticket message thread

`GET /api/v1/ID/thread?after=POS&limit=N` returns the worker conversation's
agent messages and operator messages after position `after` (default 0),
oldest first. `limit` defaults to 50 and allows at most 200.

Command anchors in the same span appear as `command` entries carrying their
`decision_id`, ordered by position with the messages.

| Field | Meaning |
| --- | --- |
| `entries` | `pos`, `role`, `kind`, `text`, `at`, `delivery_id`; a `command` entry has `pos` and `decision_id` only. |
| `delivery_id` | The operator message's send-receipt `request_id`. |
| `next_after` | Pass as `after` for the next page; equals `head_pos` once caught up. |
| `head_pos` | The conversation's latest position. |

Text is masked the same way as the full conversation display, with no reveal
option. A ticket without a worker conversation returns 404 `thread_not_found`,
duplicate matches return 409, and a malformed `after` or `limit` returns 422.
Poll it after each `ticket.ID.agent.thread.changed` event.

## Where transcripts live

The daemon stores journals beneath its decision-state directory:

```text
<state-root>/<instance-key>/<project>/conversations/<conversation_id>/
  subject.json
  sessions.jsonl
  entries.000001.jsonl
  entries.000002.jsonl
  anchors.jsonl
  head.json
```

`<state-root>` is `AIUR_BG_STATE_DIR` when set; otherwise it is `.aiur-state`
under the daemon's working directory. The instance key comes from
`AIUR_INSTANCE_KEY`; the project is the sanitized last part of the tracker
project identity. Conversation IDs start with `conv_`. Read `subject.json` to
identify the worker ticket before removing a directory.

Directories have owner-only access (`0700`); files have owner-only read/write
access (`0600`). Entry files roll into a new segment at about 8 MiB. This does
not limit total conversation size. `head.json` is a rebuildable index.

The journal is separate from each agent workspace. Removing a workspace does
not remove its journal. Stored entries survive daemon restarts. Workspace
`logs/agent.md` and `logs/agent.ndjson` remain separate records; the current
quick conversation view can still read live or workspace history.

## How much space to allow

The [2026-10-14 census](https://github.com/aiur-team/aiur/issues/4453)
measured 341 usable recent workspace files, filtering events from October 7.
With a 64 KiB cap per record, storage rates were 604 KB/hour/agent at the median,
4.48 MB/hour/agent at the 90th percentile, and 11.31 MB/hour/agent at the maximum.

For 16 continuously active agents, those median and 90th-percentile rates
project to 0.232 and 1.720 GB/day.

These are capacity estimates from source logs,
not measurements of the current journal's mixed body limits. Idle time within
the measured span lowers these rates; actual use varies with the work.

The journal bounds each body and output field to 16 KiB for commands and tool
results, and 64 KiB for other entries. Long fields keep their beginning and end
with an omitted-byte marker. **The middle of very long outputs is not stored.**

A provider can also truncate output before the journal receives it.

## Retention and deletion

Transcripts stay on this machine until you delete them. There is no automatic
pruning. Closing a ticket or restarting Aiur does not delete its transcript.
Monitor free disk space on the state volume.

To delete one conversation:

1. Stop the daemon with `aiur stop` (or `aiurdev stop` for a dev run).
2. Find the conversation directory above and verify its `subject.json`.
3. Remove that exact `conversations/<conversation_id>/` directory, including
   its entry segments, sessions, anchors and index.
4. Restart Aiur when ready.

This removes the journal copy only. Provider logs, workspace logs, backups and
exported copies can still contain the same text. A later session can create a
new journal for that subject; deletion is not a recording opt-out.

## Reading entries

The full conversation chronology renders agent messages as Markdown. Executor
reasoning rows are hidden; worker reasoning and command or tool output start
collapsed. Select a summary to expand it.

Commands show their exit code when nonzero, and tools distinguish success,
failure and unknown status. File edits show unified diffs, with lines after the
first 200 under an expandable summary.

Operator messages appear in a bubble; Executor messages carry an **Executor**
label. Provider input stays a labelled system row. Session dividers show the
start reason and time; recording gaps show their interval and reason. A
truncation note explicitly identifies output whose middle was not stored.

## Secrets

Transcripts can contain secrets printed by an agent or tool. Treat the raw
journal as sensitive even with owner-only permissions. Never commit or share
the directory.

The full conversation display masks likely secrets by default. Entries changed
by masking show **masked**. **Show raw** re-reads one entry and is available only
for loopback dashboard sessions with dashboard writing enabled. Device principals
always receive redacted bodies.

The worker quick drawer remains available on `/voice`, reachable from Home’s **Settings → Talk to Executor**. Display masking does not remove
secrets from disk and cannot guarantee that all secrets are detected.

## Jump points and precision

Jump points associate events with transcript positions. The catalogue covers
progress, phase changes, pushes, PR opens and merges, CI results, review
comments, Command requests and answers, attentions, and Executor progress.

Labels name identifiers and enums, such as “Progress 60%”, “Pushed 3f9a1c0”,
“PR #51 opened”, “CI failed”, and “Command answered”. Missing identifiers
leave a plain label; labels never copy comment bodies, PR titles or Command
text, and stop at 60 characters.

The catalogue defaults enable progress, pushes, PR opens and merges, and
Command requests and answers. Phase changes, CI results, comments, attentions
and Executor progress default off. These are navigation defaults, not event
recording filters.

The full conversation view and event filters are separate integrations; a
catalogue entry does not guarantee a visible link in every current surface.

Precision describes the strength of the link:

| Precision | Meaning |
| --- | --- |
| Exact | A tool-call identifier identifies the transcript entry that produced the event. |
| Causal | A successful push or PR command matches an event key within the prior ten minutes. |
| Approximate (observed) | The position is based on when the daemon observed the event, not proof of what produced it. |
| Not linked (unanchored) | No safe position is available; the event has no transcript jump target. |

Pushes match an output SHA range or new-branch destination; PR creation and
merges match the PR number in a URL or merge command. The latest matching
command wins; missing keys fall back to observed placement.

The same event can be observed in a worker conversation and causal in an
existing Executor conversation. Worker events without a matching Executor
command do not add Executor jump points.

Git `-C`/`-c` options and merge flags are supported. Merge body keys come from
the merge command's first positional target; a targetless merge can match its
output URL. PR number matching does not verify repository identity.

Missing tool provenance, unavailable timestamps, events outside a known
session, and gaps in recording can prevent a position. An approximate anchor
must not be read as an exact causal link. A Command request with matching
tool provenance can have an exact anchor.

## Earlier and imported history

The pre-journal importer is not yet integrated. Where an imported session
is available, it represents recovered provider or workspace history, rather
than a session recorded live by the journal. Do not assume all older sessions
can be recovered, or that recovered text has complete output or provenance.

“Earlier history is not available” means there is no readable earlier source;
it does not prove that no earlier work happened. The journal cannot recreate
text that its sources no longer contain.

## If recording degrades

`system.conversation.journal.degraded` means journal persistence failed.
Check the named conversation, disk space and state-directory permissions.
Agents can continue working while recording is degraded, so the transcript
can have gaps.

The writer retries recoverable failures and records detected
gaps after recovery; it cannot promise to recover every missing entry.

`system.conversation.journal.degraded.resolved` reports recovery. Corrupt
journals become read-only. Stop the daemon and preserve the files for diagnosis
before attempting repair; do not edit entry segments while the daemon runs.

## On-demand agent conversations

For host apps with private context, use a [private held start](#private-held-starts).

The public ticket-backed flow accepts `POST /api/v1/agent-conversations` with a write client token.

| Field | Meaning |
| --- | --- |
| `text` | The request (required, up to 20,000 bytes). |
| `owner` | The host's user id (required). |
| `path` | A relative path the work is scoped to, such as one game in a monorepo. |
| `skills` | Up to 8 skill names the agent should use. |
| `logs` | Text logs for context (up to 50,000 bytes). |
| `images` | Up to 8 `{url, alt_text?}` objects. URLs must be stable HTTPS GitHub image URLs; signed/private URLs are rejected. |
| `complexity` | 1–5; selects the route like a `complexity:N` ticket. Without it, the default route applies. |
| `client_request_id` | Makes the start idempotent: a retry returns the first ticket. The `aiur-trigger:` prefix is reserved for automatic starts. |

This endpoint requires the GitHub tracker because each conversation runs under a GitHub issue.

Aiur files a ticket labelled `<prefix>:todo` and `<prefix>:conversation` and polls at once. The conversation runs as an ordinary worker on its own branch and keeps running after the host disconnects.

The response (201, or 200 for a retry) names `conversation_id`, `ticket`, `thread` and `messages`. `conversation_id` echoes `client_request_id`, or a generated id when omitted.

`thread` reads the worker transcript (`GET /api/v1/:ticket/thread`); `messages` sends follow-ups (`POST /api/v1/:ticket/messages`). Each image appears in the initial ticket context as a Markdown image.

Each start wakes the Executor with `executor.agent_conversation.started` and publishes `operator.notify.info` for host feeds. To promote a conversation to an ordinary ticket, remove its `conversation` label: its history is that ticket's.

The `conversation` label also expires 24 hours after application. Aiur posts
a reminder in the final hour and a comment when it releases the label.
If Aiur first sees the hold after expiry, it gives one hour's notice before release.

Remove and reapply the label before expiry to restart the 24-hour period.
Private held starts require their own release receipt and spend-cap check.

### Private held starts

Host apps can send `POST /api/v1/agent-conversations/held` with
`{"private_context_ref":"ogm:context-123"}`. Use an opaque ID of 1–128 ASCII letters,
digits, or characters from `._:-`.

Keep the original message ID, timestamp, words, and logs on the host. Aiur stores the reference in project-local state and files a
neutral GitHub issue that contains only an Aiur-generated conversation marker.
The older start URL also selects the held flow when `private_context_ref` is present.

For writes, use a write client bearer token, `Content-Type: application/json`,
`X-Aiur-Request: 1`, and an `Origin` header matching the daemon URL. Status reads
also accept a read client token.

Send all requests to the same daemon. With multiple projects, include the same
`?project=<owner/repo>` on each request.
The daemon needs Node.js 22.18 or later on its PATH.

1. Save the `conversation_id` and URLs from the 201 response. The response
   includes `status: "held"`, `expires_at_ms` (Unix milliseconds), and the backing ticket.
   An operator can issue a scoped grant for the [settings API](/apis/models#agent-conversation-settings).
2. Set the cap at the returned `spend_cap` URL with `PUT` and
   `{"amount":"1.00","currency":"USD"}`. This is the [ticket spend-cap API](/guide/dashboard-and-telemetry#per-ticket-spend-caps).
3. Send the first worker message to the returned `messages` URL with `POST`
   and `{"text":"…","message_id":"host-message-id"}`. Aiur queues it in the worker
   message store. It can be sent while held or after release. Once the
   conversation is `releasing` or `released`, a message needs a cap that is not
   exhausted: an exhausted cap returns 409 `spend_cap_exhausted` and a missing
   cap returns 409 `spend_cap_required`. Use a stable `message_id` when retrying.
4. `POST` to the returned `release` URL. With a cap in place, Aiur makes the
   issue eligible for normal dispatch and returns 200. Repeated releases return
   the same `released` status without requeueing. The release reports 409
   while the cap is missing. A successful release wakes the Executor once with
   `executor.agent_conversation.started`.

`GET` the returned `status_url` for `held`, `releasing`, `released`, or `expired`.
`releasing` means Aiur admitted the release and a client retry can finish an
interrupted tracker write. `released` means queued for normal dispatch. Read the
returned `ticket_status` URL for worker state and `thread` for the transcript.

### Settling a reservation

An idle or status read is a snapshot, not a fence, and deleting a cap removes
the fence. To be sure no later turn runs without a new reservation, settle the cap:

1. Set the cap with an opaque `reservation_id` (1–128 letters, digits, or `._:-`):
   `PUT` `{"amount":"1.00","currency":"USD","reservation_id":"res-1"}`.
2. When the worker is idle, `POST` `{"reservation_id":"res-1"}` to the
   `spend_cap` URL plus `/settle`. The response has `state: "settled"`,
   `settled_at`, and the frozen `spent_amount` to settle against. A repeat
   returns the same record.
3. For another turn, `PUT` a cap with a different `reservation_id`. Spend counts
   the whole ticket, so `amount` is the settled spend plus the new budget.

A settled cap fences dispatch and every reactivation path: worker messages from
any client, voice, and the outbox. Held conversation messages and releases
return 409 `spend_cap_settled`. If a turn admitted just before the settle
starts anyway, Aiur stops it.

`DELETE` on a settled cap returns 409 `spend_cap_settled`. A `PUT` without a new
`reservation_id` returns 409 `fresh_reservation_required`.

Settle returns 409 `agent_running` during a turn, 409 `reservation_mismatch` for
another reservation's id (the id is optional), and 503 while spend or the store
is unavailable; retry later. An exhausted cap is already fenced and is returned unchanged.

Like every cap, the fence follows the spend-cap store's ten-minute outage rule:
if the store cannot load for ten minutes, Aiur alerts and dispatch proceeds
until it recovers.

A hold expires after
[`held_conversation_ttl_seconds`](/reference/configuration-daemon#top-level)
(default 3,600 seconds). Release and message calls for an expired hold return
410. The expired backing issue stays unqueued.

### Private answer turns

An answer turn answers one host question with no backing issue, no ticket worker,
and no tools. The model cannot file issues or start work. Aiur keeps the thread
in project-local daemon state and never writes it to the tracker.

Set [`answer_turn_route`](/reference/configuration-daemon#top-level) to an
OpenAI-compatible `<backend>:<model>` route, such as `openrouter:deepseek/deepseek-v4-flash`.
The backend uses its normal agent credentials. The model needs a built-in price-table rate.

**Discover first.** `GET /api/v1/answer-turns` returns `contract: "aiur.answer_turn"`,
`contract_version`, `available`, and the limits. Use answer turns only when the
response is 200 with that contract and `available: true`. Older daemons return
an error for this path, so a host must refuse rather than fall back.

The first release with answer turns is the release after 0.0.9. Check the
discovery response rather than the version number.

**Ask.** `POST /api/v1/answer-turns/threads/<thread_ref>/turns` with a write
client token and the same headers as the held start:

```json
{"request_id":"req-1","message_id":"msg-1","sent_at":"2026-12-17T10:00:00Z",
 "text":"What is a sprite?",
 "budget":{"reservation_id":"res-1","amount":"0.05","currency":"USD"}}
```

`thread_ref`, `request_id`, `message_id`, and `reservation_id` are opaque IDs of
1–128 letters, digits, or `._:-`. `text` is 1–32,000 bytes. Aiur keeps the
message ID, `sent_at`, and text verbatim and returns them with the reply.

The call waits up to `deadline_ms` (60 seconds). It returns 200 with
`status: "answered"` or `"failed"`, or 202 with `status: "pending"`. Read
`thread_url` for the result. A turn that waits longer than the provider timeout
(300 seconds) fails with `provider_timeout`.

`reply.text` holds the answer. When the model proposes work, `reply.proposal` holds
a JSON object for the host to show for review. Aiur never acts on it.

**Budget fence.** Each turn needs its own reservation. Before the provider call,
Aiur prices the prompt at the model's highest current input rate. It then limits
output tokens so the worst case fits `amount`.

A missing budget returns 402 `budget_required`. A budget that cannot fit 64 output
tokens returns 402 `budget_exhausted`. Both happen before any provider work.

The reservation settles once when the turn ends. `GET` the turn's
`reservation.receipt_url` for `state`, `cap_amount`, `worst_case_amount`, and
`spent_amount`. `coverage` is `provider_reported` when the provider returned
token counts. It is `worst_case` for a failed turn or missing counts.

**Retries and scope.** Retry with the same `request_id` and the same body to get
the same turn with one provider call, also while it is pending. The client token
name is the scope: use the same token for reads.

These responses refuse a turn:

| Response | Cause |
| --- | --- |
| 409 `request_conflict` | The `request_id` was used with a different body. |
| 409 `reservation_used` | The `reservation_id` already funds another turn. Send a new one. |
| 409 `turn_in_progress` | Another turn in the thread is pending. Thread order is kept. |
| 404 `not_found` | The thread or reservation belongs to another client token. |
| 503 `answer_turn_route_unset` | No route is configured. Other 503 codes name the route problem. |

`GET /api/v1/answer-turns/threads/<thread_ref>` returns every turn in order after
a reconnect. A turn still pending after a daemon restart becomes `failed` with
`interrupted` and settles at its worst case. Answered turns go back to the model as
history, up to the last 20.

To verify a release, run `scripts/check-answer-turn-integration.mts` against a
disposable host token and repository. It checks that turns and retries leave the
issue list and the work-dispatch journal unchanged and free of chat text.

## Scheduled and event-driven agent conversations

Set `agent_triggers` at the root of the [workflow config](/reference/configuration-daemon#top-level).
The list defaults to empty. This requires the GitHub tracker and Node.js 22.18 or later on the daemon’s PATH. Restart Aiur to apply changes.

```yaml
agent_triggers:
  - name: weekly-optimizer
    schedule: weekly
    skill: ce-optimize
    prompt: Review the past week of runs and report measured optimization opportunities.
    complexity: 3
  - name: inspect-release-failure
    event: system.release.failed
    skill: aiur-debug
    prompt: Investigate the release failure and report its cause.
    complexity: 2
```

Use a unique, stable lowercase `name` and specify exactly one of `schedule` or `event`.
Schedules accept `hourly`, `daily`, or `weekly`. Windows start on the UTC hour, at UTC midnight, or at Monday 00:00 UTC, respectively.
Aiur checks the current window at startup and every 30 seconds. It skips windows that passed while the daemon was offline.

`event` matches an exact topic on the project's live event bus. Events published while the trigger is offline are missed. Each event ID can start one worker per matching trigger. Choose a topic that the triggered worker's own actions will not emit.

`skill` must name a bundled issue-worker skill, `prompt` supplies the worker request, and `complexity` must be an integer from 1 to 5. The event topic and ID select and deduplicate runs. Aiur writes the configured prompt and skill to the generated GitHub issue. The worker's launch prompt uses the normal per-ticket skill preload.

Aiur keeps pending runs and completed ticket receipts under `agent-triggers/` in the project's daemon state directory. It retries pending runs while their trigger name is configured and uses the same conversation request ID when recovering after a restart.

The repository leader runs automatic starts. For multiple daemons without shared leader election, configure the triggers on one daemon per repository.

The created ticket goes through normal worker admission, uses a worker slot when dispatched, and appears in `aiur agents`. Routing, priority, usage accounting, Commands, and chat use the ordinary worker paths.
