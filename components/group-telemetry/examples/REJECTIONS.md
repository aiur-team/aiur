# Inspect a trace after restart

A worker reports four updates and exits successfully. A mirror supplies the missing second update. Another file contains two different versions of update four with the same revision. The import commits. Its reply never arrives.

| Question | Ask | Result |
| --- | --- | --- |
| Did the worker exit? | Runner | Exit 0 |
| Did all four numbers arrive? | Run Snapshots with the producer’s confirmed end | Yes |
| Did the retry reject any new lines? | `importTrace` | 0 |
| Did the original file contain a dispute? | `importSummary` | 1 rejected line |

```ts
import { importSummary } from '@aiur/group-telemetry/import'

const prefix = importSummary({ file, fileEpoch }, db, mayReadWholeFile)
```

Read each approved input in a complete, committed snapshot of its original journal. Deny access if the database would hide rows or mask columns. A hidden join key can make a refusal disappear. The reader checks for missing positions on matched rows, but cannot count rows the store omits.

The host must identify the file and generation, authorize the whole generation on both checks and compare the committed byte offset with its trusted input boundary. Use a new epoch after replacement. A missing page returns `null`. Missing tables, unavailable access or a damaged position can throw. Keep the result unknown in either case.

A positive count means a refused line may still matter. It can be malformed, unattributed or disputed. It does not identify an affected run. Keep that uncertainty until the owner resolves it. A zero count describes only the saved prefix. It cannot establish a producer’s end, exclude missing files or verify delivery. Do not expose file labels or line content to stream readers.

Run the [installed handoff](../../../scripts/packages/cases/progress.test.mjs) from the project root with the offline package toolchain.

```sh
node scripts/packages/check.mts group-telemetry group-runner group-providers run-snapshots
```

The fixture uses SQLite on disk, a simulated producer and synthetic files. It looks up accepted events in the producer’s trusted history. [BO-31](../../../docs/formal/BO-31.mts) checks the evidence rule separately from storage and grants.
