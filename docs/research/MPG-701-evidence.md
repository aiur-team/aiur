# MPG-701 evidence: multi-project, multi-gateway MVP

**Status: not run live.** On 2026-12-10, the PC-only checks ran from the PC at main `c91bfa87a1`, against the
PC daemon at `56c7bbea9f`. That daemon is globally paused on purpose, so no ticket was dispatched. The NUC was not
reachable from this session, so no NUC command ran. A test passes here only when its own criterion was observed live.

Runbook: [`MPG-701.md`](MPG-701.md). Detail for the shared tests: [`MPG-109-evidence.md`](MPG-109-evidence.md) (A1,
A5, A6) and [`multi-gateway/evidence/MPG-210-live-run.md`](multi-gateway/evidence/MPG-210-live-run.md) (G1-G10).

## Preconditions

| Precondition | State on 2026-12-10 |
| --- | --- |
| Both gateways on the same build | PC is at `56c7bbea9f`, 6 commits behind main. The NUC build is unknown. |
| `instance.ownership: github` on both | Set on the PC. The NUC value is unknown, and no ownership ref names the NUC (19 of 19 refs are the PC's). |
| NUC registered on the PC | No. The PC registry has only a self entry, `pc`. The NUC entry is a comment. |
| Shared store | None. `AIUR_LEASE_DATABASE_URL` is unset on the PC. |
| Second project on the PC | None. `~/.aiur/machine` has no `projects:`, and `aiur status --json` reports `"projects": []`. |
| Fleet dispatching | No. PC is globally paused (`set by CLI pause, at 2026-12-09T14:06:42Z`). |

## Results

| Test | Result | Evidence or blocker |
| --- | --- | --- |
| A1 | NOT RUN | Needs both gateways dispatching for 30 minutes. |
| A2 | NOT RUN | Needs a second project in `~/.aiur/machine` and a daemon restart. |
| A3, A4 | NOT RUN | Need two projects with ready work. |
| A5, A13, A14 | NOT RUN | Need the NUC and a shared store. |
| A6 | NOT RUN | Needs a NUC-owned ticket. |
| A7 | NOT RUN | Needs a partition between two gateways. |
| A8 | PARTIAL, earlier data | The PC's last `--keep-agents` handoff (2026-12-09T00:43Z) reports `adopted=2 fallback=0`, so no agent was lost. It also reports `gap=44836ms`, `adoption=12844ms` and `cold_poll=67558ms`: about 1.1 minutes against the briefing's "20+ minutes" without dispatch. This was not a controlled run under this runbook. |
| A9 | NOT RUN | Needs NUC-to-PC delegation. |
| A10 | NOT RUN | Needs a registered, unreachable peer, plus screenshots. |
| A11, A12 | NOT RUN | `pause --all-gateways` needs a registered peer. Lifting the PC pause is out of scope. |
| G1-G10 | NOT RUN | See the MPG-210 record. G7-live (the unreachable write exits 69 in under 10 s) passed against a loopback endpoint. |
| Manual TUI and dashboard checks | NOT RUN | Need a live unreachable gateway. |

## Defect found

`aiur status --json` prints its JSON object but no exit marker (`src/lib/aiur/agent_control_cli.ex:13-14`). So the
launcher exits 1 with `returned no exit marker`. This breaks the proof runner's `R0-live`, `G3-live` and
`G9-live`, and any script that checks the exit code. Issue #8903, fix #8905.

## What remains

1. Register the NUC on the PC: `aiur gateway invite` on the NUC, then `aiur gateway join` on the PC.
2. Put both gateways on one build with `ownership: github`, and choose whether a shared store is in scope.
3. Resume the PC and the NUC on this repository for the A1 soak.
4. Then run the MPG-701 order, with dashboard confirmations by a signed-in human for G4 and G10.

Steps 1-3 need Kevin or AppleKid. Resume and NUC changes were out of scope for this pass.
