# Defects, regressions and fix chains

**Summary.** About one third of all merged PRs repair earlier behaviour. That share has not fallen over time. Git reverts are rare; instead, a broken behaviour gets a forward fix, then a "still broken" follow-up. Review rejection rose from near 0% in May-July to 42-49% from October on.

## Evidence

### Defect volume (GH)

- 785 issues carry the `bug` label (18% of all issues). By creation month, May to Dec: 4, 65, 68, 186, 72, 282, 96, 12.
- 491 titles name regression, revert, crash, hang, stuck, strand, unresponsive or timeout (341 issues, 150 PRs). 287 are from October.
- Only 2 PRs are titled "Revert" (#2166, #2176). GIT has 3 revert commits in 4,519. Behavioural reverts appear as defects instead, for example #4631 (a worker dispatched onto an approved, auto-merging PR reverted the approved fix) and #1717 (approved PRs revert to draft and silently leave the merge queue).

### Repair share of merged PRs (GH, title classes)

| Month | Merged PRs | Repair-like titles | Share | Flake titles |
| --- | --- | --- | --- | --- |
| 2026-05 | 39 | 15 | 38% | 1 |
| 2026-06 | 209 | 81 | 39% | 8 |
| 2026-07 | 325 | 79 | 24% | 9 |
| 2026-08 | 499 | 177 | 35% | 13 |
| 2026-09 | 195 | 73 | 37% | 5 |
| 2026-10 | 1,825 | 622 | 34% | 117 |
| 2026-11 | 491 | 134 | 27% | 30 |
| 2026-12 (3 days) | 118 | 37 | 31% | 10 |

The commit-subject view gives a similar band, 22% to 36% per month (GIT). The Executor's stricter "feature share" metric is lower: 12% to 33% of merges were feature work on the days it was measured (see [08](08-executor-interventions.md)).

### Fix chains

- 179 titles use "after #N", "still", "again" or "follow-up" (GH). Examples:
  - #2422, then #2450: the reconciler still routes rework on a sticky reviewDecision, on a second path.
  - #4556, then #4627: `read_pages` still errors at the page cap.
  - #5956, then #6097: the meta visual check still reads a wrong URL.
  - #6979, then #6995: daemon CPU bursts. #7063, then #7088: idle spikes up to 198%.
  - #7139, then #7241: IngestTest still flakes.
  - #6088, then #6154, then #8583 (open): ConflictUpdate crashed, then did not fire.
- On 12-02 the Executor wrote that the day's snags "were not being fixed at the root" (META/20261202T2335Z-root-causes.md).

### Rework and review load (GH)

| Month | Median time to merge | Median commits | Median reviews | PRs with CHANGES_REQUESTED | PRs with >20 commits |
| --- | --- | --- | --- | --- | --- |
| 05 | 1.2 h | 2 | 0 | 5% | 6 |
| 06 | 0.3 h | 1 | 0 | 0% | 3 |
| 07 | 1.4 h | 4 | 0 | 5% | 23 |
| 08 | 4.5 h | 4 | 1 | 22% | 30 |
| 09 | 1.0 h | 2 | 1 | 10% | 6 |
| 10 | 4.4 h | 5 | 2 | 49% | 114 |
| 11 | 4.0 h | 4 | 2 | 42% | 7 |
| 12 | 5.6 h | 3 | 2 | 42% | 5 |

- 467 PRs (11%) closed without merge. May is worst: 113 of 156.
- PRs with the most reviews: #1501 (17 reviews, 8 change requests), #4250 (15, 10), #5506 (15, 7), #5914 (15, 9).
- PRs with the most commits: #1331 (269), #1064 (241), #1972 (200), #5016 (192 commits, 12 reviews).
- 10-18: 40 of 71 open PRs had no review yet; fix PRs took 2 to 5 review rounds (META/20261018T014810Z-hourly.md, META/20261018T104154Z-hourly.md).

### Crash classes that recur

- Changes that widen a shared data shape (for example a reason tuple) crash every consumer that formats it: #8195 and #8199 crash-looped the fleet on 11-28 (MEM/reason-tuple-widening-crashes.md).
- Live config keys that the running build cannot parse crashed the orchestrator twice on 10-10 (MEM/deploy-before-new-config-keys.md).

## Cost

- About 1 in 3 merged PRs is repair work, every month since May.
- Change-request rate up from about 0-5% to 42-49%.
- 467 PRs abandoned.

## Observations

- The repair share is flat, not falling. New code adds defects at about the rate old defects are fixed.
- The rise in change requests matches the start of the Executor's formal review loop in August-October. It shows review catching more, not only that quality fell. Both readings fit the data.
- Fix chains cluster in cross-cutting paths: reconcilers, label writers, CI lifecycle and budget layers. Those are the parts with the most implicit state (see [05](05-gates-labels-and-state.md)).
