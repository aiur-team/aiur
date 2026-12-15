# Gas City and Beads: capability verification and effort estimate

Date: 2026-12-03. Status: research only. Owner: PC-Aiur (capability checks and overall
estimate). This file answers section 5 of the OGM coupling map
(`open-game-maker@research:docs/plans/2026-12-03-simplify-initiative/gascity-ogm-coupling.md`)
and the "verify external capabilities" item of handoff section 12.

## Sources and method

All evidence is from primary sources at pinned versions:

| Repo | Ref | Commit |
|---|---|---|
| `gastownhall/gascity` | tag `v1.5.1` (latest stable, 2026-10-24) | `4f698fe2a7ee` |
| `gastownhall/beads` (`steveyegge/beads` redirects here) | tag `v1.3.4` (latest stable, 2026-11-04) | `7ef2fd05eb0c` |
| `gastownhall/gascity-packs` | `main` | `44b9db7168f6` |
| `dolthub/dolt` (install test only) | tag `v2.7.3` | release asset, SHA-256 checked |

Links below use the form `gascity@v1.5.1:<path>:<line>`, which means
`https://github.com/gastownhall/gascity/blob/v1.5.1/<path>#L<line>`. The same applies to
`beads@v1.3.4` and `packs@44b9db7`.

I read the Go source, the generated config and CLI references, the design docs and the open
issues. I also installed the released binaries in an isolated scratch directory and ran
read-only smoke tests (see "Install test").

**Release drift.** `gascity` `main` is 1,885 commits ahead of `v1.5.1`. Beads `v1.4.0` is
at `rc.4`. Several performance fixes are on `main` only (upstream issue #8027). A trial must
choose: the stable release with known costs, or `main` with unreleased changes.

## Capability table

Verdict scale: **config** (works by configuration), **small adapter** (a script or a
few hundred lines), **substantial** (new service or weeks of work), **missing** (no
upstream support).

### The 8 OGM checks (coupling map section 5)

| # | Capability | Verdict | Evidence | Caveats |
|---|---|---|---|---|
| 1 | `bd github sync`: direction, conflicts, label mapping, write-back | **Two-way exists. Use pull-only. Write-back: do not use; small adapter if needed.** | Two-way by default, with `--pull-only` and `--push-only`: `beads@v1.3.4:cmd/bd/github.go:43-56,154-161`. Conflict flags `--prefer-newer` (default), `--prefer-local`, `--prefer-github`: `github.go:87-120`. Selective pull by GitHub number (`--issues 12,34`): `internal/tracker/engine.go:405`, `cmd/bd/sync_flags.go:13-46`. PRs are skipped: `internal/github/client.go:245`. Pull maps title, body, state, assignee and labels; status, priority and type come only from `status::`, `priority::`, `type::` labels (double colon): `internal/github/mapping.go:47-153`, `types.go:215-221`. Dependencies are **not** imported: `mapping.go:151` returns an empty list. Push rewrites title, body, open/closed state and the **whole label set**, and adds `type::<t>` and `priority::<p>` labels: `mapping.go:155-198`. Push **creates a GitHub issue** for every local bead with no GitHub ref: `engine.go:1078-1110`. | Native two-way sync exists, but it is not safe for OGM. (a) A push adds `type::task` and `priority::medium` labels to every synced issue. (b) Bead labels such as pool routing labels go to GitHub. (c) Agent-created beads (for example `discovered-from` follow-ups) become new GitHub issues. (d) Closing a bead closes the GitHub issue before the PR merges. OGM labels such as `priority:1` (one colon) stay plain labels, so the bead gets the default priority 2. A full pull without `--issues` fetches every issue in the repo. **Use only `bd github sync --pull-only --issues <n,...>`** and add dependencies with a script. Leave write-back to the PR ("Fixes #n") and to OGM's own scripts. |
| 2 | Choose skills or prompt fragments by bead label at session start | **Config (one pool per role), not per-bead selection** | The per-agent `skills` field is a tombstone and is ignored: `gascity@v1.5.1:docs/reference/config.md:124`. Every agent gets the whole city skill catalog plus its own `agents/<name>/skills/`, with no filter: `engdocs/proposals/skill-materialization.md:239-240`. Prompt fragments are chosen per agent (`inject_fragments`, `append_fragments`): `config.md:132-133`. Routing is per agent by `sling_query` / `work_query`, which are shell templates: `config.md:115-116`. | No mechanism picks skills from a bead label. Two options: (a) one pool per role label (`role:gameplay`, `role:visual`, ...), each with its agent-local skills and fragments, and a `work_query` that filters on the label; or (b) one pool, all 48 gm skills materialized, and one prompt rule: "read the bead labels, then load the matching gm skill". (b) is zero code and enough for a trial. |
| 3 | Session hooks equal to `after_create`, `before_run`, `before_remove`, with timeouts | **Small adapter** | `pre_start` (before session creation, runs on the target filesystem): `config.md:90`. `session_setup` and `session_setup_script` (after creation): `config.md:127-128`. `on_death` (unexpected death): `config.md:113`. `on_boot` (controller start): `config.md:112`. Timeout: `setup_timeout` default **10 s** per command; `setup_max_timeout` adds an idle-based budget: `config.md:835-836`. Worktree removal on bead close is opt-in (`auto_reap_closed_bead_worktrees`, default false): `config.md:367-369`. | `after_create` maps to `pre_start` plus `session_setup`. Set `setup_max_timeout` (for example `10m`), or `pnpm install` fails at 10 s. There is **no per-turn hook** (`before_run`) and **no clean-stop hook** (`before_remove`). Move `ws-deps-fresh.sh` into the prompt or `pre_start`. Move the preview revoke into an exec order that runs when a bead closes. Session reuse in a pool means a "workspace" is per session, not per ticket, unless per-bead worktrees are used. |
| 4 | Nudge or mail into a running session: idempotency, attachments, delivery confirmation | **Small adapter for text; missing for attachments** | `gc session nudge --delivery immediate|wait-idle|queue`: `cli.md:4297-4314`. `gc session submit --intent default|follow_up|interrupt_now`: `cli.md:4409-4431`. The queue is durable (flock'd `state.json`), with attempts, lease, expiry and a dead-letter list: `internal/nudgequeue/state.go:32-56`, `cli.md:2844-2900`. API: `/v0/city/{cityName}/session/{id}/submit` and `/messages` (`docs/reference/schema/openapi.json`). | Delivery is "typed into the terminal". There is an in-flight/acked state but no confirmation that the model acted. The queue item has a server-side `id`; I found no client-supplied idempotency key, so OGM must dedupe before it sends. No attachments: send a file path or URL in the text. Mail is a bead (`gc mail send`), which is durable but read only when the agent checks mail. |
| 5 | Structured per-turn transcript, or only `Peek` | **Config (exists); small adapter to map it** | `gc session logs <session> --json [-f]` reads the provider JSONL and resolves the conversation DAG: `cli.md:4221-4259`. API: `/v0/city/{cityName}/session/{id}/transcript`. Readers for Claude, Codex, Copilot and others: `internal/sessionlog/` (for example `codex_reader.go`). Transcript-to-session sidecar: `internal/transcriptmeta/transcriptmeta.go:1-14`. | This is better than the coupling map assumed ("substantial or a loss"). The record shape is Gas City's, not Aiur's `role / turn_id / body`, so the OGM client needs a mapper. The HTTP `tail` parameter counts compaction segments, not entries (`cli.md:4236-4240`). |
| 6 | Per-bead token and cost accounting, and caps | **Accounting: partial. Caps: missing.** | Usage facts (tokens, compute seconds, USD estimate, `Unpriced` flag) to `.gc/usage.jsonl`; `gc costs` groups by run: `internal/usage/usage.go:35-75`, `cli.md:1386-1404`. Status v0: cost still rolls up **per session**, not per work bead; the per-run reader is a follow-up (`ga-2m8abf`): `engdocs/design/usage-facts-v0.md:184-205`. Limits: "lossy by construction", "Anthropic-shape-only extraction": `usage-facts-v0.md:154-160`. Pricing overrides in `[[pricing]]`: `internal/pricing/pricing.go:1-16`. No spend or budget key in `docs/reference/config.md`. | Good enough to compare tokens per merged ticket in a trial if each pool session works one bead. No hard cap: OGM's per-ticket USD cap and the New Game charge need an OGM-owned watcher (read usage, stop the session). That is part of scope C. |
| 7 | Crash recovery when the supervisor or Dolt restarts mid-turn; quarantine reset | **Config, with open upstream defects** | `work_query` tier 1 returns in-progress work for this session ("crash recovery"): `config.md:115`. Claim is an atomic compare-and-swap with a 5-minute lease and heartbeat: `beads@v1.3.4:internal/storage/issueops/claim.go:36`, `lease.go:26`. Crash-loop quarantine (`max_restarts` 5 in `restart_window` 1h) is in memory and resets on controller restart: `config.md:350-351`, `engdocs/architecture/health-patrol.md:251-253`. Dolt stop grace `dolt_stop_timeout` 30 s; a shorter value can corrupt the Dolt journal (#2090): `config.md:357`. tmux sessions surviving a controller restart is stated only in a **proposal** doc: `engdocs/design/worker-runtime-transport-v0.md:3,366`. | Open issues: #6795 (cities do not come back after a host restart), #5724 (reconciler skips one pool entry across restarts), #5239 (API serves stale status after `bd close` until a supervisor restart), #3554 (pool agents claim work then stall without a per-step nudge, P1). At trial scale (6-8 beads) the in-memory quarantine reset does not matter. A 5-minute lease means a dead worker's bead returns to ready after 5 minutes. The trial must test one supervisor kill and one Dolt kill. |
| 8 | Dolt CPU at about 10 concurrent agents on a loaded host | **Risk; measure in the trial** | Measured here: an idle `dolt sql-server` uses ~0 % CPU (0.00 CPU-s in 60 s, 77 MiB RSS). The Gas City managed pair (bd proxy + Dolt) used 0.08 % + 0.05 % of a core, 87 + 138 MiB RSS. One `bd ready --json` call costs ~0.15 CPU-s (20 calls: 2.9 CPU-s). Upstream: #2463 (idle city runs 7+ `bd` subprocesses per second), #8027 (~440 `gc`/`bd` process starts per minute on a 15-rig city; fixes not in 1.5.1), #3926 (wisp rows grow to 250k+, Dolt pegged, ~85 s spawns). | The cost is client churn, not the Dolt server. 7 calls/s at 0.15 CPU-s is about one core all the time, before agents run. On a host at load 45-90 that is a real cost. One city, one rig and few orders keep the churn lower. Run `gc order sweep-tracking` on a schedule. Measure process starts per minute and Dolt CPU on day 1. |

### The operator's list (handoff section 12)

| Capability | Verdict | Evidence | Caveats |
|---|---|---|---|
| GitHub integration (Gas City) | **Small adapter** | `gc github pr backfill` checks PR readiness (failed checks, conflicts, behind base) and can create repair beads: `gascity@v1.5.1:docs/reference/cli.md:1915-1960`, `internal/githubmonitor/monitor.go:1-3`. The `github` pack is a GitHub App plus a public webhook service: `packs@44b9db7:github/README.md`. Gates `gh:pr` and `gh:run`: `beads@v1.3.4:cmd/bd/gate.go:307-314,717-719`. | No issue intake that fits a trial: the pack needs a public webhook endpoint and a GitHub App, and webhooks are lost during a supervisor restart (#5827). Use `bd github sync --pull-only --issues` plus a cron or manual import. |
| Sync direction | **Two-way exists; use one way** | See check 1. | Do not run a bare `bd github sync`. Wrap it so the wrapper refuses any call without `--pull-only`. |
| Ownership semantics | **Config** | CAS claim (`ClaimIssueInTx`): succeeds only if the bead is open and unassigned, or held by the same actor: `beads@v1.3.4:internal/storage/issueops/claim.go:36`. Smoke test: a second actor got "issue already claimed". Lease 5 min, `bd heartbeat`, `bd reclaim`: `lease.go:26`. Gas City routes by metadata `gc.routed_to` and claims with `gc hook --claim`: `config.md:115-116`. GitHub assignee is pulled into the bead; push does not write assignee: `mapping.go:136-139,155-198`. | Ownership lives in Beads, not in GitHub. Aiur cannot see a bead claim. Isolation from Aiur must use GitHub labels (`factory:gascity`, no `agent:*` or `pc:*`), as the coupling map proposes. |
| Dependency mapping | **Small adapter** | Beads `blocks` edges, `bd ready` hides blocked beads (smoke test: child hidden until parent closes). GitHub sync imports no dependencies: `mapping.go:151`. | A script reads GitHub `blocked_by` (`gh api repos/<o>/<r>/issues/<n>/dependencies/blocked_by`) and runs `bd dep add`. About 30 lines. |
| Label mapping | **Config, with a hazard on push** | Pull: non-scoped labels copy as-is; only `priority::`, `status::`, `type::` are special: `mapping.go:295-306`. | `role:*`, `factory:gascity`, `game:*` arrive as bead labels, so `work_query` can filter on them. Push would add scoped labels to GitHub (see check 1). |
| Crash recovery | See check 7 | | |
| Human approval options | **Config for a blocking gate; substantial for OGM Commands** | `bd gate create --type=human` blocks until `bd gate resolve`: `gate.go:307-314`. `gc converge approve` closes a v1 convergence loop: `cli.md:979-1010`. Formula modes `interaction_mode` (interactive, autonomous, headless) and `review_mode` (report, agent, interactive): `packs@44b9db7:gascity/formulas/build-from-convoy-base.formula.toml:18-19`. | A gate is a yes/no blocker with a reason. It has no options, no media and no scoped creator answer. OGM Commands stay OGM-owned (coupling map 2d). The pack formulas have no licence (see below), so OGM must write its own. |
| Multi-machine behaviour | **Substantial; out of trial scope** | One supervisor per machine hosts many cities: `engdocs/design/machine-wide-supervisor-v0.md`. A city runs one Dolt server; rigs are logical databases in it: `docs/runbooks/managed-city-endpoints.md`. Beads syncs across machines by `bd dolt push/pull` to `refs/dolt/data` or federation peers; sync is manual or hook-driven. SSH runtime is a pilot (#9209). Remote API needs `allow_mutations` and the hardened-city runbook: `docs/runbooks/remote-hardened-city.md`. | Running PC and NUC on one bead store needs a shared Dolt server or federation, plus conflict handling (`bd conflicts`). Keep the trial on one machine. |
| Licences | **OK for gc, bd, Dolt; packs: no** | `gascity`: MIT. `beads`: MIT. `dolt`: Apache-2.0 (from `gh api repos/<r>`; LICENSE file in each release tarball). `gascity-packs`: no licence file at `44b9db7` and no SPDX id. | Running the binaries is fine. Do not copy or vendor gascity-packs content (formulas, prompts, the `github` pack). Writing our own pack is needed anyway. |

## Install test

Isolated scratch directory with its own `HOME`, `XDG_*` and `PATH`, no GitHub or model
tokens in the environment, and release binaries checked against the published SHA-256.

| Step | Result |
|---|---|
| `gc version` / `bd version` / `dolt version` | `1.5.1` / `1.3.4 (7ef2fd05e)` / `2.7.3`. Dolt checks for a newer version over the network unless `versioncheck.disabled` is set. |
| `bd init` in a throwaway git repo (embedded Dolt) | Works. It also **writes and stages** `AGENTS.md`, `CLAUDE.md`, `.claude/settings.json`, `.codex/`, `.cursor/`, `.agents/skills/beads/`, and git hooks, and sets `core.hooksPath` to `.beads/hooks`. |
| `bd create`, `bd dep add`, `bd ready`, `bd update --claim` | Blocked child hidden from `bd ready`. Claim sets `in_progress` and a 5-minute lease. A second claim by another actor fails. |
| 20 x `bd ready --json` | 2.0 s wall, 2.9 CPU-s (about 0.15 CPU-s per call). |
| `gc init --template minimal --no-start --skip-provider-readiness` | Creates `city.toml`, `pack.toml`, a `mayor` agent (named session, `mode = "always"`) and pins two builtin pack imports. **`--no-start` still leaves a `bd db-proxy-child` and a `dolt sql-server` running** (idle timeout disabled). `bd dolt stop` stopped both. |
| Idle CPU | Plain `dolt sql-server`: 0.00 CPU-s in 60 s. Gas City managed proxy + Dolt: 0.05 + 0.03 CPU-s in 60 s. |
| Not done | `gc supervisor run` / `gc start`. They would spawn the `mayor` in tmux with a real provider and bind the API on port 8372. The idle controller churn (#2463) is therefore not measured here. |

No process from the test is still running. Nothing touched a real repo, token or GitHub.

**Consequence for OGM.** Never run `bd init` inside the OGM or Open-Games repo. Keep the bead
store in the city directory. Check on day 1 what `gc rig add` writes into a rig repo, and
add those paths to `.git/info/exclude` in the trial clone, or use a separate clone.

## Effort estimate

Assumptions: the same as the coupling map (one engineer-agent, GitHub stays the source of
truth, the same provider seats), plus: one machine (PC), one city, one rig per repo; Gas
City `v1.5.1` and Beads `v1.3.4` unless day 1 shows the CPU cost is too high.

| Scope | OGM Executor | This review | Why it changes |
|---|---|---|---|
| **A. Worker-only trial** | 2-4 days | **3-5 days** (2-3 days build, 1-2 days bring-up) | Less work: import is a stock command (`bd github sync --pull-only --issues`), and the trial needs no write-back (the PR closes the issue). More work: a dependency script; hook port with `setup_max_timeout`; no `before_run` or `before_remove` hook (move to prompt and an exec order); a sync wrapper that refuses push; keeping `bd`/`gc` files out of the repos; a release-versus-`main` choice; and measurement of process churn and Dolt CPU. Upstream defects (#3554 stalls, #6795 restart) can cost a day. |
| **B. App read parity** | +1-2 weeks | **+1-2 weeks (no change)** | The SSE event stream with replay, bead snapshots and the transcript API exist. Progress percent still needs a prompt rule (`bd note` or metadata). |
| **C. Full parity** | +3-5 weeks | **+3-5 weeks (no change in total; the mix changes)** | Less: a structured transcript exists (`/session/{id}/transcript`), so chat history and review delivery are a mapper, not a new service. Same: Commands, the Executor thread and the Energy meter stay OGM-owned work. More: spend caps are missing upstream, and per-bead cost attribution is not wired yet (`ga-2m8abf`), so OGM builds a cap watcher on usage facts. Nudge has no attachments and no client idempotency key. |
| **Total wholesale switch** | about 4-7 weeks | **about 4.5-7.5 weeks of build, plus an upkeep tax** | Add about half a day per week to track upstream: `main` moved 1,885 commits since the last release, and `gc` and `bd` versions must match (#3946). Multi-machine (PC plus NUC on one store) is not in any of these numbers; add 1-2 weeks if it is needed. |

## Risks

1. **GitHub pollution by `bd` push.** A bare `bd github sync` adds scoped labels, closes
   issues early and creates issues for agent-filed beads. Mitigation: a wrapper that only
   allows `--pull-only --issues`; no GitHub token with issue write in the city
   environment except the one the agent uses to push branches and open PRs.
2. **Client churn CPU.** About 0.15 CPU-s per `bd` call; upstream reports 7+ calls per
   second when idle and ~440 process starts per minute on a large city. On a host at load
   45-90 this competes with Aiur's own fleet.
3. **Release drift and version skew.** The fixes for claim budgets and Dolt probes are on
   `main` only. `gc` needs a matching `bd`; a mismatch silently falls back to a slow path.
4. **Stalled pool workers (#3554, P1).** Pool sessions can claim a bead and then stop. This
   is the same "hung ticket" class the trial is meant to measure. Count it, do not hide it.
5. **Restart behaviour.** Host restart does not bring cities back (#6795); webhooks during
   a restart are lost (#5827); quarantine resets on restart.
6. **Repo intrusion.** `bd init` writes agent-instruction files, provider settings and git
   hooks into the repo it runs in.
7. **Licence of packs.** The useful review and GitHub formulas are in an unlicensed repo.
   We cannot copy them; our pack is our own work.
8. **Double claim with Aiur.** Bead ownership is invisible to Aiur. Isolation rests only on
   GitHub labels and branch names.

## Go and no-go conditions for the trial

**Go (all must hold before the first bead is slung):**

- The NUC and PC daemons skip an issue that has no `agent:*` or `pc:*` label (pre-check from
  the coupling map).
- The import wrapper refuses any `bd github sync` call without `--pull-only --issues`, and
  refuses an issue that carries `agent:*` or `pc:*`.
- A dry run (`bd github sync --pull-only --issues <n> --dry-run`) on one trial issue shows the
  expected title, labels and `external_ref`, and no write to GitHub.
- `git status` in the OGM and Open-Games trial clones shows no file from `bd` or `gc` after
  `gc rig add` and one session start.
- With the city up and no work, `gc`/`bd` process starts are at most 2 per second and the
  city uses at most half a core over 10 minutes. If not, switch to `main` or stop.
- One supervisor kill and one Dolt kill (with the 30 s grace) during a live turn: the bead
  returns to the same or a new session within 10 minutes, and no bead is lost or double
  claimed.

**No-go or stop (any one):**

- Any GitHub write by the city other than an agent branch push or PR (labels, issue state,
  new issues).
- Any double claim between Aiur and Gas City.
- Gas City processes use more than one core on average over an hour, or Dolt store size
  grows more than 1 GB in a day.
- More than 2 beads stall for 4 hours or more with no progress (the #3554 pattern) after
  the prompt has a per-step "run `gc hook --claim` again" rule.
- Upkeep above 2 hours per day after day 1 (the coupling map's limit).

The success criteria for moving to scope B stay as in the coupling map, section 4.
