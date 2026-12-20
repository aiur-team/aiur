# Do agent tools justify another verification language?

**V1 recommendation · 20 December 2026.** Keep the first Agent Runner install free of proof tools. Reproduce the [lost reply](probes/RUNNER.md) against the provider. Keep a small protocol model for disputed orderings. When a component already uses Rust, try Kani on its actual decision first.

**Lean earns a narrower role.** Keep the existing Build Order theorem as an independent reference for arbitrary list lengths. Introduce no Lean runtime, generated binding or mandatory proof step. Add a new proof language only for a named property the current approach leaves open.

## What feedback does the agent get?

| Route | Feedback and limits | V1 choice |
| --- | --- | --- |
| Rust with Kani | [Concrete playback][play] can emit a Rust test from a failed assertion. [Automatic harnesses][auto] can supply inputs for supported functions. They cannot infer that two equally current owners must yield a conflict. | Use an explicit, reviewer-owned harness for a Rust Fleet View. Ask the agent to reproduce the conflicting reports. Treat an [insufficient loop bound][unwind] as inconclusive. |
| Lean 4 | The [community REPL][repl] exposes intermediate goals as JSON. [Lean LSP MCP][goals] exposes goals and diagnostics. [Lean Copilot][copilot] can suggest tactics and search for proofs with extra model dependencies. | Start with plain Lean. Add interactive tools only when repeated checks dominate a measured task. Require a clean [comparison][compare] against the approved statement when accepting an untrusted solution. |
| Rust with [Verus][verus] | A solver checks specifications and proof annotations on a supported subset of Rust. Agent proof synthesis already exists in this ecosystem. | Try one function if Kani cannot cover a required invariant economically. Include the cost of any refactoring, trusted library models and proof repairs. Preserve the original public contract. |
| Rust to Lean via [Aeneas][aeneas] | Charon and Aeneas translate Rust through intermediate representations. The [Lean backend][translation] needs a compatible Lean toolchain and package. [External functions][external] can require handwritten models. | Consider in a project already using Lean that needs a closer connection to a supported Rust body. Count translation assumptions. A standalone theorem about a similar function gives a different guarantee. |
| Rattle with AnTT | Its [skill][rattle] asks agents to inspect individual goals and separates fast feedback from the final build. The [project][research] advises against production use and targets x86-64 Linux. | Borrow that separation. Keep both tools out of V1. [Portability and cost](RATTLE.md) matter even if an agent can produce the proof. |

Kani is a [separately installed verifier][install]. Its compiler and checker belong in a development environment. A Node consumer needs neither Cargo nor Kani. A Rust harness can explore a model of a protocol, but Kani's [sequential scope][scope] leaves actual concurrent execution to test separately.

### Could Kani also cover arbitrary lengths?

Sometimes. Kani 0.68.0 has [experimental loop contracts][loop]. An inductive invariant can remove the need to unroll every iteration. A separate [decreasing measure][termination] can establish that the loop terminates. Input assumptions, machine widths and supported operations still apply.

The same release lists [limitations][limits] including unchecked side effects in contracts and bugs in some termination measures. For a supported Rust loop, try a small, side-effect-free invariant before reaching for another prover. Review the assumptions, force a bad case and check that the desired path is reachable.

The [local evidence](probes/FORMAL.md) covers two fixed owners at all pairs of 64-bit generations in Rust, and a different Lean rule for any finite list of eligible or held tickets. The [same-rule comparison](probes/IMPACT-CHECKS.md) then tested a fourth blocker just outside the chosen domain. These tests cannot rank agent productivity. A TypeScript feature gains no direct Kani coverage from maintaining a second version in Rust.

## What the reported agent results mean

- DeepSeek reports [88.9% on MiniF2F-test][deep] for its Lean prover. [MiniF2F][math] consists of formal mathematics problems. It measures no support for finding the right software requirement, packaging a component or recovering a distributed write.
- Microsoft's VeruSAGE leaderboard reports **687 of 849** with [Sonnet 4.5][sonnet] and **797 of 849** with [Opus 4.5][opus] in hands-off mode. The reported average rose from 7.2 to 15.3 minutes per task and from $5.61 to $13.65. Both demonstrate agent support for Rust verification. Neither predicts Aiur costs.
- The benchmark [removes a proof body][task] from an existing development. The 849-task variant supplies [human helper contracts][helper] where available. Removing the helpers changes the problem. Count the time to author and review requirements and supporting lemmas in a new project.

We checked the source descriptions and summed the leaderboard's per-category counts for both rows. We did not run these agents, install their integrations or find a matched comparison on Aiur tasks. These results give no basis for replacing Rust on the strength of agent tooling.

## One procedure, several toolchains

The [Rust standard library verification project][standard] defines challenges by outcome and accepts [several proof routes][mix]. Carry that practice into the [V1 verification procedure](../2026-12-15-aiur-v1-component-review/implementation/integration/VERIFICATION.md#one-procedure-for-any-repository).

1. **Plan the claim.** In `/aiur-build-order proof`, ask which actual result must hold, for which inputs and after which failures. Find the project's existing trusted checker and regression case. Choose tests when they settle the requirement.
2. **Give the agent one specific next action.** In [`/aiur-component-test formal`](../2026-12-15-aiur-v1-component-review/implementation/integration/VERIFICATION.md#one-procedure-for-any-repository), replay a concrete witness, inspect a remaining proof goal or check an unsupported assumption. A timeout, missing tool or exhausted bound supplies no passing evidence. Stop repeating a check with no new information.
3. **Review the link to the product.** Preserve the checked statement, relevant assumptions, exact subject and independent result. For a separate model, compare the shipping package on original inputs as in [Cedar](CEDAR.md). For a storage claim replay the interleaving at the [real destination](probes/CLAIMS.md).

**Reconsider after one real change.** For Fleet View, extend the two-owner rule with a same-generation release. Require one healthy result and one forced conflict. A second maintainer must be able to reproduce the result and explain what is still uncovered. Keep the cheaper method if guarantees match.

If comparing agent performance, fix the model, task, starting revision, privacy limits and budget. Compare the plain checker with one assistant at a time on the same property. Record verified delivery, attempts, tokens, cost, rejected changes to the claim and time to repair the next change. No paid trial is implied.

[install]: https://github.com/model-checking/kani/blob/0d2328a93f0e0ff66132d6bfa1a7d884877cf862/docs/src/install-guide.md#L3-L35
[play]: https://github.com/model-checking/kani/blob/0d2328a93f0e0ff66132d6bfa1a7d884877cf862/docs/src/reference/experimental/concrete-playback.md#L1-L18
[auto]: https://github.com/model-checking/kani/blob/0d2328a93f0e0ff66132d6bfa1a7d884877cf862/docs/src/reference/experimental/autoharness.md#L8-L41
[scope]: https://github.com/model-checking/kani/blob/0d2328a93f0e0ff66132d6bfa1a7d884877cf862/docs/src/soundness.md#L35-L40
[unwind]: https://github.com/model-checking/kani/blob/0d2328a93f0e0ff66132d6bfa1a7d884877cf862/docs/src/soundness.md#L54-L65
[loop]: https://github.com/model-checking/kani/blob/0d2328a93f0e0ff66132d6bfa1a7d884877cf862/docs/src/reference/experimental/loop-contracts.md#L3-L14
[termination]: https://github.com/model-checking/kani/blob/0d2328a93f0e0ff66132d6bfa1a7d884877cf862/docs/src/reference/experimental/loop-contracts.md#L145-L166
[limits]: https://github.com/model-checking/kani/blob/0d2328a93f0e0ff66132d6bfa1a7d884877cf862/docs/src/reference/experimental/loop-contracts.md#L583-L599
[goals]: https://github.com/oOo0oOo/lean-lsp-mcp/blob/7932203d79db213852db215835bd79c943bb99b0/README.md#L19-L32
[repl]: https://github.com/leanprover-community/repl/blob/2fcea87375902135ed734335dfbe21f2025ce548/README.md#L88-L116
[copilot]: https://github.com/lean-dojo/LeanCopilot/blob/ee9eb62cf3357d0991ce942f718ce0dafc75dc73/README.md#L76-L109
[compare]: https://github.com/leanprover/lean4/blob/6be762c4573d467cf3159beda61a8e74cc269a36/src/lake/Lake/CLI/Help.lean#L418-L446
[deep]: https://github.com/deepseek-ai/DeepSeek-Prover-V2/blob/e598a57ea3284997d4a2a168a069fdd5064afbc8/README.md#L54-L67
[math]: https://github.com/openai/miniF2F/blob/4e433ff5cadff23f9911a2bb5bbab2d351ce5554/README.md#L1-L10
[verus]: https://github.com/verus-lang/verus/blob/fb94f885ca59d116077fb3909501b0ddb3a0fbb9/README.md#L5-L21
[task]: https://github.com/microsoft/verus-proof-synthesis/blob/cbf9c0c6337b224fd8e5b7cb4e01ae65c0f98bc1/benchmarks/VeruSAGE-Bench/README.md#L149-L163
[helper]: https://github.com/microsoft/verus-proof-synthesis/blob/cbf9c0c6337b224fd8e5b7cb4e01ae65c0f98bc1/benchmarks/VeruSAGE-Bench/README.md#L204-L221
[sonnet]: https://github.com/microsoft/verus-proof-synthesis/blob/cbf9c0c6337b224fd8e5b7cb4e01ae65c0f98bc1/leaderboard/data/verusage-bench-results.json#L64-L125
[opus]: https://github.com/microsoft/verus-proof-synthesis/blob/cbf9c0c6337b224fd8e5b7cb4e01ae65c0f98bc1/leaderboard/data/verusage-bench-results.json#L640-L701
[aeneas]: https://github.com/AeneasVerif/aeneas/blob/ab0f2177190919e93e9ad19ede397c239ab229eb/README.md#L14-L18
[external]: https://github.com/AeneasVerif/aeneas/blob/ab0f2177190919e93e9ad19ede397c239ab229eb/README.md#L153-L164
[translation]: https://github.com/AeneasVerif/aeneas/blob/ab0f2177190919e93e9ad19ede397c239ab229eb/README.md#L96-L124
[rattle]: https://github.com/anthropics/rattle/blob/3237c1496bb7566637d2bacf51c67d8c984d4e56/skills/rattle/SKILL.md#L13-L24
[research]: https://github.com/anthropics/rattle/blob/3237c1496bb7566637d2bacf51c67d8c984d4e56/README.md#L68-L89
[standard]: https://github.com/model-checking/verify-rust-std/blob/0c3989b97ab775898790f7819b6eac3022ce256b/README.md#L7-L22
[mix]: https://github.com/model-checking/verify-rust-std/blob/0c3989b97ab775898790f7819b6eac3022ce256b/README.md#L28-L46
