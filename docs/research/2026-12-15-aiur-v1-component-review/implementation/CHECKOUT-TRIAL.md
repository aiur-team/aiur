# Can one Git process verify the same checkout facts?

**Preregistered local research • 16 December 2026.** BO-26's first example needs a checkout root and a full revision. Try deleting one process. This is a narrow cost experiment with fixtures. No implementation, network requests, provider usage or production checkout edits.

## Before collecting

- A runs `git rev-parse --show-toplevel` followed by `git rev-parse --verify HEAD`. B runs `git rev-parse --show-toplevel --verify HEAD`. Same Git executable and working directory. A nonzero status invalidates the entire output, including any plausible first line.
- Make 60 independent temporary checkouts, each with a space in its path, a nested directory, two empty commits and a detached HEAD at the first. Alternate AB and BA, 30 pairs each. Include Git startup and output collection. Use Node's monotonic clock. Time the complete two-fact read, excluding repository construction. Git runs in fresh processes with already accessed files. This tests warm files only.
- Before each timed pair, read both ways in the unborn repository. Both must refuse. Recover by adding the commits and require byte-identical root, newline and first revision from both timed reads. Any wrong output, failed recovery or timeout invalidates adoption. Stop after 60 pairs with no outlier removal or early stopping.
- Primary metric is wall nanoseconds per read. Require **more than 20% paired median improvement** to justify changing a working recipe. This is a proposed local threshold, meaningful for eliminating one of two similar calls. Require a one-sided exact sign test at 0.05 and no observed p95 increase. Hold the Git executable, output size, number of dependencies and external effects constant. No extra process, cache, background worker or durable state.
- Reject a general optimization claim even if this passes. Serial trials on one host can share noise. Memory, other platforms, changing HEAD during a read, the full checkout and verified delivery remain separate tests. If mean time to delivery is dominated by provider work, spend no engineering effort here.

Apply [the existing review rule](LEAN.md) and its [checker](tools/proof.mts). Keep raw observations and report failures.
