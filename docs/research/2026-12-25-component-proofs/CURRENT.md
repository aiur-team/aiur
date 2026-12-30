# When a later result hides an earlier dispute

30 December 2026 · [#10339](https://github.com/aiur-team/aiur/issues/10339) · [V1 subject](https://github.com/aiur-team/aiur/tree/4f5b2206fefd2915fb7f19094a40344869971e2c/components) · [Original study](README.md)

**Require a single account of each attempt.** Two distinct reports from the same producer for the same attempt leave its case unverified. A later run cannot settle the dispute. Check the records before relying on a green or red result.

| Decision | Evidence for the rule | Checks against TypeScript | Differences |
| --- | --- | ---: | ---: |
| [Accept a test result](AssessRows.lean) | Lean theorem over lists of arbitrary length | 694,333 | 0 |
| [Require human review](ReviewLinks.lean) | Lean theorem over arbitrary lists of rules and links | 791,280 | 0 |
| [Admit a Runner attempt](AttemptAdmission.tla) | TLC, 5,200 states, 3 callers, up to 2 calls each | 11,556 | 0 |
| [Grant a work claim](ClaimGrants.tla) | TLC, 92,608 states, 10 requests, times 0–2 | 926,080 | 0 |

These are 2,423,249 comparisons on a fixed revision. Lean checks the decision rule. TLC explores a bounded model. Both need a separate comparison with the implementation. None of these results establishes production behavior, live recovery or package readiness.

## What changed

| Ordered input for one required case | Original rule | Current rule |
| --- | --- | --- |
| A failed once, then B passed with a fresh evidence ID | Passed | Passed |
| Two different observation IDs for A, then B passed | Passed | Unverified |
| Two different observation IDs for A, then B failed | Failed | Unverified |
| Exact replay of one ID | Ignore the copy | Ignore the copy |
| Same ID with different content | Invalid evidence | Invalid evidence |

A and B are distinct attempts. They never share a receipt.

**Component Tests.** Keeping the earlier judge against the new code produced 3,660 differences. All became unverified, including 1,500 earlier passes and 2,160 earlier failures. [The proof](AssessRows.lean#L109-L143) adds three checks.

- `disputed_attempt_blocks` covers a duplicate attempt anywhere in the required scope, even before the latest result.
- `current_pass_requires_original` carries the earlier exact, latest, successful evidence requirement forward.
- `current_exact_success` keeps a single valid success usable. Always refusing would fail this check.

The theorem starts after validation and removal of identical replays. It assumes distinct observation IDs, well-formed data, a named checker for formal evidence and an authenticated producer. The caller still has to select trusted producers. The Lean table has 402,733 cases. The comparison adds 291,600 pairs with one ID to exercise input validation separately.

**Work Claims.** The old importer returned 311,618 differences on the new code. It omitted the stored authority clock and rebuilt child grants with file names alone. Restore the original generation and expiry from the corresponding child receipt and supply the clock at the modeled instant. The same inputs then agree in every state. This assumes one grant operation per modeled child and a monotone authority clock. It does not exercise a real clock regression, database migration or competing hosts.

**Runner.** The SQLite wrapper now forwards the statement options for integer and array reads. It still inserts pauses at statement boundaries and checks admission and retry through the actual operation. The comparison checks at most one reservation ID. It does not require every matching reservation retry to succeed. TLC also reproduces a grant revoked between a read and the admission write. Dispatch is outside this model and needs its own fresh check. [Live acceptance](https://github.com/aiur-team/aiur/issues/9064) remains separate.

**Review Policy.** Adding a link retains an existing requirement for human review under the [original assumptions](README.md#what-each-check-says). No change to the reference was needed.

## Reproduce

Use a trusted copy of these research files and a clean subject at `4f5b2206fefd2915fb7f19094a40344869971e2c`. Run from the subject root. Point `here` at the updated study if it lives in another checkout. Set `LEAN`, `JAVA` and `TLA_JAR` to absolute paths. Use a disposable directory with no credentials. The comparisons use temporary local files and real SQLite connections.

```bash
set -euo pipefail
here="${here:-$PWD/docs/research/2026-12-25-component-proofs}"
out=$(mktemp -d)
bash "$here/proofs.sh" "$LEAN" "$out/proofs"
bash "$here/models.sh" "$JAVA" "$TLA_JAR" "$out/models"
"$LEAN" --run "$here/AssessRows.lean" current > "$out/current.table"
"$LEAN" --run "$here/ReviewLinks.lean" > "$out/review.table"

node "$here/compare.mts" components evidence "$out/current.table"
node "$here/compare.mts" components review "$out/review.table"
node "$here/compare.mts" components attempts
node "$here/compare.mts" components claims-current "$out/models/claim.dot"
```

**Check the checks.** Lean rejected eight weakened rules. TLC returned twelve expected counterexamples, including the earlier recovery probe. The comparison must report a nonzero difference for each of the 15 deliberately broken copies. A crash or missing import fails the exercise.

```bash
bash "$here/broken.sh" components "$out/broken" current
count=0
for copy in "$out"/broken/*; do
  case "${copy##*/}" in
    evidence-*) kind=evidence data="$out/current.table" ;;
    review-*) kind=review data="$out/review.table" ;;
    attempts-*) kind=attempts data='' ;;
    claims-*) kind=claims-current data="$out/models/claim.dot" ;;
    *) exit 1 ;;
  esac
  rc=0
  node "$here/compare.mts" "$copy" "$kind" "$data" > "$out/result" || rc=$?
  test "$rc" = 1
  grep -E "^$kind: [0-9]+ comparisons, [1-9][0-9]* differences$" "$out/result"
  count=$((count + 1))
done
test "$count" = 15
```

**Repeat the historical comparison.** In a separate checkout of [the original subject](https://github.com/aiur-team/aiur/tree/0a8fda60bb0e36b2e47de4289494104b6395d7c0), keep the updated harness. Omit `current` when generating the assessment table and use `claims` instead of `claims-current`. The four original comparisons also returned zero differences. Against the newer subject, the historical assessment table reproduces the 3,660 disagreements. Each source change needs a fresh replay.

## Pins

Node 24.22.3 · OpenJDK 21.0.13 · Lean 4.37.1 (`6be762c4`) · TLC release v1.8.0, build 2026.12.27.014309. The TLC download changed since the [first run](README.md). Verify the bytes as well as the release label.

| Input relative to `components/`, or tool archive | SHA-256 |
| --- | --- |
| `group-testing/src/assess.ts` | `5c755783f4f7bbfe43af6ef1b1d01019ca44f79cf40b2aeaf2b6835939d7c69c` |
| `review-policy/policy.ts` | `f53c9c4857128b8aac75103bab163af773009eeaac9868214569f357990014d9` |
| `group-runner/src/attempt.ts` | `f81e4c8613357bb0c08f084bfc5267a890ab0cfbff33a4f6d07c413879123acc` |
| `group-runner/src/admission.ts` | `dd51ec22a9cb0ec3997e592a9b4da74cb40d789e85f220454ce4d76ed194cbc2` |
| `group-runner/src/identity.ts` | `af31ef8ebae5148dda85a01e93e314171179ae59f90c7453d515d67bc0dc1067` |
| `work-claims/src/claim.ts` | `1498995d6d2fd41cb8241a6a0545f6dff4808a783362056a50ed98490501cf29` |
| `work-claims/src/lease-store.ts` | `ba8b37a4399a4343db1b902789c39c01b027bc999aa688b5b9edcd6f6e74e03d` |
| `lean-4.37.1-linux.tar.zst` | `dd354d8f12414de3ca9c53290c70c38f4272bd6d6c9b659da24fd3438873bea1` |
| `tla2tools.jar` | `660e7b331afbf57249801377f8352d12d953c838bf94e1dedd6b4c42bc6766c8` |
