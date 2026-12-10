# MPG-109 evidence: two daemons, one repository

**Status: not run.** The three live runs need PC and Nook deployed with `instance.ownership: github` and a shared
Postgres, which an issue workspace cannot do. Nothing below is a result; fill each section from the Executor's run.
Runbook and pass criteria: [`MPG-109.md`](MPG-109.md). Counters: `scripts/acceptance/mpg-109-count-duplicates.sh`
(`bash scripts/acceptance/mpg-109-count-duplicates.test.sh` runs T1-T4).

Per run record: `T0`/`T1`/`T_stop` (UTC), the commands, `rows-*.tsv` line counts, the outputs of `overlaps`,
`same-overlaps`, `refs`, `prs`, the workload table, `aiur ticket owner` samples, verdict. Redact URLs, IPs, token ids,
`gateway_id` values and Postgres URLs. Pass = duplicates 0 by all counts and >= 6 tickets dispatched, >= 2 per gateway.

## PC-only checks, 2026-12-10

Run from the PC at main `c91bfa87a1`, against the PC daemon at `56c7bbea9f` (globally paused on purpose).
The NUC was not reachable from this session; no NUC command ran.

| Check | Result | Evidence |
| --- | --- | --- |
| R0 PC side | PASS (PC only) | PC `.aiur/config` sets `instance.ownership: github`. `AIUR_LEASE_DATABASE_URL` is unset, so the store is `absent` and `aiur status` reports `REPOSITORY LEADER holder=unconfigured`. |
| R0 NUC side, same build | NOT RUN | Needs `aiur status --json` on the NUC. |
| Ownership refs census | PASS (one gateway) | `git ls-remote origin 'refs/aiur/owners/*'`: 19 refs. All 19 name the PC gateway (`orangekid`, `bfro7g…`) at epoch 1, reason `dispatch`. No ref names the NUC, so the NUC has not dispatched this repository with `ownership: github`. |
| `aiur ticket owner` | PASS | `#8807` and `#8805`: `owned`, owner PC, epoch 1, `lease: expired`, liveness `online` (self). `#7666`: `unowned`. |
| `aiur gateway prove ownership --peer pc` | FAIL, as expected | 0/10. No capture exists, because no soak ran. `R0-live` could not complete, because `aiur status --json` exits 1 (defect below). The report is [`multi-gateway/evidence/proof-ownership-2026-12-10T17-41-19.919Z-17857cb9-0c23-45b8-9fdd-6a122e1e7f5e.md`](multi-gateway/evidence/proof-ownership-2026-12-10T17-41-19.919Z-17857cb9-0c23-45b8-9fdd-6a122e1e7f5e.md). |

Two daemons on the PC cannot stand in for A1: the criterion needs 30 minutes of real dispatch, and the PC fleet is
paused on purpose. A second PC daemon would also share the PC's gateway identity and host clock, which hides the
cross-machine faults A5 and A6 exist to catch.

Defect: `aiur status --json` prints the JSON object but no `__AIUR_CONTROL_EXIT__` marker
(`src/lib/aiur/agent_control_cli.ex:13-14`, since #7863). The launcher then prints `returned no exit marker` and exits 1,
locally and through `--gateway`. The proof runner's `R0-live` and `G9-live` need exit 0, so they always fail.
Issue #8903, fix #8905.

## A1: 30-minute simultaneous dispatch (R0, R1, R1b)
Not run. Needs the NUC un-paused on this repository with `ownership: github`, and the PC fleet resumed.

## A5a: shared Postgres stopped mid-soak (R2, R2b)
Not run. No shared Postgres is configured on the PC (`AIUR_LEASE_DATABASE_URL` unset).

## A6: Nook daemon stopped (R3, R3b)
Not run. Needs a NUC-owned ticket; no owner ref names the NUC.

Run the counters' test with `bash scripts/acceptance/mpg-109-count-duplicates.test.sh` (no CI job runs it).
