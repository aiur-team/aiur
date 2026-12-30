# Check the working order for one project

Use `@aiur/group-queue/coverage` when a host can read the whole project.
The optional entry reads two snapshots. It never edits rank, starts work or sends a notice.

## Supply the facts

- The host checks the login's current right to read **both** sources for this project and queue. Return `null` from `current()` on loss. Pin the queue and tracked-work revisions, grant and expiry across the reads. Rotate the grant on access changes. Use one clock in epoch milliseconds and recheck permission before displaying or forwarding a result.
- For `order()`, use `readQueueGroups` from `@aiur/group-queue/queue` before applying any display filters. Include all project holds at that revision and one independent generation binding for each ordered or held key. Copying today's Tracker generations onto yesterday's order could hide a reopened request.
- For `tracked()`, supply every outstanding work key and generation. Include a stable `membership` token for that key's last entry or removal, or its initial absence. Derive it from the owner's history. A group revision or a new rank for another key would repeat a steady alert.
- For each waiting key give its state, reason and review time (`null` if unscheduled). For eligible work supply the start of uninterrupted eligibility and the last genuine advance (`null` confirms none). Use the owner's history of eligibility and progress. Polls, comments and rank changes never advance those times.
- Stamp each page with the same scope, revisions and grant, its actual observation time in `readMs`, and `complete: true` only after every page and required fact is available. A missing page, uncertain history or inconsistent generation leaves the check incomplete.

## Give Triggers one source

The host registers a check with `sources: ['queue coverage']`. Keep the same project, check, UTC window and run name when recovering a lost reply.

```js
import { readWorkCoverage } from '@aiur/group-queue/coverage'
import { runCheck } from '@aiur/group-triggers/audit'

function scan(request, store, queue, reader, clock) {
  return runCheck(request, store, async () => {
    const result = readWorkCoverage({ project: request.project, queue, fromMs: clock() }, reader)
    return result.kind === 'denied' ? [] : [result.reading]
  })
}
```

An absent source or `items: null` keeps a gap. A complete reading with `items: []` means no current findings. Retry an incomplete run under a fresh name within the deadline. Triggers compares with the last complete result and saves the receipt. It owns that journal.

The authorized caller can show `waits` and `findings` locally. Only opaque episode IDs enter the reading. An omitted key stays one finding until its membership or generation changes. Idle starts at the later of eligibility and actual progress. After a 60-hour hold, the default first idle finding is 48 hours after release. Set a positive `idleMs` to change the interval. A key may be both omitted and idle. Scope any later notice to its finding ID because a change in the whole set may leave other findings unchanged.

## Replay offline

Run `node scripts/packages/check.mts group-queue group-triggers` with the [local toolchain](../../../TESTING.md#check-a-package). The [installed caller](../../../scripts/packages/cases/queue-coverage.handoff.test.mjs) reloads a serialized journal after a lost reply. A lost page, denied read and stale binding never clear the prior findings. Only one changed receipt contains findings. A complete read after restoration and progress records zero.

The example simulates the store, clock, logins and source facts. The host still owes truthful snapshots, durable transactions and any downstream delivery. Live integration and field checks remain with #10235 and #10239.
