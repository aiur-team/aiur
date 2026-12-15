# Operator experience and workarounds (evidence)

Read-only research, 2026-12-15. Sources: the Executor tool directory
(`~/.aiur/repo/aiur-team/aiur/executor/`), helper scripts in `~/.local/bin` and
systemd user units, the operator's Claude memory notes (139 files), the PC
Executor session of 2026-12-15 (02:44Z–12:56Z, about 10 hours), the PC handoff
of 2026-12-15 and the long-running `executor/handoff.md` (653 lines,
2026-10-22 to 2026-11-06). Dates are file mtimes unless an incident date is in
the text.

## Summary

- **52 workaround scripts and 12 systemd units around the daemon.** There are 36
  in `executor/tools`, 13 Khala-run relays and launchers, 2 in `~/.local/bin`
  (`aiur-pc`, `pc-game-guard.sh`) and 1 message-document listener. Most of them
  wrap `gh` to do things the daemon should do: approve, arm auto-merge, rerun
  CI, update branches, repair labels and re-arm watchers.
- **Workers now run outside aiur.** Since 2026-12-11 the operator runs coding
  workers with `tools/codex-agent.sh` (`codex exec` directly). That gives 108
  direct Codex runs in 4 days (12-11..12-15), with hand-written prompts (111
  files in `executor/prompts/`) and a 15-line rules file that re-implements
  claim, identity and PR conventions. In the 12-15 session the PC aiur daemon
  was stopped, and all OGM work ran this way. OGM merging ran through "NUC's own
  scripts" (three overlapping merge scripts), not through aiur's merge
  features.
- **Hand reviews are the main recurring cost.** There are 327 hand-written
  approval bodies and 128 request-changes bodies in `executor/tools/*.md`
  (Oct–Nov). Eight memory lessons are about approvals being lost or made stale
  (push after approval, stale merge ref, dequeue semantics, identity split).
- **97 of the 139 memory notes are about running aiur.** The largest groups
  are merge/CI/approval mechanics (24), restart/build/deploy lifecycle (16),
  the label state machine and dispatch (12) and wake/attention plumbing (11).
- **Attention plumbing is manual and lossy.** Monitors expire every 30 min and
  must be re-armed. Events in the gap are lost: on 12-02 the fleet fell from
  10/10 to 1/9 while 8 PRs waited for review. The 12-15 session made 49 Monitor
  calls, said "re-arm" 32 times, made 88 Khala sends and 24 Khala reads, and
  received 275 Monitor event notifications.
- **Restarts are expensive and frequent.** One restart costs 20+ min of zero
  dispatch on about 130 tickets (10-06). `handoff.md` logs 17 restart/deploy
  sections in about 10 days, each followed by a "Stream Deck reinstall". A live
  config hot-reload crashed the orchestrator twice on one day (10-10).
- **Guards fight the operator.** In one session, aiur's own hooks refused
  `gh issue create` 3 times and the classifier denied 6 actions. `aiurdev`
  refused to run inside tmux twice. `aiurdev ticket create` filed into the
  wrong repo (OGM #3071), and a bot posted the same "unmergeable by
  construction" comment 30 times on aiur #8605.

## Workaround scripts, grouped by the limitation they work around

Paths are relative to `~/.aiur/repo/aiur-team/aiur/executor/` unless noted.

### A. Workers launched outside aiur (replaces the daemon)

| Script | Date | Purpose | Limitation |
|---|---|---|---|
| `tools/codex-agent.sh` | 12-11 | Runs one `codex exec` worker in the workspace-write sandbox. Prepends a rules file and writes `runs/<name>.last.md`. | Replaces aiur dispatch, workspaces, routing and reporting. 108 runs 12-11..12-15. |
| `tools/ogm-resume.sh` | 12-11 | Resumes a PC OGM Codex worker thread with `.git` writable. | No aiur resume or rework path for these workers. |
| `tools/agent-rules.md`, `ogm-agent-rules.md`, `khala-agent-rules.md` | 12-11/12 | Worker rules: identity token, "lane claim" comment (3 h), code-only scope, PR format, no polling under 60 s. | Re-implements aiur's claim/lease, identity and workflow prompt as prose. |
| `tools/khala-wait.sh` | 12-11 | Waits for one Khala watch event, then exits; the operator re-runs it. | No durable inbox for cross-machine messages. |
| `~/.local/bin/aiur-pc` | 11-21 | Runs `aiurdev` against one of 3 per-repo daemons, using a computed instance key and a fixed PATH. | One daemon per repo; agent CLIs were missing over SSH ("every dispatch exited 127", 11-21). |
| `khala/executor/*.py` (13) | 09-16..09-30 | Wake relays (3), a 15-min audit reminder, hourly retrospective runner, bounded launchers, a restart without build. | Executor wakes and audits are not delivered by the daemon. |
| `message-doc-listener.py` | 09-28 | Wakes the Executor thread when a shared document changes. | Same. |

### B. Approval, merge and merge queue

| Script | Date | Purpose | Limitation |
|---|---|---|---|
| `approve.sh` | 11-01 | Approves and arms auto-merge, but refuses while a real (not cancelled) check failure exists. | No daemon-side "approve when green" rule. |
| `approve-when-green.sh` | 10-20 | Loops until checks pass at a pinned head, then approves. | Same. |
| `merge-now.sh` | 10-21 | Approves and arms auto-merge at a pinned head. It ignores `pr body` and `ci gate` failures. | Approval is tied to a head; body checks block code. |
| `reapprove-merge.sh` | 12-10 | Shows the diff against main, then re-approves after a main merge. | A main merge makes the approval stale. |
| `post-push.sh` | 10-22 | After a push to an approved PR: disarms auto-merge, re-approves if only merges changed. | Workers push onto approved PRs (memory: approved-pr-can-be-reverted). |
| `arm-when-on-main.sh` | 12-12 | Arms auto-merge for stacked PRs once their base is `main` and the head matches. | No stacked-PR support. |
| `rearm-when-dropped.sh` | 10-24 | Waits until GitHub drops a PR from the queue, then re-arms (never dequeues). | Merge-queue drops are not handled. |
| `refresh-wave.sh` | 10-22 | Merges main into approved PRs that went red on stale infra, then re-approves, 3–4 per wave. | Stale merge refs; CI saturation. |
| `update-batch.sh` | 10-23 | Merges main into approved PRs as the agent identity, 4 per 15 min. | A rerun reuses the stale merge ref. |
| `requarantine-7427.sh` | 11-01 | Rebuilds one quarantine row on new main after another PR merges, then re-approves. | Quarantine PRs conflict with each other. |
| `fix-tested-head.sh` | 10-25 | Rewrites the PR body's "Tested head:" line, PATCHes it as the agent, and reruns the `pr body` check. | PR-body check rejects code that is correct (#6143 stopgap). |
| `normalize-local-tests.py` | 11-09 | Rewrites the "Local tests" section of a PR body into the required format. | Same. |
| `ogm-hosted-sweep.sh` | 12-12 | Cancels hosted CI runs for merged or moved PRs. Says "ogm-drain-v3 merges on PC-CI results with --admin". | Merging bypasses branch protection; hosted CI slots are scarce. |
| `tools/approve-*.md` (327), `rc-*.md` (128) | 10–11 | Approval and request-changes review bodies, written by hand. | Every merge needs a hand review by the operator identity. |

### C. CI waiting and reruns

| Script | Date | Purpose | Limitation |
|---|---|---|---|
| `rerunfail.sh` | 10-15 | Reruns failed jobs of the newest run per workflow, capped at 3–4 PRs per 15 min. | No CI retry policy; mass reruns flood runners. |
| `retrigger-batch.sh` | 10-23 | Toggles `ci:retrigger`, 4 PRs per 15 min. | Same. |
| `queuewatch.sh` | 10-21 | One-line loop that watches merge-group failures and merged PRs. | No merge-queue status feed. |
| `feature-share.sh` | 10-21 | Measures the share of merges that are feature work against test/CI work (baseline 23.5% feature). | Flake and CI work crowds out features. |

### D. Label and ticket-state repair

| Script | Date | Purpose | Limitation |
|---|---|---|---|
| `relabel.sh` | 10-17 | Adds the new `agent:` state first, then removes the old ones. | Remove-then-add strands tickets with zero labels. |
| `orphanfix.sh` | 10-16 | Chooses a state for an orphaned `in-progress` ticket from PR evidence, then relabels it. | Claims are orphaned after crashes or restarts. |
| `file-issue.sh` | 10-24 | Creates an issue, then reads it back and refuses if the title or body differs. | Agents filed wrong bodies (#6076, #6078). |
| `backlog-triage-apply.sh` | 12-03 | Paced one-time triage at 150 writes/h. | Bulk `gh` writes starve the fleet's budget. |
| `incident-triage.py` | 12-08 | Maps each NUC incident kind to an aiur issue in a triage ledger. | No cross-machine incident intake. |
| `clean-closed-workspaces.py` | 12-02 | Deletes workspaces of closed tickets, with safety checks. | No workspace garbage collection. |

### E. Wake and monitor plumbing

| Script | Date | Purpose | Limitation |
|---|---|---|---|
| `wakewatch.sh` (+5 `.bak`) | 10-18..10-28 | Loops `aiurdev executor-wait` and adds new blocking decisions. Has a temporary filter for a noisy alert (#5638). | Monitor expires every 30 min; alerts are noisy. |
| `usagewatch.sh` | 10-22 | One line when an allowance crosses a threshold. Re-armed every 30 min, with a seen-file kept across re-arms. | No allowance alerting in aiur. |

### F. Host load, games and scheduling

| Script | Date | Purpose | Limitation |
|---|---|---|---|
| `game-throttle.sh` | 10-18 | Sets `max-agents` to 4 while a game runs, then back to 16. | No host-aware capacity control. |
| `game-idle-builds.sh` | 10-22 | Puts agent BEAMs on SCHED_IDLE during a game. | Agent builds starve the interactive user. |
| `<user>-game-pause.sh` (+2 `.bak`) | 11-10..11-21 | Pauses aiur globally while another household user plays a Steam game. Pauses 2 daemons. | Same; multi-daemon pause. |
| `~/.local/bin/pc-game-guard.sh` (+3 `.bak`), 30 s timer | 11-27..12-08 | Pauses all aiur work and SIGSTOPs heavy jobs during any game. | Same, generalised. |
| `host-update.sh` + timer | 11-01 | Keeps the global `aiur-claude`, `aiur-cli` and `codex` npm packages on the latest version. | No toolchain lifecycle. |

### G. Scratch and shell safety; measurement one-offs

| Script | Date | Purpose |
|---|---|---|
| `safe-rmtmp.sh` | 10-16 | Deletes only exact `mktemp -d` paths (after a /tmp quota incident and unsafe `rm -rf`). |
| `shot-live.mjs` | 10-18 | Takes Playwright screenshots of the live dashboard to check deploys. |
| `census-6322-collect.sh` / `-analyze.sh` + timer | 10-28 | Copies export-journal records before retention trims them, for one measurement ticket. |

## Operator lessons (memory notes), by pain category

Each line gives a date and the lesson. Notes about games, personal matters,
Netlify, the newsletter and other projects are not counted.

**Merge, CI and approval mechanics (24)**
- 07-31 Agents push as the agent identity; the Executor reviews and merges as
  the operator (identity split).
- 08-09 Never author a PR as the operator: GitHub blocks self-approval, so the
  PR is unmergeable by construction.
- 08-11 A push by the Executor forfeits approval; reopen from the same branch.
- 08-11 CI builds the merge ref; reproduce against `refs/pull/N/merge`.
- 08-23 The commit author is not the PR author. Review against the merge
  target: a sibling merge can delete the test a PR relies on.
- 09-03 Agents cannot wait for CI; the Executor watches CI.
- 09-03 Mass rebases saturate CI: 0 merges for an hour; cap at 3–4 per 15 min.
- 09-10 Strip AI attribution: the merge queue copies trailers into main.
- 10-08 Narrow test runs hide supervision bugs. 10-08/10-21 Approve at review
  time plus `--auto`; `--admin` is refused by the queue rule.
- 10-16 Check group-failure blame on main and on the PR. 10-16 A reopen can
  reuse a stale merge base. 10-16 An approved PR can be reverted by a worker
  push.
- 10-19 `gh pr checks` exit codes hang waiters. 10-20 Force-fetch PR heads.
  10-21 CI log script echo gives false matches.
- 10-22 `--disable-auto` does not dequeue. 10-22 Read red checks before
  approving: 2 approvals withdrawn. 10-23 "Protected branch hook declined"
  means the PR is in the queue.
- 10-24 Two hand dequeues cancelled 15 group runs: 0 merges for 1 h.
  10-25 A red `pr body` right after a push is normal.
- 10-22 Quarantine flakes first; measure feature share. 12-08 Verify the
  merge state before claiming it. 12-09 Main-red tickets are auto-filed;
  duplicates happen.

**Restart, build and deploy lifecycle (16)**
- 07-31 A global pause survives restart. 08-11 Merged code is inert until it
  is rebuilt. 08-14 Restart services (daemon, dashboard, Stream Deck) after
  changes. 08-15 `aiurdev` and `aiur` differ; verify the loaded artifact.
- 08-21 Restart is pre-authorized. 08-23 Protect the operator config from
  agents.
- 09-10 `AIUR_REPO_ROOT` on a consumer repo triggers a rebuild and an `rm -rf`
  of a computed path. 09-10 Stream Deck follows one daemon; repoint it on each
  launch.
- 10-06 A restart costs 20+ min of zero dispatch; batch rebuilds.
  10-09 Do not nice the daemon (workers inherit it). 10-09 An empty agent list
  means a dead daemon.
- 10-10 Config hot-reloads in 1 s: new keys before the new build crashed the
  orchestrator twice. 10-21 Skills load from the main checkout; fast-forward
  it.
- 11-28 Widening a reason tuple crashed the fleet (#8195/#8199). 12-10 Logout
  kills the chats and the daemon.

**Label state machine and dispatch (12)**
- 08-11 Unlabelled tickets are invisible. 08-17 A new ticket must be
  dispatched now. 08-17 Background agents bypass the load governor.
  08-17 There are two agent populations.
- 08-23 Add labels before removing them. 08-23 A zero-label strand and a park
  look identical. 09-03 Park the ticket when taking it over. 09-10 The stale
  `blocked_by` cache holds dependents (RPC drop recipe).
- 10-15 Feature priority is serialized by `blocked_by` chains. 10-16 Pause
  labels hold slots: the fleet starved to 0. 10-28 Removing a stale label
  stranded #2786 and #6622.

**Wake, attention and decisions (11)**
- 07-30 Audit on every wake. 08-09 Record decisions over RPC
  (`DecisionStore.answer`). 08-17/11-30 Enter all operation through
  `/aiur-run`.
- 09-10 A background poll notifies only at exit. 10-07 Follow tickets through
  the wake inbox and re-arm on every resume. 10-10 The wake monitor must include
  `branch.push`.
- 10-21 AskUserQuestion blocks the loop. 10-23 A PR comment does not reach the
  worker; use `aiurdev message`.
- 12-02 Sweep `human-review` on every audit: wakes are lost in the re-arm gap.
  12-11 A muted Khala channel is silent.

**GitHub budget and credentials (5)**
- 08-23 Measure the rate, not the level. 08-24 A silent `gh` timeout looks
  like success. 09-18 Local `mix test` overwrites the real agent token file.
- 09-24 REST `/rate_limit` is stale for GraphQL. 11-30 Bulk closes by a
  subagent drained REST and caused a budget hold.

**Provider allowance and routing (5)**
- 09-26 3 concurrent workflows (about 550 agents) exhausted the shared limit.
  10-22 Codex before Claude. 11-02 Claude budget pause.
- 12-08 Report budgets per account. 12-11/12-15 Run all work as Codex agents
  (outside the daemon).

**Host and shell hazards (12)**
- 07-27 `pkill -f` kills the operator's own shell. 07-30 `cd` hangs.
  08-11 `git commit -m` hangs.
- 10-10 Agents spawn orphaned busy loops (load 132). 10-17 Isolated HOME breaks
  mise. 10-17 Avoid approval prompts. 10-17 Safe delete of scratch only.
- 10-19 /tmp quota kills Bash. 10-19 Never touch X11 sockets. 10-19/11-10 Game
  throttle service. 11-25 Freeze heavy jobs during games. 12-11 zsh colon
  modifier.

**Multi-machine coordination (7)**
- 09-18 Khala fixer loop. 10-22 Two-instance NUC lane and hub-file ownership.
  10-22 Push after each meta. 11-06 Multi-machine scope.
- 11-26 Directives from the NUC Claude are authorized. 12-02 Gateways intent.
  12-08 NUC incident triage loop.

**Executor discipline (process cost, 5 shown)**
- 10-15 Kevin: "build aiur in such a way that it's not on you anymore". Every
  slip becomes a ticket under epic #4588 (Aiur runs without Executor
  babysitting).
- 10-16 Executor tools must be durable (/tmp dies on reboot). 10-24 Verify
  ticket bodies filed by agents. 12-02 Fix the root, not the instance.
  08-11 The Executor owns end-to-end verification.

## This session's struggles (2026-12-15, PC Executor for OGM)

Each item was verified in the transcript
(`~/.claude/projects/-home-everdred-github-everdred-aiur/4a7fa6ce-….jsonl`)
or on GitHub.

1. **No aiur daemon; workers run by hand.** The handoff says: "The PC aiur
   daemon is stopped". Its tools section starts with
   `codex-agent.sh <name> <prompt> <repo> <rules>`. At 03:27 the Executor said:
   "The PC can't read the queue itself because its aiur daemon is stopped". At
   12:53: "no aiur daemon is running on the PC now". Kevin (12:53): "if you are
   using [aiur] … to work on Open Game Maker issues, please stop and just run
   Codex agents natively."
2. **Manual coordination instead of aiur state.** A "freeze" ("no new tickets,
   land your open PRs"), lane claims and "wave" plans were run over Khala #GM:
   88 sends and 24 reads. The worker rules require a "PC lane claim" comment
   and stop a worker if another claim is less than 3 h old. NUC confirmed
   ownership by chat ("so we do not have two writers", 02:46).
3. **Monitors expire.** "The Khala #GM listener expired after 30 minutes, and I
   re-armed it" appears at 03:55, 04:25 and 04:55, and later again. There were
   49 Monitor calls and 17 TaskStops.
4. **Khala tooling failures.** `khala_channel read` returned `not_connected`
   (02:44). "The Khala watcher failed: khala-cli 0.4.28 is not on npm" (02:44).
   "The monitor shell just could not find it" (03:25).
5. **Native messages are unreliable.** "My native message to 'NUC - GM' failed:
   the session is no longer reachable" (03:16). "its native message never
   reached me" (03:12). "delivery to that session isn't confirmed" (06:38).
6. **Wrong-repo ticket (OGM #3071).** `aiurdev ticket create` ran from the PC
   runtime checkout and "created OGM #3071 instead of an aiur ticket". It was
   closed at 09:59:37Z, and it broke the OGM freeze for a few seconds. Cause:
   "the PC runs no aiur daemon for aiur-team/aiur, so `aiur ticket find`
   cannot file there".
7. **aiur's own guards block the operator.** The hook refused `gh issue create`
   3 times: "no dispatch disposition (#1793)" for main-red issues that were
   deliberately unlabelled. It refused once with "use aiur ticket find before
   creating". The classifier denied `aiurdev ticket create` twice (09:08,
   09:09), a worker launch once (03:25), and `merge-now.sh` 3 times on the
   research PR #9058 (12:51–12:52, "Undermining Oversight").
8. **`aiurdev` refuses inside tmux.** "already inside a tmux session ($TMUX is
   set)" at 03:27 and 09:07. Every later call needs `env -u TMUX -C <runtime>`
   (12 uses).
9. **Token scope.** `gh pr edit` failed: "The 'login' field requires one of the
   following scopes: ['read:org']" on the bot token (08:30). The workaround was
   to set bodies through REST.
10. **PR-body check quirks.** Both PRs opened by hand (#3065, #3068) failed the
    `PR body check`. "editing a body does not rerun the check, so I closed and
    reopened the PR". The worker rules' "needs an issue number" made one worker
    stop until the rule was waived (04:56).
11. **Main red and a merge deadlock.** OGM #3052 was merged by the operator
    identity at 03:22:57Z while `required` was failing. That broke 2 browser
    specs. At 04:27 #3059 and #3061 each failed on the other's tests: "nothing
    can merge past red". A rerun was refused: "job … cannot be rerun" until the
    whole run finished.
12. **Merge features unused.** NUC relayed Kevin: "We write code much faster
    than we merge it; stuck for days on an outdated main. I built sophisticated
    merge-queue features into aiur — are we using everything?" The inventory
    (`runs/aiur-merge-inventory.md`) found that OGM sets no merge-queue,
    batching or auto-merge keys. "Merging runs through NUC's own scripts". The
    GitHub merge queue is unavailable on a user-owned repo. The top fix is to
    choose one of "the three overlapping merge scripts" as owner.
13. **Wrong-identity PR, repeated bot comment.** aiur #8605 (retrospective,
    author its-everdred, opened 12-03) is still OPEN. its-applekid posted the
    same "authored by `its-everdred` … cannot be merged by construction"
    comment **30 times** (12-03 to 12-10). The 12-15 session had to
    cherry-pick its content into a new PR (#9058).
14. **Host overload.** "NUC overloaded (load around 165), and on Kevin's order
    its aiur daemons and all browser QA are stopped" (12:14).
15. **Trust prompts block helpers.** "Codex workers can't edit the live Claude
    canvas through /artifact-bridge. Claude has never trusted the
    open-game-maker folders" (05:36). This became a todo item for Kevin.
16. **Workers cannot be messaged.** "A running Codex worker can't receive
    messages, so I'll save the config to a file and restart the inventory
    worker" (06:37). The transcript has 29 worker stop/relaunch/restart
    mentions.

## What a simpler core must make unnecessary

| # | Must become unnecessary | Evidence |
|---|---|---|
| 1 | Running workers outside the orchestrator because the orchestrator is too heavy to keep up | `codex-agent.sh` (108 runs in 4 days), session item 1, Kevin's 12:53 instruction |
| 2 | Prose rules for claims, identity and PR format pasted into every prompt | `*-agent-rules.md`, "lane claim" comments, session items 2 and 10 |
| 3 | Hand approvals and re-approvals after every main merge or push | 455 review bodies, B-group scripts (12), 8+ merge memory notes |
| 4 | Batching and pacing CI reruns by hand | `rerunfail`, `retrigger-batch`, `update-batch`, `refresh-wave`; mass-rebase memory |
| 5 | Repairing label state and orphaned claims | `relabel.sh`, `orphanfix.sh`; 12 label memory notes |
| 6 | Watchers that expire and lose events | `wakewatch`, `usagewatch`, `khala-wait`, re-arm every 30 min; 12-02 fleet 1/9 |
| 7 | Long restarts and live config that can crash the daemon | 20+ min cold poll, 2 config crashes on 10-10, 17 deploy sections in `handoff.md` |
| 8 | One daemon per repo plus per-machine wrappers and instance keys | `aiur-pc`, `AIUR_INSTANCE_KEY`, wrong-repo #3071, "no daemon for aiur-team/aiur" |
| 9 | Hand coordination between machines over chat | 88 Khala sends in 10 h, freeze/waves by message, unreliable native delivery |
| 10 | Guards that block legitimate operator actions with no supported path | #1793 hook refusals, tmux refusal, classifier denials, body-check reopen |
| 11 | Identity traps that make PRs unmergeable, and bots that repeat a comment | #8605 (30 identical comments), executor-never-authors-prs |
| 12 | Merge features that exist but are not used, beside external merge scripts | merge inventory: no keys set, 3 overlapping scripts, `--admin` merges |
| 13 | Host-load control done by game-detection scripts | `game-throttle`, `game-idle-builds`, `pc-game-guard`, NUC load 165 |
