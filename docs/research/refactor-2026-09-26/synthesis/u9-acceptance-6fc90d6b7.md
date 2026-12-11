# U9 integrated acceptance — 6fc90d6b7

Ticket: [#3498](https://github.com/aiur-team/aiur/issues/3498) (U9-T02). Census tree: `6fc90d6b72164bbcff37eedd920e00285fbedd6a`, the head of [PR #8900](https://github.com/aiur-team/aiur/pull/8900) on `main` `c91bfa87a1` (2026-12-10).

**Result: census recorded; the acceptance run is not done.** The run must use a release built from `main` after PR #8900 merges. It runs from the Executor repo root, not from an agent workspace.

## Before/after census

U0-T01 `7fe2fca3f` to `6fc90d6b7`, from `python3 scripts/check-file-size.py --census 7fe2fca3ff118fc700e8cfc6f149ceba9d051648 6fc90d6b72164bbcff37eedd920e00285fbedd6a`.

| Area | Base | Head | Added | Removed | Moved |
| --- | ---: | ---: | ---: | ---: | ---: |
| generated/vendor | 13913 | 28777 | 22196 | 7332 | 0 |
| test | 376790 | 693282 | 503336 | 186565 | 744 |
| source | 270335 | 476372 | 301553 | 95087 | 440 |
| docs | 167679 | 249771 | 135396 | 53304 | 0 |
| other | 93528 | 191789 | 140447 | 43425 | 66 |

Ordinary files above 500 lines: 339 at U0-T01, 0 at `6fc90d6b7`. Binary file changes: 506. Added and Removed exclude moved lines.

The [U8 closing note](u8-close-6fc90d6b7.md) splits the same census by release-ledger row. No saving is claimed: the tree grew in every area while the size debt went to zero.

## Acceptance run

Each step needs a capture and the tested `main` SHA.

| Step | What to show | Status |
| --- | --- | --- |
| 1. Build | `aiurdev build`; the `AIUR_BUILD_STAMP` `source_sha` equals `origin/main` and `dirty` is false | Not run |
| 2. Fleet | Foreground `aiurdev --test3` in wrapper tmux with at least two running agents | Not run |
| 3. Chat panes | A Codex and a Claude chat pane, each with a typed Executor message, its delivery and a reply | Not run |
| 4. Controls | Pause and resume one agent with a queued message; Ctrl+C in a pane | Not run |
| 5. Status parity | `aiur status` and `aiur agents` waiting reasons with owner and age equal the dashboard values | Not run |

Record who drove the run (operator or Executor agent). One run covers both operating modes.

## Prerequisites

U9-T01 (#3496, PR #4443) and U9-T03 (#3497, PR #3503) are closed. The U8 gate prerequisite is [#3446](https://github.com/aiur-team/aiur/issues/3446), open on PR #8902. All required CI on the tested `main` must be green.
