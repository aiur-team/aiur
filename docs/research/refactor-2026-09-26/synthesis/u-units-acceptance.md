# U-units acceptance evidence

The [2026-12-12 recheck](u-units-recheck-2026-12-12.md) records newer
per-member results and outstanding blockers.

[#3499](https://github.com/aiur-team/aiur/issues/3499) remains open until the
U8 and U9 chain below merges and the Executor records the integrated smoke.

This partial audit ran on 2026-12-10 UTC against `main` at
`c91bfa87a1aabaa1d5649893b0a2045de668fc44`. Main push CI run 48496710179
passed at that SHA.

The [plan's Definition of Done](https://github.com/aiur-team/aiur/blob/6732f5f9f448b1857a9643993849635f85321e19/docs/plans/2026-09-29-001-refactor-production-readiness-plan.md#definition-of-done)
(D1 to D8) gives the acceptance criteria. The
[U9-T02 ticket](https://github.com/aiur-team/aiur/issues/3498) owns the
integrated foreground run and the before/after census.

## Member audit

Each closing PR below has a merge commit that is an ancestor of the audit SHA.

| Member | Issue | Closing PR |
| --- | --- | --- |
| U0-T01 | #3255 | #3501 |
| U0-T02 | #3254 | #3311 |
| U0-T03 | #3373 | #3482 |
| U1-T01 | #3303 | #3549 |
| U1-T02 | #3304 | #3546 |
| U1-T03 | #3305 | #3548 |
| U2-T01 | #3306 | #3570 |
| U2-T02 | #3302 | #3545 |
| U2-T03 | #3307 | #3718 |
| U2-T04 | #3277 | #3537 |
| U2-T05 | #3308 | #3571 |
| U3-T01 | #3351 | #3567 |
| U3-T02 | #3412 | #3526 |
| U3-T03 | #3413 | #4078 |
| U4-T01 | #3377 | #3500 |
| U4-T02 | #3378 | #4035 |
| U4-T03 | #3394 | #3524 |
| U5-T01 | #3294 | #3540 |
| U5-T02 | #3295 | #3704 |
| U5-T03 | #3296 | #3543 |
| U5-T04 | #3297 | #3996 |
| U6-T01 | #3274 | #3518 |
| U6-T02 | #3275 | #3542 |
| U6-T03 | #3276 | #3517 |
| U6-T04 | #3278 | #3573 |
| U6-T05 | #3279 | #3535 |
| U7-T01 | #3486 | #4228 |
| U7-T02 | Not filed | None. See D4. |
| U9-T01 | #3496 | #4443 |
| U9-T02 | #3498 (open) | None yet. |
| U9-T03 | #3497 | #3503 |

Of the 31 members, 29 are merged. U9-T02 waits on the U8 chain. U7-T02 was
conditional on an owner decision, and nobody filed it.

The U8 chain is open: [#3416](https://github.com/aiur-team/aiur/issues/3416)
(archive the style plan), [#3446](https://github.com/aiur-team/aiur/issues/3446)
(U8 ledger closeout and universal gate handoff) and
[#3487](https://github.com/aiur-team/aiur/issues/3487) (U8 acceptance).

## File-size census

The census used the gate's own Git blob counter and exemption rules at the
audit SHA. It found 34 UTF-8 text paths above 500 lines.

| Class | Paths |
| --- | ---: |
| Skill or vendor exemption | 26 |
| Generated lockfile | 7 |
| Ordinary residue | 1 |

The one ordinary path is `docs/aiur-style/plan.md` at 787 lines. #3416 owns
it. The U8 report at `26cd9c7ea` had four ordinary paths. Three of them are
now at or below 500 lines.

`bash scripts/test-check-file-size.sh` passed all 68 fixtures. These include
the 500-line pass, the 501-line fail, debt, exemptions and the `--census`
mode. CI runs the ratchet gate in the `pre-handoff` job, and the npm
launcher `bun test` in the layout-release action (U9-T03).

The deployed gate still allows unchanged debt. #3446 hands the universal gate
to U9, so the zero-residue check is not yet required in CI.

## Acceptance criteria

| Criterion | Status | Evidence |
| --- | --- | --- |
| Every member merged | Waits on chain | 29 of 31 merged. U9-T02 is open. U7-T02 is not filed. |
| D1. All units merged; findings dispositioned | Waits on chain | U0 to U7 and U9-T01/T03 are merged. U8 (#3416, #3446, #3487) and U9-T02 are open. The U0 review was signed off at `d7db05bee` ([STATUS](STATUS.md)). |
| D2. Foreground CLI/TUI scenarios on latest main | Waits on chain | U9-T02 owns the multi-agent foreground run. |
| D3. Every text path at most 500 lines; universal gate required | Waits on chain | 1 ordinary residue path (#3416). The ratchet gate passes its 68 fixtures. #3446 owns the universal gate handoff. |
| D4. Feature ledger; cuts leave no dead paths | Partial | [U7-T01 census](u7-census-6c88efd16.md) is merged. `scripts/aiur-test3-phases` has 0 tracked paths. The Linear cut has no owner decision, and its four `src/lib` files remain. |
| D5. Before/after census by area | Waits on chain | The U9-T01 `--census` mode is merged, and its fixtures pass. U9-T02 runs it from the U0-T01 SHA to latest main. |
| D6. Red/green proof per new test; full gates pass | Partial | 26 of 29 closing PRs record a revert check. #3501 and #3311 are evidence records, and #4228 deletes a helper with no new test. Main CI passed at the audit SHA. The integrated gate run is part of U9-T02. |
| D7. Private-source review before promotion | Pass | U0-T01 (#3501) closed the review, and the Executor signed off at the pinned SHA. |
| D8. No dead ends; docs agree with behavior | Waits on chain | U9-T02 checks the integrated release. This audit did not check for dead paths beyond D4. |

## Remaining steps

1. After #3416, #3446 and #3487 merge, U9-T02 (#3498) runs the integrated
   foreground acceptance and the census.
2. Rerun the size census on that main. Confirm zero ordinary residue and that
   CI requires the universal gate.
3. Record an owner decision for the Linear cut (U7-T02), or close it as
   "won't do". U9-T02 counts a "won't do" close as done.
4. Attach the U9-T02 captures and census to #3499, then close it.
5. File any P0/P1 findings against their owning member. Record P2/P3
   findings in the [deferred ledger](../../../build-order/deferred-findings.md).
