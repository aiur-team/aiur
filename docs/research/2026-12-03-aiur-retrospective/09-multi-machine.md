# Multi-machine operation

**Summary.** A second machine joined in October. The two fleets share one GitHub repo, one API budget and one label space. Coordination rests on label prefixes and a chat channel. The gateway project that should join them is mostly merged but not enabled.

## Evidence

- Two-machine split began on 10-22 (MEM/two-instance-nuc-lane.md).
- GH titles with gateway, NUC, multi-machine or cross-machine: 117 (74 issues, 43 PRs). None before October; Oct 22, Nov 71, Dec 24.
- The `nuc:` label family (20 labels) copies the `agent:` lifecycle. 90 open issues are `nuc:parked`.
- Friction on the first day (10-22): a crossed relabel (META/20261022T062449Z-hourly.md), a near-duplicate quarantine PR caught 6 s before it opened (META/20261022T083345Z-hourly.md), two duplicate quarantine asks (META/20261022T121116Z-hourly.md), shared-literal conflicts between 3 PRs, and an idle second machine while the first held tickets (META/20261022T170440Z-hourly.md, META/20261022T181348Z-hourly.md).
- #6119: merged-PR terminal writes ignored the label prefix; the first machine wrote `agent:done` on the second machine's tickets.
- #5949: one GitHub budget view shared across instances. The budget is shared, so one machine's burst holds the other (see [07](07-github-budget.md)).
- 11-28: a crash-looping build reached both machines (MEM/reason-tuple-widening-crashes.md).
- Status on 12-02 (EXE/reports/2026-12-02-multi-machine-report.md): 89 tickets filed, 86 closed; "about 90% of planned code merged, about 0% enabled in production, 0 of 3 live proofs run". Dedup is off, the machines are not linked, and each machine runs 3 daemons.
- Earlier research: 50 multi-project gateway specs `docs/research/MPG-*.md` (2 to 38 KB each; plan `docs/plans/2026-11-06-multi-project-gateways.md`) and 8 files in `docs/research/multi-gateway/`.

## Cost

- 89 tickets of gateway work with about 0% enabled.
- Duplicate and crossed work on the first day of the split, caught by hand.

## Observations

- A second machine doubled the writers to the same label state without a lock. The bugs in [05](05-gates-labels-and-state.md) became more likely.
- The gateway design is large (dozens of research specs) next to a small, still-unsolved core need: one owner per ticket and one budget.
