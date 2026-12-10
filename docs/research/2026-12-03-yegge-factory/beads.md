# Beads (`bd`): research notes

Date: 2026-12-02. Source: `gastownhall/beads` on GitHub, branch `main`, read through `gh api`. Author: Steve Yegge.

## Summary

- **What it is.** Beads is a graph issue tracker for coding agents. Its tagline is "a memory upgrade for your coding agent". It replaces markdown plans and TODO lists with a database of issues ("beads") and typed dependency edges. Agents use the `bd` CLI to find unblocked work, claim it, write notes, and close it. The data survives context compaction and session restarts.
- **License.** MIT. The Rust test harness is "MIT OR Apache-2.0".
- **Language.** Go (about 52 MB of Go source in the GitHub language count; 4,240 `.go` files, of which 1,610 are not tests). Python for the MCP server (`integrations/beads-mcp`). Starlark for the Bazel build. Rust only in a test harness (see below).
- **Size and activity.** Repo created 2025-10-12. About 11,700 commits. About 29,000 stars. Last push 2026-12-01. Latest release v1.3.4 (2026-11-04). `CHANGELOG.md` is about 1 MB and 17,000 lines.
- **Maturity.** High activity, many rewrites. The storage model changed three times in 14 months (SQLite, then JSONL in git with SQLite as a cache, then Dolt only). Very large surface: messaging, molecules, formulas, gates, federation, an HTTP server, Jira/Linear/GitHub/GitLab/ADO/Notion sync. The docs are detailed and defensive, which shows many field bugs were found and fixed.
- **What the Rust code is.** `tests/oracle-a/harness/` is a Rust differential-conformance harness ("Oracle A"). It builds two `bd` binaries (the merge base and the working tree), runs the same CLI scenarios against both, normalizes timestamps, UUIDs and actors, and diffs exit code, stderr and JSON stdout. It has a curated set and a deep tier of about 500 enumerated scenarios. The target is zero tolerated divergences. It is a refactor-safety gate, not product code.

## Architecture

- **One CLI, one store.** `cmd/bd` (474 files) is the CLI. `internal/storage` (760 files) holds the storage layer: `issueops` (domain operations in SQL transactions), `sqlbuild` (shared SQL predicates), `schema/migrations` (numbered `.up.sql`/`.down.sql` files), `versioncontrolops` (Dolt commit, merge, conflicts, compact, flatten, GC), `embeddeddolt`, `dolt`, `dbproxy`, `uow`.
- **Storage engine: Dolt only.** Dolt is a MySQL-compatible SQL database with git-style versioning (commits, branches, cell-level three-way merge, push/pull).
  - Embedded mode (default): Dolt runs in-process, data in `.beads/embeddeddolt/`, single writer.
  - Server mode (`bd init --server`): an external `dolt sql-server`, data in `.beads/dolt/`, many concurrent writers.
  - HTTP mode (experimental): `bd connect <url>` makes the CLI a thin client of `bd serve`. A generated "divergence ledger" (`engdocs/design/http-divergence-ledger.md`) lists every behaviour that differs from local mode.
- **Storage history** (from `CHANGELOG.md`):
  - 0.9.0 (2025-10-12): "Switched to JSONL as source of truth (from binary SQLite)". SQLite became an ephemeral cache. Git hooks exported and imported JSONL.
  - 0.51.0 (2026-02-16): "Dolt-native cleanup", 8 phases to remove SQLite, JSONL and daemon code.
  - 0.56.0 (2026-02-23): the JSONL sync pipeline (`bd sync`) removed. Dolt push/pull is the only sync.
  - 0.58.0 (2026-03-02): "Beads Classic SQLite backend" removed. "Dolt is the only backend."
- **Concurrency model.** `engdocs/design/dolt-concurrency.md` (status "Implemented 2026-02-24") retired "branch-per-worker". The reason: workers on their own Dolt branches could not see each other's beads, and merge-at-done made state stale. Now all agents write to Dolt `main` with one SQL transaction plus `DOLT_COMMIT` per write group. Dolt MVCC handles transactions; the commit graph is serialized.
- **Schema guard.** At open time, `bd` refuses a database whose schema is newer than the binary, with an actionable message. One designated clone runs `bd migrate schema` then pushes; other clones run `bd bootstrap`.

## Data model

### Issue fields

From `internal/types/types.go`, `type Issue struct` (JSON names):

- Identity: `id`, internal `ContentHash` (SHA-256 of canonical content).
- Content: `title`, `description`, `design`, `acceptance_criteria`, `notes`, `spec_id`.
- Workflow: `status`, `priority` (int, 0 = P0 critical), `issue_type`, `is_blocked` (persisted readiness projection).
- Assignment: `assignee`, `owner`, `estimated_minutes`.
- Time: `created_at`, `created_by`, `updated_at`, `started_at`, `closed_at`, `close_reason`, `closed_by_session` (the Claude Code session that closed it).
- Leasing: `lease_expires_at`, `heartbeat_at`, `lease_granted_node`. These come from a node-local, ephemeral `leases` table, not the issues row.
- Concurrency: `RowVersion` (the `row_lock` cell, not in JSON; exposed as `revision` string in the HTTP detail view), `arrival_seq`.
- Scheduling: `due_at`, `defer_until`.
- External: `external_ref` (for example `gh-9`), `source_system`.
- `metadata` (free JSON, validated on write).
- Compaction: `compaction_level`, `compacted_at`, `compacted_at_commit`, `original_size`.
- Relational (export/import only): `labels`, `dependencies`, `comments`.
- Messaging and ephemera: `sender`, `ephemeral`, `no_history`, `wisp_type`, `storage_class` (`versioned`, `unversioned`, `ephemeral`).
- Context markers: `pinned`, `is_template`.
- Molecules: `bonded_from`, `mol_type` (`swarm`, `patrol`, `work`), `source_formula`, `source_location`.
- Gates: `await_type` (`gh:run`, `gh:pr`, `timer`, `human`, `mail`, `bead`), `await_id`, `timeout`, `waiters`.
- Work model: `work_type` (`mutex` default, or `open_competition`).
- Events: `event_kind`, `actor`, `target`, `payload`.

Statuses: `open`, `in_progress`, `blocked`, `deferred`, `closed`, `pinned`, `hooked`; plus up to 50 custom statuses mapped to categories (`active`, `wip`, `done`, `frozen`).

Types: `bug`, `feature`, `task`, `epic`, `chore`, `decision`, `message`, `molecule`, `gate`, `spike`, `story`, `milestone`, `event`.

`Dependency` struct: `id` (UUIDv5 of issue and target), `issue_id`, `depends_on_id`, `type`, `created_at`, `created_by`, `metadata` (JSON string), `thread_id`.

Other tables: labels, comments, events (audit trail with types such as `claimed`, `status_changed`, `compacted`, `lease_reclaimed`), compaction snapshots, a "wisps" table family for ephemeral rows, and a key-value memory store for `bd remember`.

### Storage on disk and in git

- `.beads/config.yaml`, `.beads/metadata.json`, `.beads/.gitignore` are tracked in the code repo.
- The Dolt database directory (`.beads/embeddeddolt/` or `.beads/dolt/`) is gitignored. The docs say never to track it in git or Git LFS.
- Issue history is pushed to the **same git remote as the code**, under a separate ref, `refs/dolt/data`. Code branches (`refs/heads/*`) do not carry issue data. `bd init` wires `origin` as the Dolt remote; fresh clones run `bd bootstrap`.
- `.beads/issues.jsonl` still exists, but only as an export for viewers and interchange. The docs say it is not the source of truth and not a backup. Import is upsert-only and cannot detect deletes.
- Consequence: issue state is **not** branch-scoped. A git feature branch does not have its own copy of the issues. The docs say this directly: "With file-based storage (JSONL), issue updates land atomically with code in the same commit. With Dolt, they don't." Gates exist partly to fix this gap.

### Conflict and merge strategy

`internal/storage/versioncontrolops/automerge.go` describes a domain-aware, field-level three-way merge that runs on top of Dolt cell merge:

- A column that only one side changed keeps that side's value.
- A column both sides changed to different values is settled last-write-wins by `updated_at`.
- `updated_at` merges to the max of both sides. This was needed because every write bumps `updated_at`, so two disjoint edits (a comment on A, a label on B) always collided on that one cell.
- Close columns move as a group. A contested `notes` or `metadata` cell is not auto-settled, because LWW would delete an append or a JSON key.
- Labels merge by set union. Comments and events merge by append-only union (ids are per-machine unique).
- Add/add, delete/modify, equal or unparseable timestamps, and immutable rows that disagree go to the operator. `bd conflicts` (`versioncontrolops/conflicts.go`) shows each conflicted row with base/ours/theirs side by side and resolves per row or per table with `--ours`/`--theirs`.

### ID scheme

- `internal/types/id_generator.go`: `GenerateHashID` takes SHA-256 of title, description, `created_at` (RFC3339Nano) and workspace ID, and returns the full hex hash. The caller uses a short prefix of it, for example `bd-a1b2`.
- Adaptive length (`docs/core-concepts/adaptive-ids.md`): the length grows with database size using the birthday bound `P ≈ 1 - e^(-n²/2N)`, with a 25% maximum collision probability by default (4 chars up to about 500 issues, 5 up to about 1,500, then 6). On a collision it tries base length, +1, +2, with 10 nonces each (30 attempts).
- Prefix is configurable (`id.prefix`). Prefix also routes IDs to other "rigs" (other beads databases).
- Hierarchical child IDs: `bd-a3f8.1`, `bd-a3f8.1.2`. Children number sequentially under the parent. Maximum depth 3 (`MaxHierarchyDepth`). A child-counter reservation (`internal/storage/child_counter_reservation.go`) allocates the numbers.
- Purpose: no coordination between agents, branches or clones, so no ID clash on merge. Sequential IDs are still available as an option.

## Dependency graph and ready-work

Dependency types (`types.go`, `AllDependencyTypes`), 19 built-in, custom types allowed up to 32 characters:

- **Blocking** (`AffectsReadyWork`): `blocks` (default), `parent-child` (children inherit a parent's blocked or deferred state), `conditional-blocks` (B runs only if A fails), `waits-for` (fan-in gate on all dynamic children of A; metadata `all-children`).
- **Non-blocking**: `related`, `discovered-from`, `relates-to`, `replies-to` (threads), `duplicates`, `supersedes`, `tracks`, `caused-by`, `validates`, `until`, `delegated-from`, `authored-by`, `assigned-to`, `approved-by`, `attests`.

`discovered-from` is the key agent idiom: when an agent finds new work during a task, it files a new bead linked back to the current one, instead of losing it.

Ready-work computation (`internal/storage/issueops/ready_work.go`, `internal/storage/sqlbuild/ready.go`, `internal/storage/issueops/blocked.go`):

- Readiness is a **materialized flag**, `is_blocked`, kept on each row and recomputed on writes that change blocking edges or blocker status (`blocked_recomputer.go`). `bd ready` filters on the indexed `is_blocked = 0`, plus status open, not deferred, `defer_until` in the past, not an infra or ephemeral type.
- A stale-flag check guards against an `is_blocked` flag left set by an outside merge: if the row has no ready-affecting edge, the flag is ignored. `bd recompute-blocked` repairs flags. They measured this check at 30-50 ms on 50k issues and 200k edges.
- Children of a deferred parent are hidden. Parent filter walks all descendants.
- Sort policies: `hybrid` (default; recent items by priority, older by age), `priority`, `oldest`.
- `bd ready --explain` returns typed reasons. `bd blocked` lists blocked issues and their blockers. `bd graph` layers the DAG (layer 0 can start now; same layer can run in parallel), with DOT, Mermaid and HTML output.
- Cycles are rejected at write time (`bd dep add`). `bd dep cycles` checks the whole graph.
- Cross-repo blockers: `external:<project>:<capability>` blocks until an issue labelled `provides:<capability>` in the other project is closed. An unreachable project counts as blocking (fail closed).

## Compaction and memory decay

Two separate mechanisms:

- **Semantic compaction** (`bd admin compact`; `internal/compact/compactor.go`, `internal/compact/haiku.go`, `internal/storage/issueops/compaction.go`). Closed issues older than 30 days (tier 1) are summarized by a small Claude model through the Anthropic SDK. The prompt asks for `Summary`, `Key Decisions` and `Resolution` and requires the output to be shorter than the input. A snapshot is saved first (`compaction_snapshots` table, migration 0010). Tier 2 applies at 90 days, only after tier 1. Concurrency 5. With no API key it falls back to dry run. Purpose: keep old closed work in the graph but cheap to read into an agent's context.
- **History compaction** (`bd compact`, `versioncontrolops/compact.go`). Squashes Dolt commits older than N days (default 30) into one base commit, cherry-picks recent commits on top, verifies the data is identical before swapping `main`, then runs a full Dolt GC. `bd flatten` squashes everything. Needed because every write makes a Dolt commit.
- **Wisps.** Ephemeral rows (heartbeats, pings, patrol reports, error reports, escalations) live in a separate "wisps" table family, are not synced, and are GC'd by TTL per `wisp_type`.

## Agent-facing interface

- **CLI** with `--json` on every command. Core loop (from `plugins/beads/skills/beads/SKILL.md` and README):
  1. `bd ready` — unblocked work.
  2. `bd show <id>` — full context and audit trail.
  3. `bd update <id> --claim` or `bd ready --claim` — atomic claim (assignee + `in_progress`).
  4. `bd note` / `bd comment` — write notes as you go ("critical for compaction survival").
  5. `bd create "..." --deps discovered-from:<id>` — file found work.
  6. `bd close <id> --reason "..."` (or `bd close --claim-next`).
  7. `bd dolt push`.
- **`bd prime`** prints AI-optimized workflow context plus stored memories. Hooks load it at session start. ADR-0001 (`plugins/beads/skills/beads/adr/0001-bd-prime-as-source-of-truth.md`) makes `bd prime` the single source of truth for CLI docs, so the skill file stays about 500 words and cannot drift from the binary.
- **`bd remember` / `bd recall`** — a project key-value memory store that `bd prime` injects later.
- **`bd setup <agent>`** installs integration for Claude Code, Codex, Cursor, Factory Droid, Copilot and others. `bd init` writes an `AGENTS.md` section by default.
- **MCP server** (`integrations/beads-mcp/src/beads_mcp/server.py`, Python, on PyPI as `beads-mcp`). It shells out to `bd`. Tools: `discover_tools`, `get_tool_info` (lazy tool discovery to save tokens), `context`, `ready`, `list`, `show`, `create`, `claim`, `update`, `close`, `reopen`, `dep`, `comment`, `comments`, `note`, `stats`, `blocked`, `admin`. Known weak point: MCP servers do not get the client's CWD, so the wrong database can be picked; `CONTEXT_MANAGEMENT.md` describes a partial fix (`set_context`, optional `BEADS_REQUIRE_CONTEXT=1`).
- **Plugins** for Claude Code, Codex and Copilot (`plugins/beads/`), with slash commands and a task agent.
- **Library and HTTP API**: `bd serve` plus `backend/http` for embedding; `backend/conformance` holds contract tests that every backend must pass.
- **Tracker sync**: `bd github|jira|linear|gitlab|ado|notion sync`.

## Multi-agent and multi-machine behaviour

- **Same machine, many agents.** Server mode gives concurrent writers. All agents write to Dolt `main`; branch-per-worker was retired because it hid work between agents.
- **Atomic claim.** `ClaimIssueInTx` (`internal/storage/issueops/claim.go`) is a compare-and-swap: it succeeds only if the issue is open and unassigned, already held by the same actor (idempotent re-claim for agent retries), or held by a configured pool alias. Otherwise `ErrAlreadyClaimed`. A claim also refuses when the issue has a live blocker, unless forced.
- **Leases and heartbeats** (`internal/storage/issueops/lease.go`). A claim gets a lease, `DefaultLeaseTTL = 5 * time.Minute`, settable per call with `--ttl`. `bd heartbeat` extends it. `bd reclaim` returns expired claims to ready. Leases live in a node-local table; a lease is only enforceable on the replica that granted it, so reclaim refuses a foreign lease unless overridden.
- **`row_lock` trick.** Dolt merges concurrent writes cell by cell, so a reclaim writing `status` and an owner writing `closed_at` would merge silently and reopen closed work. Every status or ownership write therefore rewrites one shared random `row_lock` cell. This forces a serialization conflict, and `withRetryTx` replays the loser. The same token gives clients an optimistic-concurrency guard.
- **Merge slot.** `bd merge-slot create|check|acquire|release`: one exclusive mutex bead per project, for work that must be serialized (for example merge-queue conflict resolution).
- **No agent registry.** Assignees are plain strings; "who is active" is `bd list --status in_progress`.
- **Across machines.** `bd dolt push` / `bd dolt pull` to `refs/dolt/data` on the git remote, with the field-level auto-merge above. Sync is manual or hook-driven, not continuous.
- **Federation** (`docs/multi-agent/federation.md`). Peer-to-peer sync between independent workspaces ("towns") over Dolt remotes: DoltHub, S3, GCS, file, SSH, HTTPS. No central server. Peers have names and optional encrypted SQL credentials. Data-sovereignty tiers T1-T4 (public to anonymous). A bucket-federation quickstart covers two machines sharing one database through a bucket.
- **Multi-repo routing.** ID prefixes route to other rigs; contributor mode (`bd init --contributor`) sends planning issues to a separate repo so they stay out of PRs.
- **Ecosystem.** The `gastownhall` org name and many types (molecules, wisps, patrols, convoys, mail) come from Yegge's "Gas Town" multi-agent orchestrator, which uses Beads as its data plane. The design doc calls Beads "the universal data plane for multi-agent systems".

## Gating philosophy

Beads does not gate code (no review or CI gate of its own). It gates **work order**:

- **Gates are beads.** `type=gate` issues block dependents until an outside condition holds: `gh:pr` (PR merged), `gh:run` (CI green), `timer`, `bead` (a bead in another rig closed), `human` (`bd gate resolve`). `bd gate check` polls and closes resolved gates; `--escalate` flags failed ones (PR closed unmerged, CI red). Gates fix the Dolt gap between "bead closed" and "code on main".
- **Close and claim policy.** `bd close` refuses an issue with an open blocker or unsatisfied external dependency unless `--force`. Claim refuses a blocked issue.
- **Fail closed** on unknown external projects and unreadable state ("A read failure is returned, never read as permission").
- **Agents vs humans.** The skill says humans run `bd init`, agents do not. Product-level approval is modelled as `human` gates and `approved-by` edges, not as a separate review system.

## Notable mechanisms worth copying

1. **`bd ready` as the single dispatch query**, backed by a materialized `is_blocked` flag plus a cheap stale-flag guard and a repair command. Fast and explainable (`--explain`).
2. **Typed edges with a clear blocking/non-blocking split**, especially `discovered-from` (agents file found work instead of drifting) and `waits-for` (fan-in on dynamic children).
3. **Gates as first-class graph nodes** for PR merged, CI green, timer and human approval. External events become ordinary blockers.
4. **Atomic CAS claim + lease + heartbeat + reclaim.** Dead-worker recovery without a supervisor. Idempotent re-claim for retries.
5. **Forced-conflict cell (`row_lock`)** to turn silent cell-level merges into detectable conflicts on the fields that matter.
6. **Field-level three-way merge with explicit carve-outs** (append-only text and JSON blobs decline instead of LWW; labels union; comments append-union).
7. **Hash IDs with adaptive length** from the birthday bound. No central counter.
8. **`bd prime` as generated agent context.** Docs come from the binary, so the skill cannot drift. Plus `bd remember` for project memory.
9. **Semantic compaction of closed work** with a snapshot first, in tiers by age.
10. **Differential conformance oracle** (Rust harness): old binary vs new binary on hundreds of CLI scenarios, zero tolerated drift. A strong refactor gate for an agent-written codebase.
11. **Divergence ledger** for the HTTP backend: every known behaviour difference is a tested row, not a silent gap.

## Weaknesses and lessons

- **Storage churn.** SQLite, then JSONL-in-git, then Dolt, in about five months. Users had to migrate twice; much of the docs is upgrade and recovery text. Lesson: pick the sync model early.
- **Issue state is not branch-scoped.** With Dolt on `refs/dolt/data`, closing a bead is not tied to the code commit. Gates patch this, but the old "issue update lands in the same commit as the code" property is gone.
- **Dolt is a heavy dependency.** Embedded mode is single-writer; multi-writer needs a `dolt sql-server`. Every write is a Dolt commit, so history grows and needs `bd compact` + full GC (minutes on large stores). The docs warn about cloud-synced folders and disk I/O errors.
- **`updated_at` on every write** made the conflict rate much higher than the real semantic conflict rate; it took a custom field-level merge to fix. Lesson: do not bump a shared timestamp on edits to child data.
- **Feature sprawl.** Messaging, molecules, formulas, wisps, swarms, patrols, attestations, federation sovereignty tiers, six tracker syncs. The `Issue` struct has about 60 fields, many only for Gas Town. The core idea (graph + ready + claim) is small; the product is not.
- **Lease TTL of 5 minutes** forces frequent heartbeats, and each heartbeat re-arm can create commits; leases are only enforceable on the granting node.
- **MCP CWD problem** is only partly solved; MCP can write to the wrong database in multi-repo setups.
- **HTTP mode is not equal to local mode** (no substring ID match, `--claim-next` refused, some listings lose snapshot isolation).
- **Very large, defensive docs** (README alone covers timeout semantics in detail). Good for correctness, but a sign of many edge-case incidents and a high learning cost.
- **No review or quality gate.** Beads tracks and orders work; it does not verify that work is good. That must come from the orchestrator.

## Sources

Read through `gh api repos/gastownhall/beads/...` on 2026-12-02:

- Repo metadata, languages, file tree (`git/trees/main?recursive=1`), latest release, commit count.
- `README.md`
- `CHANGELOG.md` (raw download; storage history entries for 0.9.0, 0.51.0, 0.56.0, 0.58.0)
- `docs/core-concepts/hash-ids.md`
- `docs/core-concepts/adaptive-ids.md`
- `docs/core-concepts/dependencies.md`
- `docs/core-concepts/sync-concepts.md`
- `docs/multi-agent/coordination.md`
- `docs/multi-agent/federation.md`
- `docs/reference/git-integration.md`
- `docs/cli-reference/compact.md`
- `engdocs/design/dolt-concurrency.md`
- `internal/types/types.go`
- `internal/types/id_generator.go`
- `internal/storage/issueops/ready_work.go`
- `internal/storage/issueops/blocked.go`
- `internal/storage/issueops/claim.go`
- `internal/storage/issueops/lease.go`
- `internal/storage/issueops/compaction.go`
- `internal/storage/sqlbuild/ready.go`
- `internal/storage/versioncontrolops/automerge.go`
- `internal/storage/versioncontrolops/conflicts.go`
- `internal/compact/compactor.go`
- `internal/compact/haiku.go`
- `integrations/beads-mcp/src/beads_mcp/server.py`
- `integrations/beads-mcp/CONTEXT_MANAGEMENT.md`
- `plugins/beads/skills/beads/SKILL.md`
- `plugins/beads/skills/beads/adr/0001-bd-prime-as-source-of-truth.md`
- `tests/oracle-a/README.md`
- `tests/oracle-a/harness/PROVENANCE.md`

Not read in full: `internal/types/gated.go`, `docs/core-concepts/issues.md`, `internal/storage/schema/migrations/0001_create_issues.up.sql` (downloaded, skimmed only), wisps and molecule docs, the Gas Town orchestrator itself.
