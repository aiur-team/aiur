# V1 implementation audit

**16 December 2026 UTC** · [Implementation matrix](REPORT.md) · [Reviewed source](https://github.com/aiur-team/aiur/commit/9fa063c5cc48dc1dc0333765b6e70c56e5f7e7fd) · [Estimate definitions and roadmap](../ROADMAP.md) · [Design decisions](../DECISIONS.md) · [Factory protocol](../BENCHMARK.md)

The four JSON files are one versioned set of findings. Join them by stable BO ID to [plan.json](../plan.json) for the component, public members and integration prerequisites. The [starter inventory](../inventory.json) remains a historical baseline. Its null estimates and research status are superseded by these findings.

| Records | Verification |
| --- | --- |
| [BO-01 to BO-19](01-19.json) | [Execution, claims and workflow fixtures](verification-01-19.md) |
| [BO-20 to BO-39](20-39.json) | [Placement, accounting and fleet checks](verification-20-39.md) |
| [BO-40 to BO-59](40-59.json) | [Interfaces, distribution and dashboard](verification-40-59.md) |
| [BO-60 to BO-78](60-78.json) | [Consumer, device and extension checks](verification-60-78.md) |

Use the [matrix](REPORT.md) directly on V1. Run the [validator and projection](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/website/docs-app/scripts/audit.ts) only from the separate website checkout on `main` with Node 24.

```sh
node --input-type=module -e 'import {assemble} from "./website/docs-app/scripts/audit.ts"; console.log(assemble(".").directory.totals)'
```

Each finding records current scope, independent readiness, delivery channel, current entry point, individual gaps, reuse, proposed strategy, incremental and replacement effort, assumptions, confidence, failure risk and a falsifiable acceptance test. The source paths and line anchors refer to the review commit. A successful fixture is evidence only for what that fixture exercised. Release metadata, a local pack and a clean installation are distinct observations.

Preserve the original worksheet. The [offline benchmark kit](../benchmark/) adds two assignments and a scorer. No participant trials or runtime changes accompanied this audit. The conversation reconstruction in [CONTEXT.md](../CONTEXT.md) is incomplete by definition. Only public, attributable decisions belong here.

## Three offline experiments

- [Runner recovery](run-recovery.md) kills a synthetic caller. Three scenarios recover exit zero. Only the attempt with the promised bytes verifies.
- [Ownership and publication](lease-race.md) separates the winning claim from the right to publish. An unprotected destination accepted the stale worker. The local transaction rejected it and reconciled a lost success response.
- [Request Widget](verification-01-19.md#which-revision-did-the-user-see) rendered the same HTML after a version change. Retain the viewed revision separately from the display.

All three fixtures run offline with Node 24 on Linux. They specify counterexamples for a real provider trial. No live provider or distributed delivery result follows from them.

## Verify the cited revision

Run `node website/docs-app/scripts/audit-evidence.mts` from a checkout with the reviewed commit in Git. This checks the [file line counts](source-lines.json) against Git objects at the exact revision linked from the pages. Shallow builds use the saved counts so removing V0 code later cannot break the historical links. A path or line range check establishes location only. Review the cited behavior before changing a status.

To rebase the evidence, recheck the affected findings, change the revision and review date in [audit.ts](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/website/docs-app/scripts/audit.ts), regenerate with `node website/docs-app/scripts/audit-evidence.mts --write` and run `node website/docs-app/scripts/audit-report.mts --write`. Commit the updated findings, counts and report together.
