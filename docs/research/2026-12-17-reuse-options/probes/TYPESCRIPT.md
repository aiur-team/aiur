# Can TypeScript catch a stale resume?

**20 December 2026.** Yes, for a deliberately bounded model. Keep the [V1 tool choices][plan]. Start with direct replay in Node. For an unresolved interleaving, keep official TLC as the reference. TLA-ts is a useful comparison for a reviewed TypeScript model. Leave it out of the default toolchain, agent instructions, required checks and shipped packages.

**Why.** A dangerous implementation passed with every exported function counted. Changing only the parameter annotation from `number` to `4 | 5` revealed the bug. A separate run skipped the very action under review and still exited successfully. The [license][license] also has restrictions beyond MIT.

## One ticket on two machines

Machine A sends a resume for pause 4. Before it arrives, B pauses the same ticket again at revision 5. A's delayed message must leave pause 5 in place. A fresh resume for 5 must work. Independently, neither resume can clear an unmet dependency.

The [fixture](TicketPause.tla.ts) covers only the revision check. It starts paused at 4. The actions are pause again once, resume 4 and resume 5. The invariant is that an unpaused ticket has an accepted resume for its current revision. The faulty version accepts any revision from 4 through the current one. Record the revision in the model so a monitor can inspect the effect.

The [Node comparison](ticket-pause.mjs) runs the same source after stripping types. It checks every sequence of zero to three actions, including repetitions. There are 40 histories. All five correct states and the extra faulty state have a shortest path of at most two actions. The third step exercises every outgoing action. This is a small explicit enumeration, independent of the TLA-ts translation.

| Resume guard | Parameter | Node histories ending unsafe | TLA-ts result | Interpretation |
| --- | --- | ---: | --- | --- |
| Exact match | `4 \| 5` | 0 of 40 | Success, 5 states | Both resume revisions exercised |
| Earlier revision allowed | `4 \| 5` | 7 of 40 | Invariant failure, 4 states seen | Pause again, resume 4. Current 5, paused false, accepted 4 |
| Same faulty guard | `number` | 7 of 40 | Success, 2 states | All 3 exports counted. The default integers −3 through 3 never pass the guard |
| Same faulty guard | `any` | 7 of 40 | Success, 2 states | Only 2 of 3 exports called. The CLI warns that it skipped `resume` |

**Disprove a meaningless pass.** Add the intentionally false invariant `neverResumes() { return paused }`. On the correct, explicitly bounded model the checker violates it, as required. On the faulty `number` variant it passes. That model cannot perform even a legitimate resume. An empty search queue only certifies completion within the chosen model.

**What remains.** [Ticket Handling #9093][ticket] must still replay both arrival orders through the shared writer. Lose the first reply, read the result on a clean second host, redeliver the same key and test a fresh authorized resume. Verify pause revision, unrelated blocker and receipt separately. The fixture omits identity, authorization, storage, delivery and the blocker itself. It proves no liveness or production behavior.

## Separate the checker from the translation

We also ran the existing TLA+ files unchanged with official TLC and TLA-ts, one worker apiece. These nine comparisons exercise the TLA+ checker directly. They bypass TypeScript translation. All nine agreed on exit status, violated property, generated and distinct state counts and queue size.

| Model | Case | Outcome on both | Generated / distinct / queued |
| --- | --- | --- | --- |
| [Agent Runner][runner] | Observe | Complete | 40 / 15 / 0 |
| Runner | Provider deduplicates atomically | Complete | 122 / 38 / 0 |
| Runner | Blind retry | `AtMostOne` violated | 28 / 17 / 10 |
| Runner | Retry on exact absence | `AtMostOne` violated | 66 / 33 / 13 |
| Runner | Original lost, require a start | `AlwaysStarted` violated | 32 / 15 / 4 |
| [Work Claims][claims] | Check generation at commit | Complete | 17 / 15 / 0 |
| Claims | Trust the earlier read | `CurrentWhenCommitted` violated | 8 / 8 / 2 |
| Claims | Old result after new result | `NoReversion` violated | 16 / 15 / 2 |
| Claims | Forbid even a valid new result | `NoNewResult` violated | 7 / 7 / 2 |

The last case challenges reachability. The interrupted searches report counts at the first violation. A different search order may find a different valid witness. Check the property and replay the order. These results do not establish general checker equivalence or a speed advantage.

## How to use this finding

This study considered the seven TypeScript protocol candidates selected at the time. The [current map][methods] now includes additional conditions. The [language plan][languages] still uses TypeScript for all seven examples below. Only the cases in the replay above were run.

| Candidate | One useful adverse order | One effect that must remain reachable |
| --- | --- | --- |
| Agent Runner | Original arrives after an empty lookup and a retry | Accept a single original submission |
| Work Claims | An old writer commits after ownership transfer | The current writer publishes |
| Ticket Handling | An old resume arrives after a new pause | The authorized current resume works |
| Request | A delegated answer races revocation and a human answer | A current authorized Command has a receipt |
| Workflow Engine | A late completion races two recovery attempts | One confirmed failure allows one retry within budget |
| Host Capacity | Two projects reserve the last slot, then duplicate a release | A different owner can acquire the freed slot |
| Message Delivery | A mute arrives between send and dispatch | One eligible delivery reaches its intended turn |

**Decision rule.** If the direct check enumerates the relevant behavior as cheaply as this pause fixture, stop there. Use a separate model when independent actors, losses and interleavings make that inadequate. Reuse the [project's native tools][procedure]. An agent can bring a counterexample back into the ordinary tests without adopting a checker in the application. Keep Kani for bounded Rust code and Lean for appropriate mathematical statements.

**What could change this decision.** Reconsider a pinned, optional development tool after rights review if a real TypeScript caller can reuse its actual transition function, catch a previously missed defect, preserve replay against the destination and cost less to maintain than the direct test or existing TLA+ model. Measure setup, check time and edits after one requirement change. Drop it if either control stops discriminating.

## Package and trust boundary

- We checked [`tla@0.0.24`][npm], from [the source revision][source] identified by the [npm provenance record][prov]. The npm name is `tla`. The [README][readme] advertises TypeScript translation, model checking and a separate proof mode. We used model checking, never a deductive proof or a factory trial.
- [Input limits][limits] include small finite domains and partial export coverage. [The API][api] can supply `CHECK_DEADLOCK FALSE`. Our TypeScript runs had this setting. Record effective configuration, called targets, inputs, assumptions, indicators of truncation, tool version and the actual output. Reject unsupported, skipped or unreachable required actions as inconclusive. A successful model check cannot certify an arbitrary application.
- The manifest and README say MIT. The packaged [LICENSE, lines 23–34][license] additionally requires prior written permission for specified training, fine-tuning and evaluation uses, automated pipelines for training or improving an ML model or AI system, and certain paid, hosted or managed offerings deriving substantial value from the tool. Distinguish a developer checking their own state machine from using the tool itself as AI evaluation data or in a self-improvement pipeline. Resolve intended use before integration. No code from the package is vendored here.

## Reproduce

Use Node 24.22.3 on Linux. Start in a V1 checkout. The first check uses Node alone.

```sh
P=docs/research/2026-12-17-reuse-options/probes
node "$P/ticket-pause.mjs"
```

For a manual checker comparison, review the license and fixture first. Use a disposable directory with no project credentials. Install without lifecycle scripts, then run locally without network access. The pinned release used `@typescript/typescript6@6.0.2` and `@typescript/old` aliased to `typescript@6.0.3`. The assertions inspect a version-specific diagnostic field. Changes to the checker or the input domain require fresh review.

```sh
set -eu
P=docs/research/2026-12-17-reuse-options/probes
study=$(mktemp -d)
cp "$P/TicketPause.tla.ts" "$P/ticket-pause.mjs" "$study/"
cd "$study"
printf '%s\n' '{"private":true,"overrides":{"@typescript/old":"npm:typescript@6.0.3"}}' > package.json
npm install --ignore-scripts --no-audit --no-fund --save-exact tla@0.0.24
node --input-type=commonjs -e "const p = require('./package-lock.json').packages
if (p['node_modules/tla'].integrity !== 'sha512-s02uOpbVp5R1N9en4KEKn+vpHTewPT5D1Ik/lwcE/l7OZkUYPYjw5Y4h+zY4bjoKi8QlYiGaV7EtmV3nblLx9A==') throw Error('unexpected package')"
node ticket-pause.mjs --checker
```

To reproduce the CLI result, run `node node_modules/tla/dist/cli.js -workers 1 -strictThrows TicketPause.tla.ts`. Repeat with the two guard and parameter edits in the [comparison](ticket-pause.mjs). Expect exit 12 for a violated invariant, 0 for the safe and misleading passes. Treat timeouts or other errors as unverified. Initial CLI runs under concurrent load hit a 28-second limit. The completed runs used a 135-second ceiling. No timing comparison was attempted.

For the nine paired checks, use [Runner's pinned TLC jar and five configs][runner] and [the four Claims configs][claims]. From the directory containing the original model and each generated config, repeat the TLC check using `node "$study/node_modules/tla/dist/cli.js" -workers 1 -config "$config" "$model"` with the same filenames. The original scripts specify the expected properties.

[plan]: ../../2026-12-15-aiur-v1-component-review/implementation/integration/ASSURANCE.md
[ticket]: ../../2026-12-15-aiur-v1-component-review/implementation/components/BO-09.md
[procedure]: ../../2026-12-15-aiur-v1-component-review/implementation/integration/VERIFICATION.md
[methods]: ../../2026-12-15-aiur-v1-component-review/implementation/integration/methods.json
[languages]: ../languages.json
[runner]: RUNNER.md#replay-with-tlc
[claims]: CLAIMS.md#reproduce-offline
[source]: https://github.com/aidenybai/tla-ts/tree/3c1474c31fa4732afcc95bdcb0f2e69919f35535
[readme]: https://github.com/aidenybai/tla-ts/blob/3c1474c31fa4732afcc95bdcb0f2e69919f35535/README.md
[license]: https://github.com/aidenybai/tla-ts/blob/3c1474c31fa4732afcc95bdcb0f2e69919f35535/LICENSE#L23-L34
[limits]: https://github.com/aidenybai/tla-ts/blob/3c1474c31fa4732afcc95bdcb0f2e69919f35535/packages/website/docs/limits.md
[api]: https://github.com/aidenybai/tla-ts/blob/3c1474c31fa4732afcc95bdcb0f2e69919f35535/packages/tla-ts/src/typescript/spec/api.ts#L76-L90
[npm]: https://www.npmjs.com/package/tla/v/0.0.24
[prov]: https://registry.npmjs.org/-/npm/v1/attestations/tla@0.0.24
