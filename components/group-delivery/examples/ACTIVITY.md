# What ran on this ticket?

A ticket can merge quickly and fail its acceptance check. Show the calls, the delivery clock and the product result separately.

## Try a real planner call

From a V1 checkout on Node 24. This uses a fixture with two tickets. No credentials, installs or network.

```bash
node --input-type=module <<'NODE'
import { analyzeOrder } from './components/group-build-order/planner/analyzeOrder.ts'
import { recordOperations } from './components/group-telemetry/examples/invocations.mts'
import { activity, describe } from './components/group-delivery/examples/activity.mts'

const context = { project: 'example', run: 'planning', attempt: 'first', mode: 'fixture' }
const permit = c => Object.entries(context).every(([k, v]) => c[k] === v)
const log = recordOperations(context, permit)
const order = {
  revision: 'one', tickets: [{ id: 'A' }, { id: 'B' }], gates: [],
  edges: [{ from: 'B', to: 'A', kind: 'depends_on' }],
}
const key = 'build-order.analyzeOrder'
const plan = await log.call({ key, via: 'library', trigger: 'agent' },
  () => analyzeOrder(order), r => r.ok ? 'passed' : 'held')
if (!plan.ok || plan.waves[0][0] !== 'A') throw Error('Unexpected plan')
log.note('scheduler.dispatch', 'skipped', 'agent')
const saved = log.snapshot()
const report = saved && activity({
  context, batches: [saved, saved], coverage: 'partial',
  expected: [key, 'scheduler.dispatch', 'runner.start'],
}, permit)
if (report) console.log(describe(report))
NODE
```

Look for **one** planner call despite the duplicate snapshot. Dispatch was explicitly skipped. Runner is unobserved. The delivery outcome is unknown.

## Read a project handoff

| Question | Evidence |
| --- | --- |
| Which calls ran? | Wrap the actual operation with `log.call`. Use a static component and operation name. An installed package or an opened skill is insufficient. |
| When and how? | UTC start time, elapsed milliseconds, trigger and invocation route. Concurrent durations overlap. Never sum them as delivery time. |
| What happened? | `returned` means the function returned. Classify a known result as passed, held or failed. A call with no observed end stays running in this snapshot. |
| Who stepped in? | Mark actual manual work with `log.note`. Mark a known omission as skipped. Missing evidence stays unobserved. |
| Was it faster? | Read creation to merge and request to verification from [the frozen measurement](../src/measure.ts). A merge is insufficient for verification. |
| Did it work? | Supply one independent `delivery/acceptance` flag, version 1, at or after the last delivery milestone. Work awaiting delivery and missing, earlier or disputed checks stay unknown. |

Use a project-authorized caller. Keep the producer’s `run` and `attempt` IDs. Use `live`, `replay` or `fixture` for `mode`. To show delivery, bind `ticket` to the Analytics subject and `target` to the factory target. Check access to both the attempt and the measurement on capture and read. This fixture's local predicate is for its own data only.

Pass the original private snapshots to `activity` with the expected operations. Preserve their epochs and sequences across mirrors. Use `partial` unless all participating callers supplied their complete history. Counts describe observed work. Capture has no persistence by default. The host must preserve any snapshots it needs across a restart.

Supply the receipt from a trusted owner separately from the measurement bytes, scoped to `['factory', project, target]`. Keep snapshots and receipts private. Share only the permitted projection. Never put user text, identifiers, paths or secrets into operation names.

## Compare two tickets

Choose a cohort **before** observing results. Match task type, complexity, operating conditions, follow-up window, expected operations and acceptance criteria. Record manual alternatives on the baseline. Preserve failed, unfinished and unmatched work in the [cohort](../src/measure.ts).

`compare(baseline, current, permit)` returns one descriptive pair, current minus baseline, only for distinct, complete, verified live cases in the same project with known acceptance. A negative time difference means faster verification. A pass followed by a failure is a quality regression. Two failures remain failures. A change after verification needs a new check. One pair cannot establish causation, savings or an individual component's contribution.

```bash
node --test components/group-telemetry/examples/invocations.test.mts components/group-delivery/examples/activity.test.mts
```
