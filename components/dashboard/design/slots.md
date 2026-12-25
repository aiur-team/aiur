# BO-48.1 · Dashboard navigation and slot lifetime

A viewer opens **All work**, selects epic **E**, then feature **F**, then follows an external blocker. Back must restore F with the same filter, scroll position and focused link. Rebuilding F from its ID alone loses that context. Save the entry before leaving it.

## Host contract

```ts
type Scope = {
  actor: string, account: string, project: string, repository: string,
  instance?: string, grantRevision: string
}
type Route = {
  view: string, path: string[], filter: string, scrollTop: number, focus: string
}
type ScopedSnapshotReader = (section: string) =>
  | { state: 'ready' | 'empty', value: unknown, validatedAtMs: number }
  | { state: 'unavailable', reason: string }
type Contribution = {
  id: string, version: string, slot: 'page' | 'panel' | 'action',
  mount(context: {
    root: HTMLElement, scope: Scope, route: Route, generation: number,
    signal: AbortSignal, read: ScopedSnapshotReader, navigate(route: Route): void,
    save(route: Route): void
  }): () => void
}
declare function mountDashboard(input: {
  root: HTMLElement, scope: Scope, slots: Contribution[], route: Route
}): {
  navigate(route: Route): void
  replaceScope(scope: Scope): void
  dispose(): void
} | 'invalidRoute'
```

The host selects compatible contributions from installed local bindings. Validate the view, path, grant and repository against the scoped snapshot before mounting or pushing history. Return `invalidRoute` on an invalid initial route. Reject invalid later navigation in place. Treat path entries as saved references, never executable URLs. A blocker outside the project opens only its authorized summary. Keep restricted targets unavailable.

| Slot | Owner and lifetime |
| --- | --- |
| Page | BO-48 owns the shell, selection and history. BO-58 keeps existing Build Queue boards. Load the BO-40 graph only on selection. Dispose the departing page when switching views. |
| Panel | BO-59 owns the independent ticket dialog. Close or Escape restores focus to the invoking node. A missing panel leaves the board and its selection intact. |
| Action | Use BO-47 controls. Show only installed, current actions allowed by the grant. BO-15 owns the Request Widget and alone writes Commands. A chat reply never answers a Request. |

Give each mounted contribution a new generation, private root and abort signal. On replacement, invalidate the generation first, abort pending work, unsubscribe and run cleanup once. Remove its controls and listeners. Check generation and full scope before accepting imports, paints, navigation or actions, even on A → B → A. Dispose a late mount immediately. Keep one subscription per live slot. Isolate an import failure in its slot and offer local retry without resetting neighboring views.

On `replaceScope`, retire all old mounts, clear restricted content, history and pending actions, then open the new project's authorized default. A grant change counts as a scope change. Final `dispose()` is idempotent and leaves no active callbacks.

## Interaction baseline

Preserve the [V0 dashboard shell and Build controls](../../../docs/research/2026-12-15-aiur-v1-component-review/implementation/launch/V0-REUSE.md#dashboard). Both `/` and `/build` open Build. Keep the top bar, health notices, usage strip, settings, recovery and toolbar. Preserve the desktop rail at 188 px expanded and 60 px collapsed. Through 960 px use bottom navigation and keep wide reviews inside the board scroller. Keep Timeline first, lazy Build Order, List, Gantt and Kanban. Preserve filters across drill-down.

Use the same history for keyboard activation, taps and browser Back. Push one entry per selection. A contribution calls `save` with its current filter, scroll and focus when they change and before it navigates. `save` replaces the current entry and never pushes. Ignore it from a retired generation. On Back, pop once without pushing a replacement, render the saved view, restore scroll and return focus without scrolling. If the target disappeared, focus the nearest surviving heading and explain the change.

## Saved replay · simulated peers

The following JSON is a local fixture. Each entry inherits the enclosing scope and snapshot revision. The last entry represents a blocker summary already present in that snapshot.

```json
{
  "scope": {"actor":"viewer","account":"studio","project":"game","repository":"studio/game","instance":"local","grantRevision":"g3"},
  "revision":"snapshot-12",
  "history":[
    {"view":"Build Order","path":[],"filter":"open","scrollTop":0,"focus":"epic-E"},
    {"view":"Build Order","path":["E"],"filter":"open","scrollTop":80,"focus":"feature-F"},
    {"view":"Build Order","path":["E","F"],"filter":"open","scrollTop":240,"focus":"blocker-X"},
    {"view":"Build Order","path":["E","F","external/X"],"filter":"open","scrollTop":0,"focus":"summary-X"}
  ],
  "sections":[
    {"id":"board","state":"ready","value":"snapshot-12","validatedAtMs":1000},
    {"id":"history","state":"empty","value":[],"validatedAtMs":1000},
    {"id":"images","state":"unavailable","reason":"not in snapshot"}
  ],
  "initiatives":[
    {"id":"art","machineWeight":3,"accountAlias":"primary","weeklyRemainingPercent":62},
    {"id":"sound","machineWeight":1,"accountAlias":"backup","weeklyRemainingPercent":null}
  ],
  "rows":[
    {"ticket":"issue/7","alias":"primary","provider":"local"},
    {"ticket":"issue/7","alias":"backup","provider":"local"},
    {"ticket":"issue/8","alias":"backup","provider":null}
  ],
  "actions":[
    {"id":"inspect","installed":true,"current":true},
    {"id":"old-route","installed":true,"current":false},
    {"id":"absent","installed":false,"current":true}
  ],
  "exports":[
    {"board":"/boards/A","revision":6,"export":"/boards/A/6/desktop"},
    {"board":"/boards/A","revision":7,"export":"/boards/A/7/desktop"},
    {"board":"/boards/B","revision":6,"export":"/boards/B/6/phone"}
  ],
  "approved":{"board":"/boards/A","revision":6,"export":"/boards/A/6/desktop"}
}
```

1. Compare a direct mount of history entry 2 (zero-based) with Back from entry 3. Expect the same F selection, open filter, 240 px offset and blocker link focus. Repeat with the Request Widget missing, broken and restored. A late result from the old F mount must have no effect.
2. Keep machine time at **3:1**. Show weekly balances of **62%** and **unknown** independently. Never derive either meter from the other. Count two distinct tickets by scope, kind and native ID across aliases. Show unknown provider for issue 8 and only the inspect action. Display verified capabilities and effective route separately from worker, resumable conversation and chat status.
3. Supply only a local, scope-bound snapshot reader, including for images, history and settings. Show dated evidence with its validation time, confirmed empty sections as empty and unavailable sections with a reason. No polling, provider wake, network fallback, subprocess or queued refresh. Compare zero, one and three viewers through expiry, reconnect and teardown. Require zero additional upstream attempts or deferred jobs.

## Reserved visual decisions

Ship safe defaults. For a reserved or unsafe change, open a Request linking the exact board, revision and export above. Include the affected step and comparison. Require an authorized Command for the current Request revision and scope matching all three fields. Recheck at implementation. Neither elapsed time nor a label establishes approval.

The saved approval matches A/6 desktop only. On A/7 retain the prior receipt as history, show stale proof and hold only the affected visual step. B/6 phone needs its own Request with its own links. Headless fixture work continues. A fresh matching Command releases its step once. If delivery is uncertain, look up the original receipt before retrying. Never replay an answer into another project.
