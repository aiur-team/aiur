# Would Rattle replace Rust in Aiur?

**19 December 2026 · Research recommendation.** Keep Rust available. Aim to ship the [first pilot][pilot] with TypeScript and existing provider tools. Leave Bash in charge of short Unix commands. Give Rattle **zero production components** at this revision. Borrow its most useful idea now. Write a small, independently reviewable definition of the right answer before letting an agent optimize a decision.

The [78 proposals](languages.json) name 53 TypeScript, 2 Bash and 1 Rust primary implementations. Another 9 start as skills, 7 delegate to host tools and 6 retain existing code. These counts describe component ownership. They say little about code volume or effort. Only **Fleet View** would switch primary language in a direct Rust substitution. There is no language change, package adoption, new CI gate or ticket activation here.

**Follow-up.** [Compare Lean, Kani and Rattle](../2026-12-15-aiur-v1-component-review/implementation/integration/VERIFICATION.md). The [offline checks](probes/FORMAL.md) exercise one Build Order theorem and the existing Rust Fleet View function.

## What the factory could gain

Rattle is a Rust-like systems language. Functions can declare preconditions and postconditions in AnTT. Its [compiler][compiler] generates obligations, automates some and leaves the rest for proofs. For a supported, proved program without foreign code, the backend carries the result from the compiler's intermediate representation to an executable under its x86/Linux model. This can check a functional rule across all allowed inputs. Memory-safe Rust alone still allows a perfectly safe calculation of the wrong answer.

Anthropic's [three zlib implementations][variants] illustrate the payoff. A [small reference decoder][decoder] defines what counts as correct. An optimized implementation can change algorithms behind that contract without forcing callers to redo their proofs. That is attractive for agents changing code that a human would find harder to review than its specification.

The difference matters for Aiur. “Return one owner or none” accepts a reducer that always returns none. “For valid reports with a single agreed owner at the maximum generation, return that owner” catches that error. Require the converse and the other outcomes too. A proof cannot supply the missing product decision. The [threat model][trust] still requires reviewing the specification and its assumptions. It permits resource exhaustion.

| Option | Benefit | Cost and recommendation |
| --- | --- | --- |
| TypeScript and Bash, with existing tools | One portable implementation of shared policy. No native Aiur artifact to ship for the pilot. | Use first. Keep short commands local to supported hosts. A future TypeScript Fleet View needs exact integers and parity checks. |
| Add Rust selectively | Reuse tested code. Access native process controls and [multiple compilation targets][targets]. A self-contained executable can avoid a fresh Node startup. | Retain this option for a concrete host requirement or measured gain. Prebuild for each supported target, test the package in clean Node and include missing-binary behavior. Consumers need no Cargo. |
| Replace Rust with Rattle | Stronger assurance about a precisely specified computation under its model. | Defer. Production use conflicts with upstream guidance, portable installs and the planned Node binding. Building Rattle from source still uses Rust. Providing a remote service solely to run it adds availability, access and offline problems. |
| Use Rattle for a separate experiment | Learn which properties require stronger specifications before optimizing. | Optional after the pilot, on trusted synthetic data. Only the artifact actually proved receives the guarantee. A proof of a separate Rattle model leaves the TypeScript or Rust implementation unproved. |

## What prevents adoption today

- **Support.** Anthropic calls this an [unmaintained research preview][overview], lists known gaps and [advises against production use][limits]. The only supported target is x86-64 Linux. A proved single process cannot establish a distributed lease, current permission, eventual receipt or atomic write on another machine.
- **The interfaces Aiur needs.** The [standard library cannot launch a process][guide]. That rules out a direct, standard-library Agent Runner. Calling foreign functions assumes their contracts and loses the executable theorem. A foreign caller into Rattle requires `proved = False`. A Node native addon would give up the main reason to adopt Rattle. An isolated executable could retain its own proof, leaving the caller, framing and actual effects outside it.
- **Porting.** The [Rust dialect][dialect] accepts `.rs` files with restrictions. Functional contracts require `.rt`. [Ordered maps and their entries][stdlib] have useful specifications, which makes a small reducer plausible. The guide lists gaps in library contracts, proof generation, macros and packaging. We did not establish source compatibility for Aiur's reducer or Cargo dependencies.
- **Delivery cost.** Anthropic [estimates][build] 4–6 hours on 12 cores with 32 GiB for a source bootstrap using Rust, Cargo and Bash. Normal development calls for AVX2, Bazelisk, GCC, 16 GiB and about 10 GB of disk. Those are developer costs, separate from executing a prebuilt binary. Its [10× debug build and sub-100 ms incremental targets][overview] are goals. The [compression measurements][results] answer a different question from request-to-delivery latency.
- **Agent budget.** The upstream [Rattle skill][skill] warns to expect twenty or more iterations in some proof work. It distinguishes exploratory checks from a final verdict. Adopt its rule against silently narrowing inputs, weakening guarantees or disabling proofs to get a pass. Reference the skill only during a proof experiment. No default context load. [Apache 2.0 with subtree exceptions][license] allows reuse subject to the applicable notices. No upstream code or skills were copied.

## Fleet View was the deciding case

[BO-39][fleet] currently proposes a Rust extraction. Its [V0 reducer][rust] groups observations and compares unsigned 64-bit generations. The [Elixir caller][elixir] writes a file, invokes a binary, then reads a selected row index and an optional owner. The index identifies the source of progress. It grants no right to act.

I compiled the existing file with rustc 1.97.1 on Linux x64 and exercised nine three-host cases in all six input orders. **54 of 54 outputs matched the recorded V0 behavior.** The selected host and owner were stable across the permutations. These cases isolate the reducer. They do not exercise the daemon, transport, V1 or Rattle.

| Reports | Observed V0 output | Rule for either V1 language |
| --- | --- | --- |
| Missing claim, later release, two owners at one generation, or owner plus release at one generation | All four returned the same blank owner | Return unknown, released, conflict and conflict respectively. Never infer availability from a blank field. |
| Duplicate agreement, newer generation after a conflict, or owner absent from the reporting hosts | Correct owner in all three. In the last case C supplied progress for owner D. | Report owner and source separately. Preserve age and partial coverage. |
| A at 9007199254740993 and B at 9007199254740992 | A won. JavaScript `Number` mapped the two generations to the same value. | Keep canonical decimal text on the wire. Validate before comparing with `BigInt` or an agreed exact numeric ordering. |
| A one above the maximum `u64`, B at 5 | Rust ignored A's failed parse and reported B. | Specify the accepted range. For an invalid generation surface incomplete evidence and withhold a definitive owner. Never silently fall back to an older claim. |

The last row is a proposed clarification. Resolve it before porting. A wider valid domain could instead require reporting A. Either choice needs an explicit wire rule and a test. This issue is independent of language.

**At the BO-39 review.** Keep the current extraction option open. If all callers already have Node and no other tool needs the native library, first compare an in-process TypeScript candidate against these fixtures plus the [V1 cases][fleet-cases]. Include project isolation, revocation, equal timestamps, disconnection and missing data.

Compare clean install, package bytes, cold CLI and resident dashboard p50/p95, peak memory and maintenance across supported hosts. Require identical V1 outcomes before timing. Prefer one TypeScript owner if the native path adds distribution work without a demonstrated benefit. Keep one Rust owner if reuse or required behavior warrants it. Ship one read path. Work Claims alone authorizes effects.

### Reproduce from the repository root

Use Node 24 and rustc for the [offline probe](probes/fleet-ownership.mts). It runs only the existing V0 code on synthetic reports in a temporary directory. The final command reads earlier recorded shell samples.

```sh
node -e 'const rows = require("./docs/research/2026-12-17-reuse-options/languages.json"); console.log(new Set(rows.map(r => r.id)).size, Object.entries(Object.groupBy(rows, r => r.primary)).map(([name, xs]) => [name, xs.length]))'
node docs/research/2026-12-17-reuse-options/probes/fleet-ownership.mts
node docs/research/2026-12-15-aiur-v1-component-review/studies/shell/compare.mts
```

## Where a proof might pay

Start with a pure function whose output matters even if every dependency behaves correctly. Check the surrounding system separately.

| Candidate | Useful property | What remains to test on real systems |
| --- | --- | --- |
| [Build Order][impact] | Predicted impact equals the number of distinct newly ready tickets, including under reordered input. | Whether each machine has a complete, authorized snapshot of the same revision. |
| [Fleet View][fleet] | Equal-generation disagreements never report a unique owner. | Whether stale and revoked peers are handled correctly by the collector. |
| [Spend Limits](../2026-12-15-aiur-v1-component-review/implementation/components/BO-25.md) | Given valid integer ledger inputs, a successful reservation fits every applicable ceiling. Replaying its key cannot charge twice. | Serialization of simultaneous admissions, provider enforcement and delayed settlement. |
| [Host Capacity][host] | A candidate cannot consume a reserved slot twice or use priority to exceed a hard limit. | Whether actual child processes stay inside host controls and pressure readings are current. |
| [Work Claims](../2026-12-15-aiur-v1-component-review/implementation/components/BO-03.md) | A stale generation cannot pass the modeled admission rule. | Whether the protected destination atomically checks the generation at the write. |

## Where to spend the next engineering hour

1. **Keep the pilot small.** Agent Runner, Request and Message Delivery stay in TypeScript around existing providers. The [wire fixtures][contracts] still benefit from a separate Rust consumer in development. Only revisit Rust for Runner, Sandbox or [host capacity][host] when a supported system cannot enforce a required control with an existing tool. Demonstrate the failure with a child process, cancellation or resource-limit test first.
2. **Measure the caller.** Keep Bash for Unix TUI inspection and matching a terminal session. In [40 pane reads][pane] median latency was 8.78 ms for Bash, 8.36 ms for Rust, 55.08 ms for a fresh Node process and 5.56 ms inside running Node. [Direct Git][git] beat both launchers by median. These are Linux microbenchmarks. They give little reason to ship a new binary per command or shell out from an already running dashboard.
3. **Try the specification idea on [Build Order][impact].** For a complete authorized revision and target, compute the set of otherwise eligible tickets newly ready after satisfying only that milestone. Its distinct size must equal `ticketImpact` for the target. Duplicate edges and input permutations leave the answer unchanged. A second outstanding prerequisite or hold prevents credit. Invalid or partial evidence yields unavailable. Keep authorization, fairness, machine limits and scheduling outside this function. Use the existing independent replay first.
4. **Only escalate assurance for a demonstrated need.** For retained Rust with a small bounded state space, compare [Kani][kani] assertions on the actual function before translating it. Document bounds and assumptions. If a Rattle experiment is warranted, isolate the pure decision over synthetic inputs. Freeze the same independently reviewed spec, then try a duplicate-counting change and a change that drops a hold. Require both to fail for the expected reason and the correct version to pass a full proved build. Compare discovered defects, time to verified change, agent tokens, human review and proof repair against ordinary property tests. Stop if the extra work gives no useful assurance or requires weakening the spec.

No Aiur Rattle binary was built or timed. No production speedup, token saving or toolchain migration is established. Revisit shipping only after upstream production support, required targets, a proof-preserving boundary and a measured advantage on a real Aiur operation.

[pilot]: ../2026-12-15-aiur-v1-component-review/implementation/launch/PILOT.md
[fleet]: ../2026-12-15-aiur-v1-component-review/implementation/components/BO-39.md
[fleet-cases]: ../2026-12-15-aiur-v1-component-review/implementation/components/BO-39.md#implementation-units
[rust]: https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/gateway/reconcile_policy.rs#L14-L74
[elixir]: https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/gateway/reconciled_view.ex#L130-L171
[contracts]: ../2026-12-15-aiur-v1-component-review/implementation/components/BO-04.md
[host]: ../2026-12-15-aiur-v1-component-review/implementation/integration/HOST-CAPACITY.md
[impact]: ../2026-12-15-aiur-v1-component-review/implementation/integration/IMPACT.md#one-stateless-calculation
[pane]: ../2026-12-15-aiur-v1-component-review/studies/shell/selection.md#results
[git]: ../2026-12-15-aiur-v1-component-review/studies/shell/launch.md
[targets]: https://doc.rust-lang.org/rustc/platform-support.html
[kani]: https://github.com/model-checking/kani/blob/9bf41c80c4f6aa222b437f0bcf80d15c632b2867/README.md#L5-L43
[overview]: https://github.com/anthropics/rattle/blob/3237c1496bb7566637d2bacf51c67d8c984d4e56/README.md#L3-L14
[compiler]: https://github.com/anthropics/rattle/blob/3237c1496bb7566637d2bacf51c67d8c984d4e56/rattle/README.md#L5-L27
[trust]: https://github.com/anthropics/rattle/blob/3237c1496bb7566637d2bacf51c67d8c984d4e56/rattle/docs/THREAT_MODEL.md#L3-L15
[limits]: https://github.com/anthropics/rattle/blob/3237c1496bb7566637d2bacf51c67d8c984d4e56/README.md#L68-L90
[guide]: https://github.com/anthropics/rattle/blob/3237c1496bb7566637d2bacf51c67d8c984d4e56/rattle/docs/GUIDE.md#L275-L283
[dialect]: https://github.com/anthropics/rattle/blob/3237c1496bb7566637d2bacf51c67d8c984d4e56/rattle/tests/dialect/README.md#L7-L15
[stdlib]: https://github.com/anthropics/rattle/blob/3237c1496bb7566637d2bacf51c67d8c984d4e56/rattle/library/std/README.md#L42-L46
[build]: https://github.com/anthropics/rattle/blob/3237c1496bb7566637d2bacf51c67d8c984d4e56/rattle/README.md#L29-L62
[variants]: https://github.com/anthropics/rattle/blob/3237c1496bb7566637d2bacf51c67d8c984d4e56/rattle/examples/zlib/README.md#L118-L162
[decoder]: https://github.com/anthropics/rattle/blob/3237c1496bb7566637d2bacf51c67d8c984d4e56/rattle/examples/zlib/README.md#L10-L24
[results]: https://github.com/anthropics/rattle/blob/3237c1496bb7566637d2bacf51c67d8c984d4e56/rattle/examples/zlib/README.md#L236-L244
[skill]: https://github.com/anthropics/rattle/blob/3237c1496bb7566637d2bacf51c67d8c984d4e56/skills/rattle/SKILL.md#L13-L24
[license]: https://github.com/anthropics/rattle/blob/3237c1496bb7566637d2bacf51c67d8c984d4e56/README.md#L107-L111
