# Aiur V1

Read [V1.md](V1.md) and only the relevant brief, for example `node docs/v1.mts 9061`. Confirm your pull request targets `v1`. The root of this checkout is the V1 root. Proposed package paths start at `components/<slug>/` with no extra prefix.

- Keep research read-only with respect to the runtime, paid trials and ticket activation. An implementation needs a separate instruction, a caller and a current scope.
- Experiments are off by default. “The A/B/C/D test” means the [four-way demo](docs/research/2026-12-15-aiur-v1-component-review/benchmark/ABCD.md). `node docs/v1.mts abcd` reads the plan. Only prepare a proposal on request. Wait for explicit owner sign-off on that proposal before any experiment, including a free pilot. Ordinary component work ends with its own checks.
- Treat the reviewed component spec as the source of design intent. Check the issue, active claims, overlapping work and current PRs before editing. Resolve conflicts in the affected part. Continue independent work.
- Prefer a native capability, a short skill or a small dependency behind an Aiur package when it satisfies the same caller test. Keep Bash, TypeScript and Rust available. Require measurements for optimization.
- Start with the smallest direct test and one failure or recovery case. Run `node --test checks/*.test.mjs` on Node 24. Report skips, uncertainty and the exact revision. These checks cover the branch and research. Add the affected package checks with the first implementation.
- Before rebuilding, run `node docs/v1.mts reuse 9061` with your issue or component ID. Inspect one relevant V0 file or example. Use the [dashboard map](docs/research/2026-12-15-aiur-v1-component-review/implementation/launch/V0-REUSE.md#dashboard) to preserve existing views. Reuse working behavior, keep licenses and attribution, and explain any replacement. Keep V0 runtime, services, suite and release workflows outside V1.
- Keep the issue, specification, public docs and homepage consistent. Land the design on `v1` and carry its reviewed inputs into a companion PR from `main`. Preserve unrelated site work and link both PRs.
