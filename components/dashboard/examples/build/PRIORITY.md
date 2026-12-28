# Build queue priority

Choose **List → Priority**. Read the stored order, holds and available counts. A dash means progress is unknown. With edit access, drag a row, tap a move button or press Alt+↑ or Alt+↓. The order changes only after a fresh planning read.

## Host

On the Node host, install `@aiur/build-activity-board` and `@aiur/group-queue`. Use the optional Dashboard entry.

```ts
import { priorityQueue } from '@aiur/dashboard/build-priority-owner'

const priority = priorityQueue({
  current: () => authorizedBuild(),
  now: Date.now,
  store: queueReader,
  writer: operatorWriter,
})
```

- `authorizedBuild()` returns `null` on loss, otherwise `{ stamp, queue, members, editable }` from the authenticated caller. Supply the complete **public** Build stamp and the same queue and admission bindings as Build Activity. Each member needs `id`, `generation` and `work`. Optional public fields are `kind` and `progress: { completed, total }`.
- A flat queue shows one ticket per row. With named groups, each group takes one rank. Tickets outside a group retain their own rank. Use **Tickets** to inspect individual work. A move leaves membership, internal order, holds and allocations intact.
- For named groups, add `groups: { revision, bindings }` to the grant. Pin Queue’s membership revision independently. Each saved admission binds `{ project, work, ref, generation }`. Supply the current tracker `ref` on each member. Only set `completed` from explicit evidence. Missing evidence leaves group progress unknown.
- Build Activity checks the whole authorized project before display filters. A missing or reopened member hides Priority. Clear filters before editing. A shared queue can show the current project, but this host grants moves only across a complete, single-project order.
- Only an explicit `editable: true` and a writer allow a move. The writer must lock the queue and grant together. Keep `current()` safe under that lock. Omit the writer for read-only use.
- Authenticate every request independently. Return only `priority.read()` alongside the matching planning projection. Route a move to `priority.move(input)`. Return its outcome with fresh authorized reads, including after a conflict or missing acknowledgement. Never replay a move against a newer order.

## Browser

```ts
import { buildList } from '@aiur/dashboard/build-list'
import { buildPriority } from '@aiur/dashboard/build-priority'
import '@aiur/dashboard/build-list.css'
import '@aiur/dashboard/build-priority.css'

host.views.List = buildList(host.runs, buildPriority({ read: () => frame.priority }))
```

For editing, add `move` and `refresh` as in [the browser host](priority-host.ts). Stage the returned reads only while the render signal is live. In `refresh`, swap the held frame synchronously. Advance generation on each changed read. Abort the mount on a grant or queue switch. Keep the host subscribed to owner changes even if an edit reply is lost.

## Check offline

Use the [installed viewer setup](README.md#offline-browser-check) with the local Queue package. The [fixture](priority-fixture.mts) exercises Queue commits and Build Activity projections with local storage and simulated grants. It covers both individual tickets and three named groups of two, five and five tickets. The browser sends a group ID, membership revision and target rank. Queue proposals and work keys stay on the host.

```bash
node --test components/dashboard/examples/build/priority.test.mts
node components/dashboard/examples/build/verify-priority.mjs "$consumer" "$tools"
```
