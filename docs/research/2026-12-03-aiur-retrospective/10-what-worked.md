# What worked well

**Summary.** aiur shipped a lot. 3,701 PRs merged in about 6.5 months. Throughput was high whenever the merge path was clear. Measurement-led fixes worked quickly. Some disciplines, such as quarantine-first and verifying the running build, cut whole classes of waste.

## Evidence

### Throughput

- 3,701 merged PRs and 3,475 issues closed as completed, May to early December (GH).
- October: 1,825 merged PRs in one month (GH).
- Best logged window: 10-11, 57 merges from 00:52Z to 08:40Z, about 7 per hour, after the fleet was paused and 17 redundant CI runs were cancelled (META/20261011T0140Z-hourly.md to META/20261011T0840Z-hourly.md).
- 10-26: #6250 restored approved-PR merging; 30 merges landed in about 8 h (META/20261026T0425Z-meta.md).
- Recent steady rate: 42, 51 and 54 commits on main on 11-30, 12-01 and 12-02 (GIT).
- Median time to merge over all merged PRs: 3.5 h (GH).
- Feature milestones closed: MP-E8 on 11-01 (EXE/handoff.md); the quick-fix backlog and the archon code on 09-11 (META/20260911T023131Z-quickfix-backlog-cleared-archon-code-complete.md).

### Fixes driven by measurement

- The 08-21 GraphQL burn was measured, attributed (App credential, poll pipes) and fixed within about one day (META/20260822T083000Z-burn-solved-app-credentials.md).
- #8456 cut `blocked_by` REST calls by 78% after it was deployed on 12-02 (MEM, 12-02 deploy note).
- Hourly meta-checks with a named bottleneck made the cost of each failure visible. Most numbers in this retrospective exist only because of them.

### Automation that removed manual steps

- Landing watcher #4470 (deployed 10-15).
- ConflictUpdate #6088: the daemon updates conflicting approved PRs. It needed follow-ups, but it removed most hand updates.
- Keep the last good config (#3961). Refuse dispatch onto approved PRs (#4684).
- Merge-queue head recovery (#8596) and sweep restore (#8594), from the 12-02 root-cause pass.
- Model-provider fallback: when one provider ran out, work moved to the other (worked on 08-10; Codex-first became standing policy after 10-22).

### Disciplines that paid off

- Quarantine a flake at once and fix it behind feature work, instead of blocking the queue.
- Verify the loaded artifact, not the merge: check what the running process has loaded.
- Batch restarts to limit cold-poll cost.
- Write a dated lesson for each incident (127 notes). This is costly in context, but it stopped many repeats.
- A file-size gate (500 lines per file) and a written style rule (nesting of at most 2 levels, one responsibility per module) in `CONTRIBUTING.md`.
- Low exact duplication: only a few hundred 6-line windows repeat across 3,123 `.ex` files (see [01](01-growth-and-structure.md)).

### Parts that stay small and stable

- The TypeScript Stream Deck package (`packages/streamdeck`, about 13,500 lines) has 59 commits and 21 `bug` issues in its whole life. Its defects stay inside the package and did not stop the fleet.
- The research-then-ticket flow (research docs, specs, build orders) produced clear, reviewable plans, for example `docs/research/2026-11-29-module-boundaries.md`.

## Observations

- Speed was never the problem. Landing, state integrity and supervision were.
- The best hours came when the operator or Executor cut load (paused the fleet, cancelled runs). Less concurrency gave more merges.
