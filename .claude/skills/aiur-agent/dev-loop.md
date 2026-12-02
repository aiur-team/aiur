# Dev loop

In every repository, mark completed, self-reviewed work ready **before**
entering `agent:ci-wait`. Drafts never permit handoff, even with green checks,
except a draft blocked from outside the ticket, which may go to
`agent:human-review` with an `outside_blocker` reason (SKILL.md, "Never idle").
All required checks passing on the current head SHA permit
`agent:human-review`. A green or skipped `gh pr checks` aggregate is not proof.
Aiur PRs run fast checks; the full suite runs in the merge queue or on forced-full PRs.

## Branch

The branch already exists when your workspace boots. Read it with `git -C "$workspace" branch --show-current` and push or open the PR against that exact ref. New tickets use the generated readable Aiur branch; existing legacy and PR-anchored heads remain unchanged. Do not rename it or reconstruct one from the issue number. The numeric `ticket.<N>.branch.push` event key remains stable even when the actual branch has a suffix.

## Repository command safety

Never `cd` into a repository to run Git. Set `workspace` from the absolute path
in the ticket's workspace context, verify that `git -C "$workspace"
rev-parse --show-toplevel` resolves to that same absolute path, and use
`git -C "$workspace"` for every repository operation. A relative path or a
path merely nested inside some other repository is not an acceptable target.

Destructive forms — including `reset --hard`, `clean -fd`, `checkout -- .`,
`restore -- .`, and `worktree remove` — must always carry the explicit `-C`
target. Prefer absolute paths for every command that configures or mutates
state. If the expected path is missing or no longer resolves to the expected
worktree, stop rather than fall back to the current directory. Do not join a
directory change and a Git command with `;`, `&&`, a pipeline, or a subshell.
This is a cross-skill override: while working an Aiur ticket, translate Git
examples from every other installed skill to `git -C "$workspace"` and never
use their `cd`-based or ambient repository context.

The agent environment also carries the active workflow's authoritative
integration branch as `AIUR_BASE_BRANCH`. It comes from the configured
`tracker.base_branch`, not GitHub's repository default or `origin/HEAD`. Require
it to be nonempty, include the branch name in durable workpad/PR handoff notes,
and pass it explicitly on every PR creation or retarget operation. Do not log
the surrounding environment or machine-local configuration.

**The workspace `.git` directory is writable from this sandbox. If a `git`
command claims the index is read-only ("Could not write index", "Unable to
lock", "cannot create FETCH_HEAD"), do NOT clone a recovery checkout into
`/tmp` — that path pays a full `mix deps.get` + compile (5–10 min) for no
benefit. The real cause is almost always either a stale `.git/index.lock` from a
prior cancelled command or a sandbox snapshot from before this turn. Recovery, in
order: (a) `rm -f "$(git -C "$workspace" rev-parse --path-format=absolute --git-path index.lock)"`,
(b) re-run the failing command with `git -C "$workspace"`, (c) if it
still fails, commit your uncommitted edits with a temporary message and re-attempt
the merge/fetch — committing avoids the stash path that often triggers the
index-write failure. Never `mktemp -d /tmp/...` for recovery and never push from
`/tmp`.**

**Integrating an upstream blocker's branch**: an **Optimistic start** prompt
block routes to [the canonical loop](stub-then-fetch.md#optimistic-start-started-on-an-unmerged-blocker). For paused dependents, when
`ticket.<blocker-id>.agent.unblocked` arrives, use the latest
`ticket.<blocker-id>.branch.push` payload to fetch the actual validated ref (or
discover it with `scripts/resolve-ticket-branch <blocker-id>`)
→ commit your local WIP if any → merge that fetched ref → resolve any conflicts →
continue. Never infer readiness from the branch push alone. Do NOT run
`git -C "$workspace" stash`
before the merge — committing WIP is just as safe
and avoids the index-write failure path entirely.

### After the blocker merges: restack

On `ticket.<B>.pr.merged`, follow [the restack recipe](restack.md) before merging the integration branch. A plain merge after a squash can duplicate blocker code and conflict on dependent edits.

Ticket branches are named `aiur/<id>-<slug>` for new tickets, with legacy
`aiur/<id>` branches still supported. `scripts/resolve-ticket-branch <id>` is the
Executor helper for the reverse lookup: it queries the remote, prints the one
matching branch, and exits non-zero when no branch or more than one branch exists.

## Collision-proof worktrees

Concurrent agents on one box share a scratchpad root, and a shared default
write path is the failure: left to choose their own worktree name they pick
the same obvious one — `wt`, `worktree`, `pr`, `build` — and the second
silently repoints the first's checkout at a different branch *mid-run*, so a
mutation test runs against a tree that never contained the change it just
reverted — a confident wrong verdict that gates a merge (#2362). The
contamination is bidirectional: another agent writing into your
correctly-identified worktree is indistinguishable from your own tree. This is
a cross-skill override: it applies to every worktree you create, however the
CE skills frame it.

- **Every agent-created worktree path carries the PR number AND a per-agent
  unique component**, never a generic name. Two agents can legitimately review
  the same PR, so the PR number alone is not enough. When the repo ships
  `scripts/agent-worktree`, use it: `scripts/agent-worktree create <n>` fetches
  the PR head onto a unique local branch and creates
  `.worktrees/pr-<n>-<unique>`, refusing on collision. Without it, use the same
  scheme by hand: `git fetch origin pull/<n>/head:pr-<n>-<unique>` then
  `git worktree add .worktrees/pr-<n>-<unique> pr-<n>-<unique>`, deriving
  `<unique>` per agent run (hostname + pid + random, or the agent's session id).
- **Never persist the worktree path in a file.** Shell state does not survive
  between your tool calls, and a file in a shared scratchpad is itself a
  collision surface — several agents independently invented `scratchpad/wt.txt`
  and clobbered each other. Recompute the path inline per command
  (`scripts/agent-worktree path <n> --unique <component>` prints the same path
  for the same component) instead of reading a stored value.
- **Assert the worktree HEAD before every mutation batch.** `git -C <wt>
  rev-parse HEAD` must equal the intended SHA and the batch aborts loudly on
  drift. `scripts/agent-worktree head-check <wt> <sha>` makes this one command
  and exits non-zero on mismatch. The tree must be clean too: the #2362
  contamination overwrote a file in place without committing, so HEAD alone
  proves nothing. Pass `--allow-dirty` only for the batch's own reverts,
  asserted before the first mutation.
- **Mutation testing requires a worktree.** Never run it in the live checkout:
  `git checkout <sha> -- <files>` there mutates a tree other agents share and
  corrupts their runs. A worktree is required, not optional.
- **An existing path is an error, not a reuse opportunity.** If worktree
  creation reports the target path already exists, stop and pick a fresh unique
  path. Never `git -C <existing-worktree> checkout <other-branch>` or
  `gh pr checkout <n>` inside an existing worktree to "reuse" it — that is the
  exact repoint that corrupts another agent's run.
- **Prune stale worktrees before creating.** `git worktree prune` (or
  `scripts/agent-worktree prune` when available) clears registrations from
  merged branches so a real collision is visible instead of hidden. Never
  remove a worktree another live agent is using.

## Docs ship in the same PR

For Aiur repository changes, follow the page map below. In other repositories,
follow that repository's documentation policy and update the pages its change
affects; do not create a `website/docs-app/` path just because Aiur's skill
names one.

Documentation is part of the change, not a follow-up ticket. Update
Aiur's `website/docs-app/` **in this PR** when your Aiur work:

- adds or changes a **config key** (`.aiur/config`, `Aiur.Config.Schema.*`) →
  `reference/configuration-*.md` topic pages, plus the `.aiur/examples/` and
  `src/examples/workflows/` templates
- adds or changes a **CLI command or flag** (`aiur`, `aiurdev`) →
  `reference/cli-*.md` topic pages
- adds or changes an **environment variable an operator would set**
- adds a **new user-facing surface** — a dashboard page, a TUI view, a Stream
  Deck mode, a new panel → `guide/`
- **changes documented behavior**, so an existing page is now wrong → that page

Skip docs for internal refactors, bug fixes that restore already-documented
behavior, test-only changes, and performance work with no interface change.
Don't pad a small change with prose.

**Prefer editing an existing page over adding a new one.** Concise and correct
beats comprehensive — a wrong doc is worse than a missing one, so fix every page
your change falsifies first. A genuinely new page also needs a sidebar entry in
`website/docs-app/.vitepress/config.ts`.

Only config keys are machine-checked: `scripts/check-config-docs.py` fails the
required `lint` job when a key has no entry in the configuration reference.
Nothing checks the other cases, so `ce-code-review` treating a missing doc as a
blocking finding is the only enforcement they have.

## The loop

In the Aiur repository, before opening or updating a PR, run `aiur pre-pr` (or
`aiurdev pre-pr`) from the branch checkout. It runs only selected or matching
reader tests locally; CI owns the full coverage partitions. Paste its complete
result block into the PR body; it records the merged `origin/main` SHA and
each gate result. It never pushes and refuses a dirty checkout. When a PR is
open, it rewrites the body's `Tested head:` and `Base:` lines. With no PR yet
it skips body refresh. So the order is: push, `gh pr create`, `aiur pre-pr`
again, then hand off;

During a turn, Aiur watches transcript events for prolonged waiting on or
polling local test/gate commands. If the daemon's recent CI cache says the
current PR head is green, Aiur steers at the configured threshold to stop the
local gate, refresh the PR body and mark the PR ready. This cached-CI rule only
applies to tickets already polled in `ci-wait` or `human-review`; it does not
expand GitHub polling to `in-progress` or `rework` tickets. The main time saving
for those tickets comes from `pre-pr` leaving full coverage partitions to CI.
The rule therefore covers workers waiting locally after handoff while their PR
already has green required CI. If polling continues to the stop threshold, Aiur
pauses the worker. Pending, red, stale or unavailable CI never triggers this
rule. `pre-pr` also omits the architectural guard tests from its local gate;
CI continues to run them in coverage.
`aiur_set_ticket_state` refuses `ci-wait`/`human-review` while the body fails `mix pr_body.check` at the PR head.
If `Tested head` is stale, the refusal names both the body SHA and live PR head;
rerun the touched tests at the pushed head and update the evidence before handback.

**Resolve validation from the target repository first.** Read [`validation.md`](validation.md).
The Elixir examples below apply only to Aiur's Elixir core.

1. Implement
2. Add / update / run tests
3. Update the target repository's documentation if its change requires it;
   for Aiur changes, use `website/docs-app/` and the threshold above
4. Run the scoped local pre-PR verification gate before opening or finalizing
   the PR using the target repository's commands. For Aiur's Elixir core:
   Follow the current config-driven `Local tests policy` section: `all` runs
   the full suite, `partial` selects affected tests only (full suite if unsafe),
   `none` runs compile and format only. Always run
   `mix compile --warnings-as-errors` and `mix format`. For `partial`, select
   changed tests, source mirrors, direct callers and deleted-name references,
   each run with `mix test --max-cases 4`. Compute that scoped set
   deterministically instead of guessing it: from the workspace root run
   `cd src && mise exec -- mix aiur.affected_tests`, which maps the modules you
   changed to their sibling test files and prints the exact root-runnable test
   command (or advises `make ci` when the change cannot be scoped safely).
   Run only affected browser specs locally (browser runs go through the build gate); CI runs the full harness. From the repo root, install the pinned harness with `npm ci --prefix src/browser`, then run `npm run test:browser-self-check --prefix src/browser` once to verify the pinned Chromium can launch in this workspace. If that passes, run the affected spec through the same package: `npm run test:browser-suite --prefix src/browser -- <suite>` or `node src/browser/scripts/run-browser-tests.mjs tests/<spec>.browser.spec.mjs`. Do not use bare `npx playwright`, which can select an unrelated version when dependencies are absent. The self-check prints the failing stage and browser launch diagnostic; install Chromium with `npx --prefix src/browser playwright install chromium` when missing.
   Follow `src/prompts/shared-agent-instructions.md` for PR body evidence,
   pre-handoff guards, and test cleanup; validate each body with
   `mix pr_body.check --file <body>`. Before marking the PR ready or handing
   off to CI/review, run all required checks and fix any failures:

   - From `src/`: `mise exec -- mix lint` (specs check and Credo strict).
   - From the repository root: `python3 scripts/check-bare-assert-receive.py`.
   - After committing, before every push and after every base integration, run the structural gate — above all after creating, moving or splitting modules:
     `base="$(git -C "$workspace" rev-parse "origin/$AIUR_BASE_BRANCH")"`, then run
     `mise exec -- python3 scripts/check-pr-structure.py --base "$base"` (size, docs prose/table, components, bare receives, format, state-writer allowlist).

   When a change must touch an oversized text file (over 500 lines), keep that
   file the same length or shorter; the file-size gate exempts skills and third-party vendored directories. Put new code in a new small module and new
   tests in a new test file. Never grow the oversized file.

   Append new `Aiur.Application.child_specs/1` children after the existing
   children (including CLI children). `application_child_order_test.exs` pins
   their `:rest_for_one` order: a middle insertion restarts later siblings on
   crash. An earlier startup requires a commented `@early_start_exceptions`
   entry in that test explaining the dependency; never extend its baseline.

   CI's event-specific gate is authoritative: fast on PRs, full in the queue.

   **Use `--trace` only with a specific `file:line`, never with a bare file or
   directory.** `--trace` silently forces `max_cases: 1` in ExUnit, overriding
   an explicit `--max-cases N` — a `--trace` run on a whole file serializes
   the suite and can hold a build-gate slot for tens of minutes while the rest
   of the fleet queues behind it (#2311). The build guard strips `--trace`
   when you also pass `--max-cases N` (N > 1), but the right fix is not to
   combine them at all.

   **Renames and signature changes need an exhaustive test-tree audit before
   push.** For every old function name, option key, or changed identifier, run
   `mise exec -- rg -n --fixed-strings -- '<old-name>' src/test/` from the
   repository root and account for every hit. This is separate from selecting
   affected tests, though `mix aiur.affected_tests` also mines deleted source
   references and adds every matching test file. `src/test/aiur/` contains both
   topic directories and files directly, so `test/aiur/github/` does not
   collect the sibling `test/aiur/github_client_test.exs`. A large green
   directory-scoped run does not prove those root-level files ran.
5. Fix every verification failure from the scoped local gate before continuing.
   The structural gate shares Website / guards' prose/table rules and runs
   `check-components.py --require-elixir`. Split paragraphs over 360 characters
   and keep at most one sentence above tables; assign every new source file
   a component owner and list every new foreign `State` writer in
   `src/test/support/state_writers_allowlist.exs`. Install its toolchain once with
   `npm ci --prefix scripts/components --ignore-scripts`; use a clean worktree.

   Do not loop on unrelated suite flakes. Use the target repository's required
   CI gate; do not assume it has `make ci`. For Aiur's Elixir core, do not gate
   PR-opening on a clean full-suite `mix test` run: the merge queue runs full CI.

   On a flake ticket, run the quarantined test or spec with `AIUR_RUN_QUARANTINED=1`.
   Without it the run skips the quarantined entry, reports 0 tests and exits 0: that is not a pass.

   **For an Elixir failure that looks impossible, rule out a stale test
   build.** `mix compile --force` rebuilds `dev`, **not** `test`, so a stale
   artifact in `_build/test` survives it. Use:

   ```bash
   cd src && MIX_ENV=test mix compile --force
   ```

   This bites hardest after integrating a base that changed a schema, because
   `Aiur.Config.Schema` bakes structs such as `%BuildOrder{}` in at compile time.
   The signature is a failure that contradicts the source you are reading — most
   often `KeyError` for a config key that is plainly defined, or assertions
   passing against defaults that no longer exist. Four agents lost time to this in
   a single run, and one nearly filed a false bug report against a healthy base.
   If a failure disagrees with the code in front of you, force the **test** env
   before believing it.
6. Commit using short, 3–7 word messages, keeping your machine's git identity as
   the author. **When that author is `its-applekid` (email
   `its.applekid@gmail.com`)**, add GitHub's co-author trailer crediting the
   project owner: a blank line at the end of the message, then
   `Co-authored-by: its-everdred <kevinweaver2@gmail.com>`. Commits authored by
   `its-everdred` already carry that credit and need no trailer. **Never** mention
   Claude, Codex, AI, models, or "generated with" in commit messages or PR
   descriptions — keep them plain and human.
7. Push to the exact branch returned by `git -C "$workspace" branch --show-current`.
   Agent processes deliberately do not inherit `GITHUB_TOKEN` or `GH_TOKEN`;
   that absence is the #2356 security contract, not an authentication failure.
   The governed `gh` and `git` wrappers authenticate from the file named by
   `AIUR_GITHUB_CREDENTIAL_FILE`. Before the first push, verify that variable is
   set, its resolved path is a regular non-empty file, and the governed `gh`
   wrapper resolves it to the configured `tracker.github.bot_account`, without
   printing or exporting the token:

   ```bash
   test -n "${AIUR_GITHUB_CREDENTIAL_FILE:-}" || {
     printf '%s\n' 'AIUR_GITHUB_CREDENTIAL_FILE is unset; the agent GitHub credential file cannot be located' >&2
     exit 1
   }
   test -f "$AIUR_GITHUB_CREDENTIAL_FILE" && test -s "$AIUR_GITHUB_CREDENTIAL_FILE" || {
     printf 'GitHub credential file is missing or empty: %s\n' "$AIUR_GITHUB_CREDENTIAL_FILE" >&2
     exit 1
   }
   if github_auth_output="$(gh api user --jq .login 2>&1)"; then
     github_auth_status=0
   else
     github_auth_status=$?
   fi
   if test "$github_auth_status" -ne 0; then
     case "$github_auth_output" in
       'aiur: github budget hold resource=core reset_at_ms='*|\
       'aiur: github budget hold resource=graphql reset_at_ms='*)
         printf '%s\n' "$github_auth_output" >&2
         printf '%s\n' 'Follow the existing github_budget_hold pause.request protocol below; do not raise a credential attention.' >&2
         ;;
       *)
         printf 'GitHub credential file could not authenticate: %s\n' "$AIUR_GITHUB_CREDENTIAL_FILE" >&2
         ;;
     esac
     exit "$github_auth_status"
   fi
   actual_login="$github_auth_output"
   test "$actual_login" = "<bot_account>" || {
     printf 'GitHub credential file %s authenticates as %s; expected %s\n' \
       "$AIUR_GITHUB_CREDENTIAL_FILE" "$actual_login" "<bot_account>" >&2
     exit 1
   }
   ```

   Aiur's command sandbox reads that file through a fail-closed Git helper; it
   never falls through to the Executor's cached `gh` account. If a manual
   recovery push runs outside that sandbox, clear inherited GitHub credential
   helpers and authorization headers, then install a helper that reads only
   `AIUR_GITHUB_CREDENTIAL_FILE`:

   ```bash
   agent_helper='!f() { if test "$1" = get; then t=""; f="${AIUR_GITHUB_CREDENTIAL_FILE:-}"; if test -n "$f" && test -f "$f"; then t=$(sed -n "1p" "$f" 2>/dev/null || true); fi; if test -z "$t"; then printf "quit=true\n"; else printf "username=x-access-token\npassword=%s\n" "$t"; fi; fi; }; f'
   GIT_TERMINAL_PROMPT=0 git -C "$workspace" \
     -c credential.https://github.com.helper= \
     -c credential.https://github.com.helper="$agent_helper" \
     -c http.https://github.com/.extraheader= \
     push origin HEAD
   ```

   Do not put a token in a remote URL or rely on a lone inline helper override:
   token URLs leak credentials, and helper lists are additive unless an empty
   entry resets inherited helpers first. GitHub attributes the push to the
   account owning the token, regardless of the URL username. If the credential
   file is missing, empty, invalid, or rate-limited, stop on the authentication
   failure; never retry through the Executor keyring and never re-export its
   contents as `GITHUB_TOKEN` or `GH_TOKEN`. Any failure message or attention
   must name `AIUR_GITHUB_CREDENTIAL_FILE` and its resolved path, not a scrubbed
   variable. This is an operational, reversible credential problem, not an
   operator decision; if a Command is genuinely required, classify it
   `supervisor_allowed` + `reversible`, never `human_required` or `irreversible`.
   Do not pause or raise a Command merely because `GITHUB_TOKEN`/`GH_TOKEN` are
   absent. An empty commit or API ref update does not repair a prior attribution
   error because it contributes no reviewable file change; the next real content
   push must use the correct identity.

   A guard refusal reading `aiur: github budget hold resource=<resource>
   reset_at_ms=<milliseconds>` is not an authentication failure. Do not emit a
   credential attention. Emit `pause.request` once with payload
   `{reason: "github_budget_hold", resource: <resource>, reset_at_ms:
   <milliseconds>}`; Aiur resumes that pause automatically when the advertised
   hold clears. Any other broker diagnostic remains fail-closed and must not be
   relabelled as this self-clearing condition.

   A repository may enforce file deletion policy as a required check that
   fails when a pull request removes files. **A red deletion check is not a CI
   failure to fix.** Do not restore files you deleted on purpose to make it
   green, and **never add an allow-deletions label, or any label that
   authorizes the deletion, to your own pull request** — that label exists so a
   human can approve a deletion after reviewing it, and an agent applying it to
   its own work defeats the only control standing behind the guard above. Stop,
   and tell the Executor what you deleted and why.
8. **Open the PR as a draft** with that branch as `--head` and the authoritative
   integration branch as `--base`: `gh pr create --draft --head "$branch"
   --base "$AIUR_BASE_BRANCH" ...` (not ready for review yet), unless your prompt
   has an **Optimistic start** block: follow [the canonical PR rules](stub-then-fetch.md#optimistic-start-started-on-an-unmerged-blocker). If a PR already
   exists, read its `baseRefName` before CI handoff. Leave a matching base
   unchanged; if it differs, PATCH only the PR's `base` through GitHub's pull
   request REST endpoint, then re-fetch and verify `baseRefName`. Stop with the
   observed branch, expected branch, and repair error if verification fails.
9. **Own integration safety:** while a PR is open and waiting for CI, review,
   or the merge queue, do not merge/rebase the integration branch just because
   it moved, files overlap, a check failed, or a freshness check says the head
   is behind. The merge queue tests each PR on current base. Integrate only
   when GitHub reports the exact PR head as `CONFLICTING` or a newer base
   commit fixes a failing required check (name that commit and check in the PR
   comment). A reviewer request alone does not authorize integration. File
   overlap and base movement alone do not require a push.
10. **Self-review the draft PR with `ce-code-review`** against the diff you just
    pushed. A missing doc that the threshold above required is a review finding —
    fix it here, not in a follow-up ticket.
11. Implement any issues `ce-code-review` surfaces (commit + push the fixes).
    When your prompt has an `## Agent review` section (`reviewer: agent`), follow
    it instead: fix only the top priority levels it names, post the findings as
    an `Agent review at <head>` PR review comment, and add the `## Agent review`
    body block. Aiur arms auto-merge at handoff; never run `gh pr merge`.
12. Re-run the scoped local pre-PR verification gate after review fixes if any
    code, tests, prompt, skill, or config files changed.
13. **Integration checklist (before `gh pr ready` or `human-review`):**
    verify the PR's `baseRefName` equals `AIUR_BASE_BRANCH` and its
    `headRefOid` equals your local `HEAD`. For a `human-review` or `ci-wait`
    handoff, integrate the configured base only when GitHub reports the exact
    PR head as `CONFLICTING` or a newer base commit fixes a failing required
    check (name that commit and check in the PR comment). A reviewer request
    alone does not authorize integration. File
    overlap, base movement, ancestry, and local path comparisons do not require
    a push: the merge queue tests the PR on current base. A non-`CONFLICTING` head permits handoff
    without a base merge; unavailable or mismatched GitHub evidence remains
    fail-closed in the state writer.

    If GitHub reports `CONFLICTING` or a newer base commit fixes a failing
    required check, record the pre-merge head and rescue ref first. Preserve
    feature scope and push the
    rescue ref before resolving nontrivial conflicts. After integration, run
    relevant local tests and the format, size, components gates; resolve drift,
    validate and push. Keep the PR ready before returning to `ci-wait` for
    new-head CI. Record observed SHAs and the conflict or check fix, including
    the check name, in the workpad across restarts. Never open a blocking decision for base
    integration.

    The agent `git` guard refuses pushes to ticket branches in `agent:ci-wait`
    or `agent:human-review`, including detached-HEAD pushes named by their
    destination ref; `gh pr update-branch` is refused in those states too.
    Review rework is allowed. When GitHub reports the PR `CONFLICTING` or a newer base commit fixes a
    failing required check, first move the ticket to `agent:in-progress`
    with `aiur_set_ticket_state`, then integrate and push.
14. If you still believe the work is complete and correct and only CI remains,
    mark the PR ready (`gh pr ready`) and verify it is no longer a draft, then
    move the ticket with `aiur_set_ticket_state({ "state": "ci-wait" })`, and end the turn. Do
    not loop on `gh pr checks` + sleep: the daemon polls CI centrally and
    returns the dispatch slot while this runner is paused.
15. On a delivered terminal CI event:
    - **Passed:** require the full required-check set to have passed on the
      current head SHA and verify the PR is ready. Apply step 13 again. When the tested
      head is not `CONFLICTING` with the observed base, trust the delivered
      result without re-polling, emit the required
      100% progress sample, and
      move the ticket with `aiur_set_ticket_state({ "state": "human-review" })`.
      Use that tool, never `gh issue edit --remove-label agent:ci-wait
      --add-label agent:human-review`: the daemon's CI-pass handoff already
      swapped `agent:ci-wait` for `agent:in-progress` before it woke you, so the
      removal is a no-op and the ticket ends up carrying both state labels —
      undispatchable, and healed by a guess (#2805). Harmless base movement
      needs no merge or CI rerun. For a `CONFLICTING` head or a newer base
      commit fixing a required check,
      follow step 13 and await fresh exact-head CI. Never open a blocking
      decision for base integration.
    - **Failed:** use the delivered failed-check names and excerpt, keep or move
      the ticket in `agent:rework` (`aiur_set_ticket_state`), and begin the
      repair loop.
      If the only failure is a flaky test unrelated to your change, file the
      flake as its own ticket with the CI run id (or link its existing ticket).
      File flake and other non-feature follow-ups with `needs-triage` and the
      instance's parked label (`agent:parked`, or `nuc:parked` on NUC); never
      include a dispatch state label such as `agent:todo` or `nuc:todo`. New
      non-feature tickets wait for operator triage unless they block merging.
      Quarantine-first applies to tests that fail on `main` or in a merge group.
      NEVER add an unrelated CI flake ticket as `blocked_by` of your ticket.
      A flaky test blocks CI, not the ticket's implementation. State in the PR
      that the only failure is the known flake, link the flake ticket and CI run,
      then hand back to the Executor without declaring a dependency or pausing
      for the flake fix. Keep the full required-check gate for human review.
16. On a CI re-wake timeout, check CI exactly once. Drafts never pass: mark
    completed, self-reviewed work ready before waiting again. A green or skipped
    `gh pr checks` aggregate alone is not a full pass; verify the full
    required-check set passed on the current head SHA before following the pass
    path. Follow the failure path for failures; otherwise return to
    `agent:ci-wait` (`aiur_set_ticket_state`) and end the turn without polling again.

Do **not** self-merge. Always await user review after marking the PR ready.

**Every state move goes through `aiur_set_ticket_state({ "state": "<state>" })`,
never a raw `gh issue edit --add-label` / `--remove-label`.** The tool makes the
target the ticket's sole `agent:*` state label from the issue Aiur re-reads at
write time; a label you name yourself may already be gone, and the leftover pair
is undispatchable. `turn-workflow.md` has the full rule.

**When you flip the label to `agent:ci-wait` or `agent:human-review`, your turn
loop ends naturally.** Do not keep polling `gh pr checks`, `gh pr view`, or
`gh issue view` waiting for CI or review comments — that wastes turns. Aiur will
resume you with a terminal CI result, a bounded CI fallback re-wake, or when the
label flips back to `agent:in-progress` / `agent:rework` / `merging`. If you have
nothing left to do on the current turn but the label is still
`agent:in-progress` for a non-CI reason (for example, an upstream PR must merge),
emit `pause.request` instead of looping; the Executor will see the ❗ and reply
when ready.

## Manual CLI verification before opening a PR

Run the CLI and exercise new functionality before the draft PR when the workspace can do so. For workspace-inaccessible hands-on checks, do not raise a decision or pause: finish automated work and add `Post-deploy check: <exact steps>` under `## Local tests`; the Executor runs it after deployment. Name required physical equipment.

Manual CLI verification is in addition to the scoped local pre-PR verification
gate above, not a replacement for it. A PR is not ready for human review until
the target repository's required local checks pass. In Aiur's Elixir core,
use compile, format and affected tests with the four-case cap, plus
`mise exec -- mix lint` from `src/` and
`python3 scripts/check-bare-assert-receive.py` and
`mise exec -- python3 scripts/check-pr-structure.py --base "$base"` from the repository root
(resolve `base` as above and check the committed head).
Use the target repository's required CI gate; Aiur runs fast checks on PRs and
full CI in the merge queue. Do not loop locally on unrelated suite flakes.

## PR description shape

Write every PR body from `.github/pull_request_template.md`; the required body
gate checks that structure and the local-test evidence. Keep the closing keyword
from the template (`Closes #N`, or `Refs #N` when the PR delivers only part of
its ticket), and fill every section, including `#### Complexity routing` and
the strict `## Local tests` evidence block. Keep `Policy:`, `Tested head:` and
`Base:` as plain lines, not list items or backticks; include `Base:` as
`<ref> @ <40-character-sha>`, and each command as `` `command` -> result ``.
Put the commands in one unbroken bullet list right after `Selection:`, with no
blank lines or prose between bullets, and write notes below the list.

After every push, update `Tested head:` to the new full head SHA. Before
handoff, run `python3 scripts/check-pr-body.py --pr-json <(gh api
repos/{owner}/{repo}/pulls/<N>) --base <base-sha>` and confirm it prints
`PR body format OK`.
