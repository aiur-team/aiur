# Handoff review · 17 December 2026

[Start at V1.md](../../../../../V1.md) · [Pilot](PILOT.md) · [Provider decision](PROVIDER.md) · [Provider routes](PROVIDERS.md) · [Claude App Server](AIUR-CLAUDE.md) · [UI examples](UI-REPLAY.md)

**Ready for a scoped rehearsal.** The owner, dependencies and outcomes are defined for 285 tickets across 78 proposals. Implementation requires a named caller and activation. Feasibility still depends on the operation. No release or live provider recovery has been proven by this review.

[Review one component](../../../../../V1.md#review-one-component) with `node docs/v1.mts review 9061`. Match [the exact unit](../components/BO-01.md#v1-01-a) to the current issue. Check [which files own each operation](SURFACES.md), then consult [alternatives](../../../2026-12-17-reuse-options/guide/01-13.md#bo-01) and [package evidence](../../../2026-12-17-reuse-options/REGISTRY.md#bo-01) only if the choice is open.

## What changed after the handoff rehearsal

| Problem | Correction |
| --- | --- |
| The first archived ticket and the live issue gave different amounts of detail. | [Read the effective brief](../../../../../docs/v1.mts) with the same amendment function as the [publication check](../tools/receipt.mts). The live read on 17 December matched all 285 issue bodies, statuses, assignees, label sets and 383 prerequisite edges. 240 bodies differ from original filing. |
| A reader could interpret “one launch” on #9061 as permission to build or start a provider. | Separate the reservation, simulated admission, provider acceptance, confirmed start and verified delivery. Test zero launches during reservation. |
| A reader preparing #9158 had to hunt for a retention link. | Keep local amendment links and include the read-only V0 reproduction. #9137 has three different supplements. Check all three destinations. |
| The old template mentions an adjacent test even for a skill or an existing test. | The brief and path guard now share one rule. 183 packets permit an adjacent test. The other 102 own one file only. The historical issue receipt stays intact. |
| A working local TypeScript import looked ready for distribution. | The [offline experiment](PILOT.md#packaging-experiment) disproved that assumption. Verify the actual artifact outside the tree. |
| A consumer ticket named no owner of a missing launch operation. | [Test the existing adapter first](PROVIDER.md). If it cannot satisfy the caller, return one specific scope correction. Do not grow the consumer into a service. |
| A component-level package suggestion could be mistaken for a dependency on every ticket. | Map a comparison to one ticket or defer it. Each input and expected result in [cases](cases/) illustrates a failure within existing scope. Reuse an equivalent check where present. |

The six deferred comparisons concern timing tools in BO-05, ingress verification in BO-17, exporting telemetry in BO-31, a new query in BO-33, a multi-parameter search in BO-62 and a second speech provider in BO-72. See the matching component brief for what would reopen the question. The other 72 have a comparison owner. All 78 choices remain open. Use `node docs/v1.mts BO-01` with the selected component ID to review both plans. A package recommendation alone grants no approval.

## Why wave numbers cannot authorize work

Optional V0 reproduction only. The parser and fixtures below belong to the separate [publication checkout](https://github.com/aiur-team/aiur/tree/b3200befeb4a3c602ab83b6c0fa8295334922ffe). The result is recorded here so V1 can use it directly.

The [V0 example](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/packages/aiur-build-order/fixtures/build-order.v1.json) has a hard edge from BO-005 to BO-004. Moving BO-005 to a wave before BO-004 still produced two accepted viewer parses at the [review baseline](https://github.com/aiur-team/aiur/tree/4cf2a691dd56aee978d338d999eb4eeb5a4a38ce). These are the viewer fixture’s IDs. The parser tests renderability. Do not use a saved wave as an eligibility decision. Read the exact hard edges, changes since the snapshot, current holds and authority.

```sh
node --input-type=module <<'JS'
import {readFileSync} from 'node:fs'
import {parseBuildOrder} from './packages/aiur-build-order/src/parse.js'
const f = JSON.parse(readFileSync('packages/aiur-build-order/fixtures/build-order.v1.json'))
console.log(parseBuildOrder(f).ok)
f.waves[0].tickets.push(f.waves[3].tickets.shift())
console.log(parseBuildOrder(f).ok)
JS
```

## Repeat the checks

From the `v1` root with Node 24, run `node --test checks/*.test.mjs` for the branch checks. For a narrower review, select the relevant command below. These read the reviewed plan without contacting a tracker.

```sh
V=docs/research/2026-12-15-aiur-v1-component-review/implementation
node docs/v1.mts --check
node docs/research/2026-12-17-reuse-options/registry.mts
node "$V/tools/pack.mts"
node "$V/tools/receipt.mts"
node "$V/tools/scope.mts" --test
node "$V/integration/check.mts" --plan
```

Use [the V0 lookup](V0-REUSE.md) for prior art and the [recorded cleanup comparison](../integration/RETENTION.md#report-versus-actual-selection) for #9158. Optional historical experiments have separate checkout instructions.

Add `--live` to the receipt command only for a read-only comparison with GitHub. It uses authenticated GitHub CLI requests in ten batches. After activation, changed facts are expected. Do not reset issues to pass a historical check.

For a new judgment change the owner’s [research record](../sources/) and the focused fixture, reconcile approved scope under the existing process, then re-run the checks. Never edit a publication digest to turn mismatch into success. Preserve the reviewed plan revision with the implementation handoff if trimming V0. Keep a reader on that revision so deleting historical evidence from a future build branch cannot erase the plan.
