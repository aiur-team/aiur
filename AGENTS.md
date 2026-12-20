# Aiur V1

Read [V1.md](V1.md) and only the relevant brief, for example `node docs/v1.mts 9061`. Confirm your pull request targets `v1`. The root of this checkout is the V1 root. Proposed package paths start at `components/<slug>/` with no extra prefix.

- Keep research read-only with respect to the runtime, paid trials and ticket activation. An implementation needs a separate instruction, a caller and a current scope.
- Treat the reviewed component spec as the source of design intent. Check the issue, active claims, overlapping work and current PRs before editing. Resolve conflicts in the affected part. Continue independent work.
- Prefer a native capability, a short skill or a small dependency behind an Aiur package when it satisfies the same caller test. Keep Bash, TypeScript and Rust available. Require measurements for optimization.
- Start with the smallest direct test and one failure or recovery case. Run `node --test checks/*.test.mjs` on Node 24. Report skips, uncertainty and the exact revision. These checks cover the branch and research. Add the affected package checks with the first implementation.
- Use V0 only for a named piece of evidence. Keep licenses and attribution when reusing code. No V0 bootstrap, runtime, services, test suite or inherited release workflows belong here.
- Keep the issue, specification, public docs and homepage consistent. Land the design on `v1` and carry its reviewed inputs into a companion PR from `main`. Preserve unrelated site work and link both PRs.
