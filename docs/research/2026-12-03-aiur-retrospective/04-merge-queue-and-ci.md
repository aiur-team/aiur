# Merge queue and CI

**Summary.** Approved code often could not land. The causes were flaky tests, runner starvation, stale merge bases, conflicts between approved PRs, and a merge queue that stalled without an error. The logged zero-merge windows add up to about 18 hours. Up to 40 approved PRs waited at one time. Flakes are the largest single title class in the tracker.

## Evidence

### Zero-merge windows (logged)

| Date | Window | Cause in the log | Source |
| --- | --- | --- | --- |
| 10-10 | 1 h 56 min | runner queue (20-runner cap, about 17 jobs per run) | META/20261010T1640Z-hourly.md |
| 10-10 | 35 min | 33 runs queued, 1 running | META/20261010T2240Z-hourly.md |
| 10-21 | 07:40-08:41Z (1 h) | queue | META/20261021T084305Z-hourly.md |
| 10-22 | 12:11-16:51Z (4 h 40 min) | 11 PRs in the queue, 38 approved PRs behind it | META/20261022T170440Z-hourly.md |
| 10-23 | 93 min | 40 approved PRs on a pre-fix main | META/20261023T134321Z-hourly.md |
| 10-24 | queue head waited 4 h 27 min | manual dequeues cancelled 15 group runs | META/20261024T1110Z-hourly.md |
| 12-02 | 17:04-21:00Z (about 4 h) | queue head stuck `AWAITING_CHECKS`, no `merge_group` runs (#8584) | META/20261202T2335Z-root-causes.md |

Sum: about 18 h. This is a lower bound. The phrase "0 merges" appears 31 times in 21 meta logs, and November has no logs.

### Approved but not landing

- 10-10: 32 approved PRs waiting. 10-11: 36 (22 conflicting). 10-22: 38. 10-23: 40, then 35 red. 10-24: the operator noted 34 open PRs in conflict (EXE/handoff.md).
- 12-02: 8 approved PRs went back to rework by hand. The Executor named "approval-to-merge latency" as the bottleneck (META/20261202T2335Z-root-causes.md).
- Time to merge, last 300 merged PRs: median 7.7 h, p90 176 h (7.3 days). Over all 3,701 merged PRs: median 3.5 h, p90 39 h (GH).

### Flakes and quarantine

- 881 issues and PRs mention flake or quarantine in the title (576 issues, 305 PRs). 630 of them are from October (GH).
- 273 titles mention quarantine. Commit titles with "quarantine": Oct 83, Nov 30, Dec (3 days) 8 (GIT).
- 195 commit subjects on main mention flake or quarantine (GIT).
- 9 different flaky tests in one night, 10-08 (META/20261008T133436Z-hourly.md).
- Examples: #4798 flake cluster in merge groups, #7241 IngestTest still flakes after #7139, #7746, #8579.

### Stale bases and conflicts

- #6088 added ConflictUpdate (the daemon runs update-branch on conflicting approved PRs). #6154: it crashed on update-branch. #8583 (open): approved PRs sit CONFLICTING on a stale merge ref and ConflictUpdate did not fire. One fix, two follow-ups, the problem stays open.
- 09-02: 11 rebases at once flooded the runners and caused fake 60 s timeouts (MEM/mass-rebase-saturates-ci.md).
- 10-24: two manual dequeues reset the queue. 0 merges for 1 h (MEM/manual-dequeue-resets-queue.md).
- "Reopen may reuse a stale merge base" and "CI builds the merge ref" are separate Executor lessons (MEM).

### Runner capacity

- On 10-10 and 10-11 the bottleneck was GitHub-hosted runners: a 20-runner cap with about 17 jobs per CI run. Jobs waited 30 min or more (META/20261010T0737Z-hourly.md, META/20261010T1640Z-hourly.md).
- In the last 4 days the alert kind `system.ci.runner_queue` fired 2,891 times, about half of all 6,040 alerts (ALERTS).
- The repo has 23 workflow files under `.github/workflows/`. `ci.yml` changed in 129 commits (GIT).

## Cost

- At least 18 h with zero merges, logged.
- p90 time-to-merge 7.3 days on recent PRs.
- 881 flake or quarantine items, about 10% of the whole tracker.

## Observations

- The merge pipeline is the gate between agent work and value. When it stalls, every other part of the fleet keeps spending tokens on work that cannot land.
- Most fixes added another watcher or recovery path (ConflictUpdate, landing watcher #4470, queue recovery #8596). The failure modes did not go away; each got its own repair loop.
- The test suite is larger than the code it tests (see [01](01-growth-and-structure.md)). A large suite on capped free runners makes every flake expensive.
