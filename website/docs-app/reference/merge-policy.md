# merge_policy

The operator merge command enforces this policy, status and capabilities display it, workers receive its local-test mode, and enabled main watching reports base-branch CI.

| Key | Type | Default | Controls | <!-- generated-reference:config-merge-policy-00 -->
| --- | --- | --- | --- |
| `merge_policy.attribution_scan` | boolean | false | Enables the premerge AI-attribution scan of the PR title and body. |
| `merge_policy.ci` | string | `wait` | `wait` requires full CI before merge; `external` means an outside gate decides merge readiness, so GitHub check results never move ticket state or wake agents. |
| `merge_policy.full_ci_labels` | array | `[main-fix]` | Case-insensitive PR or ticket labels requiring full CI regardless of `ci`. |
| `merge_policy.full_ci_paths` | array | `[]` | Changed-path globs (`*`, `**`, `?`) requiring full CI on approved PRs and the merge queue; matches deleted paths too. |
| `merge_policy.local_queue` | map | unset | Enables daemon-managed local merge gates, optional PR label lanes, and an optional post-merge publish command. Requires ci: external. |
| `merge_policy.local_tests` | string | `partial` | `all`: full local suite; `partial`: tests relevant to the change, falling back to the full suite when selection is unsafe; `none`: compile and format only. |
| `merge_policy.main_watch.canary_minutes` | integer | 45 | Minutes without a completed watched run before rerunning the newest cancelled run; requires Actions write permission, otherwise raises attention. `0` disables. |
| `merge_policy.main_watch.enabled` | boolean | false | Watches completed CI on the configured base branch through webhooks and polling. |
| `merge_policy.main_watch.fixer_label` | string | `main-fix` | Label for fixer tickets and their full-CI requirement. |
| `merge_policy.main_watch.on_red` | string | `alert` | `alert` reports failed CI; `dispatch_fixer` files a P1 fixer after confirmed red CI and dispatches it first. |
| `merge_policy.main_watch.red_fallback_minutes` | integer | 0 | Optional full-CI wait after main stays red this many minutes; absent/`0` disables, `60` enables a one-hour threshold; the merge-policy consumer enforces the threshold using the watcher’s retained state. |
| `merge_policy.main_watch.workflows` | array | `[]` | Workflow names to watch; empty means every workflow on the base branch. |
| `merge_policy.premerge_checks` | array | `[]` | Commands to run on the merge result before merging. |
| `merge_policy.review_policy` | map | unset | Repository review mode, basis, automatic approval classes, and ticket overrides; `reviewer` (`human` or `agent`), `agent_review_fix_up_to_priority` (default 2) and `always_human_paths` select agent review. |

After a red main returns to green, the landing watcher re-arms auto-merge for open agent-reviewed PRs that lost it, for six hours and at most four per 15 minutes. A head that moved only by a merge of main keeps its review; a head with new commits gets a review request instead.

When using the operator merge command, premerge commands execute PR-authored code as the operator's Unix user. Token environment variables are removed, but that user can still read the stored `gh` credential. The default command list is empty; configure only checks for code you trust to execute.

## Human review

Set the repository policy in its trusted workflow configuration. Quote GitHub
issue numbers in `tickets`. Aiur resolves overrides from same-repository ticket
branches. A same-repository closing reference can add a required ticket gate.

An off override on a required repository needs the ticket branch and a
`pull_request` number in the override. It applies only to that PR. The
repository default applies to other PRs.

```yaml
merge_policy:
  review_policy:
    mode: off
    basis: engineering
    tickets:
      "42":
        mode: required
        basis: creative
```

- `required` needs a standing GitHub approval at the current head from a
  non-author human in `tracker.github.human_mergers`. The configured worker
  and App accounts are ineligible, including under `single_account`.
- `off` needs a COMMENT review from the configured worker
  (`tracker.github.bot_account`), who must be the PR author on an Aiur ticket branch.
  The first line is `Aiur self-review at <full-head-SHA>: <what you checked and the outcome>`.
  Workers can submit it with `gh pr review <N> --comment --body-file <file>`.
  The worker handoff also binds the ticket, PR, and pushed head. A new head
  needs a new review and handoff.
- Leaving the setting unset retains the legacy GitHub and identity-mode rules.

Both configured modes need green required checks and clear blocking Commands.
Optional Commands and delegated answers follow the usual Command routing.
Creative outcome review and functional QA retain their own gates.

Managed review decisions run through Aiur's existing TypeScript workflow host.
The daemon reuses its supervised host, and a standalone merge command uses one
host session for all decisions in that invocation.

For hosted CI, the landing watcher submits a head-pinned squash merge or enqueue after these
gates pass. GitHub still enforces its own branch rules and merge-group checks.
On a queued branch, `required` also needs a native GitHub approval rule with
stale-review dismissal so GitHub can continue enforcing approval after enqueue.

GitHub applies that approval rule to the whole branch. The landing watcher
can satisfy it with a named machine-user approval for configured change classes.

Without a local queue, the operator merge command runs `premerge_checks` on the proposed tree.

An `off` policy can land without approval only where GitHub permits an
approval-free merge. Reserve merge rights for trusted principals and leave
native auto-merge disabled for managed repositories so external actions
cannot land PRs before Aiur evaluates their policy.

### Automatic approvals by change class

`merge_policy.review_policy.exempt_classes` defaults to `[]`. Under repository
`mode: required`, enable any of these classes:

- `docs` covers Markdown under `docs/`, `src/docs/`, and `website/docs-app/`,
  plus the root `README.md` and `CONTRIBUTING.md`. Agent instructions,
  workflow templates, site configuration, and site scripts require review.
  VitePress pages need a complete patch. Added script, style, or iframe tags,
  include directives, front-matter `head` keys, and Vue interpolations require review.
- `tests` covers `src/test/`, colocated `*.test.*` files, and fixtures under
  `test/fixtures/` or `tests/fixtures/`. Application and workflow locations
  require review. Quarantine lists use the quarantine class.
- `quarantine` covers the ExUnit and browser quarantine lists and changes
  consisting entirely of literal ExUnit `:quarantine` tags in test files.

Every changed path must fit one enabled class and match a regular,
non-executable file at the current head. Deletions and renames require review.
Explicit required ticket overrides still need human review.

Set `merge_policy.review_policy.exempt_reviewer` to the dedicated GitHub machine
user's login. Give the daemon that user's `AIUR_REVIEW_POLICY_TOKEN` with
Pull requests write permission. Use a machine user eligible to approve under
the branch rules and distinct from both the agent and daemon PR authors.

Automatic approval runs on a GitHub merge-queue branch with stale-review
dismissal, at least one required check, success on every required check,
and clear blocking Commands. The landing
watcher leaves custom `premerge_checks` to the operator path. Any checks needed
for unattended landing must run as required GitHub checks.

The approval records the class and full head SHA. Every new head needs a new
classification and approval, and GitHub runs the merge-group checks before landing.
## Agent review

`reviewer: agent` makes the worker the PR's reviewer. The default, `human`,
keeps today's review. The agent-review keys need no `mode`. Without a `mode`,
the legacy landing rules still apply.

```yaml
merge_policy:
  review_policy:
    reviewer: agent
    agent_review_fix_up_to_priority: 2
    always_human_paths: [".github/**", "docs/security/**", "src/priv/github_guard/**"]
```

- Before each `ci-wait` or `human-review` handoff, the worker runs
  `ce-code-review` on its final head. It fixes real findings in the top
  `agent_review_fix_up_to_priority` levels (default `2`, an integer of 1 or
  more). It lists lower findings and nits without fixing them.
- The worker posts the findings as a PR review comment whose first line is
  `Agent review at <full-head-SHA>`. The PR body carries an `## Agent review`
  block with `Reviewed head: <full-head-SHA>`.
- `aiur_set_ticket_state` requires both review records to name the PR head.
  In the Aiur repository, it also requires a passing [`aiur pre-pr` result](/reference/cli-development)
  with `PASS lint-guards` for that head. Aiur marks eligible draft PRs ready
  before changing the ticket state and pins auto-merge to the checked head.
  If GitHub cannot confirm that the draft is ready on that head, the handoff
  returns a retry message. A handoff to human review with an outside blocker
  keeps the PR in draft.
  If Aiur cannot verify the PR head, changed paths, or reviews, the handoff
  returns a retry message before changing the ticket state. GitHub's required
  CI gate still runs lint on the merge group. If GitHub's shared budget holds
  a native auto-merge arm, Aiur schedules one retry for that head after the reset. The landing
  watcher checks the current review and lint evidence again before retrying.
- A push that changes the contribution of an armed or queued PR dequeues it,
  disarms auto-merge, and moves a waiting ticket to rework with a delta-review
  request.
- In the Aiur repository, pushing past the reviewed head disarms auto-merge.
  Run `aiur pre-pr` and post a fresh agent review for the new head before
  handing off again. Other repositories carry the review forward when the
  contribution remains identical. An edit to `Reviewed head:` alone never
  substitutes for a review comment. The landing watcher returns a waiting
  ticket to rework and posts one delta-review request per pushed head when
  it finds stale agent review evidence on a disarmed PR. This evidence check
  leaves queued PRs and current human approvals alone. If GitHub leaves comment delivery
  uncertain, the ticket stays in rework and the watcher avoids reposting.
- Aiur does not arm a PR that changes a path matching `always_human_paths`.
  It also does not arm a PR with a CHANGES_REQUESTED review at the current head.
  A later CHANGES_REQUESTED review from a trusted account or a
  `tracker.github.human_mergers` login dequeues the PR and disarms auto-merge.
- The default `always_human_paths` list is `.github/**`, `.claude/**`,
  `.codex/**`, `**/.env*`, `**/AGENTS.md`, `**/CLAUDE.md`, `**/skills/**`,
  `scripts/*merge*`, `src/priv/github_guard/**`,
  `src/lib/aiur/agent_runner/*prompt*` and `src/lib/aiur/prompt_builder*`.
  Setting `always_human_paths` replaces the whole default list, so copy the
  defaults you still want into it.
- If Aiur cannot arm auto-merge, it raises the
  `ticket.<id>.agent.attention.agent_review_unarmed` attention.
- Builds older than this key reject it at config load. Deploy before you set it.

`aiur status` lists the repository policy and each ticket override. The
Commands and ticket views show the effective mode, source, and basis.

`on_red: dispatch_fixer` requires `fixer_label` in `full_ci_labels`. Lists reject blank entries; canary and red-fallback minutes must be nonnegative integers. Invalid values name the dotted config path.

For main-watch reruns, give the daemon's fine-grained PAT **Actions: Read and write** on the watched repository. A confirmed PAT permission refusal raises one attention and pauses reruns for 15 minutes. The next eligible rerun after that delay can clear the attention without a restart.

Fixer filing is opt-in: the default `on_red: alert` never files tickets. With
`on_red: dispatch_fixer`, a first-time failure alerts only. Red is confirmed when
the failed run fails again on a rerun attempt, or the next base commit fails the same job.

Confirmed red files a `priority:1`, `complexity:1` ticket with the fixer label.
The body includes run links, classified failures, red/last-green commits,
suspect merges and local reproduction commands. Known flakes alone file no fixer.

Repeated signatures and overlapping test failures update the existing ticket;
a separate ticket requires proven disjoint tests. A persisted creation receipt
per signature and red SHA prevents another ticket after the original is closed.

App-authored fixer tickets carrying the main-watch marker are authorized by this
config while `dispatch_fixer` remains enabled. Under PAT auth (or a shared daemon
and agent identity), tickets instead get `needs-triage` and an Executor attention.

At equal priority, ready fixers take the next free slot first. Max-agents and the same CPU, memory,
state limits and pause gates apply. After five minutes awaiting
first dispatch, `system.main.fixer.stalled` reports the observed hold reason or `unknown`.

Recovery comments on the open ticket without closing it; a missing open PR raises
attention. Fixer PRs require full CI.

Every PR must include a `## Local tests` section with `Policy`, `Tested head`
(the full 40-character pushed SHA), `Base` ref and SHA, `Selection`, and command
bullets such as ``- `mix test test/aiur/foo_test.exs` -> 42 tests, 0 failures``.
Update the section after every push.

For `partial`, cover changed tests, source mirrors, direct callers and deleted-name
references; use the full suite for shared test support, build/dependency/runtime
config or unknown file types. Use the target repository's test-selection tool
(Aiur's Elixir core uses `mix aiur.affected_tests`).

`mix pr_body.check --file <body.md>` validates the template and evidence shape.
CI reads the current PR body and head; stale `Tested head` values fail. Editing
the body reruns `pr body`, and `ci gate` requires its newest run, so a body fix
needs no push.

The worker handback gate checks freshness and reports both SHAs when the
observed `Tested head` differs from the live PR head. Other body lint failures
are reported by CI. Rerun the touched tests at that head before
updating the evidence and handing the ticket back.

An older `Tested head` still passes when it is an ancestor of the head and the
PR's contribution diff is identical, as for approval carry. A merge of the base
alone needs no body edit. The check logs which mode passed.

PRs opened at or before rollout are grandfathered out of the CI body gate.
The cutoff is the first-parent commit that adds `scripts/check-pr-body.py` to
the PR's base branch, so the feature commit date does not activate enforcement.
Before that landing, the CI body gate exempts existing PRs.

Optional `--policy all|partial|none` rejects evidence below that mode, and
`--head <SHA>` rejects stale evidence. Reviewers still compare test selection and
actual results with the diff; shape validation does not prove commands ran or
succeeded.

The AGENTS.md revert check for new tests applies in every local-test mode,
including `none`.

`aiur status` shows `main=unknown` or a color with the completed-run SHA and age.
Example: `main=green sha=abc123 age=180s`. Red includes its full UTC start date and any fixer ticket. Failed polls show `main=unavailable last_known=green sha=abc123 age=180s`; missing metadata stays `unknown`.

A successful merge-queue run on the landed SHA counts as that SHA's result when its push run was cancelled; merge-queue failures never count.

New failure signatures emit `system.main.ci.failed`; known-flake-only failures emit `system.main.ci.flaked`. A later green SHA emits `system.main.ci.failed.resolved`. State and failure history survive daemon restarts.

Actions read permission is required to attribute checks to workflows. Failed or denied reads retain the last known state and emit `system.main.ci.unavailable` once until the next successful observation.

Named workflows must run on every base push. For example, `[ci, "Publish Docker Image"]` works when both run on every push; a path-filtered workflow can leave status on an older SHA. Merge-queue commits without push runs are skipped. The first Actions page must reach back to the oldest commit in the 20-commit window.

Status reports `watcher=running|unavailable|not_running` for base CI and `landing_watcher=...` separately. The landing watcher follows approved heads through CI and queue, reruns failures with a non-PR cause, routes real failures to rework, and counts automatic merge-group requeues by hour. Starting base watching after boot requires a daemon restart.

PR reruns and base refreshes spend the per-head budget (two per head) and share the 4-per-15-minute cap with merge-group requeues; that cap survives restarts. Each action posts its reason on the PR. A PR waiting on the cap appears in `aiur executor-sweep` as `approved_pr_rerun_pending`.

A PR whose failure needs a fresh merge ref (stale merge ref, newer CI change, superseded job) is not rerun. The watcher updates its branch from the base under the same budget and cap, and posts the reason. If the base changed the PR's own files, the ticket goes to rework instead so the worker retests the new head.

A refresh waiting on the cap appears as `approved_pr_refresh_pending`. A head that spent its budget or is backing off is not reclassified.

An armed auto-merge does not hold a failed approved PR, because auto-merge never enqueues a red head; the watcher reruns or refreshes it. When every failed check there is PR-caused, Aiur disables the auto-merge and routes the ticket to rework with the failed jobs named; inherited and unknown failures stay held.

A failed required check beside cancelled runs counts as failed; cancelled runs alone stay a person cancel.

The landing watcher does not queue a PR whose ticket is in `agent:rework`, `agent:in-progress` or `agent:todo` (these win over a review label it still carries), so an Executor dequeue holds until the ticket returns to review.

When an approved PR conflicts with its base, the watcher dequeues it, routes the ticket to `agent:rework`, and comments rebase-only. It removes `agent:paused` only when provenance identifies the approval-pause writer; otherwise it preserves the hold and raises attention. Approval remains for diff review.

### Rebase-only rework priority

A conflict rework with no requested changes dispatches ahead of other ready tickets. One such ticket at a time may start past the CPU admission gate and the concurrency limit. Memory, disk, file-descriptor, quota and machine limits still apply.

The priority ends when a worker starts, review feedback arrives, or the ticket enters rework for another reason. `aiur status` and `aiur agents` show `rebase-only rework` on the row.

## GitHub merge queue

When several PRs target a busy branch, prefer [GitHub merge queue](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/configuring-pull-request-merges/managing-a-merge-queue).
It checks each change with the current base and those ahead of it.

GitHub.com supports public repositories owned by organizations and private repositories in organizations on Enterprise Cloud.

1. Check the rules for the exact target. If the queue is available, ask the repository administrator to confirm the CI setup before requiring it. Keep existing review requirements, including stale approval dismissal when required.
2. Trigger required Actions workflows on `merge_group` as well as `pull_request`. External CI must watch `gh-readonly-queue/<base>`. Verify each required result on the temporary group's SHA.
3. Use the existing [operator command](/reference/cli-operations#pr-merge) on an authorized hosted target. An `ENQUEUED` result confirms entry. Verify each PR on the target before counting it as merged.

GitHub can test A, A+B and A+B+C concurrently. Build concurrency limits parallel group builds. Merge limits control how many tested entries land together. A higher minimum can delay one ready change without saving any builds.

If the queue is unavailable, keep the repository's protected process. A [local queue](#local-merge-queue) has separate requirements. Never run competing landing processes on the same target.

## Local merge queue

For a GitHub repository whose required builds and tests run locally, opt in
with `ci: external` and declare at least one required gate.

```yaml
merge_policy:
  ci: external
  local_queue:
    runner: /opt/aiur/local-ci-runner
    gates:
      build:
        command: ./ci/build
    lanes:
      game:arena:
        arena-tests:
          command: ./ci/test-arena
          requires: ["assets:arena"]
      game:race:
        race-tests:
          command: ./ci/test-race
    publish: /opt/aiur/publish-game
```

- `runner` is an absolute path to an operator-installed executable.
  Aiur passes three arguments in order: `check` or
  `publish`, the path to a fresh Git checkout, and the configured
  command as a single argument. Zero means success. The launcher receives a
  clean environment and supplies toolchains and asset mounts. For `check`,
  it must isolate candidate code from daemon credentials, state, and other
  jobs. Give checks only the asset access they need.
- On Linux hosts with a systemd user manager (version 254 or later) and the
  cgroup v2 memory controller, each gate and publish hook runs in a scope
  capped at 8 GiB total. If the aggregate cap is unavailable, Aiur logs a warning and
  uses `/usr/bin/prlimit` from util-linux to cap each process at 8 GiB
  of virtual memory.
- `gates` is a nonempty map from gate names to `command`
  and optional `requires`. Requirements use the
  `capability:*` and `assets:*` values advertised by
  [gateway placement](./cli-gateways#place-work-by-capability). A host must advertise all requirements for the candidate.
  Advertise an asset only where the launcher can supply it. Existing
  `premerge_checks` also run. Checks use the host build gate.
- `lanes` defaults to an empty map. Each key is an exact PR label
  and each value is a map of additional required gates. No matching label
  uses the default lane. Multiple matches hold the PR. Put checks that must
  run even when a label is missing in `gates`. Keep lane labels
  under maintainer control. Different lanes can test concurrently, and a
  base change invalidates results for the previous base.
- `publish` is optional. Aiur records the job before updating the
  base and starts a separate worker once the candidate is reachable from the
  base. The launcher receives a fresh checkout of the landed commit and
  supplies any publishing credentials. Failed publishes retry and may run
  again after a crash. Make the hook idempotent by commit SHA and prevent
  older commits from overwriting a newer release when gateways publish to
  the same destination.

An eligible running daemon applies config reloads on its next queue poll.
The daemon checks the effective review policy and blocking Commands before
testing and again before landing.

With review off, run the worker and its gates on a gateway that can read
the worker's exact-head handoff record. Assign the same asset requirements
to the ticket and its gate when that record is host-local.

Each lane attempt has 30 minutes total, including Git operations, checks and
retries. A gate runs at most three times, subject to the configured CI recovery
limit. A persistent gate failure holds that candidate until the head, base or
gate plan changes.

Other holds wait five minutes before retrying the same candidate.
A poll starts at most four candidate attempts across free lanes,
and each live PR admission read allows up to 16 requests. The separate
publish run has its own 30-minute timeout.

The daemon fast-forwards the base to the tested two-parent commit using an
exact-base Git lease. The base must allow that direct update. The queue holds
if GitHub requires hosted checks or a GitHub merge queue.

Restrict base writes
to the trusted merge identity, disable GitHub auto-merge, and disable existing
merge watchers before enabling the local queue. Keep GitHub branch protections in
force for the daemon's credential. The standalone `aiur pr merge`
command refuses while this mode is enabled.

To migrate from host scripts, move each required check into `gates`
or `lanes` and move the publish-only step into `publish`.
Install the launcher and advertise assets on their eligible hosts. Confirm a
failing check holds a test PR and a passing check lands and publishes before
retiring the old launch and batch jobs.

## Required evidence at handoff

A ticket with a configured label cannot enter `human-review` until each named
item passes; the refusal says what is missing and where. A plain `name` is a
report at `.aiur/evidence/<name>.json` with `"pass": true`. `check:<name>` is a
PR check that concluded `success` at the PR head.

Only an operator can waive an item, by labelling the ticket
`evidence-waived:<item>`.

```yaml
gates:
  handoff:
    required_evidence:
      role:design: ["parity-report", "check:design-parity"]
```

| Key | Type | Default | Controls | <!-- generated-reference:config-gates-00 -->
| --- | --- | --- | --- |
| `gates.handoff.required_evidence` | object | `{}` | Maps a ticket label to evidence items a ticket carrying it must show before human-review. `name` is a JSON report at `.aiur/evidence/<name>.json` in the workspace with `pass: true`; `check:<name>` is a PR check run that concluded `success` at the PR head. Only an `evidence-waived:<item>` label (applied by an operator) waives an item. |
