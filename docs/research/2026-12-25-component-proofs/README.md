# Formal checks of four Aiur V1 components

**[30 December replay](CURRENT.md)** · A later attempt no longer hides an earlier dispute. The original findings and commands below describe the 25 December subject.

**25 December 2026.** Subject: `v1` at `0a8fda60bb0e36b2e47de4289494104b6395d7c0`. The four source files are listed [below](#exact-subject). A changed file makes these results history until they run again.

**Result.** Each rule holds in its proof or model, and the real TypeScript agreed with it on every compared case. The TypeScript itself is **tested, not proven**: Lean and TLC never read it. Four [findings](#findings) need an owner.

| Component and rule | Lean or TLC | Real code compared | Differences |
| --- | --- | ---: | ---: |
| **Review Policy** `evaluateReview` · an added link never removes the need for a human | `theorem` · any number of links and rules | 791,280 | 0 |
| **Component Tests** `assess` · after the input checks, passed needs an exact, latest, successful observation | `theorem` · any number of observations | 694,333 | 0 |
| **Agent Runner** `reserveAttempt` · at most one admission, and a retry that returns finds it | `model` · 5,200 states, 3 callers, 2 calls each | 11,556 | 0 |
| **Work Claims** `claim` · live leases never share a file | `model` · 92,608 states, 10 requests, times 0 to 2 | 926,080 | 0 |

The comparisons are `fixture` evidence. They are many examples, not all inputs.

## What each check says

**Review Policy** (#9113) · [ReviewLinks.lean](ReviewLinks.lean). With policy, PR, assigned ticket and approvals fixed:
- `links_only_strengthen`: if a human was required, adding links keeps it required.
- `foreign_links_ignored`: links to another repository change nothing.
- `exception_is_scoped`: in a repository that requires humans, self-review is enough only with a rule for this ticket **and** this PR.
- `missing_approval_stays`: no link can finish a PR that still lacks a required human approval.

*Permitted:* ticket 42 on PR 17 may use self-review. *Refused:* the same ticket on PR 18, or a pasted link to ticket 42.

**Component Tests** (#9340) · [AssessRows.lean](AssessRows.lean) and the earlier [EvidenceScope.lean](../2026-12-17-reuse-options/probes/EvidenceScope.lean), rechecked.
- `passed_is_exact_and_latest`: digest, case, kind and checker all match, the result is a pass with evidence, and it comes after every other row.
- `unrelated_ignored` and `exact_success_passes`: evidence for another scope changes nothing, and one exact success is accepted.

The theorems start **after** the input checks. They assume well-formed rows, a `checkRef` for formal cases, exact repeats removed, producers authenticated for that checker, and one row per observation ID. Without unique IDs the Lean rule accepts a pass and a contradicting failure under one ID, and the file shows that example. The real function returns `invalid_evidence` there. Only the comparison covers that check, not the proof.

*Permitted:* a failure followed by a later pass. *Refused:* another checker, kind, digest or environment, a pass followed by an unfinished rerun, and two rows with unknown or equal order.

**Agent Runner** (#9061) · [AttemptAdmission.tla](AttemptAdmission.tla). Another caller may run between the read and the write, and any reply may be lost. The comparison runs the real SQLite statements with up to three connections and lets another caller run before each statement.

*Permitted:* one admission is reachable. *Refused:* a second admission, a second payload, and "denied" for a caller that already won. The lost-reply rule holds only when a retry returns. It does not promise that one does.

This is about the **saved admission only**. Whether a provider starts one worker belongs to #9063. The earlier [RunnerRecovery.tla](../2026-12-17-reuse-options/probes/RunnerRecovery.tla) gives the same five results again: a retry after "not found" can start two workers.

**Work Claims** (#9069) · [ClaimGrants.tla](ClaimGrants.tla). All 92,608 states TLC reached were loaded into the real function, and each of the ten requests was sent to it. The comparison stops if a state is missing, and a first request must leave a saved receipt, also when it lost.

*Permitted:* a second owner at the next generation, and unrelated work side by side. *Refused:* overlapping files, two winners for one generation, overlapping children, and a repeat that changes anything.

Writes after a transfer or expiry belong to #9071 and are not covered.

## Can the checks fail?

Yes. Each was run against deliberate mistakes:
- **Real code:** 14 copies with one mistake each ([broken.sh](broken.sh)). The comparison found every one.
- **Proofs:** 7 weakened rules ([proofs.sh](proofs.sh)). Lean rejected every one. A rejected proof alone is no counterexample. The broken copies of the code supply those.
- **Models:** 9 broken or deliberately too strong rules, and 3 for the earlier probe ([models.sh](models.sh)). TLC returned a trace for every one.

## Findings

1. **Work Claims needs a clock that never steps back.** Reproduced on the real function: ticket 1 is released at time 1, ticket 2 takes the same file, then the store reports time 0. Both leases are live, and the old holder can hand out a child claim. `ConditionalStore` asks for "authority time" but does not say this. *Owner:* #9071. Smallest fix: state it in the interface, and refuse a time earlier than the last one saved.
2. **A grant can be revoked between the check and the admission.** TLC shows it in four states. `reserveAttempt` trusts the grant evidence it is given, so evidence that is already old is accepted. *Owner:* the provider handoff in #9062 and #9064, which must check again when the worker starts. Recovery in #9063 only reads.
3. **A link can replace one missing proof with another.** A PR in self-review mode without self-review is unfinished. If a human already approved it, adding a link to a ticket that requires a human makes it finished. Lean proves this can happen only with that approval, and BO-14 accepts a human approval in place of self-review. It needs a decision only if self-review should be required as well. *Owner:* #9113.
4. **`assess` never compares the producer.** The requirement has no producer field, so a pass from any named producer counts. The earlier Lean model does require it. The caller must filter producers first. *Owner:* #9340 and PR Check #9098.

The research also pins a TLC download that no longer exists: the project rebuilt its `v1.8.0` file on 24 December 2026. All cases gave the same result with that new build and with the unchanging `v1.7.4`. Pin `v1.7.4`.

## Assumptions and limits

- Trusted input is taken as true: policy and identities, producers and attempt order, grants, authority time.
- Work Claims assumes the store runs read, decision and write as one step. TLC shows two winners when it does not. No real store exists yet to test.
- Agent Runner was replayed in one process with several connections. Several processes at once can also return "database is locked", which is not covered.
- Nothing here shows that work eventually finishes. No live worker, provider or gateway was used.
- The author of these checks also reviewed the four pull requests. An independent reviewer still has to confirm that the statements say what the project means.

## Run it again

Lean and TLC run on the files in this folder. The components run in a container without network, with a read-only disk and no user files.

| Tool | Version | SHA-256 |
| --- | --- | --- |
| Lean | 4.37.1, commit `6be762c4`, no Mathlib | `dd354d8f12414de3ca9c53290c70c38f4272bd6d6c9b659da24fd3438873bea1` |
| TLC | 2.19, release `v1.7.4` | `936a262061c914694dfd669a543be24573c45d5aa0ff20a8b96b23d01e050e88` |
| TLC | `v1.8.0`, build 2026.12.24.201134 | `9b36e67cd0e1200c7c9cb7cb33ee3b23ace9df55d15e90a9a939f04a5a771ea1` |
| Java | Temurin JRE 21.0.13.1+2 | `18f44fab9065217f3ba61d0eef8a7b5f3c3713aa7293001b0d4ac10ede3850f0` |
| Node | 24.18.0 | |

```bash
set -eu
here=docs/research/2026-12-25-component-proofs   # from the repository root
# Use Node 24 as `node`. proofs.sh and broken.sh need it to make the changed copies.
# First set LEAN, JAVA, TLA_JAR and an empty folder OUT, all as absolute paths.
bash $here/proofs.sh "$LEAN" "$OUT/proofs"
bash $here/models.sh "$JAVA" "$TLA_JAR" "$OUT/models"
"$LEAN" --run $here/ReviewLinks.lean > "$OUT/review.table"
"$LEAN" --run $here/AssessRows.lean > "$OUT/evidence.table"
bash $here/broken.sh components "$OUT/broken"
# In the isolated container:
node $here/compare.mts components review "$OUT/review.table"
node $here/compare.mts components evidence "$OUT/evidence.table"
node $here/compare.mts components claims "$OUT/models/claim.dot"
node $here/compare.mts components attempts
# Each folder in $OUT/broken must report differences and exit with 1.
```

These checks are research. They add no CI job, required check or runtime dependency.

## Exact subject

| File | SHA-256 |
| --- | --- |
| `components/review-policy/policy.ts` | `1962bf0dcfe3008fb27ced79f3221412a1c971067883246789825f2a6a24a46a` |
| `components/group-testing/src/assess.ts` | `4628a24d1c214787bd320d05ccb7cec2e01b1fb5653f4ffc4fe827021ae44723` |
| `components/group-runner/src/attempt.ts` | `ea8355492fc47a6b626c0e6283300c65a919713ada806449e5a9931174a1e8be` |
| `components/work-claims/src/claim.ts` | `b04f5b5c8e62efef6fd62b5ca3610754649ef38794ff22ab9b596955ca2f35c6` |
