# Read a confirmed start after losing the host

The original machine and its journal are gone. A second machine has no checkpoint.
If an independent owner can still confirm this attempt started by the requested
cut, show **Start confirmed. Current activity unknown. History incomplete.**

```js
import { resumeWithStart } from '@aiur/run-snapshots/checkpoint'

const query = {
  project: 'game', run: '42', attempt: 'X', asOfMs: 100, maxAgeMs: 5,
  through: 1, schema: 'v2', accessGeneration: 'grant-1',
}
// Example record from the independent owner after authorization.
const confirmation = {
  scope: { project: 'game', run: '42', attempt: 'X' }, startConfirmed: true,
  through: 1, schema: 'v2', accessGeneration: 'grant-1',
}
const answer = await resumeWithStart(query, null, null, confirmation)
```

The confirmation must name the same project, run, attempt, schema, grant
generation and exact cutoff. The host must authenticate the source of that fact.
A label, reservation or queued launch cannot confirm a start. Pass `null` if uncertain.
Without usable evidence the result is `'unavailable'`.

Authorize the viewer before reading any evidence and again before showing
`answer.view`. Drop the result on denial or a changed grant. Never relabel an
old confirmation with a new generation. Keep the journal, transcript and
checkpoint private.

The ordinary [checkpoint reader](../src/checkpoint.ts) still takes precedence.
Supply its source and saved checkpoint as the second and third arguments when
available. A source refusal stands. A usable offline checkpoint stays dated.
Only the empty reader can return `from: 'start only'`. Its `view.started` is
true. Position zero means no journal progress. Coverage is partial, freshness
is unknown, and phase, age, progress, exit, verification and checkpoint are null.
This view grants no right to claim, restart or replace an attempt.

Run `node scripts/packages/check.mts run-snapshots` in a
[prepared checkout](../../../TESTING.md#check-a-package).
The [installed example](../../../scripts/packages/cases/start-only.handoff.test.mjs)
uses Run Telemetry and an in-memory SQLite journal on a worker that exits before
the second reader runs. The independent start record and changing grants are
fixtures. The [BO-32 model](../../../docs/formal/BO-32.mts) checks the rule
separately. Comparing terminal and dashboard clients is still part of #9183.
