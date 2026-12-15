# Aiur Fleet Autopilot

> Copied on 2026-12-15 from Kevin's Claude artifact of the same name (last updated 2026-11-29) so agents without Claude access can read it. Interactive parts are flattened to text. It is a point-in-time document; check the repo for what has changed since.

*Architecture recommendation · for Kevin · 2026-11-29*

The NUC runs about 1,700 lines of host shell to manage its fleet: merging, rework, dispatch, upgrades, alerts and clean-up. Most lost hours in November came from that glue. This page proposes how aiur takes that job over, as configured features, so the Executor only makes judgment calls.

### Recommendation

- Build one aiur feature area, **Fleet**: eight capabilities, all set in a new `fleet:` block of `.aiur/config`, each off by default and switched on per repo.
- Every capability works the same way: **read the real state, compare it with what should be true, fix the difference, log it**. A missed event heals on the next pass, instead of leaving a ticket stuck for days.
- The Executor keeps judgment (looks, picks, root causes, product calls). Fixed routines move into the daemon, which keeps running when a Claude session compacts or dies.
- **Before Monday's launch: build nothing new.** Today's merged fixes (stuck-loop, slot and crash fixes) already cover the worst launch risks. Start Phase 1 the week after launch, at the 20 % ops share.

## Why: where the hours went

From the NUC's own logs, 11-01 to 11-29. The classes overlap, so the hours do not add up.

| What breaks | Example | Hours lost | Count |
| --- | --- | --- | --- |
| Old code keeps running | A fix merges, but a live loop or release runs older code (aiur 17 days off main) | ~45 h | 18 |
| Agents on finished or blocked tickets | PR merged, ticket still holds a slot; orphaned claims after each restart | ~30 h idle, ~300 ticket-h stuck | 13 |
| Hung or leaked processes | Waiters that never finish, locks held for hours | ~25 h | 19 |
| Duties lost with the Executor's context | Hourly audit, relay and listeners die at compaction or a login switch | ~190 h without an audit | listener died 6× |
| Stalls nobody saw | Prod served no game for ~27 h; you found it first | ~120 h | 13 |

Each past fix landed as one more script or one more rule in CLAUDE.md (52 recovery rules today). The pattern to break is "an event happened, so a script acts once". If that event is missed, the state stays wrong for good.

## The feature set

The NUC's 11 requests fold into eight capabilities. Each card names the requests it covers, what it replaces on the NUC, and what aiur already has to build on.

### Ticket reconciler

*REQUEST 1 · LAUNCH-WEEK*

Every poll, recomputes each ticket's state from facts (PR merged, closed, red or conflicting; issue closed; blockers open; live worker) and fixes labels and claims that disagree.

- **Replaces:** orphan-claim recovery each audit; hand label fixes
- **Builds on:** #8260 merged-PR handoff, #8269 lost-worker slots

### Watchdog and age alerts

*REQUESTS 2 + 9 · LAUNCH-WEEK*

Every aiur-run loop reports a heartbeat. A silent loop restarts once, and a second failure alerts. Alerts fire on symptoms you feel: oldest ready ticket, oldest open question, no merge while work is ready, code behind main. The daemon also heals its own stalls.

- **Replaces:** og-dispatch-watchdog.sh, aiur-ensure-up.sh, hand `set max-agents`
- **Builds on:** monitoring heartbeat, attentions, AIMD envelope

### One Executor inbox and control API

*REQUESTS 3 + 7 · LAUNCH-WEEK*

One inbox on disk with a "handled" state, fed by any local process. A decision sent to a ticket with no running turn starts its next turn. Every control command returns an exit code and JSON, and is safe to retry.

- **Replaces:** decide.sh, og-rework.sh, pc-rework.sh, retry.sh, HS_ATTENTION file
- **Builds on:** executor-wait, #8263 wake spool, Commands

### Lanes: reserved slots and effort floors

*REQUESTS 4 + 5a*

A label can reserve or cap slots (one standing `lane:ops` slot = 20 % of a 5-slot fleet), and can raise the minimum effort, so a ticket with visual references never runs at low effort.

- **Replaces:** the lane feeder timer; hand `slot:voice-review` checks
- **Builds on:** slot accounting, routing, build queues

### Look judge

*REQUEST 5b*

Before a visual ticket opens its PR, a model other than the builder compares the references with the renders, feature by feature, and gives a pass or fail. The verdict goes into the PR.

- **Replaces:** the Executor's first look pass
- **Builds on:** backend routing, LOOK cards

### Merge pipeline

*REQUEST 6*

One merge path with two backends: the GitHub merge queue (as today), or a local queue for repos without hosted CI. The local queue batches PRs, runs your CI command once, bisects a red batch, sends only the guilty PR back, and merges the rest. Hold labels and an after-merge command (for example, publish the games a batch touched).

- **Replaces:** og-batch.sh, og-local-ci.sh, og-merge.sh, automerge.sh
- **Builds on:** landing watcher, merge-now flow

### Release keeper

*REQUEST 8*

Keeps each daemon on main by itself: builds once per commit, waits for that commit's SAFE mark from the soak machine, swaps when not busy, keeps agents, checks health after. Status shows "running vs main".

- **Replaces:** auto-update.sh, aiur-keep-current.sh, the 132-line swap runbook
- **Builds on:** build stamps, `restart --keep-agents`

### Host jobs

*REQUESTS 10 + 11*

Repo-specific host steps (publish, stills, reports) are declared in config and run by aiur from the current release, each with a deadline, a lease, and retries only on known transient errors. State lives in one state folder, never next to the code.

- **Replaces:** host-steps.sh loops, lock and done files, `pgrep -f` lookups
- **Builds on:** `hooks` (today: workspace lifecycle only)

## How you would configure it

One new top-level block. Nothing runs until a repo turns a capability on. The example below is the NUC Open-Games repo; values are proposals, not decided.

```yaml
fleet:
  reconcile:
    mode: report                  # report → act, per rule, after a week of clean reports
    rules: [merged_pr_closes, ci_wait_merged_or_red, orphaned_claim,
            closed_issue_still_active, human_review_without_round]
  watchdog:
    restart_once: true            # a second failure within an hour raises one alert
  ages:                          # symptom alerts; each repeats at most every 6 h
    oldest_ready_ticket: 2h
    oldest_open_command: 1h
    no_merge_while_ready: 3h
    running_behind_main: 60m
    provider_usage_percent: 80
    same_check_failing_builds: 2
  lanes:
    "lane:ops":          { min: 1, max: 1 }   # 20 % of a 5-slot fleet
    "slot:voice-review": { min: 1, max: 1 }
  effort_floor:
    - when: { labels: [role:visual, hold-for-look], body_has_images: true }
      min: medium
  look_judge:
    when: { labels: [role:visual] }
    backend: claude               # must differ from the builder's backend or model
  merge:
    backend: local                # github_queue | local
    local_ci: "pnpm ci:batch"
    batch_size: 4
    hold_labels: [hold-for-look]
    after_merge: publish-games    # a job from fleet.jobs, run after the merge lock is released
  release:
    track: main
    swap_when: safe_mark          # set by the soak machine (the PC today)
    busy_when: [merge_running, job:publish-games]
    keep_agents: true
  jobs:
    publish-games:
      command: ops/executor/publish-touched-games.sh
      deadline: 90m
      retry_on: "(timed out|ECONNRESET|502|504)"
```

## How it shows in the dashboard

One new **Fleet** page, reachable from the nav, built for a two-second check on a phone: is anything stuck, how old is it, and what did the automation fix by itself. Alerts from it also reach the Executor inbox and, when they escalate, your phone.

*Sketch of the proposed Fleet dashboard page. Nav tabs: Build, Commands, Models, **Fleet** (selected), Analytics.*

**Health** (status chips)

- [ok] Daemon on main · 24bcf1e
- [ok] Loops 9/9 heartbeating
- [warn] Release keeper waiting for SAFE · 1 commit behind
- [ok] Merge pipeline idle
- [bad] prod-play check failed on 2 builds

**Ages**

| Row | Value |
| --- | --- |
| Oldest ready ticket | 38 min (ok) |
| Oldest open Command | 1 h 12 min (warn) |
| Since last merge (work ready) | 24 min (ok) |
| Running behind main | 41 min (warn) |
| Codex usage this window | 54 % (ok) |

**Lanes** (each with a full bar)

| Lane | Slots |
| --- | --- |
| lane:ops | 1 / 1 reserved |
| slot:voice-review | 1 / 1 reserved |
| Everything else | 3 / 3 |

**Fixed by itself · last 24 h**

```text
09:14 reconcile.merged_pr_closes · #1520 → done (PR #1562 merged)
08:52 reconcile.orphaned_claim · #1107 claim released, requeued
08:40 watchdog · review-relay restarted (1st failure this hour)
07:03 merge · batch of 3: #1555, #1560 merged; #1564 reworked (red on its own)
06:30 release · swapped to 24bcf1e after SAFE mark, 0 errors after 10 min
```

**Host jobs**

| Job | Status |
| --- | --- |
| publish-games | ok · 12 min ago |
| stills-shell | retrying · 2/3 (warn) |
| prod-freshness | failed 2× (bad) |

Sketch only, with example values. Every row links to its log, and every alert row has a "mark handled" action that clears it in the Executor inbox too.

## What the Executor still decides

The rule: if code can answer from facts, code answers. The Executor is woken only for things that need judgment.

| Aiur does by itself | The Executor decides |
| --- | --- |
| Fix a ticket whose labels disagree with its PR or issue | Whether a merged ticket's work is really complete |
| Restart a dead loop once; alert on the second failure | Root-cause a new kind of failure and file the fix |
| Batch, test, bisect and merge green PRs; return red ones with the failure | Review a PR's design, scope and risk |
| Hold visual PRs; run the look judge | Prepare the LOOK card and relay your verdict |
| Swap to a SAFE main build when the fleet is idle | Decide when a build is SAFE (soak result) and when to roll back |
| Keep reserved lanes filled; raise effort on visual work | Plan what goes into each lane and in what order |
| Retry host jobs on known transient errors | Decide what a permanent job failure means |

**Token effect.** The NUC estimates its two Claude lanes use about 5.5 M fresh tokens a day, mostly waiting and running fixed checks, and that moving those routines into code brings this to about 2 M. That is the NUC's estimate from its own logs, not a measurement. Each phase should state its measured before and after.

## Phasing

### Phase 0 — Now → Monday 09:00 PT

No new aiur work. Launch runs on today's build, which has the stuck-ticket, slot and crash fixes. The NUC keeps its scripts as they are.

### Phase 1 — Launch week, ops lane

Ticket reconciler in report mode, then act mode per rule. Watchdog and age alerts. One Executor inbox with handled state, plus JSON and exit codes on control commands.

*Retires: orphan recovery, the dispatch watchdog, decide/rework wrappers, retry.sh.*

### Phase 2 — Week 2

Lanes (reserved slots, effort floor). Release keeper behind the SAFE mark.

*Retires: the lane feeder, auto-update.sh, aiur-keep-current.sh.*

### Phase 3 — Weeks 3–4

Merge pipeline with the local backend. Host jobs declared in config.

*Retires: og-batch, og-local-ci, og-merge, automerge.sh, host-steps loops.*

### Phase 4 — When visual work needs it

Look judge, with a model other than the builder's.

Each phase ends with the NUC deleting the scripts it replaced and the CLAUDE.md rules they needed. That deletion is the proof the phase worked.

## Open questions, with my recommendations

**1. Should the Fleet controllers run inside the daemon, or as a separate aiur service?**

**Recommend:** Inside the daemon, each as its own supervised process that can crash without taking dispatch down. It is one install, one config and one status, and the data they read is already there.

**2. Should the reconciler fix things by itself from day one?**

**Recommend:** No. Report only for about a week, then switch each rule to act once its reports show no false positives. Every fix it makes is logged and visible on the Fleet page.

**3. Who gets the alerts: the Executor, your phone, or both?**

**Recommend:** The Executor first. Your phone only when the Executor hasn't handled an alert within its window, or when an age is twice its threshold. That keeps your phone for things only you can unblock.

**4. Should aiur upgrade itself without a person in the loop?**

**Recommend:** Yes, but only to a commit another machine soaked and marked SAFE, never while a merge or publish runs, and always keeping agents. That is what you do by hand today, minus the races. No version pinning.

**5. Should the local merge queue live in aiur, or stay in the game repo?**

**Recommend:** In aiur, as a second backend of one merge pipeline. Batching, bisecting and holds are not game-specific. The game-specific part (publishing what a batch touched) stays a command in the repo's config.

**6. Is the look judge worth its cost?**

**Recommend:** Yes, but only on tickets labelled as visual, with a model from another provider. The NUC's bake-off showed models see the defect when asked to list features. The current process just never asks.

**7. Should host jobs use systemd, or be supervised by aiur?**

**Recommend:** Supervised by aiur by default, which works on macOS and in containers, with an optional systemd backend on Linux for jobs that must outlive the daemon.

**8. Should there be an outside-the-host dead-man check (such as Healthchecks.io)?**

**Recommend:** Optional and off by default, because it needs an account. Inside the host, a second watcher checks the first, which covers everything except the whole machine being down.

**9. Where do these settings live when one machine runs several repos?**

**Recommend:** Repo settings (rules, lanes, merge, jobs) in the repo's `.aiur/config`. Machine settings (watchdog, release keeper, machine-wide caps) in `~/.aiur/machine`, like the capacity policy today.

---

Sources: the NUC's request list (`~/ogm-coord/2026-11-29-aiur-fleet-requests.md`) and its research (`docs/research/2026-11-29-ops-root-causes/` on the open-game-maker `research` branch: README, incidents, scripts, external patterns). No tickets have been filed and no code written. This waits on your answers.
