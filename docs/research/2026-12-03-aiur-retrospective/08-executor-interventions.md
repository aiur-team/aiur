# The Executor's manual interventions

**Summary.** aiur does not run itself. A supervising AI session, the Executor, reviews every PR, restarts the daemon, relabels stranded tickets, re-runs CI, dequeues and re-enqueues the merge queue, and throttles the fleet for host load. Its tool folder holds 562 files. On the days it was measured, only 12% to 33% of merges were feature work, against an operator target of 95%.

## Evidence

### Tools the Executor built (EXE/tools/, 562 entries)

| Kind | Count | What it shows |
| --- | --- | --- |
| `approve-*.md` review bodies | 336 | every PR is reviewed by the Executor |
| `rc-*.md` request-changes bodies | 129 | rework rounds driven by hand |
| `issue-*.md` drafts | 30 | defects found by audit, not by the daemon |
| scripts | 27 | recurring workarounds |

The scripts fall into groups: landing (approve, approve-when-green, merge-now), CI and queue repair (update-batch, retrigger-batch, rerunfail, rearm-when-dropped, requarantine), strand repair (orphanfix, relabel), watchers the daemon lacked (queuewatch, wakewatch, usagewatch), host sharing (game throttle and pause), disk (safe-rmtmp, clean-closed-workspaces), and measurement (feature-share, census).

### Lessons the Executor had to learn

- 127 lesson notes in MEM. Most are dated incidents. Examples: "label edits: add before remove", "merged code is inert until rebuilt", "manual dequeue resets the queue", "approved PR can be reverted", "pause labels hold slots", "deploy before new config keys", "Executor bulk gh starves fleet".
- EXE/handoff.md has grown to 137 KB of addenda. 52 more handoffs sit in EXE/handoffs/.
- AGENTS.md is 31.9 KB, and the aiur-run skill changed in 97 commits (GIT).

### Recurring intervention types (META, MEM)

1. Re-run or update-branch approved PRs (12-02: 8 sent back to rework by hand).
2. Dequeue and re-enqueue the merge queue (10-24, 12-02).
3. Relabel stranded tickets and release orphaned claims (10-16: 11 claims after a boot crash).
4. Open quarantine PRs for flakes.
5. Rebuild and restart after merges (15 times in one week, 10-24 to 10-30).
6. Cap or pause the fleet for host load, disk, games and model limits.
7. Review every PR. On 12-02 the fleet fell from 10/10 to 1/9 working while 8 PRs waited on the Executor's review (MEM/sweep-human-review-every-audit.md).

### Self-inflicted incidents

- 08-16: 10 Executor background agents on a loaded fleet froze the host (MEM/background-agents-bypass-load-governor.md).
- 10-16: the Executor paused 24 tickets; their pause labels held all 10 slots for about 1 h (META/20261016T194311Z-slot-starvation.md).
- 10-24: two manual dequeues cancelled 15 merge-group runs (MEM/manual-dequeue-resets-queue.md).
- 10-28: the Executor stranded #2786 and #6622 at zero labels (MEM/read-labels-before-removing.md).
- 11-30: Executor bulk `gh` jobs drained the agent token (MEM/executor-bulk-gh-starves-fleet.md).

### Feature share (share of merges that were feature work)

| When | Window | Share | Source |
| --- | --- | --- | --- |
| 10-22 03:20Z | 24 h | 13 of 71 = 18% | META/20261022T040202Z-hourly.md |
| 10-23 13:43Z | 24 h | 21 of 62 = 33% (20 were test or CI) | META/20261023T134321Z-hourly.md |
| 10-24 07:41Z | 24 h | 17% | EXE/handoff.md |
| 10-24 11:10Z | 3.5 h | 1 of 20 = 5% | META/20261024T1110Z-hourly.md |
| 10-25 16:15Z | 24 h | 12% | META/20261025T161543Z-meta.md |
| 10-26 04:25Z | 24 h | 19 of 86 = 22% | META/20261026T0425Z-meta.md |
| 12-02 23:35Z | 24 h | 10 of 54 = 18% | META/20261202T2335Z-root-causes.md |

On 10-24 the operator asked for 95% feature work. The Executor parked 32 non-feature tickets (EXE/handoff.md). The measured share did not move far.

### Blind spots: status and alerts

- The September research lists "status surfaces lie and alerts are mostly noise" (about 115 citations) and "the Executor discovery path is not running" (about 60) among its top recurring classes. Examples: 68-73% of two wake inboxes was capacity noise; 275 wakes led to 3 actions in one run; 1,529 wakes were never consumed (`~/.aiur/research/refactor-2026-09-26/meta/recurring-issues.md`, classes 4 and 9).
- Today: 6,040 alerts in 4 days, about half of them one kind (`system.ci.runner_queue`, 2,891) (ALERTS). On 12-02 the Executor sweep read PR state from a cache 15 to 69 h old, and the main watcher was down (#8587, #5868). Conflicts reached the Executor only through manual audits.

### Automation epic

- Epic #4588 "Aiur runs without Executor babysitting" exists to turn each slip into daemon automation. On 12-02 it is closed but shows 5 sub-issues from December, 3 still open (#8583, #8585, #8586). The October-era slips are not tracked under it.

## Cost

- 465 hand-written review bodies (336 approvals, 129 change requests).
- Feature share 5% to 33% (typical 18%) against a 95% target.
- Fleet capacity lost while waiting on the Executor (12-02: 10/10 to 1/9).

## Observations

- The Executor is a load-bearing part of the system, not an optional supervisor. Its knowledge lives in 127 notes, 27 scripts and a 137 KB handoff, outside the code.
- Each slip became a new rule for the Executor first and a ticket second. The rule set grows faster than the automation that would retire it.
- The Executor is also a source of incidents. Any design that keeps a human-like supervisor needs the same guards as the fleet: budget, load and label discipline.
