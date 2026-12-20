# Keep a game rule portable across projects

**Check the project's own code when practical.** A hypothetical C game client uses a [small function](consumer-transfer.h) for the [inventory transfer](TRANSFER.md) from the JavaScript study. Its project can check that function without adding Dafny, Lean or Rust to the build. This is a research fixture. It changes neither Aiur nor OGM.

Both versions of the C function passed **4,050 ordinary comparisons**. A [CBMC][tool] check caught a deliberate mistake in one version. Adding a single example then reproduced it in the native binary. This is evidence about a seeded mistake. It gives no estimate of how often real projects need a solver.

## One requirement, different guarantees

Move exactly the positive amount requested when the source can supply it and the destination has space. Refuse otherwise. Preserve both stacks on refusal, conserve the total and never exceed capacity. A full destination must reject one more item.

The same rule allows a valid transfer that exactly fills the destination.

| Check | Domain and result | Remaining work |
| --- | --- | --- |
| [Dafny source and generated JavaScript](TRANSFER.md) | Proof over natural numbers with a valid initial destination. Generated code agreed with an independent consumer on 4,051 valid calls. | Check the shipped adapter, numeric conversions, runtime and storage. |
| [C assertions](consumer-check.c) under CBMC | One loop-free call, four unsigned 16-bit inputs, initial destination at most capacity. All six contract assertions and ten arithmetic checks passed on the original. | Validate parsed inputs before conversion. Check the compiler output, real caller and concurrent writes separately. |
| C binary built by GCC | The same 4,050 small inputs as the JavaScript study, plus one boundary replay. JavaScript's additional large integer lies outside this C interface. | These observed results alone make no universal claim about either binary or language. |

CBMC analyzed the original source symbolically over all 65,536² × (65,536 × 65,537 / 2) admissible tuples. No loop bound is needed on that path. The harness compares the sum in a wider type. The tested platform uses 32-bit `int`.

The result depends on the specification, input assumption, C model, preprocessing and solver. The two implementations share a requirement. We did not establish their equivalence.

## Why the revision and assumptions matter

1. **Change the implementation.** The mutant narrows the sum before comparing with capacity. Adding one to 65,535 now looks like zero and wrongly succeeds. All 4,050 small examples stayed green. The original report belongs only to the original source.
2. **Keep the reviewed harness.** CBMC failed five of 17 checks, including the success condition, conservation and two conversions. A hand-reduced replay with source 1, destination 65,535, quantity 1 and capacity 65,535 failed the success condition in the compiled mutant. Save that case as a cheap permanent regression.
3. **Change the harness.** Restricting inputs to the small examples made all 17 checks pass on the same mutant. A new green report on the right source still failed to answer the original question. Treat that scope change as a separate review.

Under the [V1 procedure](../../2026-12-15-aiur-v1-component-review/implementation/integration/VERIFICATION.md#one-procedure-for-any-repository), the project owns the property, test driver and approved command. Keep the tool-specific report in its ordinary CI artifact. Bind the result to the exact candidate and trusted attempt.

Match the reviewed harness, input domain, build flags, checker version, selected assertions and environment before interpreting success. A different revision needs a fresh run. A different assumption needs its own decision.

Preserve a failed input in the project's native tests. Aiur can consume the evidence without learning C syntax or running a second solver.

## Reproduce locally

Linux x86-64, GCC 14.2.0, [CBMC 6.11.0][release] from the [Kani study](FORMAL.md#kani-and-the-actual-rust-function). Only the `cbmc` executable and C toolchain are needed.

The CBMC executable's SHA-256 here was `01ae2ae74a9dc5673631e42256f780393081650f4a22d6f4220566c0deb1643a`. Keep the [conversion and overflow checks][flags]. The negative control deliberately triggers a native assertion in a scratch directory.

```bash
set -eu
ulimit -c 0
p=docs/research/2026-12-17-reuse-options/probes
work=$(mktemp -d)
cp "$p/consumer-check.c" "$p/consumer-transfer.h" "$work"
cd "$work"
printf '%s\n' "$work"
echo 'dcf59f7462277f429904f1d1769eb9b9e89971888c7bd3e370f411e37c27e4de  consumer-check.c' | sha256sum -c -
echo 'c489fe938a01b1a02b8ee2e4244ca6952b9910408ee6a33c035c79183511fa2c  consumer-transfer.h' | sha256sum -c -
ccflags=(-std=c11 -O2 -Wall -Wextra -Werror)
checks=(--c11 --arch x86_64 --os linux --unsigned-overflow-check --conversion-check)
gcc "${ccflags[@]}" -DREPLAY consumer-check.c -o original
./original
cbmc "${checks[@]}" consumer-check.c > original.log
grep '0 of 16 failed' original.log

# Challenge the same specification with a faulty candidate.
cp consumer-transfer.h original.h
sed 's/n > capacity - dst/(uint16_t)(dst + n) > capacity/' original.h > consumer-transfer.h
gcc "${ccflags[@]}" consumer-check.c -o small
./small
if cbmc "${checks[@]}" --trace consumer-check.c > bad.log; then exit 1; else test "$?" = 10; fi
grep '5 of 17 failed' bad.log
grep 'assertion actual.moved == valid: FAILURE' bad.log
gcc "${ccflags[@]}" -DREPLAY consumer-check.c -o replay
if ./replay 2> replay.log; then exit 1; fi
grep 'actual.moved == valid' replay.log

# Deliberately weaken the input assumption on that candidate.
sed '/__CPROVER_assume/a\    __CPROVER_assume(capacity <= 8 && n <= 9 && src <= 8);' consumer-check.c > narrow.c
cbmc "${checks[@]}" narrow.c > narrow.log
grep '0 of 17 failed' narrow.log
```

[tool]: https://github.com/diffblue/cbmc/blob/820ff0f555b43fb78e0cd9332e498461bd14244b/README.md#L9-L16
[release]: https://github.com/diffblue/cbmc/releases/tag/cbmc-6.11.0
[flags]: https://github.com/diffblue/cbmc/blob/820ff0f555b43fb78e0cd9332e498461bd14244b/doc/man/cbmc.1#L264-L275
