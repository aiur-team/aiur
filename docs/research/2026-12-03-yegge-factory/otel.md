# Gas Town and Gas City OpenTelemetry stacks

Research date: 2026-12-02. All reads are from the `main` branch through the GitHub API.

## Summary

| Repository | License | Content | Activity |
|---|---|---|---|
| `steveyegge/gastown-otel` | **None.** GitHub detects no license, and the tree has no `LICENSE` file (4 files: `README.md`, `docker-compose.yml`, `setup.sh`, `grafana/provisioning/datasources/datasources.yml`). Without a license, the default is "all rights reserved". Do not copy the files verbatim. | Docker Compose stack plus env setup for Gas Town (`gt`), beads (`bd`), and Claude Code. **No dashboards** (only the datasources). The README refers to an `opentelemetry/` directory, so this repo was extracted from the Gas Town repo. | Created 2026-02-21, last push 2026-03-04, 33 stars. |
| `gastownhall/gascity-otel` | Apache-2.0 (`LICENSE`, README) | The same stack for Gas City (`gc`) plus **four provisioned Grafana dashboards**. | Created and last pushed 2026-03-13, 7 stars. Frozen since then. |

Both are small, local, dev-only stacks: one `docker compose up -d` and one `source setup.sh`. Signals are **metrics and logs only**. Neither stack has a trace backend, and the Gas City telemetry source emits no traces (`gascity/internal/telemetry/telemetry.go`).

## Stack

From `docker-compose.yml` (identical in both repos) and `grafana/provisioning/datasources/datasources.yml`:

| Service | Image | Port (loopback only) | Role |
|---|---|---|---|
| VictoriaMetrics | `victoriametrics/victoria-metrics:v1.136.0` | 8428 | OTLP metrics push at `/opentelemetry/api/v1/push`. Uses `--opentelemetry.usePrometheusNaming=true`, so `gc.agent.starts.total` becomes `gc_agent_starts_total`. 30-day retention. |
| VictoriaLogs | `victoriametrics/victoria-logs:v1.45.0` | 9428 | OTLP logs insert at `/insert/opentelemetry/v1/logs`. 30-day retention. LogsQL and live tail in `vmui`. |
| Grafana | `grafana/grafana:12.3.3` | 9429 → 3000 | Preinstalls the `victoriametrics-logs-datasource` plugin. VictoriaMetrics is added as a Prometheus datasource (`uid: victoriametrics`, default). Default login is `admin`/`admin` (dev only). |

There is no OpenTelemetry Collector. Each process pushes OTLP/HTTP **protobuf** directly. Both Victoria stores reject JSON (`setup.sh` comment).

Configuration (`setup.sh`, `README.md`):

- Gas Town: `GT_OTEL_METRICS_URL` and `GT_OTEL_LOGS_URL`. Gas City: `GC_OTEL_METRICS_URL` and `GC_OTEL_LOGS_URL`. Current Gas City source falls back to the standard `OTEL_EXPORTER_OTLP_ENDPOINT` and honors `OTEL_SDK_DISABLED`, `OTEL_RESOURCE_ATTRIBUTES`, and `OTEL_SERVICE_NAME` (`gascity/internal/telemetry/telemetry.go`).
- `bd` uses its own variables (`BD_OTEL_METRICS_URL`, `BD_OTEL_LOGS_URL`). The orchestrator passes them to `bd` subprocesses automatically.
- **Claude Code telemetry is injected into every agent session.** When the metrics URL is set, the orchestrator adds these to the session env: `CLAUDE_CODE_ENABLE_TELEMETRY=1`, `OTEL_METRICS_EXPORTER=otlp`, `OTEL_LOGS_EXPORTER=otlp`, the endpoints, `http/protobuf`, `OTEL_METRIC_EXPORT_INTERVAL=1000`, `OTEL_LOG_TOOL_DETAILS=true`, `OTEL_LOG_TOOL_CONTENT=true`, and `OTEL_LOG_USER_PROMPTS=true`.
- **Correlation by resource attributes.** Gas Town puts `gt.role`, `gt.rig`, `gt.town`, `gt.session`, `gt.topic`, `gt.issue`, `gt.prompt` (first line of the startup beacon, cut at 120 characters), and `gt.agent` into `OTEL_RESOURCE_ATTRIBUTES` for each Claude session. Every Claude Code log line then carries the orchestrator context. Gas City uses `gc.agent`, `gc.rig`, and `gc.city`.
- **Privacy switches.** `GT_LOG_BD_OUTPUT`/`GC_LOG_BD_OUTPUT` is off by default (bd output can hold secrets). `OTEL_LOG_TOOL_CONTENT` and `OTEL_LOG_USER_PROMPTS` are on in `setup.sh`, and the README warns to turn them off in shared environments.

## Signals and names

Every orchestrator operation emits **both** a metric and a log event (`gastown-otel/README.md`).

### Gas Town metrics (`gastown_*`, from `gastown-otel/README.md`)

Counters: `gastown_bd_calls_total`, `gastown_session_starts_total`, `gastown_session_stops_total`, `gastown_prompt_sends_total`, `gastown_pane_reads_total`, `gastown_prime_total`, `gastown_agent_state_changes_total`, `gastown_polecat_spawns_total`, `gastown_polecat_removes_total`, `gastown_sling_dispatches_total`, `gastown_mail_operations_total`, `gastown_nudge_total`, `gastown_done_total`, `gastown_daemon_agent_restarts_total`, `gastown_formula_instantiations_total`, `gastown_convoy_creates_total`.
Histogram: `gastown_bd_duration_ms`.

### Gas Town log events (`service.name=gastown`)

`bd.call`, `session.start`, `session.stop`, `prompt.send`, `pane.read`, `prime`, `prime.context` (the full rendered formula text), `agent.state_change`, `polecat.spawn`, `polecat.remove`, `sling`, `mail`, `nudge`, `done` (`exit_type` = COMPLETED, ESCALATED, or DEFERRED), `daemon.restart`, `formula.instantiate`, `convoy.create`.

### Gas City metrics (`gc_*`)

From `gascity-otel/README.md` (with labels):

| Metric | Type | Labels |
|---|---|---|
| `gc_agent_starts_total` | counter | agent, status |
| `gc_agent_stops_total` | counter | agent, reason, status |
| `gc_agent_crashes_total`, `gc_agent_quarantines_total`, `gc_agent_idle_kills_total` | counter | agent |
| `gc_reconcile_cycles_total` | counter | started, stopped, skipped |
| `gc_session_nudges_total` | counter | target, status |
| `gc_config_reloads_total` | counter | status |
| `gc_controller_lifecycle_total` | counter | event |
| `gc_bd_calls_total` | counter | status, subcommand |
| `gc_sling_dispatches_total` | counter | target, target_type, method, status |
| `gc_pool_spawns_total` / `gc_pool_removes_total` | counter | agent, instance / agent, reason |
| `gc_mail_operations_total` | counter | operation, status |
| `gc_drain_transitions_total` | counter | session, reason, transition |
| `gc_bead_store_healthy` | gauge | city |
| `gc_bd_duration_ms`, `gc_pool_check_duration_ms` | histogram | status, subcommand / agent, status |

The current Gas City source has more metrics than the otel README lists (`gascity/internal/telemetry/recorder.go`): `gc.agent.max_age_kills.total`, `gc.beads.write_conflicts.total`, `gc.http.requests.total`, `gc.http.duration_ms`, `gc.nudge_queue.lock.wait_ms`, `gc.nudge_queue.lock.hold_ms`, `gc.ops.record.total`, `gc.session.turn_interrupts.total`, and `gc.supervisor.lifecycle.total`. The README and dashboards have drifted from the code.

### Gas City log events

`agent.start`, `agent.stop`, `agent.crash`, `agent.quarantine`, `agent.idle_kill`, `reconcile.cycle`, `session.nudge`, `config.reload`, `controller.lifecycle`, `bd.call`, `sling.dispatch`, `bead_store.health`. Current source also emits `bd.slow`: a WARN event when a `bd` subprocess passes a time threshold, with secret flags redacted (`gascity/release-gates/ga-x4m5zv-bd-slow-telemetry-gate.md`).

### Beads (`bd_*`, both stacks)

`bd_storage_operations_total`, `bd_storage_operation_duration_ms`, `bd_storage_errors_total`, `bd_db_retry_count_total`, `bd_db_lock_wait_ms`, `bd_db_circuit_trips_total`, `bd_db_circuit_rejected_total` (Gas City only), `bd_issue_count` (gauge by status), `bd_ai_input_tokens_total`, `bd_ai_output_tokens_total`, and `bd_ai_request_duration_ms` (by model).

### Claude Code (`service.name=claude-code`)

`claude_code.api_request` (model, tokens, latency), `claude_code.tool_result`, `claude_code.tool_decision`, `claude_code.user_prompt`, plus the Claude Code OTLP metrics.

## Dashboards

Only `gascity-otel` has dashboards (`grafana/provisioning/dashboards/*.json`, folder "Gas City"). The README says "three", but four files exist. Panels and queries:

- **Agent Operations** (`agent-ops.json`). Stats: `gc_bead_store_healthy`, and agent starts, crashes, and quarantines over 1 h (`increase(...[1h])`). Time series: starts by agent, stops by agent and reason, idle kills, `bd` call rate and error rate by subcommand, `bd` latency p50/p95/p99 (`histogram_quantile` over `gc_bd_duration_ms_bucket`), nudge rate by target, sling dispatches by `target_type` and method, reconcile cycles, config reloads by status, and controller lifecycle events.
- **AI & Token Usage** (`ai-tokens.json`). Input and output tokens over 1 h, median API latency, token rate by model, API latency p50/p95/p99, and the output/input token ratio. All panels use `bd_ai_*` only. Claude Code's own token metrics are not on a dashboard.
- **Beads Store Health** (`beads-health.json`). Storage ops, errors, and DB retries over 1 h, open issues (`sum(bd_issue_count)`), op and error rate by type, op latency p50/p95, lock wait p50/p95, issues by status, and circuit-breaker trips and rejections.
- **Pool & Drain Operations** (`pool-drain.json`). Pool spawns and removes, drain transitions, and mail ops over 1 h. Spawns by agent, removes by reason, pool-check latency p50/p95, pool-check errors (`gc_pool_check_duration_ms_count{status="error"}`), drains by transition type and by reason, and mail ops and errors by operation.

No dashboard uses VictoriaLogs panels. Logs are for ad-hoc LogsQL and live tail.

## What aiur could copy

1. **Inject Claude Code (and Codex) OTLP env into every worker session,** with orchestrator context in `OTEL_RESOURCE_ATTRIBUTES` (ticket number, agent id, role, repo, session, turn). Then every API request, tool decision, and token count from the provider is tied to a ticket with no parsing of transcripts. This is the highest-value idea.
2. **Emit one metric and one log event for each orchestrator action** (dispatch, nudge, session start and stop, crash, quarantine, idle kill, drain, config reload, reconcile cycle). Use a fixed name set and low-cardinality labels (`agent`, `reason`, `status`). Put high-cardinality ids in log attributes, not in metric labels.
3. **A "slow subprocess" WARN event with a timer that does no work on the fast path,** and argv redaction. This maps to aiur's `gh` and `git` calls (`gh.slow`, `git.slow`).
4. **Histograms for external-call latency** (the equivalent of `bd` here is GitHub REST and GraphQL), plus a store-health gauge and circuit-breaker trip counters. These match the aiur GitHub-budget hold and rate-limit work.
5. **A zero-config local stack:** VictoriaMetrics + VictoriaLogs + Grafana, loopback ports, provisioned datasources and dashboards, and one `setup.sh`. Victoria accepts OTLP directly, so no Collector is necessary. Use the Gas City repo (Apache-2.0) as the reference, not the unlicensed Gas Town repo.
6. **Privacy defaults:** keep subprocess stdout and stderr out of logs unless the operator opts in. Document which `OTEL_LOG_*` switches leak prompt and tool content.
7. **Lesson: keep the docs and dashboards generated from, or tested against, the metric registry.** `gascity-otel` drifted from the code within months (missing metrics, wrong dashboard count). Elixir apps can use `:telemetry` + `opentelemetry_exporter` with a registry module as the single source.

## Sources

steveyegge/gastown-otel:
- `README.md`, `docker-compose.yml`, `setup.sh`, `grafana/provisioning/datasources/datasources.yml`
- Repository tree (no `LICENSE` file) and repo metadata (license: null)

gastownhall/gascity-otel:
- `README.md`, `LICENSE` (in tree), `docker-compose.yml`, `grafana/provisioning/datasources/datasources.yml`, `grafana/provisioning/dashboards/dashboards.yml`
- `grafana/provisioning/dashboards/{agent-ops,ai-tokens,beads-health,pool-drain}.json` (panel titles and PromQL extracted)

gastownhall/gascity (for current signal names):
- `internal/telemetry/telemetry.go`, `internal/telemetry/recorder.go`
- `release-gates/ga-x4m5zv-bd-slow-telemetry-gate.md`
