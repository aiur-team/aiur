# Gas Town (gastownhall/gastown)

Research date: 2026-12-02. Source: the public GitHub repo, read with `gh api`. Branch: `main`.

## Summary

- **What.** Gas Town is a multi-agent workspace manager by Steve Yegge. It runs many coding agents (Claude Code by default; also Codex, Copilot, Gemini, Cursor, OpenCode) on one or more git repositories. The CLI is `gt`. The work tracker is Beads (`bd`).
- **License.** MIT.
- **Language.** Go. The tree has 1,565 files. It has 1,232 `.go` files (about 14.6 MB). Of these, 663 are non-test files (about 7.9 MB). The `internal/cmd` package alone has 457 files.
- **Activity.** Created 2025-12-16. About 19,000 stars, 1,700 forks, 537 open issues and PRs. Issue and PR numbers pass 4,990.
- **Releases.** v1.1.0 (2026-05-07), v1.2.0 (2026-05-30), v1.2.1 (2026-06-06, latest).
- **Status.** The repo is NOT archived. The README does NOT say that the project is retired, and it does not point to a successor. The README install steps still use `github.com/steveyegge/gastown` paths (the repo moved to the `gastownhall` org). The last commits (2026-11-10 to 2026-11-12) are only security and dependency bumps. Thus, the project is in maintenance mode in practice.
- **Successor.** `gastownhall/gascity` ("Orchestration-builder SDK for multi-agent coding workflows", created 2026-02-22, active on 2026-12-03). Its README has a "Coming from Gas Town?" section. That section links to docs.gascity.com and maps Town roles, commands, plugins and convoys onto a "primitive-first model". Gas City is stewarded by Gas City, Inc. The retirement signal comes from the successor, not from the Gas Town README.

## Architecture

### Places

- **Town.** The headquarters directory, for example `~/gt/`. It holds town-level agents, config, and the Dolt data directory.
- **Rig.** One project. A rig wraps one git repository. The rig directory is NOT a clone. It holds `mayor/rig/` (the canonical clone, where the rig's beads live), `refinery/rig/` (a worktree), `witness/` (no clone), `crew/<name>/` (full clones for humans) and `polecats/<name>/` (worktrees for workers). Source: `docs/design/architecture.md`.

### Processes

- **`gt up`** starts Dolt, the daemon, the Deacon, the Mayor, and a Witness and a Refinery per rig (`README.md`).
- **One Dolt SQL server per town** (port 3307). All beads data lives there, one database per rig plus `hq`. There is no embedded fallback. If the server is down, `bd` fails fast. Agents write directly to Dolt `main` with `BEGIN` / `DOLT_COMMIT` / `COMMIT` (`docs/design/architecture.md`).
- **The Go daemon** (`internal/daemon/daemon.go`, 115 KB) runs a recovery-focused heartbeat. One tick, in order (`func (d *Daemon) heartbeat`):
  1. Skip if a shutdown lock or an E-stop is active.
  2. Reload the rig prefix registry; kill "ghost" sessions.
  3. Ensure the Dolt server is up.
  4. Ensure the Deacon is up; run Boot (Deacon watchdog); check the Deacon heartbeat file directly as a fallback.
  5. Ensure each rig's Witness is up.
  6. Ensure each rig's Refinery is up (pressure-gated).
  7. Ensure the Mayor is up.
  8. Dispatch Dogs (pressure-gated) and run Dog cleanup.
  9. Process lifecycle requests.
  10. `checkGUPPViolations` (agents with hooked work that do not progress), `checkOrphanedWork` (work on dead agents), `checkPolecatSessionHealth`, `reapIdlePolecats`.
  11. Kill orphaned Claude subagent processes; prune stale polecat branches.
  12. Dispatch queued work through the scheduler (pressure-gated, `gt scheduler run`).
  13. Rotate Dolt logs; save state.
- **System pressure gate.** `internal/daemon/pressure*.go` defers Refinery, Dog and polecat spawns when the machine is loaded.
- **The scheduler** (`docs/design/scheduler.md`) is optional. Default dispatch is direct. If `scheduler.max_polecats` is set, the daemon dispatches deferred work under a concurrency cap.

### tmux and sessions

- Every role runs as an agent CLI inside a tmux session. Names: `hq-deacon`, `hq-mayor` for town roles; `gt-<rig>-<name>` style for polecats (`templates/witness-CLAUDE.md`, `docs/concepts/polecat-lifecycle.md`).
- Agents talk to each other through `gt nudge` (types text into the target tmux pane) and `gt mail` (durable beads of `type=message`). The Witness template forbids raw `tmux send-keys` because it "drops Enter".
- Context is injected at session start by `gt prime`, through Claude Code `SessionStart` hooks in managed `.claude/settings.json` files passed with `--settings`. No per-worktree CLAUDE.md is written into the customer repo (`docs/HOOKS.md`, `docs/design/architecture.md`). Codex and other runtimes without hooks get a "startup nudge" fallback.
- Operators can add Markdown "role directives" and TOML "formula overlays" (replace / append / skip a step) at town and rig level (`docs/design/architecture.md`).

### End-to-end work flow

1. A human tells the Mayor what to build (`gt mayor attach`).
2. The Mayor creates beads and a **convoy** that tracks them (`gt convoy create "Feature X" gt-abc gt-def`).
3. The Mayor **slings** a bead to a rig (`gt sling gt-abc myproject`). Sling allocates a polecat name slot from a pool, creates a worktree on a new branch from `mayor/rig`, starts the agent in tmux, and puts the work (a root wisp of formula `mol-polecat-work`) on the polecat's **hook** (`docs/concepts/polecat-lifecycle.md`, `internal/cmd/sling.go`).
4. The polecat runs `gt prime`, sees the formula checklist inline, and works the steps: load-context, branch-setup, implement, commit-changes, self-review, build-check, pre-verify, submit-and-exit (`internal/formula/formulas/mol-polecat-work.formula.toml`, version 11).
5. `gt done` pushes the branch, creates a merge-request (MR) bead, sends POLECAT_DONE, clears the hook, sets the agent state to done, and kills its own session (`internal/cmd/done.go`, `docs/concepts/polecat-lifecycle.md`).
6. The Witness handles POLECAT_DONE (`HandlePolecatDone` in `internal/witness/handlers.go`), checks for a pending MR, and sends MERGE_READY to the Refinery (`notifyRefineryMergeReady`).
7. The Refinery runs the merge queue, merges to `main`, closes the source issue, and checks whether the convoy has landed (`postMergeConvoyCheck`, `checkAndCloseCompletedConvoys` in `internal/refinery/engineer.go`).
8. When all tracked issues close, the convoy lands and notifies the human.

## Data model

- **Everything is a bead.** Issues, tasks, epics, merge requests, mail messages, escalations, convoys, agent identities, role definitions and workflow instances are all beads in Dolt (`docs/design/architecture.md`, `docs/glossary.md`).
- **Two levels.** Town beads (`~/gt/.beads/`, prefix `hq-`) hold Mayor mail, convoys (`hq-cv-*`), town agent beads (`hq-mayor`, `hq-deacon`, `hq-boot`, `hq-dog-<name>`) and role beads (`hq-polecat-role` and others). Rig beads (`<rig>/mayor/rig/.beads/`, project prefix such as `gt-`) hold project issues, MRs and rig agent beads (`<prefix>-<rig>-polecat-<name>`).
- **Routing.** `~/gt/.beads/routes.jsonl` maps an ID prefix to a rig path, so `bd show gt-xyz` works from anywhere. Worktrees have a `.beads/redirect` file to the canonical database (max depth 3, cycle detection).
- **Bead IDs.** Prefix plus 5 alphanumeric characters, for example `gt-abc12`.
- **Hook.** A pinned bead per agent that holds its current assignment.
- **Formula / molecule / wisp.** A formula is a TOML workflow template (embedded in the binary; 49 files under `internal/formula/formulas/`). `bd cook` makes a protomolecule. `bd mol pour` makes a persistent molecule; `bd mol wisp` makes an ephemeral one. By default only a root wisp is stored and the agent reads steps inline. This cut wisp rows from about 6,000 a day to about 400 a day. `pour = true` stores steps as sub-wisps for checkpoint recovery on long, costly flows such as releases (`docs/concepts/molecules.md`).
- **MR bead fields** (`MRInfo` in `internal/refinery/engineer.go`): branch, target, source issue, worker, priority, commit SHA, PR URL/number, retry count, conflict task ID, convoy ID, blocked-by, and pre-verification fields (`PreVerified`, `PreVerifiedBase`).
- **Agent identity and CV.** Each polecat has a permanent agent bead and a work history. Commits are attributed as `gastown/polecats/<name>`. The docs call this a capability ledger (`docs/why-these-features.md`, `docs/concepts/propulsion-principle.md`). Capability-based routing is listed as "Planned"; assignment is manual by `gt sling`.
- **Data lifecycle.** CREATE, LIVE, CLOSE, DECAY (delete rows after 7 to 30 days), COMPACT (rebase Dolt commits), FLATTEN (squash history). Dogs run the later stages (`docs/design/architecture.md`).
- **Relation to Beads.** Beads (`steveyegge/beads`, now `gastownhall/beads`) is a separate git-backed / Dolt-backed issue tracker with its own CLI `bd` and a read-only graph triage CLI `bv` (`AGENTS.md`). Gas Town is a layer on top: it adds roles, sessions, mail, convoys, the merge queue and formulas, all stored as beads. Gas City also uses Beads.

## Agent roles and authority

| Role | Scope | Lifetime | May do | May not do |
|---|---|---|---|---|
| **Overseer** | Human | n/a | Final escalation tier; approves PRs when review is required. | n/a |
| **Mayor** | Town | Persistent | Coordinate across rigs; create convoys; sling work; receive escalations; authorize forced cleanup; re-dispatch lost work. | Routine per-worker management (the Witness owns it). |
| **Deacon** | Town | Persistent | Run patrol cycles (`mol-deacon-patrol`); receive heartbeats; detect stuck sessions; re-dispatch recovered beads; dispatch Dogs; first escalation tier. | Exceed re-dispatch limits: 3 per bead, 5 min cooldown (`internal/deacon/redispatch.go`). Force-kill only after 3 failed 30 s pings, 5 min cooldown (`internal/deacon/stuck.go`). |
| **Boot** | Town | Ephemeral Dog | Check every 5 minutes that the Deacon works ("watch the watcher"). | n/a |
| **Dogs** | Town | Variable | Maintenance: reaper, compactor, doctor, backup, stale-DB, git hygiene, stuck-agent checks (`plugins/`, `internal/daemon/*_dog.go`). | n/a |
| **Witness** | Rig | Persistent | Watch polecats; nudge; pre-kill checks; send MERGE_READY; nuke clean polecats; escalate. | Write code; spawn polecats; nuke a polecat with unpushed work; use `--force` without Mayor approval; close wisps it did not create; mail the Mayor for routine reports (`templates/witness-CLAUDE.md`). The Witness observes but does NOT gate polecat completion. |
| **Refinery** | Rig | Persistent | Own the merge queue; run gates; merge and push to `main`; own all remote pushes; own `main` health; close source issues; create conflict-resolution tasks; land convoys. | Only one per rig (`ErrAlreadyRunning`). Cannot start when its agent bead has a `safety_stop:*` label (`internal/refinery/safety_stop.go`). |
| **Polecat** | Rig | Identity permanent, session ephemeral | Work one hooked bead in its own worktree; file discovered work as beads; run `gt done`. | Push to `main`; close its own issue; wait for merge; work other issues; fix pre-existing `main` failures; leave without `gt done` or `bd close` (`templates/polecat-CLAUDE.md`, `mol-polecat-work`). |
| **Crew** | Rig | Persistent | Human (or long-lived named agent) workspace; full clone. | n/a |

Polecat state has three layers: identity (permanent), sandbox (worktree, per assignment), session (tmux plus context, cycles freely via `gt handoff`). Clean completion retires the session; a done polecat is not reused while MR or cleanup state is attached (`docs/concepts/polecat-lifecycle.md`).

## Merge and CI handling

- **Refinery merge queue** (`internal/refinery/engineer.go`, `batch.go`, `score.go`; formula `mol-refinery-patrol`).
- **Defaults** (`DefaultMergeQueueConfig`): poll every 30 s; `MaxConcurrent` 1; `OnConflict` "assign_back"; run tests; gates in parallel; retry flaky tests once; `MaxRetryCount` 5 conflict retries before escalation to the Mayor; stale-claim warning at 2 h, critical at 6 h; auto-push on.
- **Two merge strategies.** `direct` (default): the Refinery merges locally and pushes to `main`. `pr`: the Refinery uses the GitHub or Bitbucket merge API, which respects branch protection. `RequireReview` (default false) makes it wait for an approving review; a missing approval returns `NeedsApproval`, and the MR stays in the queue without notifying the worker.
- **Gates.** Named shell commands with per-gate timeouts (`runGate`, `runGatesForPhase`). They replace the legacy single `test_command`.
- **Batch-then-bisect (Bors style)** (`batch.go`). Take up to 5 MRs (by score), rebase them as a stack on `main`, test the tip. Pass: fast-forward all. Fail: retry the batch once to rule out a flaky test (`RetryBatchOnFlaky`), then bisect to find the culprit, and merge the good ones. `docs/design/architecture.md` marks this as phase 2 of 3 (phase 1 parallel gates; phase 3 polecat pre-verification).
- **Pre-verification fast path.** In `mol-polecat-work` step `pre-verify`, the polecat rebases on the target and runs the full gate suite. `gt done --pre-verified` records the base SHA. If the base still equals target HEAD, the Refinery skips gates and merges in about 5 s.
- **Priority score** (`score.go`): base 1000, plus 10 per hour of convoy age (starvation guard), plus 100 times (4 minus priority), minus 50 per retry (capped at 300), plus 1 per hour of MR age.
- **Conflicts** (`HandleMRInfoFailure`, `createConflictResolutionTaskForMR`). The Refinery nudges the polecat and the Mayor with MERGE_FAILED. It creates a conflict-resolution task bead (formula `mol-polecat-conflict-resolve`) and makes the MR depend on it. The queue then moves to the next MR. When the task closes, the MR is ready again. A "merge slot" bead serializes conflict resolution.
- **Missing branch.** The Refinery escalates BRANCH_MISSING to the Mayor as possible lost work.
- **Pre-existing failures.** In `mol-refinery-patrol` step `handle-failures`, the Refinery checks whether a failure exists on the target branch. If so, it files a P1 bug (or finds a duplicate) and merges anyway.
- **AI quality review.** Step `quality-review` scores the diff 0.0 to 1.0. It is "measurement-only (Phase 1)": the result is recorded but never blocks a merge.
- **External CI.** The core path does not wait on GitHub Actions. The Refinery runs gates itself in its worktree. `AutoPush: false` exists to avoid CI/CD builds on every merge. A `github-sheriff` plugin and a `.claude/skills/pr-sheriff` skill handle external PRs.

## Gating philosophy

- **Few gates, all mechanical.** On the default path there is no human approval and no AI review gate. The only blocking gates are the configured gate commands (build, typecheck, lint, test) run by the Refinery, plus merge conflicts.
- **No approval step for workers.** The polecat template says: "There is no approval step." A polecat that waits for confirmation is the named failure "The Idle Polecat Heresy".
- **Propulsion (GUPP).** "If there is work on your Hook, YOU MUST RUN IT." The daemon checks for GUPP violations every tick (`docs/concepts/propulsion-principle.md`, `checkGUPPViolations`).
- **The Witness does not gate completion.** The design says so explicitly, to stop the Witness becoming a bottleneck (`docs/design/architecture.md`).
- **Humans are optional.** Human approval appears only when `merge_strategy=pr` and `require_review=true`, or through escalation (MEDIUM to the Mayor; HIGH adds email; CRITICAL adds SMS; re-escalate after 4 h, max 2 times; `docs/design/escalation.md`).
- **What blocks work.** Beads dependencies (`bd ready` shows only unblocked work); an MR blocked on its conflict task; system pressure; the scheduler cap; a refinery `safety_stop:*` label; a town E-stop; a shutdown lock.
- **NDI (Nondeterministic Idempotence).** The overall bet is that persistent beads plus watchers make the workflow finish even when single agent runs fail (`docs/glossary.md`).
- **ZFC.** Code comments say "ZFC: agent decides, Go transports". Go code moves raw data; the agent makes judgment calls (for example, raw priority is passed and the agent picks a boost strategy) (`internal/refinery/engineer.go`).

## Notable mechanisms worth copying

1. **Batch-then-bisect queue with a flaky retry before bisect.** It merges N good MRs for the cost of one test run, and it does not blame an innocent MR for a flake.
2. **Pre-verified fast path.** The worker rebases and runs the full gates; the queue skips gates when the recorded base SHA still equals target HEAD.
3. **Conflict as a dependent task.** A conflict makes a new task and a `blocked_by` edge; the queue keeps moving. A retry penalty in the score stops thrash.
4. **Starvation-aware priority score** with convoy age, priority, retry penalty and a penalty cap.
5. **Watch-the-watcher chain.** Daemon (Go, no LLM) restarts Deacon, Witnesses, Refineries and Mayor; Boot checks the Deacon; the daemon also reads the Deacon heartbeat file directly as a fallback.
6. **Separate identity, sandbox and session.** Session cycling (`gt handoff`) is normal operation, not failure. Identity and work history persist.
7. **Pre-kill recovery check.** `gt polecat check-recovery` returns SAFE_TO_NUKE or NEEDS_RECOVERY; nuke blocks on unpushed work.
8. **Mandatory terminal action.** Every worker session must end with `gt done` or an explicit `bd close --reason="no-changes: ..."`. Without it, the zombie patrol re-opens the bead and causes "spawn storms" (6 to 7 polecats on one bead).
9. **Nudge for routine, mail for protocol.** Every mail is a permanent Dolt commit, so routine signals (health checks, MERGE_FAILED to the worker) are nudges. Only MERGE_READY, RECOVERY_NEEDED and ESCALATION use mail.
10. **Re-dispatch limits.** Max 3 re-dispatches per bead with a 5 min cooldown; stuck-kill needs 3 failed pings and a cooldown.
11. **Durable operator stops.** `safety_stop:*` label on the Refinery agent bead; town E-stop that the daemon respects; shutdown lock so the daemon does not fight `gt down`.
12. **Pressure gates** on every spawn type, based on load.
13. **Role directives and formula overlays.** Operators change policy per town or per rig without code changes; `gt doctor` checks overlay step IDs against current formulas.
14. **Root-only wisps** with steps rendered inline at prime time, to keep the database small; opt-in checkpoint rows only for costly flows.
15. **Seance.** `gt seance` finds earlier sessions from `.events.jsonl` and asks them a one-shot question.
16. **Swim-lane rules.** An agent may close only the wisps it created.

## Weaknesses / lessons

- **Many moving parts.** Daemon, Dolt server, Deacon, Boot, Dogs, Mayor, per-rig Witness and Refinery, polecats, crew. The code base is large (`internal/witness/handlers.go` is 133 KB; `internal/refinery/engineer.go` is 99 KB; `internal/daemon/daemon.go` is 115 KB). There are 132 files in `internal/doctor` alone. This suggests a lot of drift repair.
- **Patches show recurring failure modes.** Code comments cite ghost tmux sessions from stale prefix registries, stale Deacons that spawn agents after patrol was disabled, zombie polecats, spawn storms, lost work when a `/tmp` worktree was wiped on reboot, and Windows timer collisions. Each needed a special-case fix.
- **Dolt as the bus has a cost.** Every `bd` write and every mail is a permanent Dolt commit. The project had to add nudges, root-only wisps, reapers, compactors and flatteners to control growth. A Dolt outage stops all tracking.
- **LLM agents in supervisory roles.** Witness, Deacon, Refinery and Mayor are LLM sessions that follow long Markdown templates. Correct behavior depends on prompt compliance ("CRITICAL", "Do NOT" lists). The Go daemon covers liveness, not judgment.
- **Weak review gate.** AI quality review does not block merges. The default `direct` strategy pushes to `main` without a PR or a human approval. Branch protection only applies with `merge_strategy=pr`.
- **Pre-existing failures merge anyway.** The Refinery files a bug and proceeds. This keeps throughput but can let `main` stay red.
- **Bisect is phased work.** The architecture doc table lists batch-then-bisect as "Blocked by Phase 1" while `batch.go` exists. Docs and code status can disagree.
- **Planned features stay planned.** Capability-based routing is "Planned"; assignment is manual through `gt sling` or the Mayor.
- **Terminology load.** Mayor, Deacon, Boot, Dogs, Witness, Refinery, Polecats, Crew, convoys, swarms, hooks, wisps, molecules, protomolecules, formulas, seance, wasteland, GUPP, MEOW, NDI, ZFC. The glossary is an external contribution because users needed one.
- **Successor without notice.** The work moved to Gas City, but the Gas Town README does not say so.
- **Lesson.** Keep liveness supervision in deterministic code, keep judgment in agents, and make every agent session end with one explicit terminal action. Gas Town learned these one incident at a time.

## Sources

Repository: https://github.com/gastownhall/gastown (read through `gh api repos/gastownhall/gastown/...`, branch `main`).

Docs read:
- `README.md`
- `AGENTS.md`
- `docs/design/architecture.md`
- `docs/glossary.md`
- `docs/concepts/propulsion-principle.md`
- `docs/concepts/molecules.md`
- `docs/concepts/polecat-lifecycle.md`
- `docs/concepts/convoy.md`
- `docs/design/mail-protocol.md`
- `docs/design/escalation.md`
- `docs/why-these-features.md`
- `docs/HOOKS.md`
- `templates/witness-CLAUDE.md`
- `templates/polecat-CLAUDE.md`
- `internal/formula/formulas/mol-polecat-work.formula.toml`
- `internal/formula/formulas/mol-refinery-patrol.formula.toml`
- File list: `git/trees/main?recursive=1` (formula names, plugin names, package sizes)

Downloaded but only skimmed (headers or function lists): `docs/design/scheduler.md`, `docs/concepts/integration-branches.md`.

Go source read:
- `internal/daemon/daemon.go` (`heartbeat`, function list)
- `internal/refinery/engineer.go` (`MergeQueueConfig`, `DefaultMergeQueueConfig`, `MRInfo`, `doMerge`, `HandleMRInfoFailure`, `createConflictResolutionTaskForMR`)
- `internal/refinery/batch.go` (`BatchConfig`, `AssembleBatch`, function list)
- `internal/refinery/score.go`
- `internal/refinery/safety_stop.go`
- `internal/deacon/stuck.go`
- `internal/deacon/redispatch.go`
- `internal/witness/handlers.go` (function list, `HandlePolecatDone`)

Downloaded but not read in detail: `internal/cmd/done.go`, `internal/cmd/sling.go`, `internal/witness/protocol.go`, `internal/mail/types.go`, `internal/convoy/operations.go`, `internal/daemon/convoy_manager.go`, `internal/refinery/types.go`.

Related:
- https://github.com/gastownhall/gascity (repo metadata and README, section "Coming from Gas Town?")
- https://docs.gascity.com/getting-started/coming-from-gastown (linked, not read)
- `gh release list -R gastownhall/gastown`; recent commits through `repos/gastownhall/gastown/commits`.
