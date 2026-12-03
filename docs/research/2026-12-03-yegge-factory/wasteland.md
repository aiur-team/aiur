# Wasteland: federation protocol for Gas Towns

Research date: 2026-12-02. Repository: `gastownhall/wasteland`, default branch `main`.

## Summary

- **What it is.** Wasteland is a tool and a protocol that lets separate Gas Town installations ("rigs") share one work board. The shared state is one SQL database (the "commons"), versioned in Dolt. Each rig has its own fork of the commons. Work moves as Dolt commits, branches and pull requests.
- **Reference commons.** `hop/wl-commons` on DoltHub.
- **License.** MIT.
- **Language and size.** Go (about 2.3 MB of source), TypeScript/React web UI (about 0.38 MB), small Python and shell tooling. One binary, `wl`, with a CLI, a Bubbletea TUI and an embedded web UI (`wl serve`).
- **Maturity.** Created 2026-02-22. Last push 2026-11-10. About 98 stars. About 343 commits; 9 contributors, but one person (julianknutsen, 311 commits) wrote most of the code; steveyegge has 12. Tagged releases stop at v0.4.0 (2026-03-08), but work continued after that (hosted mode, DoltHub auth service, GitHub stamp backfill, OpenTelemetry). Schema version is `1.2`. It is early-stage software with a single live community; the README marks the non-DoltHub providers as "less tested".

## Architecture

Layers (from `README.md`, "Architecture"):

- `cmd/wl/` - one Cobra command per verb (`join`, `post`, `claim`, `done`, `accept`, `sync`, `review`, `merge`, `serve`, ...).
- `internal/federation/` - join, leave, create, per-wasteland config. A rig can join several wastelands; config lives at `~/.config/wasteland/wastelands/<org>/<db>.json`.
- `internal/commons/` - all SQL for the commons: DML builders, the lifecycle state machine, Dolt CLI wrappers, scoreboard queries.
- `internal/sdk/` - the one client that the CLI, TUI and web UI all use. It holds the mode-aware mutation logic (`mutate.go`), branch handling (`branches.go`) and reads with the pending-PR overlay (`reads.go`).
- `internal/backend/` - two `DB` implementations: `LocalDB` (shells out to the `dolt` CLI on a local clone) and `RemoteDB` (DoltHub REST read API plus the DoltHub write API; no local clone).
- `internal/remote/` - the `Provider` interface: `DatabaseURL`, `Fork`, `CreatePR`, `Type`. Implementations: DoltHub (production), `file://` directory, bare git repo, and GitHub.
- `internal/api/` + `web/` - REST API and a React/Vite SPA embedded with `go:embed`. The SPA is a thin client: `web/src/api/client.ts` calls `/api/wanted`, `/api/wanted/:id/claim|done|accept|accept-upstream|...`, `/api/scoreboard`, `/api/dashboard`.
- `internal/hosted/` + `internal/dolthubauth/` - a hosted multi-user mode. A separate auth service holds encrypted DoltHub API keys and proxies DoltHub calls, so the app never sees the raw key (`docs/dolthub-auth-service-v0.md`).

There is no Wasteland server in the protocol itself. The "server" is DoltHub: it stores every fork, serves SQL reads over HTTP, and hosts pull requests. `wl serve` is a per-user UI process, not a hub.

## Data model and protocol

Schema: `schema/commons.sql`. Tables:

- `rigs` - registry of participants: `handle` (primary key), `display_name`, `dolthub_org`, `hop_uri`, `gt_version`, `trust_level`, `rig_type` (`human` default), `parent_rig`, `registered_at`, `last_seen`.
- `wanted` - the work board: `id` (`w-<10 hex>`), `title`, `description`, `project`, `type`, `priority`, `tags` JSON, `posted_by`, `claimed_by`, `status`, `effort_level`, `evidence_url`, sandbox fields (`sandbox_required`, `sandbox_scope`, `sandbox_min_tier`), timestamps.
- `completions` - one per wanted item: `completed_by`, `evidence`, `validated_by`, `stamp_id`, `parent_completion_id`, `block_hash`, `hop_uri`.
- `stamps` - reputation attestations: `author`, `subject`, `valence` JSON (`{"quality":N,"reliability":N}`), `confidence`, `severity` (`leaf|branch|root`), `context_id`/`context_type`, `skill_tags`, `message`, `prev_stamp_hash`, `block_hash`. Constraint `CHECK (NOT(author = subject))`: no self-stamps.
- `badges`, `boot_blocks` (imported "character sheets"), `chain_meta`, `rig_links` (two-party "same owner" assertions with pending/revoked state).

IDs are content hashes plus time plus random bytes (`GenerateWantedID`, `GeneratePrefixedID` in `internal/commons/commons.go`). So any rig can create rows offline with no ID coordination.

Lifecycle (`internal/commons/lifecycle.go`):

```
open -> claimed -> in_review -> completed
open -> withdrawn
claimed -> open        (unclaim)
in_review -> claimed   (reject)
in_review -> completed (accept with stamp, or close without stamp)
```

Each transition is one SQL statement guarded by the expected status, for example `UPDATE wanted SET claimed_by=..., status='claimed' WHERE id=... AND status='open'` (`ClaimWantedDML`). If the guard matches no row, Dolt reports "nothing to commit", and the code maps that to `ConflictError` (HTTP 409). Each mutation is one Dolt commit with a message such as `wl claim: w-abc123`, optionally GPG-signed (`CommitSQL`, `-S`).

Transport: Dolt's own clone/fetch/pull/push against DoltHub (or file/git remotes). The protocol is "the schema plus commit conventions plus branch names". Branch name convention: `wl/<rig-handle>/<wanted-id>` (`BranchName` in `internal/commons/dolt.go`); registration uses `wl/register/<handle>`.

Storage: Dolt (a MySQL-compatible SQL database with git semantics: commits, branches, merges, `AS OF` queries, `dolt_diff()` table functions). Hosted on DoltHub. The git provider stores Dolt data in bare git repos (`internal/remote/git.go`).

## Identity, trust and authority

- **Identity** is a rig handle plus the DoltHub org that owns the fork. `wl join` writes a `rigs` row and a `hop://<owner>/<handle>/` URI (`RegisterRig` in `internal/federation/federation.go`). The handle is self-chosen; upstream maintainers accept it by merging the registration PR.
- **Tamper evidence** is optional GPG signing of Dolt commits (`wl config set signing true`, `wl verify`). The README says unsigned stamps "can't be cryptographically attributed". Signing is off by default.
- **Authorization** is checked in client code only (`CanPerformTransition` in `lifecycle.go`): any rig can claim; only the claimer can mark done; only the poster or an admin can accept, reject or close; the claimer can never accept their own work. Admins are a **hard-coded Go map** of three handles. Real enforcement is DoltHub write permission on upstream plus the human who merges PRs.
- **Reputation** is the `stamps` table. The scoreboard (`internal/commons/scoreboard.go`) sums severity weights (root=5, branch=3, leaf=1) per subject and maps the sum to a trust tier (thresholds 3/10/25/50). It also counts unique stamping "towns" and averages quality/reliability.
- **Unused fields.** `trust_level` is always set to `1` at registration. `prev_stamp_hash` and `block_hash` (a planned hash chain of stamps) exist in the schema but no Go code writes them. Trust is therefore social (who merges) plus arithmetic over stamps, not cryptographic.
- **Bootstrapping reputation.** `tools/githubprbackfill` creates synthetic wanted/completion/stamp rows for merged GitHub PRs in the gastownhall repos, authored by a system rig (`docs/backfills/github-stamps/README.md`). Real completions with the same evidence URL win over synthetic ones.

## How work moves between instances

1. **Create** a commons: `wl create <org/db>` runs the schema and pushes.
2. **Join**: fork upstream on DoltHub, clone the fork, add `upstream` remote, commit the `rigs` row on `wl/register/<handle>`, push, open a DoltHub PR (`Service.Join`). Maintainers can `--direct` (clone upstream, push to main).
3. **Post / claim / done / accept**: each is a guarded SQL update plus a commit. Where it goes depends on the mode (`internal/sdk/mutate.go`):
   - **PR mode (default).** The commit goes on `wl/<rig>/<wanted-id>` in the rig's fork. Claim and done stack on the same branch, so one PR tells the whole story. The SDK pushes the branch and opens a PR automatically. If a later mutation returns the item to its `main` status (for example claim then unclaim), the SDK deletes the branch and closes the PR ("reverted - branch cleaned up").
   - **Wild-west.** Commit on `main`, push to `upstream` and then `origin`. If a push is rejected as stale, pull (merge) and push again once (`PushWithSync` in `dolt.go`).
4. **Sync**: `wl sync` runs `dolt pull upstream main` into the local fork. `wl doctor` warns when the last sync is older than 24 hours. In PR mode, local `main` can be hard-reset to `upstream/main` (`ResetMainToUpstream`).
5. **Accept from a fork**: the poster runs `accept-upstream` against one pending submission. It applies `AcceptUpstreamDML`: delete any existing completion for the item, insert the fork's completion, set the item `completed` with that rig as `claimed_by`, insert the stamp. `reject-upstream` only closes the DoltHub PR.

**Reconciled view without merging.** The browse read (`internal/sdk/reads.go`) shows upstream `main` and then overlays the state of every open upstream PR. `ListPendingWantedIDs` (`internal/remote/dolthub.go`) lists open PRs, runs `dolt_diff('main', <branch>, 'wanted')` on each fork branch in parallel (max 10), and keeps only rows where `status` or `claimed_by` really changed. For each item the overlay picks the "furthest" state by rank (open 0, claimed 1, in_review 2, completed 3). If more than one rig has a pending claim, the board shows `Multiple (pending)`. So readers see in-flight work from all forks before any maintainer merges it.

**Location detection.** `DetectItemLocation` (`lifecycle.go`) fetches `origin` and `upstream` and reads the item's status in the working copy, `origin/main` and `upstream/main` with `AS OF`. `ResolvePushTarget` then pushes only where state differs and tells the user if an upstream PR is still needed.

## Conflict handling

- **Inside one database**: optimistic concurrency by status guard in the `WHERE` clause; zero rows changed becomes `ConflictError`.
- **Across forks**: no lock and no lease. Two rigs can claim the same item on their own branches. The overlay makes the race visible (`Multiple (pending)`); the poster resolves it by accepting one submission. Losers' PRs stay open until someone closes them.
- **Merges**: `MergeBranch` calls `DOLT_MERGE`; on any conflict it aborts and tells the user to "resolve manually or delete the branch". There is no automatic cell-level resolution policy.
- **Idempotency**: `prIdempotent` checks whether the branch already holds the target status before it writes, because the DoltHub write API replays from `main` on each call and would otherwise add duplicate commits.

## Gating philosophy

- Default is review-gated: PR mode is the default, and changes reach the shared commons only when a maintainer merges a PR. Wild-west (direct push) is opt-in and only works for rigs with upstream write access (`CanWildWest` refuses it on the remote backend).
- Completion is gated by a human: `done` needs an evidence URL; `accept` needs a 1-5 quality rating, optional reliability, severity and skill tags. The claimer cannot accept their own work, and the schema blocks self-stamps.
- Verification can be mechanical for some work types: `wl infer` (`docs/verifiable-inference.md`) posts an LLM job (prompt, model, seed); a worker runs it at temperature 0 and submits the output's SHA-256 as evidence; a verifier re-runs and compares hashes.
- Sandboxing is declared but not enforced: `sandbox_required`, `sandbox_scope` and `sandbox_min_tier` are columns only.

## Notable mechanisms worth copying

These matter for a design where several machines each run their own orchestrator daemon, and one reconciled view is wanted with no leader and no central DB bottleneck.

1. **Each machine owns its fork; the shared view is computed, not stored.** Wasteland never needs a coordinator to show the current state: a reader takes the base (`upstream/main`) and overlays each participant's un-merged branch with a deterministic rule. For several daemons: each daemon writes only to its own log or branch; the dashboard reads all of them and folds them with a fixed rule. No daemon blocks on another.
2. **Monotonic state rank as the merge rule.** "Furthest lifecycle state wins" (`stateRank` in `reads.go`) is a simple join operator. It converges no matter the read order. Use the same idea for ticket phase across machines, and flag ties ("Multiple (pending)") instead of hiding them.
3. **Diff against the common base, not against the current head.** The code comment in `ListPendingWantedIDs` records a real bug: comparing a fork's snapshot to current `main` marked every row that changed on `main` since the fork point as "pending". Using `dolt_diff(base, branch)` and filtering to the fields that matter (status, owner, not `updated_at`) fixed it. Any multi-machine reconciler must compare each writer's changes to its own base.
4. **Guarded transitions as compare-and-set.** One SQL update per transition, with `WHERE status = <expected>`, and "zero rows" mapped to a typed conflict. This gives each machine safe local state changes and a clean signal to surface.
5. **Collision-free IDs with no allocator.** Hash of content + time + random bytes, with a type prefix (`w-`, `c-`, `s-`). Any machine can create records offline.
6. **One branch per (actor, item), stacked commits.** `wl/<rig>/<item>` keeps all of one actor's changes to one item in one reviewable unit, and makes ownership visible in the ref name. Auto-delete when the branch returns to base state keeps the namespace clean.
7. **Location-aware push.** Read the item at local, `origin` and `upstream` with `AS OF`, then push only where it differs. This is cheap reconciliation of "what does each copy believe".
8. **Attestations as rows, with no self-attest constraint.** Stamps are plain data with an author, subject, context and a schema-level `author != subject` check. Reputation is a query over them, so any node can recompute it.
9. **Single SDK for all surfaces.** CLI, TUI and web all call the same mutation and read code, so the reconciled view is the same everywhere.

## Weaknesses / lessons

- **DoltHub is the central dependency.** The protocol has no leader, but in practice all forks, PRs, SQL reads and auth live on one hosted service. The file and git providers exist but are "less tested". A "no central bottleneck" design should not copy this.
- **Authorization lives in the client.** `CanPerformTransition` and a hard-coded `Admins` map in Go can be bypassed by anyone who writes SQL to their own fork; the only real gate is the human merging the PR. A multi-daemon design should attach authority to signed records or to the writer's own partition, not to client checks.
- **Signing is optional and off by default**, so most attribution rests on DoltHub account identity. `prev_stamp_hash`/`block_hash` (a hash-chained stamp log) are schema only.
- **No claim lease or expiry.** A stale claim holds an item until the claimer or poster unclaims it. Cross-fork double claims are shown but not prevented. A multi-machine orchestrator needs leases with expiry or a deterministic tie-break.
- **Reconciliation cost grows with open PRs.** Each browse lists all open PRs and diffs each fork branch over HTTP (bounded to 10 in parallel, with caches). This is fine at community scale but is a polling fan-out, not a push feed.
- **Manual conflict resolution.** `DOLT_MERGE` conflicts abort with "resolve manually". There is no per-field merge policy for concurrent edits to the same row.
- **Accept-upstream overwrites.** `AcceptUpstreamDML` deletes the existing completion before it inserts the fork's. This is correct for "poster picks a winner", but it erases the loser's record from the commons.
- **Several declared fields are inert** (`trust_level`, sandbox columns, `rig_links` flow), which makes the schema look more capable than the code.
- **Bus factor.** About 90% of commits are by one author; tagged releases stopped in March 2026.

## Sources

Read through the GitHub API (`gh api repos/gastownhall/wasteland/...`) at branch `main`:

- `README.md`
- `schema/commons.sql`
- `internal/federation/federation.go`
- `internal/commons/lifecycle.go`
- `internal/commons/commons.go`
- `internal/commons/dolt.go`
- `internal/commons/scoreboard.go`, `internal/commons/leaderboard.go`
- `internal/sdk/mutate.go`, `internal/sdk/mutations.go`, `internal/sdk/branches.go`, `internal/sdk/reads.go`
- `internal/backend/remote.go`
- `internal/remote/remote.go`, `internal/remote/dolthub.go`, `internal/remote/git.go`
- `cmd/wl/cmd_sync.go`, `cmd/wl/cmd_claim.go`
- `web/src/api/client.ts`
- `docs/verifiable-inference.md`, `docs/profile-fallback.md`, `docs/dolthub-auth-service-v0.md`, `docs/backfills/github-stamps/README.md`
- Repository metadata: `gh api repos/gastownhall/wasteland`, `/languages`, `/contributors`, `/releases`, `/commits`
