# Can one passing test release a failing sibling?

**Offline differential replay · 19 December 2026.** Yes on the V0 expiry path. The [ticket file](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/test/quarantine.d/8464.txt) has two named tests. After three qualifying nights for either one, [V0](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/landing_watch/quarantine_lifter.ex#L101-L117) can propose a lift by ticket number. The usual [file operation](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/landing_watch/quarantine_lifter.ex#L295-L318) proposes removing both entries. We stopped at the callback. No issue, branch, exclusion or running test was changed.

**Proposed requirement.** Evidence for every affected test must cover the same selection and the required distinct nights. One missing or failed member blocks an automatic whole-file removal. A deliberate, independently reviewed operator action is separate. This requirement is stronger than the observed implementation.

## What was checked

Following [Cedar's separation of model and implementation](../CEDAR.md), [Lean](Quarantine.lean) defines an executable reference for a fixed ordered membership and window. It proves that acceptance implies nonzero dimensions, complete rows and all-green cells for arbitrary finite sizes. Any included failed or unknown cell excludes acceptance. A positive case rules out refusing everything. Replacing the all-member check with any-member breaks the proof. The original sibling theorem uses `propext`, `Classical.choice` and `Quot.sound`.

[The Elixir probe](lift.exs) loads the actual parser, expiry decision and both checked-in entries at [the reviewed revision](https://github.com/aiur-team/aiur/tree/7d439b730386fd73a7b2a322912acb2931861850). It supplies synthetic nightly summaries and marks escalation already claimed to keep the probe offline. The lift callback records the requested ticket and stops. This excludes the journal, GitHub, other lift paths, approvals and effects.

Each night maps one digit independently in each implementation. The [V0 reader](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/landing_watch/quarantine_nightly_results.ex#L56-L86) can return a success fallback with named failures.

| Digit | First test | Second test |
| --- | --- | --- |
| 0 | Green | Green |
| 1 | Failed | Green fallback |
| 2 | Green fallback | Failed |
| 3 | Failed | Failed |
| 4 | Unknown | Unknown |

Across all 5³ ordered histories, the reference and implementation agreed to lift once and agreed to withhold 110 times. **14 proposals lacked evidence for a sibling.** Reversing file order produced the same answer for every key. No missing keys or skipped comparisons. These synthetic cases are an exhaustive grid over five summaries, with no inference about production frequency.

The shortest difference from green is `002`. Two nights pass. On the third, one test fails and the other retains its green fallback. For each of two choices of continuously green test, the other can fail on any nonempty subset of the three nights. This gives 2 × (2³ − 1) = 14. Controls `000`, `004`, `003` and `012` distinguish a blanket refusal, incomplete evidence, joint failure and alternating failures.

## Replay

Use Lean 4.37.1 and standalone Elixir 1.18.3 with OTP 27. At the checkout root run the following commands. The final check locks the historical discrepancy set to this source. A future fix needs a new acceptance expectation of zero differences.

```sh
set -e
p=docs/research/2026-12-17-reuse-options/probes
tmp=$(mktemp -d)
lean -DwarningAsError=true --run "$p/Quarantine.lean" > "$tmp/reference"
elixir "$p/lift.exs" "$tmp/reference"
```

The model cannot tell whether a success fallback means the test executed. Even `000` is conditional on that interpretation. A future caller must resolve exact case IDs, check observed execution, count distinct jobs by trusted identity, reject conflicting reruns and refresh membership before proposing a change. Add a sibling after evidence collection and require a new decision. If proof is available only for one test, propose editing just that row or withhold the action. Keep [CI Diagnosis](../../2026-12-15-aiur-v1-component-review/implementation/integration/TEST-HEALTH.md) read-only. No V1 quarantine automation is assumed.
