# Compare a creator's order with the prerequisites

The creator wants 10 first. Its prerequisite 11 comes second. Keep the creator's
order on screen, show the conflict beside it and let the host choose the wording.

## One package

From a trusted V1 checkout with the [Node 24 check tools](../../../TESTING.md#check-a-package),
pack Build Order and run this example in a fresh directory.

```sh
out=$(mktemp -d)
node scripts/packages/pack.mts "$out" group-build-order
(
  cd "$(mktemp -d)" || exit 1
  printf '%s\n' '{"private":true,"type":"module"}' > package.json
  npm install --offline --ignore-scripts --no-audit --no-fund "$out"/*.tgz
  node --input-type=module <<'JS'
import { compareOrder } from '@aiur/group-build-order/compareOrder'
const pin = { project: 'studio', revision: 'r2', grant: 'g1' }
const viewer = { ...pin, readable: ['10', '11'], asOfMs: 100, maxAgeMs: 10 }
const snapshot = { ...pin, observedMs: 90, rows: [
  { id: '11', rank: 2, needs: [], closed: true },
  { id: '10', rank: 1, needs: ['11'] },
] }
console.log(JSON.stringify(compareOrder(snapshot, viewer), null, 2))
JS
)
```

```json
{
  "kind": "compared", "revision": "r2", "observedMs": 90,
  "evidenceObservedMs": null, "stale": false,
  "counts": { "input": 2, "output": 2 },
  "rows": [
    { "id": "10", "rank": 1, "closed": null, "delivery": "unknown" },
    { "id": "11", "rank": 2, "closed": true, "delivery": "unknown" }
  ],
  "conflicts": [{ "ticket": "10", "on": "11", "reason": "prerequisite ranked later" }],
  "holds": [{ "ticket": "10", "on": "11", "reason": "closed without landing evidence" }],
  "waves": [["11"], ["10"]]
}
```

## Show the open prerequisites first

Use the same authorized reading for the operator summary and the detailed view.

```js
import { compareOrder, summarizePrerequisites } from '@aiur/group-build-order/compareOrder'
const result = compareOrder(snapshot, viewer)
const summary = summarizePrerequisites(result)
```

With the example above, **Landing unconfirmed** lists ticket 10 waiting on 11.
If 10 also needs an observed open ticket 12, **Open prerequisite** comes first.
Use each group's `kind` to choose styling and `label` as default text. Keep
the last group of unconfirmed landings quiet and let the operator expand it.
The items follow the dependent tickets' display order, including ties.

| Group | What an item means |
| --- | --- |
| `open` | The prerequisite `on` for `ticket` was observed open and still lacks landing evidence. |
| `stale` | The snapshot or proof expired. `lastObserved` is historical. Current status and delivery are unknown. |
| `unknown` | The prerequisite is in the list but its open or closed state is unknown. |
| `unknown-list` | The host supplied no prerequisite list for this ticket. |
| `outside` | **Prerequisite outside this list** appears once per affected ticket. It gives no target ID, count or reason for absence. |
| `unconfirmed` | The tracker reported closure without verified landing. |

The summary omits empty groups. It preserves `cycle`, `denied` and `invalid`.
Refusals have no groups. Keep the raw comparison for all holds, including
readable missing IDs, and for the cycle, ranks, waves and conflicts. An empty
summary never authorizes work. To roll back the summary, omit the second call
and keep the existing authorized view. Refresh access and time before each
comparison and clear both results on revocation.

## Host responsibilities

- The authorized host supplies the snapshot and reader as stable, JSON-shaped
  values. Use nonnegative safe integers for all times and ages in milliseconds.
  Authorize each read independently. Supply a trusted `OrderReader` with the exact
  project, revision, current access generation (`grant`, a label only) and readable
  IDs. Pass `null` after revocation. A mismatch or unauthorized row returns only
  `{ kind: 'denied' }`. Discard any prior view. Strip private fields before sending
  results to the browser. The function cannot authenticate the host's inputs.
- Map one row per visible ticket. Use opaque string IDs and safe integer ranks.
  Match IDs exactly. For instance, `11` and `team/11` can both appear and
  evidence for one cannot settle the other. Lower ranks come first. Ties keep
  input order. Counts cover only supplied rows.
  Use `needs: []` for known independence and `needs: null` for unknown links.
  A readable missing reference stays named. Restricted links collapse to one
  unnamed hold per ticket. Gaps withhold waves. Duplicate rows are invalid.
- For independent proof, add `evidence: { ...pin, observedMs: 95, landed: ['11'], live: [] }`
  to the snapshot. This removes the hold while preserving the rank conflict.
  Include 11 in `live` as well only with verified deployment. Every proof must
  refer to a supplied row. If either observation exceeds `maxAgeMs`, delivery
  reverts to unknown. Recheck with a current clock and access on each render.
- Adding the reverse link returns `kind: 'cycle'` with the chain 10, 11, 10
  and no waves. Check `holds` even on a cycle. A separate ticket 12 waiting for
  closed, unverified 13 still has a hold. Restricted links remain unnamed.
  Waves describe graph structure only. This comparison grants
  no permission, computes no eligibility and starts no work.

## Which landing counts after a reopening?

Put `11` in `evidence.landed` only when the host has verified the change for
the [current ticket generation](../../group-tickets/src/close.ts) from Ticket Handling.
On GitHub, [Tracker](../../group-tracker/src/github.ts) reports `created` or
the latest reopening event ID when it can establish the generation. Each
reopening clears both landing and deployment evidence for that ticket.
A link, a fresh fetch or a manual close cannot renew old proof.

For GitHub issue `studio/game#11`, the last two rows show alternative outcomes
after the same reopening.

| Host observation | `landed` | `live` | What ticket 10 shows |
| --- | --- | --- | --- |
| PR #21 closed #11. Commit A reached `main` and was deployed. | `['11']` | `['11']` | No hold |
| Event 42 reopened #11. | `[]` | `[]` | Open prerequisite |
| Someone closed #11 manually. PR #21 is still linked. | `[]` | `[]` | Landing unconfirmed |
| PR #22 closed #11 after event 42. Commit B reached `main`. | `['11']` | `[]` | No hold, deployment unknown |

Verify the exact closing PR, its head and the [resulting commit on the target
branch](../../merge-queue/src/observe-landing.ts). Use stable source ordering
to prove the landing followed the latest reopening. Tied timestamps alone
cannot establish that order. If history is incomplete or ambiguous, or the
target differs, leave `11` out of both lists. Build Order trusts the authorized
ID lists. Keep history and verification on the host.

## Pin the build and keep rollback local

Pack only a clean tree (`git status --porcelain` is empty) whose `git rev-parse HEAD`
matches the full reviewed V1 commit. Record that commit and the packer's
`sha512-…` integrity for each approved tarball together. The local version
`0.0.0-local` is shared across builds. Before enabling the comparison, check the
host lockfile's `packages["node_modules/@aiur/group-build-order"].integrity`
against the reviewed digest. Keep the approved tarball and lockfile together for
offline replay with `npm ci --offline --ignore-scripts --no-audit --no-fund`.
Stop on a mismatch.

Start with the host's comparison flag off. To roll back, turn it off again,
clear the cached comparison and render the original view for the current
authorized input without calling the planner. On revocation clear both views
and any cached data, even with the flag off. Reauthorize before re-enabling.

## Replay with Tracker

Run `node scripts/packages/check.mts group-build-order group-tracker` from V1.
To run the [same installed test](../../../scripts/packages/cases/creator-order.handoff.test.mjs)
unchanged outside the checkout, pack both packages together and copy only the test.

```sh
out=$(mktemp -d)
node scripts/packages/pack.mts "$out" group-build-order group-tracker
caller=$(mktemp -d)
cp scripts/packages/cases/creator-order.handoff.test.mjs "$caller/"
(
  cd "$caller" || exit 1
  printf '%s\n' '{"private":true,"type":"module"}' > package.json
  npm install --offline --ignore-scripts --no-audit --no-fund "$out"/*.tgz
  node --test creator-order.handoff.test.mjs
)
```

Expect one passing test. It uses the installed Tracker reader with a synthetic
closed page. Rollback leaves the planner call count at one. Re-enabling restores
the same comparison on call two. Revocation hides both views. The host,
timestamps, grants and proof are simulated. The test does not exercise real
access, deployment, scheduling or the host's UI.
