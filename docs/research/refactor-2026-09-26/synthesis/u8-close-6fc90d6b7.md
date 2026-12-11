# U8 ledger close — 6fc90d6b7

Recount tree: `6fc90d6b72164bbcff37eedd920e00285fbedd6a`, the head of [PR #8900](https://github.com/aiur-team/aiur/pull/8900) on `main` `c91bfa87a1` (2026-12-10).
PR #8900 archives `docs/aiur-style/plan.md`, the last ordinary path above 500 lines.
Ticket: [#3446](https://github.com/aiur-team/aiur/issues/3446). No saving is claimed; this note records counts.

## Result

Zero ordinary tracked text paths are above 500 lines; the gate's census agrees.

| Class at `6fc90d6b7` | Paths above 500 |
| --- | ---: |
| Skill mounts and vendored paths (`line_count_exempt`) | 26 |
| Listed generated lockfiles (#8480, PR #8494; regeneration verified by the gate) | 7 |
| Ordinary | 0 |

Residue list: none. Classes (b) and (c) of the ticket are empty. The earlier residue tickets #6277, #6278, #6279, #6280 and #8479 are closed.

## Release ledger rows

[assignments.csv](u8-release-007/assignments.csv) holds 355 rows from release `465aca643`.

| State at `6fc90d6b7` | Rows |
| --- | ---: |
| Deleted or moved away | 78 |
| At most 500 lines | 255 |
| Above 500, skill or vendor exempt | 19 |
| Above 500, listed lockfile | 3 |
| Above 500, ordinary | 0 |

Five rows spot-checked with `git show 6fc90d6b72164bbcff37eedd920e00285fbedd6a:<path> | wc -l` match the counter.
`dashboard.css` (10,294), `orchestrator_deactivate_test.exs` (7,653), `dashboard_live_test.exs` (6,604) and `elk-worker.min.js` (6,312) are gone; `docs/build-order/build-order.json` is 157 lines (was 7,822).

## Net lines by area

Release `465aca643` to `6fc90d6b7`, from `python3 scripts/check-file-size.py --census 465aca643527ea94a4d0d6d7c178c5d23d2aaf57 6fc90d6b72164bbcff37eedd920e00285fbedd6a`.

| Area | Base | Head | Added | Removed | Moved |
| --- | ---: | ---: | ---: | ---: | ---: |
| generated/vendor | 13160 | 28777 | 22947 | 7330 | 0 |
| test | 352723 | 693282 | 522945 | 182488 | 0 |
| source | 259538 | 476372 | 310355 | 93092 | 440 |
| docs | 164270 | 249771 | 138207 | 52706 | 102 |
| other | 91278 | 191789 | 142740 | 42682 | 24 |

Added and Removed exclude moved lines; Moved lines are credited to the base path's area. The script reports 323 ordinary oversized files at the base and 0 at the head, with 520 binary file changes.

U0-T01 `7fe2fca3f` to `6fc90d6b7`, from `python3 scripts/check-file-size.py --census 7fe2fca3ff118fc700e8cfc6f149ceba9d051648 6fc90d6b72164bbcff37eedd920e00285fbedd6a`.

| Area | Base | Head | Added | Removed | Moved |
| --- | ---: | ---: | ---: | ---: | ---: |
| generated/vendor | 13913 | 28777 | 22196 | 7332 | 0 |
| test | 376790 | 693282 | 503336 | 186565 | 744 |
| source | 270335 | 476372 | 301553 | 95087 | 440 |
| docs | 167679 | 249771 | 135396 | 53304 | 0 |
| other | 93528 | 191789 | 140447 | 43425 | 66 |

The script reports 339 ordinary oversized files at the base and 0 at the head, with 506 binary file changes.

The tree grew in every area while debt went to zero. The program split files and added features at the same time, so the totals are not a measure of removed code.

## Gate checks

The commands below ran on `6fc90d6b72164bbcff37eedd920e00285fbedd6a`.

| Command | Result |
| --- | --- |
| `python3 scripts/check-file-size.py --base origin/main --head 6fc90d6b72164bbcff37eedd920e00285fbedd6a` | exit 0 |
| `bash scripts/test-check-file-size.sh` | 68 PASS, including new 500 and new 501 |

## Per-ticket PRs

The table lists the merged PR that closed each U8 member.

| Ticket | Issue | Disposition | Merged PR |
| --- | --- | --- | --- |
| U8-P00-T01 | #3374 | completed | #4029 |
| U8-P00-T02 | #3446 | open | this note |
| U8-P01-T01 | #3375 | completed | #4033 |
| U8-P01-T02 | #3376 | completed | #4038 |
| U8-P02-T01 | #3379 | completed | #4432 |
| U8-P02-T02 | #3380 | completed | #5036 |
| U8-P03-T01 | #3381 | completed | #4032 |
| U8-P04-T01 | #3382 | completed | #4039 |
| U8-P05-T01 | #3383 | completed | #4043 |
| U8-P06-T01 | #3384 | completed | #4047 |
| U8-P06-T02 | #3385 | completed | #4431 |
| U8-P07-T01 | #3386 | completed | #4044 |
| U8-P07-T02 | #3387 | completed | #4051 |
| U8-P07-T03 | #3388 | completed | #4041 |
| U8-P08-T01 | #3389 | completed | #4040 |
| U8-P08-T02 | #3390 | completed | #4063 |
| U8-P09-T01 | #3391 | completed | #4045 |
| U8-P10-T01 | #3392 | superseded | - |
| U8-P11-T01 | #3393 | completed | #4052 |
| U8-P12-T01 | #3395 | completed | #4062 |
| U8-P12-T02 | #3396 | completed | #4050 |
| U8-P13-T01 | #3397 | completed | #4061 |
| U8-P13-T02 | #3398 | completed | #4230 |
| U8-P14-T01 | #3399 | completed | #4058 |
| U8-P15-T01 | #3400 | completed | #4057 |
| U8-P15-T02 | #3401 | completed | #4056 |
| U8-P16-T01 | #3488 | completed | #4235 |
| U8-P16-T02 | #3402 | completed | #5031 |
| U8-P17-T01 | #3403 | completed | #4053 |
| U8-P18-T01 | #3404 | completed | #4059 |
| U8-P19-T01 | #3405 | completed | #4060 |
| U8-P19-T02 | #3407 | completed | #4069 |
| U8-P20-T01 | #3408 | completed | #4064 |
| U8-P20-T02 | #3409 | superseded | - |
| U8-P21-T01 | #3410 | completed | #4082 |
| U8-P21-T02 | #3411 | completed | #4074 |
| U8-P21-T03 | #3414 | completed | #4435 |
| U8-P22-T01 | #3489 | completed | #5443 |
| U8-P22-T02 | #3490 | completed | #5037 |
| U8-P22-T03 | #3491 | completed | #4231 |
| U8-P22-T04 | #3492 | completed | #5481 |
| U8-P23-T01 | #3493 | completed | #4233 |
| U8-P23-T02 | #3494 | completed | #6268 |
| U8-P24-T01 | #3495 | completed | #6342 |
| U8-P25-T01 | #3415 | completed | #4073 |
| U8-P25-T02 | #3416 | open | #8900 (open) |
| U8-P27-T01 | #3417 | completed | #4065 |
| U8-P28-T01 | #3418 | completed | #4154 |
| U8-P28-T02 | #3419 | completed | #4444 |
| U8-P28-T03 | #3420 | completed | #4440 |
| U8-P28-T04 | #3421 | completed | #5442 |
| U8-P28-T05 | #3422 | completed | #4077 |
| U8-P28-T06 | #3423 | completed | #5032 |
| U8-P29-T01 | #3424 | completed | #4076 |
| U8-P29-T02 | #3425 | completed | #4155 |
| U8-P29-T03 | #3426 | completed | #4218 |
| U8-P29-T04 | #3427 | completed | #4442 |
| U8-P29-T05 | #3428 | completed | #4173 |
| U8-P29-T06 | #3429 | completed | #4164 |
| U8-P30-T01 | #3431 | completed | #6260 |
| U8-P31-T01 | #3432 | completed | #4172 |
| U8-P31-T02 | #3433 | completed | #4167 |
| U8-P32-T01 | #3434 | completed | #4161 |
| U8-P33-T01 | #3435 | completed | #4436 |
| U8-P34-T01 | #3436 | completed | #4163 |
| U8-P34-T02 | #3437 | completed | #4171 |
| U8-P35-T01 | #3438 | completed | #4186 |
| U8-P35-T02 | #3439 | completed | #4438 |
| U8-P36-T01 | #3440 | completed | #6435 |
| U8-P36-T02 | #3441 | completed | #4210 |
| U8-P36-T03 | #3442 | completed | #6535 |
| U8-P37-T01 | #3443 | completed | #4209 |
| U8-P37-T02 | #3444 | completed | #4215 |
| U8-P37-T03 | #3445 | completed | #4439 |

#3392 was superseded by the skill and vendor exemption in PR #5297. #3409 was superseded by the docs split in PR #4372.

## Handoff to U9

U9-T02 ([#3498](https://github.com/aiur-team/aiur/issues/3498)) can take the first `main` commit that contains PR #8900.
The census there should match this note. Rerun `python3 scripts/check-file-size.py --census 7fe2fca3ff118fc700e8cfc6f149ceba9d051648 <main>` on that commit before acceptance.
