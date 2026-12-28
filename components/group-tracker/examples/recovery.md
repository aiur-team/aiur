# Recover a control edit after a lost reply

Use `@aiur/group-tracker/recovery` when a second process might take over. A direct call to `githubTracker().removeControl` remembers an uncertain send only for that adapter's lifetime.

Bind each host's `Desk` to the authenticated account and a current, never reused grant for the provider instance and project. Give both hosts the same durable transaction owner, initialized once with `{ operations: new Map(), pages: [] }`. Its synchronous `transact` must serialize decisions, commit before returning and roll back on throw. Keep the journal private. No remote request runs inside the transaction.

Supply `githubTracker(binding)` or `{ fetchPage: linearTracker(binding) }` through `desk.adapter`. Route upstream reads through the existing allowance owner. Set `guarded.journaled` to `true` only when the destination can atomically check the current permission, grant, ticket incarnation, issue revision and label event in `intent`. Save the receipt with that exact intent and return both from `adapter.receipt(intent)`. A guard that checks only the label event, ordinary GitHub label removal and the read-only Linear adapter can only produce a proposal here.

```ts
import { inspectTarget, updateTarget, recoverUpdate } from '@aiur/group-tracker/recovery'

const seen = await inspectTarget(desk, {
  provider: 'github', instance: 'github.com', project: 'o/r', nativeId: '7', fields: ['title']
})
if (seen.kind === 'ok') {
  const change = { do: 'remove label', label: 'aiur:paused' } as const
  await updateTarget(desk, seen, change, operationKey)
}

// On another host, use the original operation key even if the first host never returned.
const result = await recoverUpdate(secondDesk, operationKey)
```

Only `changed` confirms this write. A later label event without a matching receipt gives `moved`. If evidence is missing, keep the key and check again. Recovery never resends the edit. A replacement grant cannot retrieve the original result or bypass an unresolved send.

## Show a saved page

An authorized reader calls `savePage(desk, { ...viewer, grant, snapshot, number: 1, observedAtMs, rows, more })` with the original observation time and rows from the same account, provider, instance and project. Use one immutable snapshot ID across its pages. Pass the same four scope fields to `viewPage(desk, viewer)`, then its opaque `next` value as the third argument for a continuation. The Dashboard needs only local account, grant and transaction bindings. Missing pages stay unavailable with zero provider calls.

Run `node --test components/group-tracker/test/intake-consumer.test.mts` from the repository on Node 24. The fixture uses fresh adapters, injected replies and a disposable SQLite file on one machine. The lost-reply control counts two sends with separate direct adapters and one through the shared journal. No live tracker changes are made.
