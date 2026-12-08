# Dashboard and run telemetry

When `server.port` (or CLI `--port`) is set, Aiur exposes:

- LiveView dashboard at `/` — active agents, logs, read-only per-agent log modal
  plus append-only Decision history and the 50 newest recent repository merges
- JSON API under `/api/v1/*` for operational debugging (read endpoints; agent-write
  endpoints are disabled unless `observability.dashboard_writable` is set)
- Read-only telemetry analytics at `/analytics` when the current run has a
  `telemetry.ndjson` input; this route uses the same dashboard basic auth,
  reducer, and self-contained renderer as the CLI artifact and is served with
  `Cache-Control: no-store`. Drag across any time chart to zoom the five
  time-series charts together; use Reset to return to the full selected range.

The endpoint serves packaged dashboard hooks, styles, fonts, logos, and provider icons from `priv/static` before router dispatch. Explicit allowlists keep the dashboard Basic Auth boundary intact: runtime assets revalidate, stable logo and font files use long-lived caching, and provider icons derive from the coding-agent registry.

On `/build`, lane columns follow matching DAG tickets visible after filters and span/zoom selection. History groups whole visible days; planned and not-queued tickets share columns while their section is in view. Live-agent cards keep their lane colour without keeping an empty lane column. Feature focus follows its visible tickets.

Counts show server totals; `—` means the count is unavailable. Narrow flow layouts replace headers with “Colour = lane”. On touch, one finger inside the board scrolls the board and outside it scrolls the page; two fingers also pan the board, and a pinch sets the zoom percent.

If individual Build rows fail validation, Aiur omits those rows and shows how many are unavailable; the remaining board is marked partial. Held `todo` tickets show the kind, owner, first observed time, and release condition in their ticket cues.

Planned and running estimates use complexity defaults of 1, 2, 4, 7 and 11 hours. A recorded override takes precedence and shows its reason. Unknown estimates display `—`.

The Live band ETA sums planned hours and divides by the observed runtime agent cap; `≥` marks running work, a partial queue or missing estimates. A stale cap is labelled. Use [`aiur ticket estimate`](../reference/cli.md#decisions-executor-events-and-findings) to inspect or correct an estimate.

Click a ticket on `/build` (or press Enter/Space on a focused card, Enter on a list row), or follow `/build?ticket=<number>`, to open its header with state, lane, feature, points and repository links. Deep links also find indexed tickets outside the loaded history window.

## Ticket timeline

In ticket detail, **Timeline** shows recorded events with observed timestamps and updates as events arrive. Journal failures don't block the description. From a conversation, it lists one row per work phase with its name, summary, step count and time span; select a row to open its section. Quiet stretches of 30+ minutes are shaded on the time bar.

Ticket event journal rows retain the event ID, observed timestamp, topic, kind,
safe summary and actor when supplied. Progress rows store `pct`; command rows
store a redacted `cmd`. CI and merge-group failures store bounded check names
and safe GitHub Actions run links. Successful merge-group requeues store the
run, PR and cause.

GitHub review and label transitions use the trusted ticket identity. Comment
summaries are sanitized and bounded; full comment bodies and command output
are not stored in marker rows.

Missing tickets show “Ticket not found”; failed reads show “Ticket unavailable”. Escape, the close button or the backdrop closes the modal and clears the ticket from the URL.

Content-addressed layout vendor files remain on their verified router paths; vendor manifests, provenance, sources, and licenses are not exposed.

Fleet rows show an **adopted** badge after a successful `restart --keep-agents`; its tooltip identifies the handoff. Use `aiur status --handoff --json` for provider and session identity checks.

The Units catalog reconciles retained current-run membership with the latest fresh orchestrator snapshot. After a daemon generation change, current agents remain visible while membership catches up; counts are marked partial if that membership source is unavailable.

A periodic reconciliation also recovers agents that existed without a dispatch notification, so an unknown catalog is never presented as an exact zero.

The Units summary keeps progress useful while member weight facts catch up. If
some members have current facts, it shows the percentage derived from those
members and labels how many inputs are current. Expected post-restart catch-up
is marked as still settling; an unhealthy refresh is marked as degraded.

### Build ticket conversation

Open a running ticket in Build to watch its loaded conversation. New entries
follow the bottom while you are within 60 pixels of it. Scroll up to read
without moving; **New activity** returns to the latest entries, fetching the
tail again if paging older history displaced it. The view keeps at most 500 entries.

The right minimap previews loaded rows. Drag it to scroll, or select an event
tick to jump and highlight that event; hover for its label and time. Focus the
conversation to scroll with the keyboard. The working indicator appears only
for an active agent with live conversation state and a live dashboard link.

Dividers mark work start/end, progress thresholds (25%, 50%, 75%), PR open/review/merge, and pauses/resumes. Persisted events restore after restart; the first file edit is used when no start alert exists.

Conversation phases are **Reading ticket**, **Plan**, **Progress**, **Commits**, **Testing**, **CI**, **Review** and **Merge**; CI edits are labeled **CI fixes**. File edits, commits/pushes, test commands, CI checks, reviews and merges start phases. Chat and reads stay in the current phase. Only the current section is open; sections you open stay open.

### Conversation event navigation

At `/conversations/:id`, use the Events rail to jump to progress, pushes,
PRs and Commands. Kind filters follow the catalogue defaults and are remembered
in this browser when local storage is available. CI and review comments start
hidden. On phones the rail sits above the transcript.

Selecting an event opens `?pos=N`, loads the surrounding entries and brings
that position into view. Observed events appear after an entry with an
“approximate position” marker. Events without an anchor say “Not linked to a
position” and have no jump.

Command requests also link to their Command page;
resolved Commands say “answered”. A missing position shows “Position not found”
and the latest entries, with one retry after the next journal append.

### Build timeline filters

Select a Feature filter or open `/?feature=<slug>` to show its whole-feature Done, Weighted, and scope figures. Unknown figures show `—` with a reason on hover.

Focus dims unrelated tickets; Compact replaces unrelated runs with gap
markers and retains loaded dependencies as dashed ghost cards. Earlier history
loads back to the feature’s oldest closed member. Clear the feature with ×.

The Build toolbar filters by Lane, Feature, Model, Ticket and Agent. Options in one group combine with OR; groups combine with AND. Filters are saved in the URL as `lane=`, and the pre-rename `epic=` parameter still loads and is rewritten to `lane=` in the address bar.

Lane hides other tickets and lays out the board again; other groups dim nonmatching cards. In List view, Feature focus dims unrelated rows; the other filters remove nonmatching rows.

Tickets closed as not planned are hidden by default. Choose **Not planned** in the Ticket group to show them. **Clear** restores the default view. Escape closes a filter popover and returns focus to its button.

**Build order** renders the published document's review and graph through the `aiur-build-order` package; its `sources.*.status` draws its stale and unknown banners.

### Build timeline range

On the build timeline, Day, Week and Month set the visible range; − and + step
through 1–30 days. The span is kept in the link. List and Build order hide the
range controls; Timeline and Gantt restore them.

In List view, **List shows** switches between Tickets, Features and Lanes. The selection is kept in the `list` link parameter; `tickets` is the default and omitted. A bookmark with `list=epics` still opens the Lanes list.

All three lists are the same plain table card with column headers. Features shows Feature, Progress, Merged and Remaining; Lanes shows Lane, Progress, Remaining and Done, with rounded bars. A caption row under each table holds its summary: for Features, the merged total and the viewer's local date. Narrow screens hide Remaining (Features) and Done (Lanes).

Each registry feature and `feature:<slug>` label in history gets a row with its name, progress bar, merged/total and remaining count. Build Order roots and their generated epics are not rows; their tickets roll up into the product feature they belong to. Merged means closed with a merged PR, or closed as done without a PR.

Finished features stay listed with green bars; partial bars are blue. The amber **All features** row sums them. A row's name is its registry label (logical ids such as `MP-E1` stripped), then the label description, then the title-cased slug. Descriptions come from the repository's label list, read hourly, so fully merged features keep their names.

Rows follow [`feature_order`](../reference/configuration-build-order.md). The **Sort** control sits in the toolbar, not in the list, and stays in `fsort` (goal order, most done, most left). The filter shares the progress source; unavailable history is shown as such. Selecting a registry feature opens its focus in Tickets view.

An [epic](../concepts/build-orders.md) that holds features gets its own merged/total row; its features follow, indented, in the epic's order, and a shared ticket counts once. Epics sort by their first feature's `feature_order` position, then creation; features no epic lists come last under **No epic**. Clicking one focuses the timeline on its features.

The Lanes list counts matching tickets per lane, including feature-owned ones, so totals overlap, and each row keeps the lane's stored colour.

Sort is remaining, then name. The caption row shows the data age and counts unmatched tickets. Planned pack tickets without area labels are excluded; incomplete history or labels stay unknown. With no matches, see [`lanes`](../reference/configuration-build-order.md#lanes).

On the build timeline, `?trees=1` enables dependency-chain hover. Lock the chain
with its lock tab, use Fit to bring the loaded chain into view, or select the eye
button to open the Dependency tree overlay.

Each Fit action searches at most three earlier pages for undated, unloaded
links; unresolved links stay counted.
Fit also waits for history needed to measure zoom density, up to 30 more pages.

Clicking a dependency arrow locks its chain on touch screens too. Escape closes
the tree, then releases the lock. Links outside the loaded board are counted;
“links not yet known” means the dependency index is incomplete.

### Shared provider usage

ElevenLabs reports character quota use and reset from its subscription API. fal.ai's [billing API](https://fal.ai/docs/platform-apis/v1/account/billing) reports balance only; `FAL_KEY` needs `billing:usage:read`. Missing spend/reset and unsupported account quotas stay unknown. OpenAI, Anthropic, Gemini, Moonshot, and DeepSeek have no quota reader.

The APIs strip shows observation age and freshness; stale data is marked and missing values stay unknown. Hosts query per-user Minerals, costs, reset times, Gas and SVGs at authenticated `GET /api/v1/usage/users/<user_id>`; reads need client-token scope.

Record charges via `POST /api/v1/usage/gas` with client-token write scope. Required JSON: `id`, non-empty `user_id`, `api`, `amount_usd`, `occurred_at`; optional: `basis`, `ticket`, `conversation_id`. Missing or blank IDs return `422 invalid_user_id`. Repeated IDs are idempotent; changed data conflict. `AIUR_GAS_BUDGET_USD` sets the optional budget.

Authenticated `GET /api/v1/capacity` returns the `aiur.capacity` v1 view, the same as `aiur capacity --json`: one "Energy" figure and each source's state, accounts, reserve, holds and limits, as dispatch computes them. Each figure carries `observed_at`, `age_ms` and `freshness`; show a `null` `energy.level` as unknown, never as full.

With an `openrouter:` route configured, the provider row shows the key's remaining credit against its limit, and `aiur usage openrouter` lists each route's spend per route and model. The credit reading comes from `OPENROUTER_MANAGEMENT_KEY`; without it, the route key's own limit stands in.

The route key is also polled at OpenRouter's `GET /key` at most every five minutes and shown under `key` as `reported`: USD used, limit and remaining (when set), and `observed_at`. A failed poll is `no_reading` with a reason, never zero; the key is never printed.

With `netlify.enabled`, the dashboard shows estimated credits, runway and age.
It subtracts deploy and bandwidth burn from the latest audit balance anchor, so
actual use varies. Missing anchors are unavailable. Read it with
`aiur usage netlify` or authenticated `GET /api/v1/usage/netlify`; set
`NETLIFY_AUTH_TOKEN` and `netlify.account_id` to enable polling.

### Shared GitHub quota

GitHub-backed runs meter the shared credential's core and GraphQL budgets, with reset times, read/write attribution, and top ticket consumer. API and model bars show the share remaining: full is 100% left, empty is unusable until reset. Labels match the bar and warning colours appear near empty. Aiur alerts at 10% remaining and pauses dispatch until reset.

`aiur alerts` reports aged open attentions in `archived_count` instead of listing them. When that count is non-zero, use `aiur alerts --needs-attention --all` to include archived items in the output.

At zero, daemon requests are rejected locally and agent-launched `gh` commands wait on the recorded reset instead of retrying into the exhausted budget. Quota state that has not yet been observed fails open so startup is not blocked by a meter.

The host-local SQLite broker at `~/.aiur/github-budget/` coordinates request pacing and in-flight limits across instances sharing a credential. It keys state by SHA-256 fingerprints. See the [GitHub API budget rules](/apis/github-budgets) for quota-based pacing and cooldowns.

A primary exhaustion holds its resource globally. Secondary limits and `Retry-After` hold every consumer of that token, including separate daemons and agent `gh` commands. Without `python3`, the optional broker fails open; `claude-repl` still needs it for lifecycle-hook spooling.

The defaults are deliberately conservative and can be tuned per workflow:

```yaml
tracker:
  github:
    max_inflight: 4
    max_inflight_per_endpoint: 2
    requests_per_minute: 300
    stagger_ms: 75
```

When active consumers of the same token disagree, the broker uses the most
restrictive ceilings and the widest stagger observed in the preceding two
minutes. This prevents a permissive second instance from raising the shared
limit above another instance's configured safety boundary where pacing applies.

At startup Aiur installs an optional Executor-shell wrapper at `~/.aiur/bin/gh`. Put that directory ahead of the system `gh` in an Executor shell's `PATH` to share the same budget for direct CLI calls.

The wrapper fingerprints the `GH_TOKEN`, `GITHUB_TOKEN`, or `gh auth` credential it actually uses, so distinct daemon and Executor credentials never share a budget. Agent workspaces receive the wrapper automatically.

### Supervisor Decision API

The machine Decision API under `/api/v1/decisions` uses a dedicated bearer credential, not dashboard Basic Auth. Set `AIUR_SUPERVISOR_TOKEN` to at least 32 random bearer-safe bytes.

Generate one with `openssl rand -base64 32`, then put `AIUR_SUPERVISOR_TOKEN=<generated-token>` in `~/.aiur/.env` (global) or the repository `.env` (project-local); an already-exported value wins, followed by the global file and then the repository file.

A present non-empty short, whitespace-surrounded, or non-bearer-safe value aborts startup, while an absent or empty value leaves the API disabled. Keep the dashboard on loopback/private tunneling or terminate HTTPS before using the credential remotely.

Supervisor answers and revisions are disabled until their Decision kinds are
explicitly delegated:

```yaml
decisions:
  supervisor_allowed_kinds: [architecture]
  supervisor_allow_non_reversible: false
```

`human_required` remains absolute. Mutating enrich/decide/revise requests also require `observability.dashboard_writable: true`, an exact dashboard/loopback `Origin`, and `X-Aiur-Request: 1`.

See the [OCC-7 supervisor Decision API contract](https://github.com/aiur-team/aiur/blob/main/docs/operator-control-center/06-occ-7-supervisor-decision-api-contract.md) for routes, payloads, retry semantics, and audit guarantees.

### Status API contracts

`GET /api/v1/state`, `GET /api/v1/<ticket>`, and `aiur agents --json` return
`aiur.status`, `aiur.ticket`, and `aiur.agents` envelopes, respectively, with
`contract_version: 1`. During a workspace hook, the two API responses include
`workspace_hook` on the running entry with its `name` and ISO 8601 `started_at`.

Their draft 2020-12 schemas and generated TypeScript types (`FleetStatus`,
`TicketStatus`, and `AgentsStatus`) are in `@aiur/contracts`. Version 1 permits
additive fields; clients should ignore fields they do not recognize. A breaking
shape change uses a new contract version and schema beside v1.

### Ticket cancellation API

`POST /api/v1/<issue_identifier>/cancel` cancels exactly one running ticket and
waits a bounded time for both its selected runner and tracked OS process or
process group to exit. It uses dashboard
Basic Auth and the normal API-write protections: writable dashboard mode, an
accepted `Origin`, and `X-Aiur-Request: 1`.

A `200` response always carries `contract: "aiur.ticket_cancel"`,
`contract_version: 1`, `tracker_state: "cancelled"`, and a `process` object with
an opaque `handle`, `status: "exited"`, bounded `exit_status` (`normal`,
`shutdown`, `killed`, `noproc`, or `unknown`), `exited_at`, and
`observed_at`.

The schema and generated `TicketCancel` type are in `@aiur/contracts`.

Changing the tracker state alone is not success. If the selected process does
not exit before the bound, the same versioned body returns with `409` and
`process.status` set to `still_running` or `kill_failed`; both exit fields are
`null`.

The tracker remains cancelled, and Aiur schedules another bounded shell
cleanup attempt; a later runner exit is terminal and is never retried as agent
work.

A replacement agent generation produces `generation_changed` without
stopping the replacement. An ambiguous identifier also returns `409` before
any tracker or process mutation.

Precondition and tracker failures use the standard
`{"error":{"code":…,"message":…}}` envelope and never claim process-exit
evidence.

| HTTP | Code or body | Meaning |
| --- | --- | --- |
| `200` | versioned cancel result | The named process exited. |
| `404` | `issue_not_found` | The named ticket does not exist in the current tracker snapshot. |
| `409` | versioned cancel result | The process did not exit, or its generation changed. |
| `409` | `agent_not_running`, `ambiguous_identifier` | No unique running process can be selected. |
| `422` | `invalid_identifier` | The identifier is invalid. |
| `503` | `orchestrator_unavailable`, `cancel_failed` | Cancellation could not be completed or confirmed. |
| `405` | `method_not_allowed` | The cancellation route only accepts `POST`. |

### Per-ticket usage API

`GET /api/v1/<ticket>/usage` returns versioned JSON with
`contract: "aiur.ticket_usage"` and `contract_version: 1`. Its schema and generated
`TicketUsage` type are in `@aiur/contracts`. The endpoint retains `schema_version: 1`,
uses the same Basic Auth as `/api/v1/state`, and sends `Cache-Control: no-store`.

`<ticket>` is a GitHub issue number in the configured repository. The usage ledger resolves it to the ticket's tracker identity.

The numbers come from the usage aggregate that the dashboard and `mix aiur.cost_report` read.

The payload has `totals`, `by_model`, `by_provider`, and `sessions`, plus `ticket`, `state`, `authority`, and `freshness`.

`state` is `ok`, `partial` (some pricing or attribution unknown), `stale`, or `known_empty` (ticket known, nothing projected yet).

Each session is one Aiur run (`run_id`) with its own `by_model` and `by_provider` rows.

Rows carry `tokens`, `provider_reported` cost, and `api_equivalent` cost with pricing `coverage`. Money is an exact decimal string.

Errors use the `{"error":{"code":…,"message":…}}` shape.

| Status | `error.code` | Meaning |
| --- | --- | --- |
| `404` | `usage_not_found` | The ledger has no usage for that ticket and has retired no records. |
| `404` | `usage_unresolvable` | No retained record names the ticket, but compaction retired older records, so it may have spent there. |
| `422` | `invalid_identifier` | The identifier is not a GitHub issue number. |
| `503` | `usage_unavailable` | The ledger, aggregate, or configured repository cannot be read. |

The deprecated `aiur ticket-usage <ticket> --json` command keeps its per-ticket ledger report. `aiur usage ticket` is the aggregate provider snapshot, not a per-ticket report.

### Per-ticket spend caps

`PUT /api/v1/<ticket>/spend-cap` with `{"amount":"1.25","currency":"USD"}` sets an exact USD cap for one GitHub issue. `GET` reads it and `DELETE` clears an active cap.

Reads and writes use the repository-qualified tracker identity, so a same-numbered issue in another repository never shares the cap or spend. Writes require dashboard authentication, the normal same-origin `X-Aiur-Request: 1` protection, and a writable dashboard.

The read payload uses `contract: "aiur.ticket_spend_cap"` and `contract_version: 1`. It reports decimal-string `cap_amount`, known `spent_amount`, non-negative `remaining_amount`, pricing coverage and authority, and effect status.

Spend is the known USD API-equivalent amount from the same usage aggregate as the usage API. With partial pricing coverage, enforcement continues against known spend, the read payload reports `coverage.status: "partial"`, and Aiur opens an operator attention.

Unknown cost is never turned into zero, so the cap is not a guaranteed hard ceiling until coverage becomes complete.

If the authoritative aggregate is unavailable, the cap reads as unavailable. New dispatch waits up to ten minutes, then Aiur alerts and proceeds while evidence is unavailable. Running agents continue under the configured turn, duration and no-op limits.

If the spend-cap store cannot load, persist or subscribe, the ten-minute limit applies across the project. Aiur raises `system.spend_cap.unavailable` with the cause and retries with backoff. Recovery emits `system.spend_cap.unavailable.resolved` and restores normal cap checks.

When known spend reaches the cap, Aiur persists `state` and `end_state` as `budget_exhausted` before stopping that ticket's agent. It then publishes `ticket.<id>.usage.spend_cap_reached` with contract `aiur.ticket_spend_cap_reached` version 1 and transitions the ticket to terminal state `agent:budget-exhausted`.

The persisted exhaustion fence prevents redispatch while those effects complete or retry. An exhausted cap cannot be raised or cleared, so the fence stays after the terminal tracker transition succeeds. It also refuses [held conversation](/concepts/conversations#private-held-starts) messages and agent reactivation.

#### Settling a cap

A consumer that reserves money per turn can settle the cap so no later turn runs without a new reservation:

1. Set the cap with an opaque `reservation_id` of 1–128 letters, digits, or `._:-`: `PUT` with `{"amount":"1.00","currency":"USD","reservation_id":"res-1"}`.
2. When the ticket's agent is idle, `POST /api/v1/<ticket>/spend-cap/settle` with `{"reservation_id":"res-1"}`. The response has `state: "settled"`, `settled_at`, and the frozen `spent_amount` to settle against. A repeated settle returns the same record.
3. To allow another turn, `PUT` a cap with a different `reservation_id`. Spend counts the whole ticket, so set `amount` to the settled spend plus the new budget.

A settled cap fences every path: dispatch, agent reactivation (worker messages from any client, voice, the outbox), and [held conversation](/concepts/conversations#private-held-starts) messages and releases all wait or return 409 `spend_cap_settled`. `DELETE` returns 409 `spend_cap_settled`, and a `PUT` without a new `reservation_id` returns 409 `fresh_reservation_required`. If a turn admitted just before the settle starts, Aiur stops it.

Settle returns 409 `agent_running` while a turn is running, 409 `reservation_mismatch` when `reservation_id` names a different reservation, and 503 while spend is unavailable. Retry after the turn ends or evidence recovers. An exhausted cap is already fenced, so settle returns it unchanged.

The TypeScript types, JSON Schemas, and golden fixtures for both payloads live in `@aiur/contracts` as `TicketSpendCap` and `TicketSpendCapReached`.

### Ticket progress API

`GET /api/v1/<issue_identifier>/progress[?limit=N]` returns one ticket's current
phase, latest progress reading and its progress events.

| Field | Meaning |
| --- | --- |
| `phase` | `{status: "known", value, observed_at}`, where `value` is `brainstorm`, `plan`, `work` or `review`, or `null` once the last phase ended. `{status: "unknown"}` when no phase was ever observed. |
| `progress` | `{status: "known", percent, source, freshness, occurred_at, observed_at}`. `source` is `checkin` or `phase`; `freshness` is `fresh` or `stale` (a stale reading keeps its real percent). `{status: "unknown"}` when nothing was reported. |
| `events` | The ticket's own progress, check-in and phase start/end events, oldest first; the newest `limit` (1–50, default 20) taken from the latest 2,000 event-log markers. Each has `id`, `type` (`progress`, `checkin`, `phase_progress`, `phase`), `topic`, `label`, `summary`, `at`, and `phase`/`transition` for phase events. Events consumed from other tickets are excluded. |
| `repository` | `owner/repo` of the answering ticket, or `null` when unknown. |
| `sources` | `activity` is `available`, or `unavailable` when the live projection could not be read (progress may then come from the retained reading). |

The endpoint is read-only, uses the same dashboard Basic auth as
`/api/v1/state`, and sends `Cache-Control: no-store`. The response carries
`contract: "aiur.ticket_progress"` and `contract_version: 1`. A missing or
unreadable event log reads as an empty `events` list. Its schema and generated
`TicketProgress` type are in `@aiur/contracts`.

An unknown or inactive ticket answers `200` with `unknown` fields and an empty
`events` list; it is never reported as idle or 0%. A malformed identifier or
`limit` returns `422` (`invalid_identifier`, `invalid_limit`); other methods
return `405`.

## Run telemetry

Aiur records daemon-owned run telemetry by default. The daemon continuously records resource samples for itself, locally attributable ticket process trees, and the Executor process when it can be identified. OpenRouter agents can also send [Langfuse traces through Broadcast](./claude-accounts#langfuse-via-openrouter-broadcast).

It also records sanitized ticket lifecycle boundaries such as dispatch, workspace setup, implementation, build/test, PR/review, pause/resume, and rework. Prompt text, command text, and output are never included.

To opt out, set `observability.telemetry_enabled: false` in your config; the
telemetry writer and sampler will not start and no file will be created. The
setting is read once at daemon startup — a restart is required to apply a change.

`--debug` (or config-level `debug: true`) controls **log verbosity and evidence
capture**, not whether telemetry is recorded.

The append-only schema-versioned stream is written beside `aiur.log` as
`telemetry.ndjson`. A default run therefore writes to:

```text
~/.aiur/logs/<session-id>/log/telemetry.ndjson
```

Each daemon start appends a restart marker with a new boot identity. Schema 1
readers keep valid records from every selected stream and report malformed lines,
unknown record kinds, unsupported future schemas, attribution gaps, and unavailable
platform metrics as warnings instead of discarding the rest of the run.

Before a new writer starts, Aiur prunes old **whole boots** from the stream.

The default retention window is 30 days and 64 MiB (`observability.telemetry_retention_max_age_days` and `observability.telemetry_retention_max_bytes`); these defaults retain useful cross-session Build Order history without allowing a long-running operator stream to grow indefinitely.

During a long-running daemon boot, the writer closes a telemetry segment and prunes at `observability.telemetry_retention_prune_interval_bytes`; it defaults to `max(max_bytes / 8, 1 MiB)` (8 MiB with the default cap).

Size is a whole-boot-segment target: if one segment alone exceeds it, Aiur keeps that segment intact rather than truncating lifecycle intervals mid-session.

From the repository root, generate the canonical analytics artifact from one file,
one session directory, or several session roots:

```bash
scripts/aiur-telemetry-dashboard \
  --input ~/.aiur/logs/20260711T120000Z-1234 \
  --input ~/.aiur/logs/20260711T160000Z-5678 \
  --output ./aiur-run.html
```

Passing the common `~/.aiur/logs` root recursively discovers every canonical telemetry stream beneath it.

Add `--repo owner/repo` to recover missing PR-open, trusted-comment, and merge anchors from GitHub at generation time; this optional enrichment reads `GITHUB_TOKEN`, and auth or network failures become visible report warnings rather than blocking local analytics.

Use `--review-resume-grace-seconds N` to tune when a trusted review comment with no observed rework/resume sequence is classified as broken.

The output is one self-contained HTML file with all normalized data, CSS, and
JavaScript inlined. It can be opened directly or served locally by any backend and
makes no view-time network requests. Run
`scripts/aiur-telemetry-dashboard --help` for the complete option list.

While Aiur is running with its browser dashboard enabled, `/analytics` renders the current canonical `telemetry.ndjson` through that same reducer and renderer. The Operations Dashboard links to it only when the input exists; debug-off runs instead show an explicit analytics-unavailable state.

The route accepts no input path parameter and is never browser-cacheable.

The daemon aggregate also records whole-host fleet and build-gate pressure on the normal sampling cadence: occupied agents, configured/max/effective capacity, active and queued builds, and the oldest live queue wait.

Fleet and build observations keep independent state and observation timestamps, so stale or degraded sources render as gaps instead of false zeroes.

The binding admission signal (which host-pressure gate is holding dispatch) and diagnostic load measurements ride along. Status names the CPU PSI threshold, or the load fallback where PSI is unavailable. A growing build queue alone does not hold dispatch.

Because reading the build gate scans its lock files, that probe runs on a reduced cadence and carries the last observation forward, so telemetry never disturbs a real build acquisition. `/analytics`, `aiurdev analytics` (including `--json`), and the self-contained HTML report expose the same pressure evidence.

This telemetry is measurement-only; it does not adapt `max_concurrent_agents` automatically. When [resource-based concurrency](/reference/configuration-agent#resource-based-dispatch-ceiling) is enabled, the dashboard and Analytics concurrency tile report the live dispatch ceiling and the age of its binding reading.

## Sizing a container

On Linux cgroup v2, Aiur uses a **4 GiB peak-RSS working estimate per agent**
for the default fleet cap. Set on 2026-10-23 as an initial memory budget, it is
an estimate, not a measured Claude or Codex result. Workload measurements are
pending a post-deploy run.

When `agent.max_concurrent_agents` is omitted, the cap is the lower of the CPU
rule and the memory rule:

```text
min(CPU rule, max(1, floor(memory.max / 4 GiB)))
CPU rule = max(2, schedulers + floor(schedulers / 4))
```

For a finite cgroup CPU quota, `schedulers` is the quota rounded down, with a
minimum of one.

| Workload | CPU | Peak RSS | Measurement |
| --- | --- | --- | --- |
| Claude turn | Pending | Pending | Post-deploy run |
| Codex turn | Pending | Pending | Post-deploy run |
| Build or test step | Pending | Pending | Post-deploy run |

The CPU sizing estimate permits up to 1.25 agents per scheduler (16 schedulers
to 20 agents), based on a 2026-07-31 16-core host run that saturated near
19–20 agents. This is not a per-turn CPU-use measurement. An explicit
`agent.max_concurrent_agents` always wins.

To measure a deployment, run representative Claude and Codex turns and a build
or test step.

Once per second, sample each agent process tree's RSS and cumulative CPU time
across representative Claude and Codex turns and a build or test step. Record
peak RSS and CPU, date, provider/model, workload, cgroup CPU and memory limits,
and the sampling method in the table.

These limits apply to Linux cgroup v2; cgroup v1 is unsupported. Without a
finite cgroup limit, Aiur keeps the host behavior. The reader checks only the
daemon's own cgroup, so limits on a parent cgroup are not discovered.

If `cpu.pressure` is absent, the CPU pressure gate fails open; a CPU quota then
contributes only to the default cap. Scheduler-based admission diagnostics use
the host's online scheduler count. Cgroup paths are resolved for each sample
file read rather than cached, which adds small per-tick overhead.

With a readable cgroup memory limit, dispatch uses
`memory.current - inactive_file` against `agent.cgroup_memory_threshold`.
This container memory gate replaces `agent.min_free_memory_mb`. Without a
usable cgroup v2 memory limit, dispatch uses the host memory floor.

### Post-deploy checks

The `/post-deploy` page lists manual checks from merged PRs. Add `Post-deploy check: <exact steps>` under `## Local tests`; name required operators, such as `(operator: physical Stream Deck)`. Checks stay pending until an Executor marks them done. Run them after rebuilding the runtime.

## Feature supply attention

`system.feature_supply_low` wakes the Executor when free worker slots exceed
ready feature tickets for 30 continuous minutes. Feature classification uses
telemetry's `work_kind`; readiness uses the dispatch candidate decision before
workers are started.

The attention includes free slots, ready features,
feature todo decline counts, and the five blockers holding the most features,
with cached PR numbers and states. Missing PR evidence is `unknown`.

Land the blocker PRs through normal review, then promote or publish feature
work in goal order. Avoid filling the slots with non-feature work. One
attention opens per episode and resolves after 10 continuous minutes of
sufficient supply.

Paused or unavailable tracker passes interrupt the timers
and interval coverage. Restarts restart timers while retaining open attention.

`analytics/run-summary --json` exposes `feature_supply_daily` by UTC date.
Each row includes `feature_starved_slot_minutes` (elapsed minutes times
`max(0, free - feature_ready)`), `non_feature_during_starvation_minutes`
(elapsed minutes with at least one active non-feature turn during starvation),
and `observed_minutes`.

Text reports print the same totals. Sum rows across
boots for a daily report. No observations means unavailable, not zero.

The daemon records intervals between successful dispatch observations;
transitions between polls have poll-cadence precision.
## Models

The **Models** view lists configured routes in dispatch order, their accounts, usage windows, resets and freshness. Missing meter data stays unknown. It also shows routes held by missing credentials, capacity reserve or provider limits. See the [Models API](/apis/models) for JSON details.
