# Gas City (gastownhall/gascity)

Research date: 2026-12-02. All reads are from the `main` branch through the GitHub API. File paths below are relative to the repository named in each section.

## Summary

| Item | Value |
|---|---|
| Repository | `gastownhall/gascity` ("Orchestration-builder SDK for multi-agent coding workflows") |
| License | MIT (`LICENSE`). Stewarded by Gas City, Inc. (`README.md`). |
| Language | Go. The dashboard is a TypeScript single-page app (`internal/api/dashboardspa`). |
| Size | About 10,400 files. About 7,600 Go files, of which about 2,700 are not tests. Docs: `CHANGELOG.md` is 300 KB, `TESTING.md` is 205 KB, 731 files in `release-gates/`. |
| Activity | Created 2026-02-22. Last push 2026-12-03. About 1,600 stars, 500 forks, 1,960 open issues. About 72 merged PRs in the 10 days before this read. Latest tagged release `v1.5.1` (2026-10-24). Roadmap targets 1.6. |
| Install | `brew install gascity`. This also installs `bd` (beads), `dolt`, `tmux`, `jq`, `flock`. |
| Predecessor | `gastownhall/gastown` (Gas Town, `gt`; `steveyegge/gastown` redirects there). Still active: last push 2026-11-14, about 19,000 stars. |
| Related | `gastownhall/gascity-packs` (no license file; Python plus TOML and Markdown packs). `gastownhall/docs` is only an unedited Mintlify starter kit. The real docs live in `gascity/docs/` and at docs.gascity.com. |

Maturity: production-shaped but still unstable. The project has a 1.x version line, Homebrew packages, a typed OpenAPI contract, conformance suites, and a large test policy. But the open-issue count is high, and the top issues are about Dolt CPU and battery cost, version skew between `gc` and `bd`, and stalled pool workers (issues #2463, #2201, #3946, #3554).

The project dogfoods itself. Files in `release-gates/` are agent-written gate reports. Each report names a bead id (for example `ga-x4m5zv`), a `builder/...` branch, a reviewer verdict, and a table of PASS criteria (`release-gates/ga-x4m5zv-bd-slow-telemetry-gate.md`).

## Architecture

Gas City is the "platform" that the Gas Town machinery was extracted into. The core rule: the orchestrator hardcodes **zero roles**. Every role (mayor, reviewer, polecat) is configuration in a pack (`docs/getting-started/how-gas-city-works.md`, `docs/getting-started/coming-from-gastown.md`).

Three role-agnostic machines:

- **Orchestrator (controller).** It runs formulas, drives bead graphs, and reconciles live sessions against config.
- **Bead store.** It holds all durable work.
- **Event bus.** This is an append-only `.gc/events.jsonl` with a monotonic sequence number. Watchers can replay it from any point. It has two tiers: critical (bounded queue) and optional (fire-and-forget) (`engdocs/architecture/nine-concepts.md`).

The loop closes through shared state. The orchestrator acts on sessions (start, stop, restart). It reads progress from the bead store and the event bus, not from callbacks. Thus work survives a crash on either side.

**Supervisor and controller** (`engdocs/architecture/controller.md`, `engdocs/design/machine-wide-supervisor-v0.md`):

- `gc supervisor run` is one machine-wide daemon. It hosts one `CityRuntime` per registered city, in an Erlang/OTP-style two-level tree. The design prepares for multi-tenant hosting.
- A per-city `flock` on `.gc/controller.lock` makes sure that only one controller runs. A Unix socket `.gc/controller.sock` gives IPC (`identify`, `ping`, `stop`).
- The tick is 30 s by default (`[daemon] patrol_interval`). Also, fsnotify on `city.toml` and pack directories sets an edge-triggered dirty flag (200 ms debounce). Each tick does these steps:
  1. Reload the config if it is dirty. It keeps the old config if validation fails and refuses a change to the city name.
  2. `buildAgents`: run every pool `scale_check` in parallel, then clamp to `[min, max]`.
  3. `reconcileSessionBeads`: start missing sessions, stop orphans, and restart sessions whose config fingerprint changed (SHA-256 of command + env).
  4. Wisp garbage collection (TTL on closed ephemeral molecules).
  5. Wake the **orders lane**. Orders run on their own goroutine with a duty-cycle limit (busy at most half the time) and a backstop timer for a wedged tick.
- Shutdown is two-pass: interrupt all sessions, wait `shutdown_timeout`, then kill.
- **Health patrol** (`engdocs/architecture/health-patrol.md`) follows the OTP supervisor model. It detects config drift, puts an agent in **crash-loop quarantine** after `max_restarts` in `restart_window` (in memory, reset on restart), kills idle agents after an opt-in `idle_timeout`, and does **zombie capture**: it runs `Peek()` on the pane for forensics before it restarts a dead agent.
- A keyed "reconciler v2" is replacing the legacy tick reconciler. This is the top 1.6 priority (`ROADMAP.md`, `engdocs/architecture/reconciler-v2.md`).

**API server and dashboard** (`engdocs/architecture/api-control-plane.md`, `engdocs/architecture/invariants.md`, `docs/getting-started/dashboard.md`):

- The domain packages (`internal/{beads,mail,convoy,formula,session,sling,...}`) are the center. The CLI (`cmd/gc/cmd_*.go`) and the HTTP + SSE API (`internal/api/handler_*.go`, Huma) are thin projections over them. Domain code does no I/O formatting.
- Go structs generate an OpenAPI 3.1 contract (`docs/reference/schema/openapi.json`, 1.8 MB). Clients are generated from it.
- Long mutations return `202` with a `request_id`. Then they publish a `request.result` event, and clients watch the event stream instead of polling (`engdocs/design/async-request-result.md`).
- The supervisor serves the dashboard SPA on `127.0.0.1:8372`, same-origin with the API. Mutations need an `X-GC-Request` CSRF header. A non-loopback bind without `allow_mutations` makes the API read-only. The dashboard shows agents, sessions, beads, mail, formula runs, and a health view with a Dolt store trend.

**Runtime providers** (`internal/runtime/runtime.go`): one `Provider` interface (`Start`, `Stop`, `Interrupt`, `IsRunning`, `IsAttached`, `Attach`, `ProcessAlive`, `Nudge`, `SetMeta`/`GetMeta`, `Peek`, `ListRunning`, `GetLastActivity`, and more). Implementations: tmux (default and fallback), subprocess, exec (script with JSON on stdin), ACP, Kubernetes, herdr, SSH, plus hybrid and auto routers and a conformance-tested fake.

## Data model

Everything is a **bead** (`engdocs/architecture/beads.md`, `internal/beads/beads.go`). A bead has an id, title, status (`open`, `in_progress`, `closed`), type, priority, assignee, parent id, `needs` dependencies, labels, and metadata. Tasks, mail (`type=message`), sessions, convoys, molecules, and gates are all beads that differ only by type.

- **Store interface:** `Create`, `Get`, `Update`, `Close`, `Reopen`, `CloseAll`, `List`, `Ready`, `Children`, `ListByLabel`, `SetMetadata`, `MolCook`. Implementations: `BdStore` (the `bd` CLI over Dolt, the default), a native Dolt store, `FileStore`, `SQLiteStore`, `MemStore`, and an `exec:` script store.
- **Dolt** (a versioned SQL database with Git semantics) holds the "work ledger". New cities split storage: work beads stay in Dolt, and infrastructure beads (sessions, mail, workflow steps, order runs, queued nudges) go to a local store under `.gc/store`. The 1.6 roadmap moves infrastructure beads to SQLite to cut Dolt load (`ROADMAP.md`, issue #3926).
- **Rigs** isolate by bead-id prefix, not by a separate database.
- **Dependencies** are blocking `needs` edges. A bead with an open blocker is not visible in `Ready()`. This is how ordering happens without a central scheduler.
- **Convoy:** a container bead that groups a batch. `gc sling` expands a convoy to its open children. It also wraps a single bead in an auto-convoy (`engdocs/architecture/dispatch.md`).
- **Molecule:** a formula instance (a root bead plus one child per step). A **wisp** is an ephemeral molecule that GC removes after a TTL.
- **Formula v2:** the compiler turns a TOML formula into a flat graph. The graph has a workflow root, routable step beads, and controller-owned **control beads** (`check`, `retry`, fan-out, `tally`, `drain`, scope-check, `workflow-finalize`). `internal/dispatch` runs the control beads. Agents run the work beads (`docs/guides/understanding-formulas.md`, `docs/reference/specs/formula-spec-v2.md`).
- **Orders:** a trigger (cooldown, cron, condition, event, manual) plus an exec script or a formula. Exec orders need no agent and no LLM (`engdocs/architecture/orders.md`).
- **Mail and nudge:** mail is a message bead; to archive it, you close it. A nudge is text that the provider types into the session.

## Agent roles and authority

- The platform has no roles. An agent is a name, a provider, a prompt template (`agents/<name>/agent.toml` + `prompt.template.md`), and a scope. Identity comes from explicit config (`dir`, `work_dir`, env, bead metadata), never from the path. A **pool** scales one agent definition from a `scale_check` shell query, between `min_active_sessions` and `max_active_sessions`.
- Routing is a shell template per agent (`sling_query`). The default is `bd update {} --assignee=<name>` for fixed agents and `--label=pool:<name>` for pools.
- The `gascity` pack in gascity-packs ships these worker roles: `requirements-planner`, `task-decomposer`, `implementation-worker`, `implementation-reviewer`, `gap-analyst`, `design-implementation-reviewer`, `review-synthesizer`, `quality-judge`, `publisher`, `run-operator`, `issue-triager`, and others (`gascity/roles/agents/*/agent.toml`).
- The `gastown` pack re-creates Gas Town as configuration: `mayor`, `deacon`, `boot`, `witness`, `refinery`, `polecat` (with a `namepool.txt`), and `dog` (`gastown/agents/`).
- Authority is in prompts and variables, not code. Example: the `review_mode` variable (`report`, `agent`, `interactive`) tells a plan reviewer how much it can change. "The judgment is a sentence in the prompt, not a branch in code" (`docs/guides/understanding-formulas.md`).
- "Primitive Test" for new core features: a feature must be atomic, it must become more useful as models improve, and Go must do only transport with no judgment (`engdocs/architecture/nine-concepts.md`).

## Merge and CI handling

The core has no merge engine. Merge is pack behavior.

- **Gastown pack refinery** (`gastown/formulas/mol-refinery-patrol.toml`, about 1,500 lines). A patrol loop runs as a chain of root-only wisps: each wisp handles one merge, then pours the next. For each work bead that a polecat assigns to it:
  1. Validate the identity (`$GC_AGENT` must not be empty; an empty filter once caused a 13-hour silent self-poll, upstream #1833).
  2. Do a context check. If the context is heavy, pour the next wisp, burn this one, and run `gc runtime request-restart`.
  3. Check mail, then find work.
  4. Rebase on the target. The step first records the pre-rebase SHA durably and fails closed when `git fetch` fails.
  5. Run the configured `setup`, `typecheck`, `lint`, `test`, and `build` commands.
  6. On failure, send the bead back to the pool with rejection metadata.
  7. Merge and push.
  8. Record a summary.

  The merge strategy is per-bead metadata. `direct` (the default) does a fast-forward merge to the target and pushes. `mr`/`pr` opens a GitHub PR. In that mode the bead stays **blocked until the merge commit is verified on the target branch**, so dependents cannot become ready against code that has not landed (`gc gastown pr-merge-reconcile`). There are no separate merge-request beads: work flows pool → polecat → refinery → closed.
- **gascity pack** formulas (`build-basic`, `github-issue-fix`, `github-pr-review`, `publish`) end in a `publish` step that can push and open a PR (launch variables `push`, `open_pr`).
- **Gas City's own CI** uses Bazel (`bazel test //...`) on Blacksmith runners, with a goal of two-minute CI (`engdocs/design/two-minute-ci-blacksmith.md`). Release gates are agent-written Markdown reports committed in `release-gates/`.

## Gating philosophy

- **Gates are dependencies.** A step runs only when its `needs` beads are closed. A downstream bead cannot see work that has not landed.
- **"Done when the script says so, not when the agent says so."** A v2 `check` runs an exec script that the orchestrator runs, never an agent. An example is `.gc/scripts/checks/implementation-review-approved.sh`. While the verdict in bead metadata is `iterate` and the budget remains (`max_attempts`), the orchestrator re-spawns the whole review subtree. `retry` is a separate construct for transient faults (provider hiccups) (`docs/guides/understanding-formulas.md`).
- **Review lanes.** `code-review` runs three reviewers in parallel (acceptance, test evidence, simplicity). It fans in to a synthesizer, then a fixer, and loops. `mol-review-quorum` runs two read-only reviewer lanes on different providers or models. `tally` reduces votes by `majority`, `unanimous`, or `any-pass`.
- **Human gates are optional and set per run.** `interaction_mode` and `review_mode` choose between agent-only and interactive approval. The `superpowers` pack adds hard spec-approval gates before code. The older `gc converge` supports a manual-approval gate (v1 only). `gh` is listed as an "optional GitHub gates" dependency (`README.md`).
- **Trust boundaries** (`docs/reference/trust-boundaries.md`): config and packs are trusted code. Bead text, mail, PR text, and formula variables are untrusted data. Never put untrusted data into `sh -c`. Orchestrator shell helpers remove inherited env keys that look like secrets (`TOKEN`, `SECRET`, `API_KEY`, ...) and redact known secret values in logs.

## Extensibility (packs, providers, SDK)

- **Packs** (`docs/guides/understanding-packs.md`, `docs/reference/specs/pack-spec.md`): a directory with `pack.toml` that declares agents, formulas, orders, commands, skills, hooks, and template fragments. The city itself is the root pack. Imports are named and pinned in `packs.lock` (`gc import add <git-url>//<subdir>`). Imports can be at city scope or rig scope. Local override uses an escalation ladder: edit `city.toml`, import a pack, override the stamped agent, edit the pack, then add formulas or orders.
- **gascity-packs** (`README.md`, `registry.toml`): `gascity` (`build-basic`), and methodology packs `bmad`, `compound-engineering`, `superpowers`, and `gstack`. All five share one launch surface (`interaction_mode`, `review_mode`, `drain_policy`, `push`, `open_pr`), so a change of method is a change of one word. Other packs: `gastown`, Slack, Discord, GitHub, `oversight-rig`, and `runtime-herdr-core`. Some packs vendor third-party skill sets.
- **Formula inheritance:** `extends = ["build-from-convoy-base"]`. A variant can be about 20 lines that override only defaults.
- **Providers** are pluggable at every seam: session (`exec:` script), beads (`exec:`), mail, events. Agent CLIs: Claude Code, Codex, Gemini, OpenCode, and others, with provider inheritance (`engdocs/design/provider-inheritance.md`).
- **Progressive activation:** the presence of a config section is the feature flag (levels 0 to 8, from a bare `[[agent]]` up to orders) (`engdocs/architecture/nine-concepts.md`).
- **SDK surfaces:** the typed OpenAPI plus SSE event stream, generated clients, and a JSON mode on the CLI (`docs/guides/using-json-from-gc.md`).

## Differences from Gas Town

From `docs/getting-started/coming-from-gastown.md`:

| Gas Town | Gas City |
|---|---|
| Hardcoded roles (Mayor, Deacon, Witness, Refinery, Polecat, Crew, Dog) | Zero roles in Go. The roles are an optional `gastown` pack. |
| Deacon and Witness agents watch health | Orchestrator health patrol (Go, no LLM), with thresholds in config |
| Plugins | Orders (exec or formula). An exec order needs no agent slot. |
| Formulas run single-agent, in-session (v1 molecules) | v2: a formula compiles to a graph that the orchestrator drives across many agents, outside any session. v1 still runs. |
| `~/gt/...` tree; identity from the path | City directory + `.gc/`; identity is explicit; rigs can be anywhere |
| One town config | `pack.toml` (reusable definition) and `city.toml` (deployment) |
| `gt` command, per-town daemon | `gc` command, machine-wide supervisor for many cities, API, dashboard |

## Notable mechanisms worth copying

1. **The orchestrator runs the completion check, not the agent.** An exec script reads a verdict from metadata and decides whether to iterate. This prevents "agent says done" false closes.
2. **Keep the PR bead blocked until the merge commit is verified on the target branch.** Dependents never start on code that has not landed.
3. **Zombie capture.** Peek the pane before a restart, for crash forensics.
4. **Crash-loop quarantine** with a sliding window, and **config-fingerprint drift restart** (hash of command + env).
5. **Exec orders.** Cron, event, or condition triggers that run a shell script with no LLM. This is cheaper than a helper agent.
6. **Fail-closed patrol scripts.** Refuse to run with an empty identity filter, because an empty `--assignee` matches everything (refinery `validate-identity`).
7. **Context-heavy self-restart.** The agent pours its successor work item, burns its own, and asks the controller to restart it with fresh context.
8. **202 + `request_id` + `request.result` event** for long mutations, so clients watch and do not poll.
9. **Secret-looking env stripping** for every operator shell hook, plus log redaction.
10. **Swappable methodology packs** with one shared launch surface.
11. **Agent-written release-gate files** that record the bead, branch, commit, criteria table, and evidence.
12. **The "Primitive Test"** to stop judgment from leaking into Go code.

## Weaknesses / lessons

- **Dolt cost.** The top open issues are idle CPU (7+ `bd` subprocesses per second, #2463) and battery drain (#2201). Large runbooks cover Dolt bloat recovery and compaction (`docs/troubleshooting/dolt-bloat-recovery.md`, 37 KB). The fix in progress moves infrastructure beads out of Dolt. Lesson: keep high-churn bookkeeping out of the versioned store.
- **Toolchain skew.** `gc` needs a specific `bd` version, and Homebrew ships mismatched versions. The native store then silently falls back to a slow CLI path (#3946, #3632).
- **Stalled pool workers.** Pool agents claim work and then stall without a per-step nudge (#3554, P1).
- **Logic in prompt-embedded bash.** The refinery formula is about 1,500 lines of shell inside prompt text. Each comment records a past incident (stranded wisps, rejection treadmill, force-push wedge). It is powerful but fragile and hard to test.
- **Pool checks can stall the tick.** There is no per-check timeout on `scale_check` (`engdocs/architecture/controller.md`, Known Limitations).
- **Quarantine state is in memory** and resets on restart (a deliberate OTP choice, but it can hide a crash loop across restarts).
- **Size and churn.** About 2,000 open issues, a 300 KB changelog, a 205 KB testing policy, and an 88 KB session-model design doc. Onboarding is a stated roadmap gap.
- **Local-first security.** The dashboard is designed for one operator on loopback. Remote use needs `allow_mutations` and the hardened-city runbook.
- **No-role purity has a cost.** The Gas Town user surface is now pack config, and pack prompts that hardcode agent names break under rig imports (#1397).

## Sources

gastownhall/gascity:
- `README.md`, `ROADMAP.md`, `LICENSE`
- `docs/getting-started/how-gas-city-works.md`, `docs/getting-started/coming-from-gastown.md`, `docs/getting-started/dashboard.md`
- `docs/guides/understanding-formulas.md`
- `docs/reference/trust-boundaries.md`, `docs/reference/system-packs.md`, `docs/reference/events.md`
- `engdocs/architecture/{controller,nine-concepts,invariants,health-patrol,dispatch,api-control-plane,beads,glossary,reconciler-v2,formulas,orders,messaging,session,index}.md`
- `engdocs/design/{agent-pools,machine-wide-supervisor-v0,usage-facts-v0}.md`
- `internal/runtime/runtime.go` (`Provider` interface), `internal/beads/beads.go` (`Bead`, `Store`)
- `internal/telemetry/recorder.go`, `internal/telemetry/telemetry.go`
- `release-gates/ga-x4m5zv-bd-slow-telemetry-gate.md`
- Repository tree (`git/trees/main?recursive=1`), repo metadata, releases, open issues sorted by reactions, recent merged PRs

gastownhall/gascity-packs:
- `README.md`, `registry.toml` (listing only), repository tree (no `LICENSE` file)
- `gastown/formulas/mol-refinery-patrol.toml`
- `gascity/roles/agents/*` and `gastown/agents/*` (listing)

gastownhall/docs: repository tree and `README.md` (Mintlify starter kit; no Gas City content).

gastownhall/gastown: repo metadata only.
