# Which verifier belongs in this change?

[V1 decision and rollout](../2026-12-15-aiur-v1-component-review/implementation/integration/ASSURANCE.md) · [Procedure for any project](../2026-12-15-aiur-v1-component-review/implementation/integration/VERIFICATION.md#one-procedure-for-any-repository) · [Per-component decisions](../2026-12-15-aiur-v1-component-review/implementation/integration/METHODS.md)

**Tool comparison · 20 December 2026.** Keep [Aiur's implementation choices](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/CONTRIBUTING.md#language-cutoff). Prove the smallest rule whose failure matters. Keep proofs and models in development tooling. Make the deployed artifact, its integration and its observed behavior separate subjects of verification. For projects using Aiur, choose the tool that matches their existing language and risks.

**Evidence level.** We ran [Lean and Kani](probes/FORMAL.md), a [Lean and Elixir comparison](probes/LIFT.md), [TLC](probes/RUNNER.md), a [Dafny to JavaScript exercise](probes/TRANSFER.md), [C with CBMC](probes/PORTABLE.md) and a [matched rule in Rust and Lean](probes/IMPACT-CHECKS.md). Follow-ups cover [TypeScript domains](probes/TYPESCRIPT.md), [cache invalidation](probes/CACHE.md), [lease expiry](probes/LEASE.md), [grouped work](probes/GROUPED.md) and [evidence scope](probes/EVIDENCE.md). See the [agent tool review](PROOF-TOOLS.md) before choosing a new language. The remaining choices below are a screen of upstream sources. Their suitability, speed, maintenance and platform support need confirmation on the target project. Links pin the material examined. A pin records research provenance and grants no dependency approval.

## Start with the failure

| Failure or question | Try first | What a pass means |
| --- | --- | --- |
| The test fails every few builds | Preserve the first failure, seed, clock, order and resource limits. Reproduce with isolated inputs and a controlled schedule. | The selected executions passed. A successful retry leaves the original failure unexplained. |
| An algorithm returns the wrong answer on rare inputs | A small independent reference, generated inputs and one known wrong implementation. Shrink discrepancies into fixed regressions. | Agreement on those cases. A surviving wrong implementation exposes a gap. |
| A worker races a second machine or loses a reply | Write down states, events and allowed failures. Explore the smallest model that admits the race. Reproduce the trace on the real store. | A completed finite search covers that model and instance. Sampling or a depth cap gives a narrower result. |
| A deterministic Rust rule must hold for every fixed-width value | Kani on the real function with symbolic data and explicit input shape. Keep loop coverage assertions enabled. | A result for that harness and its assumptions. Missing coverage leaves the claim open. |
| A rule must hold for arbitrarily many inputs or steps | Prove a statement or inductive invariant. Choose Lean for an independent reference, or a source verifier if the language supports it. | The stated theorem under the recorded assumptions. Test the mapping into the actual application. |

A test that observes a wall clock, a database or a browser still needs that boundary exercised. For a flaky browser test, first replace the fixed delay with a check on an observable outcome. For a race, use a barrier to force the failing order. Adding more randomized CI passes before retaining a reproducible trace can compound the original problem.

## Aiur's first choices

### TypeScript and JavaScript

TypeScript [explicitly trades soundness for productivity][ts]. Use types to make missing cases visible and test real runtime inputs. For **BO-40 Build Order**, compare the packed TypeScript function against the [grouped Lean reference](probes/GROUPED.md) through shared fixtures. Generate scoped keys, duplicate edges, holds and disconnected projects. Test invalid snapshots separately, outside the model's assumptions. Save the smallest differing input and both answers. [fast-check][fc] offers shrinking and replay if the existing runner lacks them. [Gillian-JS][gjs] targets ES5. It would need a separate argument that the translation preserved the relevant modern TypeScript behavior.

[TLA-ts with a delayed resume](probes/TYPESCRIPT.md) found the bug with two explicit revisions. Its default numeric inputs missed both. Keep direct TypeScript replay for this case. Use official TLC for disputed interleavings. Reconsider the Node checker only when coverage, licensing and maintenance justify it.

### Bash and native commands

**Use host tests for the [14 proposed Bash roles](../2026-12-15-aiur-v1-component-review/studies/shell/selection.md#recommendation).** None of the reviewed tools provides Kani-style coverage for a Bash script together with the external programs it invokes. Shell research covers narrower questions.

| Tool reviewed | What it checks | Limit for Aiur |
| --- | --- | --- |
| [Smoosh](https://github.com/mgree/smoosh/blob/cc67dbe6a4953e51431997eac025b5e3f46c3d2d/README.md#L3-L6) | Executable POSIX shell semantics in Lem and OCaml with libdash | Cannot infer the effects of a particular tmux server or GNU Bash extension. |
| [CoLiS](https://github.com/colis-anr/colis-language/blob/62e8d77b9e83d6ce691013662cbeea2a9cb0e349/README.md#return-codes) | Symbolic paths through converted scripts with supported utility models | Treat conversion failure, unsupported utilities, incomplete exploration (exit 10) and exhaustion as unverified. Test actual tools separately. |
| [Valence Shell](https://github.com/hyperpolymath/valence-shell/blob/04631004c718bee61b58c255da54519da5d33a48/README.adoc#L21-L30) | Selected abstract filesystem properties in a separate shell | The authors explicitly limit the connection to the Rust implementation. This cannot certify an Aiur Bash command. |

For **BO-52 TUI** and **BO-65 Session Launcher**, check exit status, exact workspace, quoting, empty selections and concurrent opens using the real supported host tools. [ShellCheck][sh] finds script mistakes. [Bats][bats] can run shell examples if the project already uses it. Neither establishes an invariant about an external tool. Keep arithmetic, claims and recovery at their typed owners.

Two [real tool failures](../2026-12-15-aiur-v1-component-review/studies/shell/selection.md#results) explain the distinction. A redirected pager returned success for a missing input and a tmux selector matched a prefix. Open the input first and inspect the exact session and pane identity before attaching. Mark a missing host capability unsupported. A modeled race can still justify TLC at the owning protocol. Replay its trace against the actual command.

### Rust

| Option | Choose it for | Cost or reason to decline |
| --- | --- | --- |
| [Kani replay](probes/fleet_owner.rs) | **BO-39 Fleet View** if Rust is retained. Extend the existing two-owner comparison to a release, missing reports and three hosts, one property at a time. | More symbolic inputs and loop iterations can exhaust the budget. Preserve the exact bound, warnings and acceptance of each unwinding check. |
| [Verus][verus] | A stable Rust algorithm whose required property exceeds affordable finite checks. Prove an invariant about the result after processing any prefix of reports. | A supported Rust subset, proof annotations and solver effort. Within its [supported fragment][exec], verified generation can derive executable code and equivalence proofs. The similarly named unverified macro omits equivalence. |
| [Creusot][creusot] | A Rust project already invested in contracts and Why3. | Maintains an additional translation through Coma and a prover toolchain. Compare one equivalent contract before choosing over Verus. |
| [Loom][loom] | A local thread interleaving around a native cancellation or permit helper. | Instrument synchronization in the test. The explored executions cover the modeled memory operations. Process death and distributed writes need other tests. |

If a property is about **when** two parties observe a value, start with the protocol. Proving a perfect comparison function cannot make two independent writes atomic.

## Distributed and concurrent decisions

For **BO-03 Work Claims**, start with two machines, one work key, two generations and a delayed write. Let A read generation 1, let B acquire 2, then let A attempt its write. Require the destination to reject A. Run the same trace against a deliberately separated read and write. For **BO-25 Spend Limits**, replace the claim with two reservations competing for one remaining unit, lose the first acknowledgement and retry with the original key. Check for a single debit. A system that rejects all requests also needs to fail the positive example.

Choose **one** modeling route. Include the explored constants, depth, fairness assumptions, state count and any truncation. Check safety separately from progress after recovery.

| Existing project or need | Candidate | Boundary |
| --- | --- | --- |
| Existing TLA+ model | [TLC][tlc] for reachable states of a finite instance, [Apalache][apalache] for bounded symbolic safety checks, [TLAPS][tlaps] for deductive proofs | Report the specific mode. A simulated run or shallow search can miss longer histories. |
| New model in a Node-oriented project | Compare [Quint][quint] against direct TLA+. It exposes simulation, symbolic and explicit checking, plus a [Lean route via Veil][veil]. | npm installation alone does not supply every backend. Budget tool downloads and model growth. [Quint Connect][qc] replays Rust traces. For TypeScript start with a recorded transition sequence in the existing test runner. |
| Communicating workers with event logs | [P and PObserve][p] model message ordering and check service logs against monitors. | Missing events or a wrong event translation can mask divergence. Require a trace with a known ordering error before introducing another monitor. |
| Static relationships | [Alloy][alloy] for overlapping memberships or conflicting assignments in small scopes | State the object limits. A successful bounded search supplies no guarantee for larger scopes. |

Borrow Quint's [per-property selection][qskill] and [explicit descriptions of what each check covers][qclaims] as references for the existing [Aiur review procedure](../2026-12-15-aiur-v1-component-review/implementation/integration/VERIFICATION.md#one-procedure-for-any-repository). No universal tool install or second skill tree.

## Projects built with Aiur

Prefer the project's existing tests and verifier. Where the language lacks a practical direct proof route, keep one executable model and compare the **released interface** against it, following [Cedar](CEDAR.md). A successful comparison is evidence for those calls only.

| Host | First credible route | Limit to record |
| --- | --- | --- |
| Python | [Hypothesis][hyp] generates and minimizes examples. [CrossHair][ch] searches supported contracts with symbolic inputs. | Preserve a concrete failure. No discovered counterexample under a time cap leaves the general claim open. |
| Go | [Native fuzz corpus][go] for decode or migration boundaries. [Gobra][gobra] for an isolated annotated function. | Gobra is a prototype with additional Viper, JVM and solver requirements. Keep native package tests. |
| Elixir or Erlang | [StreamData][stream] for generated Elixir inputs or [PropEr][proper] for stateful Erlang tests. Model distributed rules separately. | A sampled sequence cannot cover every BEAM schedule or reconnection. |
| Java and Kotlin | [Lincheck][lin] for reproducible JVM concurrency failures. [OpenJML][jml] static checking for Java contracts. | Runtime assertions cover observed runs. A verified Java method does not cover Kotlin callers. |
| C# and .NET | [Coyote][coyote] for deterministic replay of competing tasks. Consider Dafny for an isolated decision. | The schedule explored and code under control matter. Retest against real storage and deadlines. |
| C and C++ | [CBMC][cbmc] for bounded assertions. For C projects already using ACSL, compare [Frama-C WP][frama] deductive proofs. | Pin target integer widths, loops and modeled libraries. The linked Frama-C snapshot describes the method and points to its current upstream. |
| Existing specialist stacks | [SPARK and GNATprove][spark] for Ada, [Stainless][stainless] for its Scala subset or [LiquidHaskell][liquid] in Haskell repositories. | Reuse the maintainer's contracts and supported compiler versions. A language migration needs its own justification. |

### When generating a small verified module makes sense

If several applications must execute the same stable rule, compare [Dafny][dafny] with a hand-written implementation plus independent Lean model. Dafny can generate C#, Go, Java, JavaScript and Python. For example, a game editor and its service could share a deterministic rule for whether a receipt is eligible to grant an item. Keep the database transaction, uniqueness and concurrent retry handling with the service.

Test one real package before adopting generation. Include zero, maximum values, repeated IDs and invalid inputs. Check number conversions and error behavior in every target. Dafny's [JavaScript runtime][dfjs] uses *bignumber.js* and configures its modulo mode. Measure that dependency, numeric semantics, startup and the generated diff. Require reproducible builds from the checked source. Record compiler, runtime and wrapper assumptions explicitly.

Where maintainers already use [F*][fstar] or [Rocq][rocq], reuse their proof development. A fresh project needs evidence that switching from Lean, direct verification or simple tests repays specialist maintenance. [Rattle](RATTLE.md) remains a research option for a self-contained computation, with no production recommendation.

**Stop rule.** Retain a new tool only if it establishes a required property or catches a material missed case within the project's delivery and maintenance budget. Recheck after the first requirements change. Measure time to verified delivery, setup, repair effort, unknown results, retries and agent consumption alongside defect discovery. A cheaper equal-coverage method wins.

[ts]: https://github.com/Microsoft/TypeScript-wiki/blob/42f7efcd4a74e6bbaecc718adbd9ba88ba48f52d/TypeScript-Design-Goals.md#L17-L21
[fc]: https://github.com/dubzzz/fast-check/blob/356f34447b85489e0b80a55f107d49a349fdae2e/packages/fast-check/README.md#L85-L102
[gjs]: https://github.com/GillianPlatform/Gillian/blob/9f4297c6fc9b4abb8f92d74308bb543bf392f642/README.md#L7-L15
[sh]: https://github.com/koalaman/shellcheck/blob/d41442190ed339cf4b10d13fd3adf65e87c94bd1/README.md#L4-L17
[bats]: https://github.com/bats-core/bats-core/blob/5b252c171df0478e620ee30035c4bd1c347fbfad/README.md#L16-L24
[verus]: https://github.com/verus-lang/verus/blob/fb94f885ca59d116077fb3909501b0ddb3a0fbb9/README.md#L5-L21
[exec]: https://github.com/verus-lang/verus/blob/fb94f885ca59d116077fb3909501b0ddb3a0fbb9/source/docs/guide/src/exec_spec.md#L1-L21
[creusot]: https://github.com/creusot-rs/creusot/blob/a24f830bf2b81f55418676a020397c1166cc0dcb/README.md#L25-L29
[loom]: https://github.com/tokio-rs/loom/blob/d450c264e138d1661721dd194d2dea1bca0e46cb/README.md#L1-L7
[tlc]: https://github.com/tlaplus/tlaplus/blob/7c00e6c4f31e587b17fdd8a9a619ddd150d2bd6e/tlatools/org.lamport.tlatools/src/tlc2/tool/ModelChecker.java#L52-L70
[apalache]: https://github.com/apalache-mc/apalache/blob/3fd4af603d66fa62319b15de1063fca66e140f3b/README.md#L14-L22
[tlaps]: https://github.com/tlaplus/tlapm/blob/342a744003437958b7c80e11933a8eb55b8f83e3/README.md#L1-L9
[quint]: https://github.com/quint-co/quint/blob/6cd3bec2566995f74690dd2cb89766ddf2715284/README.md#L178-L193
[veil]: https://github.com/verse-lab/veil/blob/d618dab314bf67d96f78e1ef226e9b2eb45f9080/README.md#L7-L14
[qc]: https://github.com/quint-co/quint-connect/blob/3b9eab8d817cbcd6de64ca1b05a20f18b96797ef/README.md#L13-L27
[p]: https://github.com/p-org/P/blob/05038c898acb9a0e25e6c6d878df3111e883991e/README.md#L16-L59
[alloy]: https://github.com/alloytools/org.alloytools.alloy/blob/ed89fdb16c58aea17a55e312c44f99e31aa63ee1/org.alloytools.alloy.core/src/main/java/edu/mit/csail/sdg/ast/CommandScope.java#L23-L60
[qskill]: https://github.com/quint-co/quint/blob/6cd3bec2566995f74690dd2cb89766ddf2715284/skills/quint-verification/SKILL.md#L14-L44
[qclaims]: https://github.com/quint-co/quint/blob/6cd3bec2566995f74690dd2cb89766ddf2715284/skills/quint-verification/references/methods.md#L122-L135
[hyp]: https://github.com/HypothesisWorks/hypothesis/blob/446ed4f00e18c003aeb0883e8d507e3bf7bfaedc/README.md#L13-L30
[ch]: https://github.com/pschanely/CrossHair/blob/1b2f31fce95597fd1de97de63760d616d871700e/README.md#L19-L36
[go]: https://github.com/golang/go/blob/203c30e5a71d9c7be4c271af79364a1120c6c541/src/testing/testing.go#L256-L282
[gobra]: https://github.com/viperproject/gobra/blob/baa53cceb32035d0edf36bad9f132a92a16d8d06/README.md#L6-L19
[stream]: https://github.com/whatyouhide/stream_data/blob/7e161eb7f3bd5486d22e91e0aa46fe8684fefc42/README.md#L7-L21
[proper]: https://github.com/proper-testing/proper/blob/9b0da8778206b0f264c942fabca45d0f9bda2e7b/README.md#L12-L19
[lin]: https://github.com/JetBrains/lincheck/blob/0c6982dbd1fe1ae481992c57e188385e5c6dd5e0/README.md#L5-L20
[jml]: https://github.com/OpenJML/openjml.github.io/blob/626bc45f7f8c8f88d8e394813ddecb33eeff2da2/tutorial/Introduction.md#L6-L13
[coyote]: https://github.com/microsoft/coyote/blob/7ce5e1d8674ab0fef49380e03181217723dbb72e/README.md#L7-L16
[cbmc]: https://github.com/diffblue/cbmc/blob/0423587dcd2f53ea1fc74316bf9b0c4c5409ba20/README.md#L9-L21
[frama]: https://github.com/Frama-C/Frama-C-snapshot/blob/639a3647736bf8ac127d00ebe4c4c259f75f9b87/README.md#L3-L43
[spark]: https://github.com/AdaCore/spark2014/blob/a9c89d778ef1b468cd1842040e814a20b57ac08b/README.md#L5-L44
[stainless]: https://github.com/epfl-lara/stainless/blob/40406920f9a9f031cdbbe3bd4e8d00a5b0beb5b5/README.md#L3-L6
[liquid]: https://github.com/ucsd-progsys/liquidhaskell/blob/f313dee5f40628cf7f9bd632239f0d3377c9f1a8/README.md#L6-L14
[dafny]: https://github.com/dafny-lang/dafny/blob/5d889faa16da067fc2351c295bb7bffd11b1e017/README.md#L5-L14
[dfjs]: https://github.com/dafny-lang/dafny/blob/5d889faa16da067fc2351c295bb7bffd11b1e017/Source/DafnyRuntime/DafnyRuntimeJs/DafnyRuntime.js#L4-L17
[fstar]: https://github.com/FStarLang/FStar/blob/04672e99010e6102c09e1851c16c2aba95e8dbce/README.md#L1-L16
[rocq]: https://github.com/rocq-prover/rocq/blob/c522905fa64ab5a6716854f45140878b923ae971/README.md#L24-L27
