# P1 simplify and stabilize (#8614) vs baseline: interim analysis (ticket 8716)

Experiment `2026-12-03-p1_simplify_and_stabilize___8614__vs_baseline`, report mode, **interim**, **post-hoc** (no registration existed and the results were already read).

## Status of this bundle
The `aiur experiments` CLI was unusable from the analyst workspace: installed CLI 0.0.8 has no `experiments`, and the daemon RPC timed out at 10s and 60s. Everything here comes from the frozen copies in `.experiment-input/`. The Executor must run the commands below from the daemon checkout and rerun `stats`, because:

- `engine-result.json` came from the repo's `analytics` `analyze()` over a snapshot I merged from `before.r1.json` and `after.r1.json` (snapshot sha256 `4df4e506...`, not the pinned `c2c8757756ab...` / `f476499829...`). It is advisory, not pinned engine output.
- The spec has no metric kinds. I set duration for `creation_to_final_merge`, binary for `hung_tickets` and count for `no_progress_hours`. Confirm these against the metric pack.
- The events ledger could not be read (`aiur experiments events` needs the daemon). The confounder ledger is **not done**, so no label is final. Treat every row as `confounded` until the ledger exists.
- The report JSON schema was not available, so `preregistration.json` is a best-effort payload and no report JSON is included.

## Power plan (answers dec_5ea6a0f125d5d2df)
Baseline-only, from `before.r1.json` (137 completed `creation_to_final_merge` values): an MDE of 30% needs 148 per cohort (Noether 148, simulated 148); an MDE of 50% needs 46. The after window held 22 completed tickets, far below 148, so this report is interim.

## Interim results (engine labels copied, not upgraded)
| metric | role | n before / after | result | label |
|---|---|---|---|---|
| creation_to_final_merge | primary | 207 / 22 (70 / 3 censored) | stratified log-rank p = 0.0077 (Holm 0.0077); median and effect unavailable | significant, direction no_change; flags underpowered, power_ignores_censoring, standardized_effect_unavailable; add `confounded` |
| no_progress_hours | secondary | 881 / 594 | median 326.0 h to 27.6 h, ratio 0.085, 95% CI [0.082, 0.110], p = 2.1e-99 (BH 4.2e-99) | significant, improved, exploratory; add `confounded` |
| hung_tickets | secondary | 22 / 14 | median 0 to 0.5 | insufficient_data, exploratory |

Summary: the primary shows a difference between the groups but no usable effect size, so I claim nothing about its size or direction. `no_progress_hours` fell sharply, but the windows differ in length (14 days vs about 2), so the comparison is not like for like.

## Threats to validity
- Post-hoc: the registration followed a results read.
- Partial source coverage in both windows (github_source_incomplete, 95 filtered).
- Censoring: 70 of 207 before-window tickets were still open at the snapshot, and 3 of 22 after.
- Unequal windows and n (207 vs 22), and no concurrent control.
- The engine used a single complexity stratum (`single_stratum`), so no balance check was possible.

## Recommendation
Do not act on this report. Rerun `stats` on the pinned snapshots, complete the event ledger, and run the confirmatory analysis at 148 per cohort (about 2026-12-18), or at 46 with a 50% MDE.

## Commands for the Executor (from the daemon checkout)
```
E=2026-12-03-p1_simplify_and_stabilize___8614__vs_baseline
aiur experiments preregister $E --file experiment-analysis/8716-p1-simplify/preregistration.json --json
aiur experiments show $E --json
aiur experiments stats $E --json
aiur experiments events $E --json
# then build the report from references/report-template.md with a full confounder ledger and:
aiur experiments report submit $E --file <report.json> --json
```
Reproduce the advisory engine run: `python3 -I run_engine.py` (paths in the script point at the original workspace; adjust to your checkout).
