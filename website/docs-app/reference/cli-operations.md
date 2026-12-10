---
pageClass: cli-reference
---
# CLI operations

## Retention

| Command | Behavior | Example |
| --- | --- | --- |
| `aiur retention report` | Shows reclaimable bytes by rule from closed GitHub workspaces, shared workspace trash, inactive session logs, stale warm bases, and the project hook. | `aiur retention report` |
| `aiur retention apply` | When retention is enabled with `mode: apply`, moves eligible closed GitHub workspaces, logs and stale warm bases into shared workspace trash, then sweeps by age and size. | `aiur retention apply` |

Scheduled runs need `retention.enabled: true`; the default mode is `dry_run`.

## Inspect and operate a running daemon

`aiur status` and `aiur queue show` flag a named list as stalled when it has had no starts for over an hour while dispatch slots are available. Status raises a system attention for each observed stalled list.

`aiur status` reports the running build as `build: <sha> (on main)` when its
stamped commit is an ancestor of the stamped repository's tracked integration
branch (`origin/main` in this repository). Otherwise it reports
`build: <sha> NOT ON MAIN (<n> commits ahead)`.

Status also shows the stamped build age,
the number of commits behind the local tracking ref, and the PR number when
the ref tip's commit subject records it. These fields use local Git objects.
Unavailable age and divergence are shown as unknown.

`aiur status --json`
reports `status`, `commit`, `branch`, `commits_ahead`, `commits_behind`, `built_at`,
`age_seconds` and `tip_pr` in `build`. Unknown values are `null`.

A `workspace_retained` row means provider exit is unproven, or the recovery audit could not be written. It reports the retention age (or `since unknown` for leases saved before retention tracking) and raises one `workspace_lease_retained` attention per lease.

Time alone never releases the lease; a timed-out release returns `{:error, :release_timeout}`. Use `aiur stop` for graceful provider containment; restarting alone does not clear persisted ownership. Recover a local hold with verified reboot, stale owner-PID, or same-daemon idle proof using `aiur workspace-recover <ticket-identifier> <generation>`.

A `workspace_ownership_waiting` row reports the held generation and provider-exit proof state. A reboot changes a local hold with a recorded boot ID to `boot_changed_release_pending`.

If a runner exits without recording its local provider and exit remains unproven, the hold stays in place. Run `aiur workspace-recover` to check whether the workspace is idle in the same daemon session. Release after reboot or same-daemon recovery requires an audit record.

Same-daemon recovery applies to local providers and requires a recorded local boot ID and the matching on-disk lock. The daemon checks for a live runner, a running entry, and local processes or worker ports using the workspace or its reconstruction stage. If it cannot verify the workspace is idle, it keeps the hold.

A stale generation or missing hold triggers reconciliation of the dispatch wait without releasing a replacement generation.

Before release, the daemon appends and fsyncs an audit record with actor, ticket, generation, proof, and timestamp to `workspace-ownership/workspace-recovery-audit.ndjson` in its state directory. Automatic releases identify the guardian; operator retries identify the daemon's OS account.

If writing fails, the lease stays held and status names `aiur workspace-recover <ticket-identifier> <generation>` as the retry command.

| Syntax | Default or important interaction | Runnable example |
| --- | --- | --- |
| `aiur help` | Prints the current launcher usage. | `aiur help` |
| `aiur doctor [--repair]` | Reports EPMD listeners, distribution bind configuration and unsafe mise shims. Probes callable gateway entries with anonymous hello requests and warns when a peer is registered but unreachable. Lists inbound-only entries without probing them. `--repair` consents to regenerating shims. | `aiur doctor --repair` |
| `aiur doctor --webhooks HTTPS_INGRESS_URL OWNER/REPO [OWNER/REPO ...]` | Read-only check for active repository hooks at the ingress URL, required subscriptions, and latest delivery status. Requires `gh` with Webhooks read permission. | `aiur doctor --webhooks https://hooks.example.net/api/v1/github/webhook owner/repo` |
| `aiur status` | In environment-only mode, first reports any missing hosted secrets by variable name. Shows daemon, Decision projection health (stale timestamp and age, or `age unknown`), and capacity status, including `WAKES CURSOR <id> PENDING <count>` for the durable Executor inbox, `DECISIONS open N (E expired) ids=[…] oldest <age> (#ticket, gates M)` for the exact sorted Commands `aiur commands --filter open` lists, naming expired-but-actionable ones (with a trailing `ATTENTION` once the oldest is over 15 minutes old), `TRIAGE needs-triage >1h N (oldest #ticket <age>)` for open `needs-triage` tickets older than an hour (read from the open-ticket projection, so closed tickets never count; the Executor sweep wakes the Executor as each new one crosses the hour while the projection is current, treating the backlog present at daemon start as already seen; the line adds `unknown age M` for labelled tickets without a creation time, shows `>=N … TRUNCATED` when the listing hit its page budget, ends `STALE observed <age> ago` when the listing is not current, and reads `TRIAGE unavailable` when it is not loaded or `TRIAGE unsupported` when the tracker has no open-ticket listing), and `AGENTS occupied/effective (session max=N; configured max=N; binding: ...)`. The line always shows the effective dispatch ceiling and both session and configured maxima, including when they are equal. When operator resume is deferred by fleet capacity, the refusal names the effective ceiling and, when the daemon snapshot has a decision timestamp, its age. Reserved paused entries print one `PAUSED RESERVATIONS N oldest_age=seconds-or-unknown` line; missing timestamps count as unknown age. Reservations expire after 30 minutes. Aiur queues a resume waiting for capacity ahead of new work. A `QUEUE STALLED >1h with free slots: <name>` line flags a named queue list with no starts for an hour while slots are available and raises a system attention. A separate `AIMD envelope=N last_change=<age> reason=<change> holding=<reason>` line shows the current adaptive cap, its most recent transition and the reason it is holding or ramping: `holding: CPU pressure … at or above target …` means the decrease path has floored at the saved safe level and growth waits for the signal to leave the overload zone, `holding: … in the target band …` means the bounded hold is probing upward after `agent.load_cooldown_seconds` while tickets wait, and `holding: envelope is at the configured cap N` means there is no headroom left to grow. Dispatch admission names Linux CPU PSI `some avg60` pressure in percent and its ceiling, or explicitly identifies the load fallback when PSI is unavailable. Memory holds name available MB and the configured floor. The `DISPATCH LOAD` line remains a diagnostic alongside pressure; high load alone does not hold dispatch while PSI is available. Every admission measurement carries `sampled=<n>s ago`, the age of the reading it was taken from, and gains a trailing `STALE` once the daemon has not refreshed it within two poll intervals (never sooner than a minute, never later than five) — so a `load=` figure minutes older than the live `LOAD` line beside it is visible as such rather than reading as current. A GitHub quota hold includes its resource, measured remaining/limit, and observation time, and becomes `github_quota stale` after two missed probes. If a dispatch cycle remains incomplete for more than two polling intervals, status raises `system.dispatch.cycle_stalled` with its stage and replaces the stale admission binding with `dispatch cycle stalled since <timestamp> at <stage>`; cycle recovery clears the alert. Other bindings include `config max_concurrent_agents`, `AIMD envelope`, `paused reservations`, `ticket supply`, `session max_concurrent_agents`, or `none`; `ticket supply` means a recent poll found no queued ticket; `idle backoff active (no dispatchable demand at last poll; polling.idle_widen_factor=5.0, next poll in 599s; ...)` means the last poll found nothing and the daemon widened its cadence by design — the countdown is `polling.intervals.dispatch × polling.idle_widen_factor`, and `aiur --todo <id>` collapses it; `has not polled yet` is shown only when the last tracker fetch failed. When slots are free, the binding names the effective ceiling: `AIMD envelope, effective cap=N` when below the config or session cap, otherwise `config max_concurrent_agents` or `session max_concurrent_agents`; this makes a live envelope level or a restart that dropped a session override visible. When a build-gate lease is held or queued, `status` also prints `BUILD GATE HOLDER slot=… pid=… command="…" held=…` (and `BUILD GATE QUEUED … waiting=…`) so a pinned lease is attributable without reading process trees. The `GITHUB RESOURCES entries=… bodies=… body_bytes=<held>/<cap> process=…` line reports, for the GitHub tracker, what the resource store holds right now: entries, how many still hold a response body, the bytes of those bodies against the 128 MiB cap past which the least recently written bodies are dropped, and the store process's own memory. When the held bytes reach the cap, status raises `system.github.resource_store.cap`; it clears after usage falls below the cap. The store sheds the least recently written bodies on its five-minute sweep, and dropped bodies read as misses. It reads `GITHUB RESOURCES unavailable` when the store is not running. The `GITHUB HOLDS core=<n>/min graphql=<n>/min search=<n>/min` line shows local pacing holds per resource over the last minute; it reads `GITHUB HOLDS unavailable` when the monitor is down. | `aiur status` |
| `aiur status --json` | Prints one JSON object, `{"observed_at": ..., "projects": [...]}`, with a row per project in `projects:` of `~/.aiur/machine`: `id`, `repo`, `state` (`running` or `failed`), `running` (agent count, `null` when unavailable), `observed_at`, `age_ms` and `freshness` of that project's snapshot. `projects` is `[]` on a single-project daemon. `--handoff --json` is unchanged. | `aiur status --json` |
| `aiur workspace-recover <ticket-identifier> <generation>` | Releases only the named held workspace generation after verified reboot, dead owner PID, or same-daemon idle proof. Read the ticket identifier and generation from status. Live workers, stale generations, and unverified exit are refused. The audit log and workspace ownership telemetry record successful recovery. | `aiur workspace-recover ENG-123 7` |
| `aiur capabilities [--json]` | Reports identity, repository, Executor and sorted capability states, reasons and dependencies, with observation age and freshness. JSON matches the HTTP report. Works with `--no-dashboard`; needs a running daemon. Reports exit 0 even when capabilities are unavailable. | `aiur capabilities --json` |
| `aiur usage [<provider>] [--json] [--summary]` | Shows a shared provider snapshot, or one of `claude`, `codex`, `github`, `broker`, `ticket`, `netlify`, or `openrouter`. Under each provider it prints one indented row per registered account (name, email, % left, weekly and five-hour % used with the time to each reset, freshness, age, last error), and `--json` and the HTTP API carry the same rows as `providers.<provider>.accounts`, with resets as ISO 8601 `weekly_resets_at` and `five_hour_resets_at`; an account with no reading reads `unknown`, and a missing or past reset reads `reset unknown` (`null` in JSON). `--summary` prints the provider rows only. JSON uses the same `aiur.usage` envelope as the authenticated HTTP API. Unknown and stale readings keep their freshness and age rather than becoming zero. `aiur usage github` ranks Core and GraphQL callers with call counts, hourly rates and share of attributed points. `aiur usage openrouter` lists every configured `openrouter:` route with the spend recorded per route and model, plus the key's remaining credit and the limit it is measured against, and the route key's provider-reported usage and limit from OpenRouter's `/key` endpoint (polled at most every five minutes); a route with no recorded reading says `no reading`. Claude and Codex also list [duplicate and unconfigured accounts](/guide/claude-accounts#duplicate-and-unconfigured-accounts) with a fix; `fields.accounts` is CLI only. | `aiur usage openrouter --json` |
| `aiur usage codex --refresh` | Queues a Codex usage probe on the running daemon. Run `aiur usage codex` to read the new observation. A configured Codex backend also re-probes on the usage cadence when its reading is missing, stale, exhausted, or past its reset, even without agents or a dashboard. Remote refresh requires write scope with the agents category. | `aiur usage codex --refresh` |
| `aiur capacity report --since <date> [--json]` | Reports the capacity policy's validation metrics since a date (`2026-11-01`) or an ISO 8601 time. The metrics are: worker dispatches that broke a reserve; reserved-account samples at or below the reserve while a worker ran; Codex share; OpenRouter dispatches made while another source was allowed; source periods whose spend passed their limit; and unknown readings shown as numbers. Each metric prints its count, population and unknown count. Dispatches are split into windows by the `agent.priority` in force. The report reads `capacity.ndjson` and `telemetry.ndjson` from every retained run's `log/` directory. The daemon appends one `capacity.ndjson` sample per usage probe interval and bounds the file with the `observability.telemetry_retention_*` limits. A figure the daemon does not record, such as the reserve before a capacity policy is configured, counts as unknown. | `aiur capacity report --since 2026-11-01 --json` |
| `aiur capacity [--json]` | Shows the capacity ("Energy") view: per source and account, the state dispatch would give it now (`available`, `last_resort`, `reserved`, `limited`, `exhausted`, `held` or `unknown`), with remaining and projected percent, reserve and open holds. It is computed by the same policy and reservation ledger dispatch uses. `energy.level` is the largest headroom above its reserve that an allowed, non-last-resort account has, from 0 to 1; it is `null` when unknown, never 0 or 1. `selection` in the JSON, and the closing `order(policy, age): ...; static: ...` line (also printed by `aiur status`), give the effective account order, only under `smart` or `headroom`, with each entry's class, remaining percent, hours to reset, burn, projected waste and hours to dry; unknown figures are `null` in JSON and `unknown` in text. JSON is the `aiur.capacity` v1 contract served by `GET /api/v1/capacity`. | `aiur capacity --json` |
| `aiur accounts [<harness>] [--json]`; `aiur github-cost [--budget <budget>] [--format <format>] [--json]`; `aiur github-usage [--json]`; `aiur ticket-usage <ticket> [--json]` | Deprecated compatibility aliases print deprecation lines. `accounts` keeps its account report and harness filter; GitHub aliases retain ranked cost and per-actor reports. `github-cost` accepts budgets `graphql`, `core`, or `all`, and formats `auto`, `table`, or `records`; `ticket-usage` keeps per-ticket results. | `aiur github-cost --budget core --format records` |
| `aiur agents` | Prints each active agent's state and current activity, including startup and scheduled retries. `starting` means a worker was dispatched and has yet to start a provider turn. While an agent workspace hook runs, `agents`, `status`, and `watch` show the hook name and elapsed seconds. `retrying` means no worker is live; the row includes the last failure reason and time when known. `aiur status` and `aiur watch` use the same startup and retry distinction. A Codex process that exits before handshake also leaves its numeric exit status and a bounded, redacted diagnostic in the daemon's `<logs-root>/log/<repo>.<ticket>.startup-failures.ndjson`, correlated with the `agent_spinup` telemetry attempt. The file retains the last 50 records. An agent with an open decision, or one that asked for input, reads `waiting` with `(waiting_for_human: <cause>)`, the same wait `aiur status` prints as `waiting=waiting_for_human`. A `rework` label alone is agent-owned work and never reads as waiting for a human. | `aiur agents` |
| `aiur ledger` | Reports open tickets beyond their state-age limits from the daemon snapshot, including snapshot age, reason, and ticket age. Limits are 30 minutes for `agent:merging`, 1 hour for `agent:error`, `agent:ci-wait` and `agent:rework`, 6 hours for `agent:in-progress` and `agent:human-review`, and 24 hours for `agent:todo`. It also reports stale blockers and state labels whose prefix has no live instance owner. Stale todo tickets use the bounded dependency cache/API read (up to 20 oldest tickets per listing); failed or capped reads say blocker status is unavailable. Truncated snapshots are marked partial and do not resolve missing ledger rows. Unavailable snapshots are reported as unavailable. | `aiur ledger` |
| `aiur units` | Reads the Dashboard Units projection. Choose `--scope live\|unfinished\|all\|none`, repeat `--condition active\|alert\|paused\|queued\|finished` (`queued` means waiting for dispatch or retry, unrelated to `agent:queued` membership), choose `--format auto\|table\|records`, or add `--json`. | `aiur units --scope unfinished --condition active` |
| `aiur units --condition alert` | Repeats to require any of the selected Unit conditions. | `aiur units --condition alert --condition paused` |
| `aiur units --format records` | Chooses `auto`, `table`, or line-oriented `records` output. | `aiur units --format records` |
| `aiur watch [--changes]` | Shows changed fleet rows by default; `--changes` makes that default explicit. | `aiur watch --changes` |
| `aiur watch --full` | Prints all fleet rows. | `aiur watch --full` |
| `aiur watch --once` | Requests the one-shot form. | `aiur watch --once` |
| `aiur watch --interval 5` | Re-renders until interrupted. The interval must be a positive number of seconds. | `aiur watch --interval 5` |
| `aiur alerts` | Prints an `event: "alert_feed_summary"` line (`open_count`, `archived_count`, `retention_days`, `history_count`), then open attention items, then the latest 100 other retained alerts, each group oldest first, with an `event: "alert_feed_truncated"` notice when older rows are omitted. Open items first seen more than 14 days ago are counted in `archived_count`, not listed. Closing a ticket resolves its open attention items. `--limit <n>` (positive integer) changes the history cap; `--all` removes it and lists archived items. Repeated active attentions carry the latest event’s `timestamp` and text; `first_seen_at` retains the opening time. | `aiur alerts` |
| `aiur alerts --needs-attention` | Filters to unresolved alerts requiring Executor action, after the summary line. Never truncated; archived items still need `--all`. | `aiur alerts --needs-attention` |
| `aiur alerts ack ticket.<id>.agent.attention.duplicate-dispatch --executor-id <id>` | Operator-only. Records the operator id in the durable alert ledger and clears an active duplicate-dispatch reminder on its next check. Other attention types cannot be acknowledged with this command. | `aiur alerts ack ticket.42.agent.attention.duplicate-dispatch --executor-id operator` |
| `aiur executor-sweep [--json] [--apply]` | Lists prioritized findings from local daemon and cached GitHub state. GitHub run and required-check findings include the age of the matching cache entry; findings older than five minutes or with no known fetch age are marked `unverified` and tell the Executor to verify them in GitHub before acting. `--apply` reports any applied safe action; findings that need operator judgement remain recommendations. Ticket checks cover open tickets only; aged `needs-triage` tickets appear as one finding with their count and oldest ticket. A PR conflicting with `main` while its ticket waits in `agent:ci-wait` or `agent:human-review` appears as `conflicting_waiting_pr`. The daemon's periodic sweep wakes the Executor once per new or changed finding, and that record survives a restart. With no record yet, the first sweep stores ordinary findings without waking. A partial sweep names the skipped checks and sends one attention for the unavailable sources. The PR checks omit cached PR rows older than one hour. | `aiur executor-sweep --json` |
| `aiur set <key> <json>` / `aiur set --list [--json]` / `aiur set --unset <key>` | Validates an allowlisted dotted setting with the running build before storing it per instance; accepted values apply live within one reload poll and survive restarts. Mutations are operator-owned and cooperatively refused when caller path evidence matches a configured or live agent workspace; #6075 tracks authenticated operator-token enforcement. List output includes value, source, revision, actor, build, and application timing. Unset restores YAML. `set max-agents <n>` sets a cap that survives restarts. A live reload that changes `agent.max_concurrent_agents` clears the override. With resource-based concurrency, the configured cap still applies. `set max-agents` does not wait for the orchestrator: on a busy daemon the cap is saved and takes effect, the command exits 0, and `aiur status` may show the old cap until the daemon catches up. If the launcher itself times out reaching the daemon (exit 124), check `aiur status`; the change may not have applied. `aiur set --help` also explains editing `.aiur/config` for hot reload and checking `aiur status`; see [Changing config on a running daemon](/reference/configuration#changing-config-on-a-running-daemon). | `aiur set agent.max_concurrent_builds 2` |
| `aiur config explain <key> [--project owner/repo] [--json]` | Read-only. Prints the effective value of one dotted config key, the layer that owns it (L0 default, L1 machine, L2 user, L3 project, L5 runtime), its source file, and each lower layer it overrode. A project file replaces the user file rather than merging with it, so L2 shows only when no project file exists. L4 and L6 print `unavailable` until they have readers. A key set nowhere prints the default with L0; secret keys print `<redacted>`. Exit 64 for an unknown key or project. | `aiur config explain agent.max_concurrent_agents` |
| `aiur set --help` | Explains runtime overrides, the session-only agent cap, and editing `.aiur/config` for hot reload without restarting. Check `aiur status` for rejected reloads. | `aiur set --help` |
| `aiur pause` | Turns on the global pause switch. It stops new agent starts while already-running agents continue and remain observed by the poll cycle. The switch is persisted with its source and survives restart; a failed persisted-state read starts paused. | `aiur pause` |
| `aiur resume` | Turns off that global switch. Lifting the pause schedules a prompt poll, so dispatch resumes within one base interval rather than waiting out the idle poll backoff. | `aiur resume` |
| `aiur pause --all-gateways [--as ID]` | Pauses every gateway, not just this one. It records one `fleet.pause` change in shared intent (human slot, or the Executor slot with `--as ID`), applies it here, and calls each registry peer with a `url` directly. It prints one line per gateway: `paused now`, `will pause on reconnect` (the store has it; a gateway that was offline pauses on its next sync, before it dispatches anything, and reads `paused (fleet)` in status) or `unknown` (neither the store nor the peer took it; retry once the store is reachable; exit 69). A peer's `held (clock skew)` means its clock is over 60 s behind the issuer. Local `aiur pause` is a separate switch and is unchanged; running agents are never stopped. Only `--as ID` may accompany it. | `aiur pause --all-gateways` |
| `aiur resume --all-gateways [--as ID]` | Clears the fleet pause the same way (`resumed now`, `will resume on reconnect`). A human resume clears every slot; an Executor resume clears only the Executor slot and prints `still paused: a human pause is set` when a human pause remains. Bare `aiur resume` on a gateway held only by the fleet pause is refused and points here. | `aiur resume --all-gateways` |
| `aiur pause --project owner/name` | With `projects:` configured, pauses dispatch for one project. The flag survives restart. `aiur resume --project owner/name` lifts it. Ticket IDs narrow either command to those tickets in the selected project. | `aiur pause --project acme/app` |
| `aiur pause` (with `projects:`) | Pauses the whole gateway: one `gateway-pause.json` beside the project state directories, applied to every project at once. A project's own pause is a separate flag, so `aiur resume` never clears it. An unreadable gateway file holds every project paused. | `aiur pause` |
| `aiur pause 142 143` | Requests a safe-boundary pause for named tickets. | `aiur pause 142,143` |
| `aiur pause --all` | Requests a pause for every active ticket. | `aiur pause --all` |
| `aiur park 142` | Releases a paused ticket's fleet reservation. It keeps the fence until a poll has observed `agent:parked` and a later poll sees it removed; this prevents a stale poll during the label write from reactivating the agent. `aiur resume` clears the park marker directly. A pause that holds no slot, including any pause on an `agent:ci-wait` ticket, is refused with that reason. Run right after `aiur pause`, it waits for the pause to reach the agent before it parks, up to 20 seconds in total across all targets; a target still pending then is reported with that reason. Use [`--project`](./cli-options#choosing-a-project) to select the project. | `aiur park 142` |
| `aiur park --clear 142` | Queues a tracker update that puts the parked ticket in todo and removes its park marker, even at full agent capacity. Normal dispatch picks it up when eligible. Clearing an already unparked ticket leaves its state alone. Use [`--project`](./cli-options#choosing-a-project) to select the project. | `aiur park --clear 142` |
| `aiur blocker confirm\|dismiss <ticket> <blocker>` | Aiur alerts the Executor when a worker declares an advisory blocker. `confirm` pauses a running worker and holds fresh dispatch until the blocker merges or closes, even if the GitHub dependency list omits it. `dismiss` keeps the link advisory and silences the alert. Planned links follow their configured start trigger. | `aiur blocker confirm 741 739` |
| `aiur take 142` | Adds `agent:executor:<owner>` to keep an Executor-owned ticket out of fleet dispatch without reserving an agent slot. The owner is resolved in the invoking shell from `AIUR_EXECUTOR_OWNER`, then the current OS user. Taking a ticket stops a running fleet worker. `aiur status` shows the owner. A bare `agent:executor` marker is also treated as a hold with unknown owner. Remove the marker with `aiur release 142` or delete the label in GitHub. | `aiur take 142` |
| `aiur release 142` | Removes the current Executor owner's marker so normal fleet dispatch can claim the ticket again. Remove another owner's `agent:executor:<owner>` label or a bare `agent:executor` marker directly in GitHub. | `aiur release 142` |
| `aiur resume 142` | Resumes a paused ticket, including one whose pause is still pending, or starts an idle eligible ticket. If ownership admission is still in progress, it prints `resume pending`. It also reactivates a deactivated agent and starts a new worker for a completed one, as the dashboard and API do, and names the prior state (`was: deactivated`, `was: completed`). It reports `already running` only when a live worker is working the ticket, and `already running (sleeping ...)` for an idle agent whose stream closed. A queue-held idle ticket reports `build_queue_hold`; use `aiur queue release` first. It refuses by name an agent whose worker failed to start (the retry schedule owns that restart), an agent whose worker is gone, and an idle ticket held by an open blocking decision, which it names by id; answer the decision, then resume. During a global pause, per-ticket resume is refused until global resume. | `aiur resume 142` |
| `aiur resume --all` | Resumes every individually paused ticket. | `aiur resume --all` |
| `aiur redispatch <ids…> [--backend <backend>]` | Stops each live worker immediately and starts one replacement from the same ticket workspace and branch. Uncommitted files remain in place for the replacement; output held only in the old session is lost, so save important output into the workspace first. Omitting `--backend` uses current routing and account selection without changing ticket labels; specifying an exact configured backend name pins the replacement and stores `model:<backend>` on the ticket. | `aiur redispatch 142 --backend codex` |
| `aiur rework 142 --reason <text>` | Moves a ticket back to `agent:rework` and leaves its PR as it is, so a ready PR stays ready. Until the worker receives the queued reason, the agent state tool refuses review and CI handoffs, and CI cannot move the ticket to `agent:ci-wait`. The command resumes a paused worker or starts one. If ownership admission is still in progress, it prints `resume pending` and exits 0. With no free slot the reason and label are still recorded and the command exits 0; the turn starts when a slot frees. Any other refused start exits 1 with the reason; the label and reason stay recorded. | `aiur rework 142 --reason "update the board test"` |
| `aiur rework 142 --reason <text> --key KEY` | Runs the rework at most once for KEY (1–128 of `A-Z a-z 0-9 . _ : -`). The first call keeps a receipt with the reason's request id for 24 hours, across daemon restarts. A repeat with the same ticket and reason prints that receipt and queues nothing; other arguments under the same key exit 65; a key whose call is still running exits 75. A first call that failed runs again. | `aiur rework 142 --reason "round 2 needs work" --key recon-142-r2` |
| `aiur reset-budget 142` | Clears a named ticket's dispatch-budget latch. It does not accept `--all`; `resume` cannot clear this latch. | `aiur reset-budget 142` |
| `aiur listen-mode <ticket> [mode] [--actor human]` | Reads or sets a ticket's listener mode (`steer`, `sync`, `async`, `mute`). Async is pings only; mute is silent. Writes use compare-and-set; `--expected-version N` pins the version (otherwise the command reads it first). Conflicts print the current record and exit 3. `--actor human\|executor` records the caller (default human). `--json` includes requested/effective mode, reason, version, actor, `observed_at`, `age_ms`, and freshness. | `aiur listen-mode 142 async --expected-version 0 --json` |
| `aiur message 142 "Check review"` | Enqueues Executor text on the native agent queue. Conversation sends follow the ticket’s listener mode, default `sync`: input waits until the turn ends. `steer` delivers mid-turn when supported; `async` nudges on an addressed message while holding its body for agent pull; `mute` holds input silently. Messages leave an operator-paused worker paused until `aiur resume`; only workers that paused themselves for input resume on a message, in Sync or Steer. Sending reactivates a deactivated entry unless its listener mode is mute. If no worker is running for the ticket, it reports `queued for next worker on #142 (request N)`. That queue survives daemon restarts; the message is delivered when the ticket's next worker starts and claims its queue. At most 256 undelivered next-worker messages (pending or claimed but not yet acknowledged by the provider) are persisted; when full, the send fails instead of reporting that it was queued. Text must be nonblank and at most 8,000 characters. Otherwise, the command reports `delivered message to #142` once a running agent has claimed it, or `queued message for #142 (request N); delivery is unconfirmed`. Both are successful enqueues and exit 0. Use `aiur message --status REQUEST_ID` to check the queued message: it remains queued until claimed, then reports delivered (or consumed if the worker has already acted on it). | `aiur message 142 "Check the latest review"` |
| `aiur message 142 --message-id ID "Check review"` | Names this send. A repeat with the same id, ticket and text returns the first copy and queues nothing new. The same id with other text is refused. Use it only to retry a send whose outcome was unknown. | `aiur message 142 --message-id cli-1a2b "Check the latest review"` |
| `aiur stop` | Gracefully stops the BEAM and its tmux lifetime session, reaping agent process trees and workspace-rooted descendants before a final launcher backstop removes stragglers. A stopped daemon makes `stop` and `--todo` exit nonzero. | `aiur stop` |
| `aiur restart` | Stops the running session, refreshes the release, and starts it again detached. See [Restart semantics](#restart-semantics). | `aiur restart` |
| `aiur restart --keep-agents` | Hands compatible live providers to the successor. Preparation honours `AIUR_CONTROL_RPC_TIMEOUT_SECONDS` and retries with backoff (3 tries by default); if it still fails, restart refuses, exits non-zero and leaves the daemon and its agents running, unless `--allow-plain-fallback` accepts a plain restart. A startup or adoption-report failure after the stop still falls back to a plain restart and records an attention. See [Which backends keep their agents](#which-backends-keep-their-agents). | `aiurdev restart --keep-agents` |
| `aiur status --handoff [--json]` | Last handoff id, timestamps, gap and `adopted[]`/`fallback[]` with before/after provider pids and session ids; text output also shows the durable launcher phase/reason from the latest keep-agents restart; JSON is `null` before any handoff; alerts record `system.restart.handoff.completed` / `.fallback`. | `aiur status --handoff --json` |
| `aiur agents [--all]` | Prints running and retrying agents plus idle tickets that need attention; summarizes the remaining idle count. `--all` includes every idle ticket. | `aiurdev agents --all` |
| `aiur agents --json` | Current running agents with issue, provider pid, session id and adopted handoff id. `skill_preload` lists the skills inlined into the worker's prompt with each one's reason (`mapped`), whether the mapped set exceeds the budget (`over_budget`) and which mapped skills were listed for on-demand reading instead (`overflow`), the mapped names that are not installed (`missing`), the inlined `bytes` and the `max_bytes` budget. It is `null`, not empty, when the preload is unknown, as for an adopted session. The envelope is `aiur.agents` v1; its schema and generated `AgentsStatus` type are in `@aiur/contracts`. | `aiurdev agents --json` |
| `aiur restart --no-build` | Bounces the daemon on whatever release is already on disk. Use it for a fast restart, or to bounce without taking uncommitted source edits live. It has no effect on the installed `aiur`, which never builds. | `aiur restart --no-build` |
| `aiur upgrade` | Installs the newer `aiur-cli` on your channel (`latest`, `next`, or `nightly`) and reports the version before and after, with the restart step to actually pick it up. Refuses under the `aiurdev` development launcher (`scripts/aiurdev upgrade`), for Homebrew installs (releases are npm-only right now), and while a daemon is running — pass `--force` to upgrade a live install anyway. It never downgrades: a `nightly` or `next` user is measured against their own channel, never against a lower `latest`. | `aiur upgrade` |
| `aiur upgrade --force` | Upgrades even while a daemon is running. The running daemon keeps the old code until you restart it; in-flight agents are unaffected until then. | `aiur upgrade --force` |
| `aiur cleanup-stale` | Lists and reaps stale manual-smoke processes and sockets. | `aiur cleanup-stale` |
| `aiur cleanup-stale --dry-run` | Reports stale leftovers without reaping them. | `aiur cleanup-stale --dry-run` |
| `aiur pr merge <N> --reviewed-sha <sha> [--dry-run] [--approve-body-file <file>] [--inherited <check>]` | Requires an allowlisted human identity and ten-minute gates for head, draft, changes, CI, conflicts, attribution and merge result. Configured review policy controls the exact-head review gate. Legacy rules use the account mode. Agents and Apps refuse. Queues report `ENQUEUED`; rerun after merge. Exit 0: merged/enqueued/observed/dry run; 2: refusal; 1: tool error. Records: `~/.aiur/logs/pr-merge/`; observed merges notify `system.pr.merged`. | `aiur pr merge 42 --reviewed-sha <40-character-sha> --dry-run` |

The launcher checks each recorded agent's process start identity before signalling it. Crash-recovery pidfile entries from older releases that lack this identity are skipped.

### Units

`aiur units --json` includes `auxiliary.running_build` with the running daemon's
release-stamp `sha` and `built_at` (UTC). Missing stamp fields are `null`; the
collector never substitutes the current checkout's commit or file time.

### Fleet status and messages

`aiur agents` and `aiur status` show up to ten recent `DISPATCH` lines from the current daemon. Each line names the selected ticket and any higher-priority candidates skipped for that slot, with the reason recorded by the dispatcher.

With [resource-based concurrency](/reference/configuration-agent#resource-based-dispatch-ceiling) enabled, `aiur status` and `aiur agents` print a `DISPATCH CEILING` line with the effective limit, binding signal, and sample age. In `status`, this replaces the `AIMD` line.

`aiur status` prints [Executor status](./cli#executor-status) and a `TOOLCHAIN observed_at=… age_ms=…` section with one row per worker CLI: version, install kind, path, and `current`, `WARNING behind <latest>; update: …`, `BELOW MINIMUM <min>, <backend> dispatch held` or `latest unknown`. The first check starts at `TOOLCHAIN unavailable (not checked yet)`.

Waiting rows in `aiur agents`, `aiur status` and `aiur watch` append the reason, owner and elapsed age, for example `· backing_off · RetryEngine · 45s`. `aiur agents` summarizes ordinary idle tickets in one count; use `aiur agents --all` to print every idle row.

The bracketed suffix in `aiur agents` and `aiur status` also gives the capacity policy's reason, and `aiur units` adds it to each Unit line:

- A running row names its source, why it was chosen and the reading taken at dispatch: `codex/default (preferred; 62% left at dispatch, reading 40s old)`. The age is the reading's age at dispatch, not now. Reasons are `preferred`, `only allowed source`, `last resort` and `pinned`; a `last resort` choice also lists why each other source was passed over.
- When the policy allows no source, a queued row reads `waiting: no authorized source:` with one clause per source, such as `codex limited; claude/default Executor reserve (reading 25% left, reserve 30%)`.
- A reading with no value reads `usage unknown`, and a limited source reads `exhausted`; neither shows a percentage. A stale reading adds `stale`, and one with no observation time reads `age unknown`.

An unrecorded start, dependency wait or lifetime-latch wait reads `since unknown`. Blocker edges have no recorded start, and lifetime latches store only a dispatch count. Retry rows read `since daemon start <UTC time>` because retry state resets on daemon restart.

`status`, `agents` and `watch` print ages such as `FLEET SNAPSHOT 2s old` and `CAPACITY OBSERVATION 2s old`. A stale fleet view shows the last good snapshot with its age. Fleet projection runs independently of dispatch. Rows carry their own observation age. A missing observation renders `age unavailable`.

JSON observations report group ages. `per_ticket.oldest_ticket_id` and `oldest_age_ms` identify the oldest retained ticket, which can predate the newest observation after a partial poll. Capacity slots use capture time; cached load uses `capacity.dispatch_observation`. Startup evidence is in `<repo>.<ticket>.startup-failures.ndjson` under run logs.

The status JSON payload adds `waiting: {reason, owner, cause, since, age_ms}` to running, retry and idle rows. Unknown causes use `unknown`; unknown timestamps and ages are `null`. Ages describe the snapshot's observation.

For a held `todo` ticket, the row also shows the dispatch hold kind, owner, first observed time, and release condition. A `bookkeeping` row describes dispatch in progress or waiting for reconciliation.

The lifecycle fence changes the waiting owner, cause and since, and adds sorted `pending_item_ids` to JSON and text. The `waiting_reason` atoms stay unchanged. Review events immediately start a replacement for a completed worker. Handoff refusals name each ID, kind and delivery path. `aiur_read_messages` acknowledges held messages.

Inactive providers' fences expire on a poll two minutes after the first input. For live workers, a poll or handoff drops fence protection for missing or undeliverable items. Other unreadable items leave the fence after two minutes. The `lifecycle_fence_expired` attention names released IDs. Expiry preserves queued input.

Per-ticket `aiur resume` and `aiur reset-budget` perform tracker reads and label writes outside the orchestrator process, so slow tracker requests do not hold up its control calls. Budget changes and resume eligibility checks remain serialized in the orchestrator.

If the orchestrator does not answer a per-ticket `aiur resume` or `aiur reset-budget` mutation in time, the command exits 124 and reports `outcome unknown`. The queued request may still apply after the command exits. Check the ticket status and log before retrying; a reset is confirmed by its completed dispatch-budget reset alert.

See [listener modes](/concepts/operating-aiur#listener-modes) for mode semantics, support, and consuming async reads.

Listener mode writes are stored for the ticket run, including stopped tickets, and survive restart. Unknown tickets are refused. Conversation sends use the effective listener mode; new runs default to `sync`. An unavailable listener specification refuses conversation sends instead of interrupting.

`aiur message` prints `accepted under <mode> listener mode` when its receipt carries the mode. Command answers and coordination digests keep their separate delivery policies.

With async support usable, leaving `async` queues one notice with the unread count. The control projection declares `backlog_on_leave_async: notice` (Khala uses `skip`). Earlier bodies stay pull-only through `aiur_read_messages`. Aiur also shows this notice when leaving `mute` for Sync or Steer; that Mute-exit behavior is an Aiur extension outside spec v1.

In Sync, unaddressed agent event broadcasts do not wake an idle agent; they wait for its next turn. Actionable signals from declared blockers are addressed dependency inputs and still wake it.

If the pull tool becomes unavailable, held bodies follow the effective mode instead; no new pull notice is queued. An empty backlog adds no notice. Returning to `async` supersedes an undelivered backlog notice.

Use `--idempotency-key KEY` on `listen-mode` to retry an uncertain write with the same mode and `--expected-version`. A write timeout reports `outcome unknown` and the key; it does not prove failure. `--actor executor` is permitted for a worker's mode.

The authenticated HTTP equivalent is `GET /api/v1/:issue_identifier/listen-mode` or `POST` to the same path with `{mode, expected_version, idempotency_key, actor}` (`actor` defaults to `human`).

POST uses the message endpoint's origin/header and dashboard-writable protections.

Success returns the record and `routing: "listener"` (or `"unavailable"` if the listener specification is unusable); stale versions return `409 {error: "mode_conflict", current: …}`, invalid metadata returns 422, unknown tickets 404, and unavailable/unknown outcomes 503.

GET remains available when the dashboard is read-only.

The daemon enqueue RPC allows 30 seconds; the CLI allows 70 seconds total. Dashboard and HTTP sends allow 30 seconds (60 with reconciliation). CLI reports delivered or queued with a request id; check with `aiur message --status REQUEST_ID`. On timeout, the message may still be queued; retry only with the same `--message-id`.

Only a retry with the same `--message-id` is safe. It returns the first copy instead of queueing a second one. The same text sent without that id is a new message. The HTTP API accepts an optional `message_id` too; a request without one is never deduplicated.

`POST /api/v1/:issue_identifier/messages` also takes two optional fields:

| Field | Effect |
| --- | --- |
| `delivery` | `steer` or `sync` for this message only. `steer` delivers mid-turn when the worker supports it and otherwise waits for the next turn; the ticket's listen mode is unchanged, and a muted ticket stays muted. |
| `attachments` | Up to 8 `{name, mime_type, data}` items, `data` base64, with Command media types and size caps. Each file is written to `.aiur/inbox/<message_id>/` in the worker's workspace and named in the message text. They need a running worker whose workspace is on this host (409 `attachments_need_local_worker`). |

`GET /api/v1/:issue_identifier/messages/:request_id` returns that message's receipt: `queue_status`, `receipt` (`accepted`, `held_async`, `harness_queued`, `read` or `failed`), the `listener_mode` it was delivered under, and its `delivered_at`, `read_at` and `consumed_at`.

A request id sent to another ticket returns 404. Receipts of messages to a running worker do not survive a daemon restart.

### Restart semantics

| Restart case | Result |
| --- | --- |
| Keep-agents verification | Save `aiurdev agents --json`, run `aiurdev restart --keep-agents`, then inspect `aiurdev status --handoff --json`; each issue must be adopted with matching PIDs and sessions or have a fallback reason. |
| Several projects | Each project keeps its own handoff record (`<project state directory>/handoff/current.json`, tagged with the project id) and judges its own config fingerprint on boot. Changing `workspace.root`, the tracker or `worker.ssh_hosts` in one project falls back only that project's agents with `config_changed`; the others are adopted. A record from another project is never adopted (`project_mismatch`). `aiur restart --keep-agents` prepares every running project (`Aiur.Handoff.All.prepare_all/1`), and `aiur status --handoff` merges the projects' reports: the handoff id is the comma-joined per-project ids and `adopted[]`/`fallback[]` list every project's agents. |
| Refreshed release fails during startup | When `aiurdev restart` rebuilds and the new release exits before becoming ready, restart restores the saved previous release at the configured release path before booting it with the same keep-agents handoff. This keeps its runtime assets available to the running daemon. It reports the previous build SHA and first startup error, and raises a critical `system.restart.rollback` alert. |
| Installed `aiur` | Bounces the pinned release without building. |
| Development release | Stages and verifies the release before stopping the daemon. A failed build leaves the current daemon and release in place. |
| Daemon already stopped | Starts it, with or without `--keep-agents` (there are no agents to hand off). |
| Interrupted (`SIGINT`, `SIGTERM`, `SIGHUP`, for example a caller's `timeout`) | Before the stop: aborts with nothing changed. After the stop: finishes the start, then exits 128 + the signal number. |
| Daemon still answers after stop | Aborts before installing the staged release. |
| Startup boot fails | Cleans up and retries once; exits nonzero if the retry also fails. |

A development restart checks for free space equal to three installed releases before staging. If another build holds the lock, restart reports its PID and the lock age.

For a GitHub checkout, a failed rebuild queues a repair issue at priority 1 and complexity 2. The issue includes the last 50 build-log lines with recognized environment credentials redacted. Each GitHub CLI call has a 30-second deadline.

After-stop failures report that the daemon was not restarted. If the daemon stops after preparing the handoff and startup has yet to begin, providers remain available until the configured relay orphan timeout (default 30 minutes). Without `--keep-agents`, restart reaps agents as `stop` does; with it, agent sockets, relays and the pidfile survive.

The `HANDOFF` line reports the snapshot-to-adoption gap, total adoption time and elapsed time per worker. The launcher's last-restart diagnostic keeps the line with the prepare RPC, stop through node-name release, and boot through startup confirmation in whole seconds. Boot includes adoption.

The cold poll measures from runner release until the first dispatch cycle settles, including any startup cleanup wait. It can still be pending when restart returns. Read the updated timing with `aiur status --handoff` or find it by handoff ID in the daemon log.

Set `AIUR_RESTART_HANDOFF_SLOW_SECONDS` on the restart command to change the threshold for a `system.restart.handoff.slow` attention. The launcher defaults to 90 seconds and uses that default for invalid values. The attention fires when the completed snapshot-to-adoption gap exceeds the threshold.

### Which backends keep their agents

`restart --keep-agents` asks each backend's registry entry how its live session
crosses the restart, so a new backend cannot be silently assumed compatible:

| Backend | Handoff | What survives the restart |
| --- | --- | --- |
| `codex` | relay | The provider process keeps running; the new daemon re-attaches to its relay port and the in-flight turn continues. |
| `claude` | relay | Same as `codex`: the app-server process is handed over and the turn continues. |
| `claude-repl` | repl | The tmux pane keeps running; the new daemon rebinds to it and replays the drained hook events. |
| `openrouter`, `deepseek`, `kimi` (OpenAI-compatible) | in daemon | The conversation lives in the daemon, so it is snapshotted at a safe step boundary and restored into a fresh session in the new daemon. An agent whose chat-completions call is still in flight answers from the last completed step and the successor replays that request, so a busy worker is adopted instead of reported as a `snapshot_timeout` fallback. The successor resolves its own credentials; the API key is never written to the handoff record. The model the route resolved travels in the snapshot, so a model set only in `agent.priority` survives the restart instead of falling back with `:missing_model`. |
| `muse` | none | The provider is a child of the daemon, so it cannot be handed over. Those tickets resume from their workspace after the restart. |

Paused agents are skipped. Incompatible agents and agents that time out or exit
during snapshot resume from their tickets.

On fallback, the launcher stops any surviving successor and starts Aiur without
handoff adoption. Use `aiur status --handoff` for the reason and `aiur alerts` for
the attention. Release keeper upgrades retain their own rollback policy.

Local boot attempts allow ten minutes each, including readiness RPCs. The
launcher retries one failed boot and waits up to 120 seconds for the old node
name to clear. Handoff preparation and reporting allow 120 and 130 seconds
respectively. A prepared daemon that stays up releases the handoff after ten minutes.

A restart can make Aiur delete or recreate a ticket workspace that still has uncommitted changes or commits not held by a remote; Aiur saves local work first ([Saved uncommitted work](#saved-uncommitted-work)), and under `scripts/aiurdev`, `restart` verifies that the refreshed release came from the expected checkout and commit.

| Development refresh evidence | Result |
| --- | --- |
| Rebuild verified against the expected checkout and commit | Starts the rebuilt release. |
| Rebuild cannot be verified | Leaves the daemon stopped, exits with code 70, and names the unconfirmed builder. |
| Custom build command without verification support | Starts and reports the result as unverified. |

### Saved uncommitted work

Before Aiur deletes or recreates a local ticket workspace that has uncommitted changes or commits not held by a remote, it saves them in `wip-preserved/<workspace>/<timestamp>/` under the runtime state directory. The directories have mode 0700 and the files 0600, because untracked files can hold secrets.

Each save holds these files:

| File | Content |
| --- | --- |
| `tracked.patch` | A binary patch of the staged and unstaged tracked changes. |
| `untracked.tar` | The untracked files that are not ignored and are within the size bounds. |
| `unpushed-commits.bundle` | The commits that no remote-tracking ref holds, if there are any. |
| `manifest.json` | HEAD, branch, file lists, `skipped_untracked` and the restore commands. |

The save has bounds, set by the `workspace.wip_*` keys in the [configuration reference](/reference/configuration#workspace). A skipped untracked path is listed with its size under `skipped_untracked`. A skip never stops the delete.

The restore commands apply the patch to the current HEAD, so they work also when the old branch was deleted after a squash merge. Only a bundle brings old commits back, on a local `aiur-wip/<timestamp>` branch.

The next agent turn of the same ticket starts with the restore commands, and `ticket.<n>.workspace.wip_preserved` gives the path. Delivery is at least once: after a crash, the notice can repeat. If the ticket closes first, the notice expires and a reopened ticket does not get it.

If the save fails, Aiur keeps the workspace and its uncommitted work. A local worker is dispatched into it and `ticket.<n>.workspace.wip_preservation_skipped` reports that; the ticket is not paused.

A remote checkout is still held, because this daemon cannot inspect what a recreate would discard there. A closed ticket's save that times out is the exception: Aiur writes a manifest-only save, deletes the workspace and raises `ticket.<n>.workspace.wip_preservation_incomplete`.

Aiur cannot save the work of a dirty workspace on a remote worker, so it keeps that workspace. Each workspace raises `ticket.<n>.workspace.wip_preservation_failed` once for each reason, and the message says whether the ticket is held or closed.

To delete a kept workspace without a save, create the empty file `wip-preserved/<workspace>/discard-dirty-workspace` under the runtime state directory. Then resume the ticket, or restart Aiur for a closed ticket. Aiur deletes the workspace, raises `ticket.<n>.workspace.wip_discarded` and removes the file.

The discard file is a deliberate operator signal outside the workspace, not an access control. Agents run as the same Unix user without a filesystem sandbox, so an agent can create the file too. It gives no capability that the same user does not already have. Real isolation needs a sandbox, which Aiur does not provide.

If a closed ticket's cleanup crashes before the delete, Aiur keeps the workspace. The terminal sweep at the next Aiur start tries again. If a new run of a reopened ticket holds the workspace when the delete is due, Aiur keeps the workspace and the save, and the notice does not expire.

To recover saved work by hand, run the `restore_commands` of `manifest.json` in order in a clone of the repository. Change the first command, `cd`, to point at that clone.

## Executor Command requests

`aiur command request "<question>"` accepts repeated `--option <id>=<label>` flags and an optional `--recommend <id>` (moves that response first). Prefer two or three responses. Requests default to blocking, normal urgency and human-required authority. `--blocking` is accepted explicitly; `--urgency low|normal|high|critical` sets priority.

Use `--short-summary <text>` for a concise title and `--context-file <path>` for Markdown context (at most 20,000 characters, read on the caller's machine before RPC).

`--media <file|https-url>[,kind=…,alt=…,caption=…,mime=…,option=<id>]` attaches media; repeat it for more items, and add `option=<id>` to attach an item to that option instead of the prompt. A relative file is resolved on the caller's machine.

Items pass the same validation as worker payload media (see [Media on a Command](../concepts/commands.md#media-on-a-command)), so a file outside a configured root, an unapproved host or an expiring URL fails with exit 64. Images need `alt=`. `kind=embed` attaches a playable page: it needs `alt=` and an HTTPS URL on `decisions.embed_hosts`.

`--ticket <n>` adds context only: the reserved `executor` ticket owns the Command and no worker receives its answer.

`--executor-id <id>` identifies the requester, falling back to `AIUR_EXECUTOR_ID` and then the host/instance identity; a live claim is not required.

The output prints the Command ID and retry key. Reuse `--idempotency-key <key>` after an uncertain submission to return the same Command. Without a key, one is generated.

`--json` returns `decision_id`, `version`, `route_state`, `source_id` and `status`; routing may still be pending (`route_state: null`) when creation returns.

Routing sends these Commands directly to the human with cause `executor_originated`.

The operator can answer on the dashboard, Stream Deck or phone, or reply in conversation. An attended Executor can record the operator’s verbatim reply with `aiur command DECISION-ID --option ID --relayed --quote TEXT` or `operator-relay-answer`. The answer retains the quote and the relaying Executor’s identity.

The `executor-answer` command still refuses Executor-raised Commands, including revisions and superseding answers.

## Build history commands — [epic, feature, lane and history export commands](/reference/build-history-commands)

`aiur epic create|edit|add|remove|show|list` manages epic records — an epic holds features in order and may name one Build Order root. `aiur feature create <slug> --in <epic>` puts a new feature in an epic; a feature belongs to at most one.

`aiur lane set|clear|confirm|show|list` reads and writes the local lane override store; it never writes a GitHub label.

The lane write verbs replace the deprecated `aiur epic set|clear|confirm` spelling. Those still run the same commands over the same store and print a deprecation line on stderr naming `aiur lane`, so existing scripts keep their output and exit codes. `aiur epic show|list` now read epic records instead of lane overrides.

## Dashboard page commands
`aiur units`, `aiur commands`, and `aiur analytics` are read-only terminal forms of the corresponding Dashboard pages; `aiur build-orders` reads the Build Order projection.

| Command | Page view and important inputs | Example |
| --- | --- | --- |
| `aiur units` | Filtered Units catalog; use `--scope`, repeated `--condition`, `--format`, or `--json`. | `aiur units --scope unfinished --condition alert --json` |
| `aiur command request <question>` | Creates an Executor-originated Command for the human in the shared inbox. Requires the daemon. | `aiur command request 'Ship the beta today?' --option yes=Ship --option no=Wait --recommend yes` |
| `aiur commands [decision-id]` | Durable decision inbox, or one selected decision. Use `--filter all\|open\|blocking\|resolved\|needs-you\|with-executor\|from-executor`, `--blocking`, `--ticket`, `--search`, `--cursor`, `--limit`, and `--json`. `--ticket` and `--search` require `--filter all`. | `aiur commands --filter blocking --json` |
| `aiur queue [<subcommand>] --help` | Print queue usage and exit 0. `-h` also works. | `aiur queue reorder --help` |
| `aiur queue show [--queue NAME] [--json]` | Read set rank, counts and state, held status, start order, prerequisites, progress, and source ages; optionally select a named queue. | `aiur queue show --queue paseo --json` |
| `aiur queue add <ids…> [--after N] [--queue NAME] [--at POS] [--rank POS] [--start-on TRIGGER] [--json]` | Adds tickets to a list (default name: `default`); `--after` adds local prerequisite edges and requires N to be in the target queue or included in the same command; the command's add is atomic when `--after` names one of its IDs. Positions are zero-based. An ID missing from the latest tracker observation, or every ID when that observation is stale or unavailable, is checked against its cached closure state, or with one single-issue read when nothing is cached. If that shows it closed, it is reported `closed` and not queued; otherwise it is queued pending and reported as `not yet observed (retry after next poll)`. `--json` emits schema version 1 with per-ticket status, outcome, and message fields. | `aiur queue add 141 142 143 --queue paseo --after 141 --at 0 --json` |
| `aiur queue add --build-order <root> [--queue NAME] [--rank POS] [--start-on TRIGGER] [--json]` | Adopts a Build Order root, optionally naming its queue and selecting its start trigger; `--json` emits schema version 1 with per-ticket status, outcome, and message fields. | `aiur queue add --build-order 141 --queue roadmap --json` |
| `aiur queue add --epic <slug> [--queue NAME] [--rank POS] [--start-on TRIGGER] [--json]` | Queues an epic as one set: the union of its features' members and, when the epic has a Build Order root, the root's open sub-issues. A ticket filed into one of its features later joins on the next reconcile. A feature queued on its own keeps its tickets. | `aiur queue add --epic world --queue roadmap` |
| `aiur queue add --feature <slug> [--queue NAME] [--rank POS] [--start-on TRIGGER] [--json]` | Queues a feature registry entry as one set that follows its registry members, so a ticket filed into the feature later joins without another command. A member another set owns stays there and `queue show` lists it as owned elsewhere. Warns on stderr when `build_queue.set_order` is `none`. `--json` emits schema version 1 with per-ticket status, outcome, and message fields. | `aiur queue add --feature combat --queue roadmap --start-on pr_merged --json` |
| `aiur queue set <queue> --start-on <trigger\|default>` | Sets the queue prerequisite trigger: `pr_opened` (default), `pr_ci_green`, `pr_approved`, `pr_merged`, or `issue_closed`. Later stages satisfy earlier triggers; `default` follows config. Existing lists reject a different override on `add`; use `set`. Invalid values exit 64. JSON includes `start_trigger`, `start_trigger_source` (`queue`/`config`), `start_trigger_override`, and prerequisite `stage`/`trigger`/`optimistic`. Tightening withdraws unclaimed todo; running agents continue. | `aiur queue set paseo --start-on pr_opened` |
| `aiur queue remove <ids…>` | Removes list members and their membership markers. | `aiur queue remove 142 143` |
| `aiur queue order [<queue> --to POS]` | Prints set ranks, startable counts and critical blockers, warning when ranks conflict with Build Order root dependencies; moves a set locally to a zero-based rank with no GitHub writes. Creation accepts `--queue NAME --rank POS`. | `aiur queue order paseo --to 0` |
| `aiur queue reorder <id> --to POS` | Moves one ticket within its list to a zero-based position. | `aiur queue reorder 143 --to 0` |
| `aiur queue hold <id\|--queue NAME>` | Persists an item or whole-queue hold, stopping promotion. | `aiur queue hold --queue paseo` |
| `aiur queue recover [--force]` | Retries an unavailable store immediately or rebuilds missing or corrupt state as a held list from open queued markers. Force discards healthy saved order and edges. | `aiur queue recover` |
| `aiur queue clear --remove-markers --yes` | Dequeues all items and removes queued markers from every open issue, keeping todo. | `aiur queue clear --remove-markers --yes` |
| `aiur queue release <id\|--queue NAME>` | Clears holds and overrides on the selected item or every member of the named queue. | `aiur queue release 142` |
| `aiur build-orders [root]` | Build Order catalog without a root; one root adds graph, execution, and activity detail. | `aiur build-orders 1567 --json` |
| `aiur build-orders --json --contract build-order.v1 [root]` | Publishes the `build-order.v1` document instead of the schema-version-2 envelope: the same document format as `GET /api/v1/build-order`. A single-root CLI read can request a refresh of the held graph. Without a root it publishes the catalog document; with a root it publishes that root's document. An unavailable source stays `status: "unknown"` with a reason and the tickets the daemon still knows about. | `aiur build-orders 1567 --json --contract build-order.v1` |
| `aiur analytics` | Analytics snapshot, including whole-host fleet/build pressure. Human output reports peaks, latest measured capacities, the binding admission signal with measured load, and longest live build wait; `--json` includes the timestamped pressure series. Choose `--range run\|full`, an ISO-8601 `--since`/`--until` window, an optional numeric `--build-order`, or `--json`. | `aiur analytics --range full --build-order 1567 --json` |
| `aiur analytics --range full` | Selects the current run or all retained analytics observations. | `aiur analytics --range full` |
| `aiur analytics --since 2026-08-01T00:00:00Z` | Sets the inclusive ISO-8601 start of an analytics window. | `aiur analytics --since 2026-08-01T00:00:00Z` |
| `aiur analytics --until 2026-08-02T00:00:00Z` | Sets the exclusive ISO-8601 end of an analytics window. | `aiur analytics --until 2026-08-02T00:00:00Z` |
| `aiur analytics --build-order 1567` | Limits analytics to one numeric Build Order root. | `aiur analytics --build-order 1567` |

### Output contract

Every `--json` result is one versioned envelope with `schema_version`, `page`, `snapshot.captured_at`, `request`, `sources`, `data`, and `auxiliary`. `snapshot.captured_at` is when the command ran; it is not a claim that every source was observed then.

`aiur build-orders --json` uses schema version 2. Its completion objects report `progress_resolution: "empty"` with `progress: null` when a Build Order has no members, distinguishing an observed empty plan from 0% progress.

Member, wave, lane, and graph completion objects on a selected root also carry `progress_stale_count` and `progress_stale_observed_at`. These report the number of resolved members using a last-known activity reading, rather than a live reading or accepted lifecycle completion, plus the oldest such reading.

Human output prints the same state as `80% (last known 12m ago)`, measured from `snapshot.captured_at`. An open member with no usable activity reading is `unresolved`, rather than a resolved 0%.

A member closed without completing (not planned, duplicate, cancelled) is resolved 0% regardless of any earlier reading. Catalog root completion is lifecycle-derived and does not carry these fields.

`aiur build-orders <root>` requests a read when its graph is missing or stale. Concurrent reads coalesce and provider retry delays still apply. The command returns the held graph while refresh runs, preserving its observation time and stale status.

`aiur build-orders --json --contract build-order.v1 [root]` publishes a document in the dashboard endpoint’s `build-order.v1` format. Without `--contract`, both `--json` shapes stay unchanged.

For a missing graph, `data.graph.status` and `sources.planning_graph.state` are `loading`. Run the command again to get the completed read. `provider_unavailable` means that a read failed.

Each source reports `state`, `observed_at`, `age_ms`, `freshness`, `partial`, and machine-readable `reasons`, while human output prints the same labelled state and age because a number without observation age is not actionable.

Fleet-capacity and build-gate evidence have independent source states: stale fleet samples do not erase current build measurements; unavailable daemon process metrics do not erase whole-host pressure; and missing values remain `null` in JSON and `unavailable` in human output rather than becoming zero.

| Source condition | Output contract |
| --- | --- |
| Unavailable, stale, partial, invalid, or unknown observation time | Remains `null` or field-level status in JSON and a labelled warning in human output; it never becomes `0`, `[]`, or `{}` merely because the command could not measure it. |
| Observed empty source or valid zero-result filter | May return an empty collection. |
| Separately derived value, such as provider spend | Lives under `auxiliary` with its own source metadata. |

## Experiments
[Experiments](../concepts/experiments) use control RPC and require a running daemon.

| Command | What it does | Example |
| --- | --- | --- |
| `aiur experiments analyze <id> [--mode spec\|report] [--local] [--json]` | Creates or reuses an analyst ticket; defaults to spec without registration, otherwise report. | `aiur experiments analyze delivery-change` |
| `aiur experiments analyze <id> --local` | Prints the analyst brief without filing a ticket; omitting `--local` creates or reuses an analyst ticket. | `aiur experiments analyze delivery-change --local` |
| `aiur experiments list [--status <status>] [--kind before_after\|ab] [--json]` | Lists experiment summaries, including `--status report_due` or `reported`; corrupt specs appear as unreadable rows. | `aiur experiments list --status active --json` |
| `aiur experiments abandon <id> --reason <text> --confirm [--json]` | Marks an experiment abandoned with an auditable reason; confirmation is required. Abandoned rows are hidden from the default list and Experiments page; `--status abandoned` includes them. | `aiur experiments abandon smoke-test --reason "live smoke complete" --confirm` |
| `aiur experiments metrics [--json]` | Lists metric definitions and rejected pack files from the base checkout. | `aiur experiments metrics --json` |
| `aiur experiments events <id> [--json] [--refresh]` | Freezes window events with stable IDs, a hash and missing sources; refresh appends a snapshot. | `aiur experiments events delivery-change --json` |
| `aiur experiments show <id> [--json]` | Shows spec, phase, journal tail, annotations, snapshots, freeze job status, read-only state and pack problems. | `aiur experiments show delivery-change --json` |
| `aiur experiments create --from <file\|-> [--json]` | Imports a JSON spec from a caller file or stdin. Use `--draft` to leave it in draft status or `--no-freeze` to skip its before snapshot. Repeating a spec key returns the existing experiment. | `cat spec.json \| aiur experiments create --from - --draft --no-freeze` |
| `aiur experiments create --title <title> --line <type>:<ref>[@time] --metric <pack>/<metric>[:direction] [--draft] [--no-freeze]` | Creates a before/after experiment; repeat `--metric` to add metrics. Direction defaults to decrease. | `aiur experiments create --title smoke --line manual:smoke@2026-10-09T00:00:00Z --metric app/deploy_latency:decrease --draft` |
| `aiur experiments create --hypothesis <text>` | Sets the quick-form hypothesis; default is empty. | `aiur experiments create --title smoke --line manual:smoke@2026-10-09T00:00:00Z --metric app/deploy_latency --hypothesis faster` |
| `aiur experiments stats <id> [--json]` | Recomputes frozen-window statistics; JSON includes the snapshot hash and report-ready result rows. Needs registration and events. | `aiur experiments stats delivery-change --json` |
| `aiur experiments report submit <id> --file <file\|-> [--json]` | Recomputes and validates a report, then stores its next version. Invalid or stale reports exit 1; a stored interim result also exits 1 while a stronger analysis request remains open. | `aiur experiments report submit delivery-change --file report.json` |
| `aiur experiments preregister <id> --file <file\|-> [--json]` | Validates and stores a pre-registration. Repeating it requires a `reason` in the JSON and appends an amendment. | `aiur experiments preregister delivery-change --file prereg.json` |
| `aiur experiments freeze <id> [--window before\|after\|observation] [--reason <r>] [--json]` | Returns a freeze job ID. Check progress with `show`. A distinct reason requests another revision. Default window is before (before/after) or observation (A/B). | `aiur experiments freeze delivery-change --reason "baseline complete"` |
| `aiur experiments amend <id> --change-at <timestamp> [--json]` | Sets the intervention time for a before/after experiment and shifts its window bounds with it. Supply an ISO-8601 timestamp with an offset. | `aiur experiments amend delivery-change --change-at 2026-12-16T18:00:00Z` |
| `aiur experiments import-baseline <id> --source <file> --sha256 <hex> --metric <pack/metric> [--summary-path <a.b.c>] [--window <name>] [--reason <r>] [--json]` | Imports a summary-only baseline after checking the source file's SHA-256. Human output includes n and median hours; source bytes are retained without inferring unit observations. | `aiur experiments import-baseline optimistic-start --source baseline.json --sha256 e88e475b38f1abf9ec2f70016453129904b2357f668290b21fd8991da1cde4cb --metric app/blocker_merge_to_start --summary-path primary.blocker_merge_to_dependent_start.all` |

Quick creation accepts `--hypothesis`, `--draft`, `--no-freeze` and `--json`. Manual lines need a UTC timestamp; tag/commit times resolve from base history. Before/after creation freezes before unless `--no-freeze`, reporting count and coverage (`frozen_snapshot` in JSON). Exit codes: 0 success, 1 refused, 64 usage. Newer specs refuse writes.

## Operational facts that change an incident response

| Fact | Response |
| --- | --- |
| **Erlang distribution is loopback-only.** | Remote control uses HTTPS; do not expose the distribution port. Startup verifies the EPMD and distribution listeners. |
| **Dispatch needs `agent:todo`.** | `AGENTS 0/32 (session max=32; configured max=32; binding: ticket supply)` means a recent poll found no queued ticket. If it instead reads `idle backoff active (... polling.idle_widen_factor=5.0, next poll in ...)`, the daemon has not looked since its last idle poll — run `aiur --todo <id>` (which wakes a prompt poll and keeps the base cadence until the ticket is seen), add the label, or trigger a refresh so the work is seen. `has not polled yet` means the last tracker fetch failed. |
| **Global pause is durable.** | Use `aiur status` and `aiur resume` before treating a silent restarted fleet as broken. |
| **Remote control uses bearer tokens.** | `POST /api/v1/control` runs allowlisted CLI calls; results match local output and writes/refusals append to `control-audit.ndjson`. See [Remote control calls](/concepts/operating-aiur#remote-control-calls). |
| **CI readiness uses an operator-only token.** | Set `AIUR_CI_READINESS_TOKEN` with access to repository contents, Actions, and administration settings. The daemon uses it to refresh CI readiness at startup; child agents do not inherit it. `aiur init` can also save a non-secret assessment beside `.aiur/config`. |
| **A base refresh affects approval ownership.** | With `require_last_push_approval`, route a base refresh through the ticket agent so the Executor does not become the ineligible last pusher. |

### aiur queue
`aiur queue show` reads the running daemon without refreshing upstream data. Human output shows source ages and freshness, `start on <trigger>` (`(default)` follows config), and items in start order with needed/current stages or `optimistic`. Missing evidence renders as `unknown`; stale evidence carries its age. A ticket whose GitHub blockers cannot be read shows the read error, how long it has been held and the next try; after 3 failed tries or 15 minutes the read falls back to the REST dependencies endpoint, and after 30 minutes of both failing the daemon raises one `blockers-unreadable` attention and starts the ticket on its last observed blockers (or none). A ticket whose GitHub blockers cannot be read shows the read error, how long it has been held and the next try. After 3 failed tries or 15 minutes the read falls back to the REST dependencies endpoint; after 30 minutes of both failing, the daemon raises one `blockers-unreadable` attention and the ticket starts on its last observed blockers (or none). Ready items held by active-set limits, spill reserves, or unknown earlier readiness show `queue_set_order` with the waiting set and cause. See [Start trigger](/concepts/build-orders#start-trigger) for the ladder and review-read cost. `--queue NAME` selects a queue by name; an unknown name is an error.

`not admitted for dispatch` names each ready ticket's decline or the fleet hold (such as `design_required`); ranked order alone never declines. `overridden` means the queue did not set `todo`; dispatch gates still apply. Unexpired GitHub budget holds print with reset times. A list is `STALLED` after an hour without starts while slots are free.

`--json` emits schema version 1 (`page: "build-queue"`): instance, snapshot capture time, server status, sources, and queues with progress and item prerequisites, rank, promotion time, attention, and `dispatch_decline` on ready items, plus `github_budget_hold` while one is active. It includes no ticket titles or bodies.

Sets carry `set_rank`, `held`, `counts` (ready/started/done), `state`, `waiting_reason`, and `next`. Dispatch selects `next`, including an `active` set with ready work; text highlights `NEXT`. Unknown/stale counts and unavailable admission are null. Older payloads without ranks retain their previous output.

A source-backed set also carries its `kind` (`build_order`, `feature` or `epic`), the `root`, `feature` or `epic` slug it follows, and `elsewhere`, the members another set owns as `[number, owner name]` pairs.

Mutations print each ticket's outcome; partial success exits 1 and names refusals. Agent workspace mutations and invalid arguments exit 64. Engine and daemon guards block workspace changes; dispatch authorization still applies. Timeouts exit 124: run `aiur queue show` before retrying. Build Order queues cannot be edited as lists.

`aiur queue set` uses a 30-second control RPC deadline by default and retries the read-back once if it cannot confirm the requested trigger.

`aiur queue add --feature <slug> [--queue NAME] [--rank N] [--start-on TRIGGER]` queues a feature registry entry as one set instead of an id list. The set follows the registry: a ticket added later joins on the next reconcile and a removed ticket is unmarked.

`--feature` cannot be combined with ticket IDs, `--after`, `--at`, `--build-order`, or `--epic`. A member another set already owns stays there: `queue show` lists it as owned elsewhere and the add still exits 0.

`aiur queue add --epic <slug>` queues an epic the same way and takes the same options and refusals. `--build-order <root>` keeps working: when the registry has an epic whose root is `<root>`, it adopts that epic, so the epic's features join too; otherwise it adds a plain Build Order set. See [Queueing an epic](/concepts/build-orders#queueing-an-epic).

A feature or epic set has no declared order of its own, so the command warns on stderr when `build_queue.set_order` is `none`; set it to `ranked` to order sets by rank. See [Queueing a feature](/concepts/build-orders#queueing-a-feature).

Clear persists unmark intents before paced writes; crashes resume on restart. A budget hold reports `writes_paused`; rerun after it lifts. Wait for successful clear before downgrading; `agent:todo` remains dispatchable. The build queue uses the `agent:queued` membership marker; `aiur units --condition queued` still means tickets carrying `agent:todo`.

`queue show` exits 0 for `running` or `writes_paused`; 1 for `initializing`, `disabled`, `unsupported_tracker`, `store_unavailable`, `read_timeout` or a refused selection; 64 for invalid arguments; 124 for RPC timeout. On timeout, it returns the last read with stale sources, or `read_timeout` if none exists. Refusals still print their read model.

After a boot load failure, retries start at 1 second and double up to 60 seconds until the store loads. Human output shows the last error and next retry. JSON reports them as `build_queue.store_retry.last_error` and `build_queue.store_retry.next_retry_at`. Unreadable legacy error outcomes are archived alongside the store.

## Ticket ownership

`aiur ticket owner <n> [--json]` prints the uncached ownership record: owner, `epoch`, actor, reason, note, age and liveness (`online`, `offline` or `unknown`, from `self`, `heartbeat` or `hello`). Without a live record, `github` mode shows any label holding dispatch (`label_hold` in `--json`, or `unknown` if unreadable). It needs the `read` grant.

A `lease:` line shows the lease status (`live`, `expired` or `none`), expiry and last heartbeat; `--json` adds `lease`, `heartbeat_at` and `lease_expires_at`. A failed read prints `ownership unknown` with no owner fields and exits 75; it never shows as unowned. `--json` is schema `aiur.ticket-owner/v1`.

`aiur ticket assign <n> --to <gateway> --reason <text> [--force] [--as <id>] [--json]` transfers an owned ticket with compare-and-set (`epoch + 1`), then disables auto-merge on the old owner's open PR. It needs the `tickets` grant.

`--to` names the target; `--gateway` still selects where the command runs. Use a local gateway label or ID, or an enrolled peer with a known daemon key. A fresh peer project list that omits the repository refuses the transfer. An unavailable or stale project list can produce a warning when the daemon key is known.

The owner's liveness decides:

| Owner liveness | Result |
|---|---|
| `offline`: heartbeat older than `coordination.offline_after_seconds`, no answering hello | transfer proceeds |
| `online`: fresh heartbeat, answering hello, or this daemon | exit 64 `owner is online; ask it to release` |
| `unknown`: store down, no heartbeat row, no hello | exit 64 `owner liveness unknown; treat as online` |

`--force` overrides a live or unknown owner and records `forced: ` in the record's `note`. It is local and human only: with `--gateway`/`--instance` or `--as` it exits 64.

The actor is derived, never supplied: `human` (`cli:$USER`) locally, `executor` with `--as <id>`, and `executor` `remote` over `--gateway`.

Heartbeats match by gateway id, so a live second daemon on the owner's machine keeps it `online`.

Exit 64 is a refusal or a lost compare-and-set (`ownership changed to <label> at epoch <n>`): re-read before retrying. Exit 75 is an unknown outcome, including a transfer that stands whose auto-merge disable failed (`auto_merge: "failed: ..."`).

Retrying the same `assign` is safe: an already-owned target skips the write and retries the auto-merge disable.

## `pr merge`

`aiur pr merge <N> --reviewed-sha <full-sha>` uses a stored, allowlisted human `gh` identity. For tickets with a configured [review policy](/reference/merge-policy#human-review), it consults the live daemon for blocking Commands and checks the policy at the current head. `--dry-run` writes nothing.

Repositories with the [local merge queue](/reference/merge-policy#local-merge-queue) enabled use daemon admission and refuse this command.

With legacy review rules, `separate_account` needs an APPROVED review at the current head from another identity. `--approve-body-file <file>` posts that approval and reruns the gates.

With legacy review rules, `single_account` uses the reviewed SHA as the operator's self-review attestation. Each merge or enqueue posts a COMMENT at that head, using `--approve-body-file <file>` or a generated SHA attestation. The ledger records the reviewer, attestation type, and SHA.

Repeatable `--inherited <check>` requires watcher verification, currently unavailable.

Gates cover head, draft, approval, requested changes, CI, conflicts, attribution and merge-result prechecks (ten minutes each); the checkout and PR branch stay unchanged. Only `ci: wait` is accepted and all required checks must pass; see [merge policy](/reference/merge-policy). Unknown branch rules refuse. Other bases use pinned squash merge.

A merge-queue rule reports `ENQUEUED`, never a direct merge; rerun after GitHub merges to record the result. Exit codes: `0` merged, enqueued, observed merged or dry run; `2` policy refusal; `1` tool/network error. Records, logs: `~/.aiur/logs/pr-merge/`. Only observed merges notify `system.pr.merged`, daemon-verified. Ledger/notification failures only warn.

## Offline experiment statistics
`analytics/experiment-stats --experiment-dir DIR [--check] [--now TIME]` analyzes frozen experiment JSON. `--check` verifies the result; `--now` overrides its timestamp. See [Experiment statistics](./experiment-statistics).

## Ownership migration

| Command | Behavior | Example |
|---------|----------|---------|
| `aiur ownership migrate --map <prefix>=<gateway> [--map ...] [--apply] [--json]` | Plan or apply ownership claims for open tickets with exactly one mapped state prefix. | `aiur ownership migrate --map "pc=$PC_ID" --map "agent=$NUC_ID"` |

Use each daemon's configured state-label prefix as the map key. The command warns on stderr for each prefix that matches no open ticket state label. See the [migration and rollback guide](/guide/quick-start#migrate-split-label-prefixes-to-durable-ownership) for peer prerequisites and dry-run output.

## Submit local CI evidence

See [the local runner contract](/apis/ci-failure-evidence#local-runners) for the fields and retry behavior.

| Syntax | Behavior | Runnable example |
| --- | --- | --- |
| `aiur ci-report FILE` | Accepts exact-head retry and repair evidence from a trusted runner. | `aiur ci-report ci-result.json` |
