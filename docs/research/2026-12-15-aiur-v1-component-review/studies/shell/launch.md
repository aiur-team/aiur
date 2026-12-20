# Does replacing a Bash launcher with Rust help?

**Local Git microbenchmark · 16 December 2026**. A Rust forwarding executable saved a paired median of **0.30 ms** over a fresh Bash forwarding process. It won 66 of 120 blocks. Calling Git directly was simpler and had the smallest median on this host. For one revision check, these measurements give little reason to distribute another binary.

## What was measured

One Linux x64 machine ran the same absolute Git executable against a temporary checkout with a space in its name. Each operation resolved the checkout's `HEAD` with `git -C <directory> rev-parse --verify HEAD`. The baseline launched Git directly. Each other arm used a fresh process to replace itself with Git using the same arguments and environment.

| Launcher | Median ms | p95 ms | Median paired difference from direct, ms |
| --- | ---: | ---: | ---: |
| Direct | 3.98 | 6.72 | 0.00 |
| sh (dash) | 5.25 | 8.51 | 1.24 |
| Bash | 6.17 | 10.35 | 2.21 |
| Compiled Rust | 5.72 | 8.59 | 1.94 |
| Fresh Node | 46.69 | 76.82 | 42.16 |

Differences are computed inside each block before taking the median. This explains why subtracting the two independent medians gives a different result. The distributions overlap. This single host supplies no general performance ranking.

Each arm returned the expected revision and separately failed for a missing ref with status 128. After five warm-up successes per arm the harness timed **600** successful calls in 120 sequential blocks. It rotated order, reversing every five blocks. The clock covers process creation, optional launcher, Git execution, output collection and successful status handling. The verifier checked the returned revision outside the timed interval.

## Reproduce

Run from this directory on Linux with Git, Bash, sh, Node 24 and a local Rust compiler. [Raw nanoseconds and versions](timings.json) are in the fixed column order in the header. [The harness](launch.mts) compiles its throwaway Rust forwarder once before measurement. [The summary](summarize.mts) interpolates quantiles at zero-based fractional rank p × (n − 1).

```sh
node summarize.mts
node launch.mts > /tmp/local-launch.json
node summarize.mts /tmp/local-launch.json
```

The observed versions were Git 2.56.1, Bash 5.2.37, rustc 1.97.1 and Node 24.22.3. The shell arms use a command string with positional parameters and exec. Rust uses Unix CommandExt. Node uses the experimental Unix execve API for comparability. The benchmark omits compilation, installation, persistent hosts, user startup files, a real agent, remote access, concurrency and multi-step parsing.

**Decision.** From an existing Node process, invoke Git once. From a shell, do the same. Avoid starting a new JS process per file. Measure a complete request before optimizing launch. A different workload involving many forks, a long-lived process or substantial computation could reverse the tradeoff. Test that workload with equal correctness, cleanup and installation requirements. The [factory trial](../../BENCHMARK.md) remains unrun.
