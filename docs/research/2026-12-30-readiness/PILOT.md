# What can a second verification agent settle?

31 December 2026 · [#10405](https://github.com/aiur-team/aiur/issues/10405) · [All 48 candidate rules](RULES.md) · [Readiness](README.md)

**Give the next agent one question. Does every retry of the same Runner reservation return the original identity?** The previous check accepted a version that returned a conflict to every repeat caller. A small change to the comparison exposed 72 wrong answers. The actual implementation passed. This work can run alongside Open Game Maker QA and needs no provider account or new merge check.

## Copy this assignment

> On the assigned, trusted V1 revision, study only Runner’s `reserveAttempt(intent, db)` **without a binding**. Follow the repository’s current assignment and Verify instructions. Start at this [pilot](PILOT.md) and [comparison](../2026-12-25-component-proofs/compare.mts#L140-L195). Reproduce the false negative below in disposable files. Independently state the contract for three identical valid callers sharing one continuously trusted database. Derive the expected replies from the intent and committed reservation. A conflicting intent must stay refused. Include a successful return after reopening. Keep admission, grant freshness and dispatch out of this claim.
>
> Spend at most two hours on this first pass. Return the smallest counterexample, source and checker revisions, assumptions, named positive and negative cases, counts and separate time and cost entries. Show that existing controls still fail for the expected reason. If the operation changed, the source is untrusted, or the reference and owner disagree, report the gap and stop. No product edits, live jobs, deployment or new gate. Propose a permanent comparison only if it would cover something the direct test misses.

The two-hour limit is a suggested investigation budget. The new evidence to seek is **interleaved matching retries plus a changed intent and reopen**. One existing [direct test](../../../components/group-runner/src/attempt.test.ts#L32-L52) already handles a sequential reconnect. Do not mistake a second copy of that test for broader assurance.

## Three rules worth maintaining

The [earlier study](https://github.com/aiur-team/aiur/blob/173fc52a2defe7c8fbd37b816354a1d394c2c848/docs/research/2026-12-25-component-proofs/CURRENT.md) checked [4f5b2206](https://github.com/aiur-team/aiur/tree/4f5b2206fefd2915fb7f19094a40344869971e2c). I compared all seven [source hashes](../2026-12-25-component-proofs/CURRENT.md#pins) at [fe1a9760](https://github.com/aiur-team/aiur/tree/fe1a9760bffbb00b2ea109f267511bf9f5d59687) and replayed the checks there. All seven matched. The checked operations stayed fixed across 29 first-parent commits. The result applies to those inputs only.

| Rule and failure cost | Independent result | Comparison with TypeScript on this revision |
| --- | --- | --- |
| **Runner** · [reserveAttempt](../../../components/group-runner/src/attempt.ts#L62) · duplicate admission can start costly work twice | [TLC admission](../2026-12-25-component-proofs/AttemptAdmission.tla) · 5,200 distinct states, three callers, two payloads, at most two calls each. At most one admission, one bound payload, and a returning winner’s retry finds its saved result. | 11,556 checks, zero differences. Real SQLite, statement pauses and simulated grants. The reference begins **after reservation**. A separate part of the comparison allowed at most one returned ID across three reservation callers. |
| **Tickets** · [claim](../../../components/work-claims/src/claim.ts#L76) · competing writers can discard work | [TLC grants](../2026-12-25-component-proofs/ClaimGrants.tla) · 92,608 distinct states. One repo, three work items, two holders, ten fixed operations including three child requests, times 0–2. No overlapping live leases, one winner per work and expected generation, disjoint children, nondecreasing generations and stable receipts. | 926,080 checks, zero differences. Each state × ten operations. The importer supplies the saved clock and each child’s generation and expiry. Requires canonical scopes, one atomic store and nondecreasing authority time. No competing machines observed. |
| **Review** · [evaluateReview](../../../components/review-policy/policy.ts#L95) · editable text could bypass a human decision | [Five Lean theorems](../2026-12-25-component-proofs/ReviewLinks.lean#L45-L110) over arbitrary rule and link lists. Adding links retains human requirements, foreign links do nothing, exceptions have exact scope, a missing approval stays missing, and a switch from missing self-review to satisfaction requires human approval. | 791,280 checks, zero differences. The comparison uses lists of up to two rules and links, two PR numbers and one current head. Assignment, PR, identities and approvals are trusted and fixed as links vary. A pasted ticket cannot grant an exception. A qualifying approval already on the head can satisfy a stricter rule. Model-family independence is outside this proof. |

**Why these boundaries?** Runner added [read-only inspection](https://github.com/aiur-team/aiur/commit/e21475a205bc014e60acc04ae506cc6cf59ae160) while keeping one conditional admission. Work Claims added [authority time and child expiry](https://github.com/aiur-team/aiur/commit/4e2120e747ccab357fc53f8d1236107543d79960). Review added [independent model evidence](https://github.com/aiur-team/aiur/commit/adb92f56a31e0e2329c2e3bc1fc1224568cd0f68). Preserve the narrower rule only while those changes leave its assumptions true.

**Control outside the three pilots.** [Tests](../../../components/group-testing/src/assess.ts) matched all 694,333 comparisons. [AssessRows.lean](../2026-12-25-component-proofs/AssessRows.lean#L61-L143) contains six named theorems. Three concern the earlier judge. Three cover the current wrapper. Distinct reports for one producer and attempt block the case, a current pass inherits the original exact and latest success requirement, and a single valid success can still pass. This assumes well-formed rows, unique IDs after deduplication, authenticated producers and trustworthy ordering. Of the comparisons, 402,733 used the Lean table and 291,600 separately exercised duplicate identities.

**Separate TypeScript model.** `node components/verify/tools/check.mts 9340` passed seven [BO-77 reference checks](../../formal/BO-77.mts). That invocation does not call the implementation. The caller must still filter trusted producers before `assess`.

The four implementation runs total **2,423,249 comparisons and zero differences**. Keep the [historical disagreements](../2026-12-25-component-proofs/CURRENT.md#what-changed) attached to their dates. The old judge missed a change of meaning in 3,660 cases. The old grant importer dropped facts in 311,618 cases. Those earlier results stay separate from defects observed in this run. A theorem count or number of compared rows cannot establish a percentage of the product verified.

## Lost reply · what remains held?

Runner records the local admission. The host owns dispatch, observation and release. The arrows describe required decisions. No provider action was observed here.

```mermaid
flowchart TD
  A["Store K and original intent"] --> B["Bind once by conditional update"]
  B --> R["Saved admission for K"]
  R --> H{"Host checks current authority at dispatch"}
  H -->|valid| S["One original send"]
  H -->|revoked or unclear| W["Hold and reconcile K"]
  S -->|reply lost or process interrupted| W
  R -->|admission reply lost| W
  W --> I["Retain K and capacity. Inspect original store and worker"]
  I -->|missing or delayed| U["Outcome unknown. Keep held and surface recovery"]
  I -->|running| O["Observe the same attempt"]
  O -->|exit reported| F{"Future starts fenced and process tree empty?"}
  I -->|independent stop or non-start evidence| F
  F -->|yes| C["Settle K. New work needs separate authority"]
  F -->|no| U
  U -.-> X["FORBIDDEN · second start on missing reply"]
  style X fill:#762525,color:#fff,stroke:#f87171
```

If the original request is still travelling when a lookup returns empty, a resend can arrive first. The original can then arrive second. [RunnerRecovery](../2026-12-17-reuse-options/probes/RunnerRecovery.tla) found a four-state violation for retry after a miss. It checked **at most one start** and **truthful positive lookup** for one original and two reconnects in observe-only mode (15 states) and with provider-enforced same-key deduplication (38). The latter is a hypothetical provider contract. The no-resend rule can leave work unstarted. The stronger “always started” condition failed.

[Admission](../2026-12-25-component-proofs/AttemptAdmission.tla) also exposes a four-state revocation between reading a grant and writing the decision. The caller must serialize current authority with the external action. [Inspection](../../../components/group-runner/src/attempt.ts#L27-L54) alone neither releases a slot nor permits dispatch. A restored database cannot rule out a start elsewhere. Keep the [separate host exercise](JOURNEY.md#2-qualify-one-real-start-first) and [#9064](https://github.com/aiur-team/aiur/issues/9064) for actual provider observation. Scripted responses and local tests do not count as field evidence.

## What the existing comparisons missed

The [standard replay](../2026-12-25-component-proofs/CURRENT.md#reproduce) rejected eight weakened Lean rules, reproduced twelve expected TLC counterexamples and detected all fifteen deliberately incorrect TypeScript copies. I then changed one additional condition per disposable copy. **Each new fault passed its original comparison.** Direct tests caught every one.

| Intentional defect | Why the comparison missed it | Existing tests on the copy |
| --- | --- | --- |
| Return `conflict` on a repeated reservation insert | [Distinct ID count](../2026-12-25-component-proofs/compare.mts#L170-L193) ignores strings. One ID and two refusals pass. | [Runner](../../../components/group-runner/src/attempt.test.ts#L32-L52) · 1 of 15 failed |
| Ignore a missing host grant | [Prepared calls](../2026-12-25-component-proofs/compare.mts#L147-L156) always set `host: true`. Only ownership varies. | [Runner](../../../components/group-runner/src/attempt.test.ts#L53-L77) · 1 of 15 failed |
| Accept an owner’s approval on the previous head | [Approval inputs](../2026-12-25-component-proofs/compare.mts#L21-L40) supply the current head or no approval. | [Review](../../../components/review-policy/policy.test.ts#L64-L76) · 1 of 6 failed |
| Permit the saved repository clock to go backward | [Importer](../2026-12-25-component-proofs/compare.mts#L97-L129) sets the saved observation to the modeled instant. The TLC clock counterexample is separate. | [Claim](../../../components/work-claims/src/claim.test.ts) and [transfer](../../../components/work-claims/src/transfer.test.ts#L141-L174) · 12 of 25 failed |

The unchanged direct suites passed 15, 6 and 25 cases respectively. These four examples reveal **limits of the comparisons**. No new defect in the reviewed implementation was demonstrated.

### One small change to the checker

In a scratch copy of [compare.mts](../2026-12-25-component-proofs/compare.mts), before closing the connections in `trial`, read the stored ID independently for the three-reservation trials. Check each entire response. The 6 × 6 statement-pause choices add **108 checks**. The existing count assertion first refused the changed domain, as intended. Set the scratch count to 11,664.

```ts
if (calls.every(c => c.reserve)) {
  const saved = open[0].prepare('SELECT attempt FROM attempts WHERE key=?').get(intent.key)
  assert.equal(typeof saved?.attempt, 'string')
  for (const answer of answers) same(answer, { attempt: saved!.attempt }, input)
}
```

The subject still agreed on every check. The conflict copy disagreed **72 times**, twice per pause combination. Removing the conditional update gave 272 differences and checking grants before saved admission gave 2,808, as before. Ignoring host permission still gave zero. A stronger answer check says nothing about an input we never vary. This scratch test reads the final database row, so it still needs independent evidence for correct intent, authority and persistence across reopen. No checked-in checker or runtime changed.

## What it cost to find out

**One offline refresh on 31 December, UTC.** The agent’s assignment clock started at approximately 03:44:30. By 03:50:47 the source checks, original replay and four extra challenges had taken about **6 minutes 17 seconds elapsed**, including waiting on tools. Inspection, control preparation and replay overlapped. The first validated draft of the two research pages, including the 48-row ranking, was ready at 03:59:32, about 15 minutes elapsed from assignment. That shared interval includes all earlier work and excludes later edits, independent review and CI. It is one observation with tools already available.

| Scope | Original direct comparison | Table generation and original comparisons including broken copies | Separate focused agent interval for extra challenges |
| --- | ---: | ---: | --- |
| Runner | 1.75 s | 5.31 s | 03:49:32–03:49:54 · 22 s, two extra faults |
| Tickets | 33.23 s | 187.43 s | 03:49:54–03:50:47 · 53 s, clock reversal |
| Review | 1.24 s | 5.41 s | 03:49:14–03:49:32 · 18 s, stale approval |
| Tests control | 1.05 s | 10.53 s | No extra challenge |

The first time column is included in the second. Runner and Tickets use no Lean table. Review and Tests include generation of their tables in the second column. Agent intervals cover the focused inspection, invocations and receipt of results after shared preparation. They overlap the end of the main replay. The full sequence from starting Lean to finishing the last original comparison took **251.75 s**. This includes shared proof and model scripts (6.90 s and 34.53 s), creation of the broken copies (1.54 s) and shell overhead. Command boundaries used Bash `EPOCHREALTIME`. Do not add these intervals to the assignment clock.

| Phase | Agent elapsed | Hands-on human review | Queue | CI | Tokens and cost | New product defects | Added time to ship |
| --- | --- | --- | --- | --- | --- | --- | --- |
| First authoring of each of the three rules | Unknown | Unknown | Unknown | Unknown | Unknown | Unknown | Unknown |
| Unchanged Runner, Tickets and Review | Shared and focused intervals above | Unmeasured | None submitted | None submitted | Unmetered | 0 demonstrated across these checks | Unknown |
| Runner comparison change only | 30 s, 03:52:02–03:52:32 including six calls taking 9.61 s | Unmeasured | None submitted | None submitted | Unmetered | 0 demonstrated, one checker gap narrowed | Unknown |
| Actual behavior change in any of the three | No change run | Unknown | Unknown | Unknown | Unknown | Unknown | Unknown |

A simulated fault measures whether the check notices it. It cannot price a real change of contract. There were no paid trials or external provider calls in these checks. Input, output, cached tokens, subscription allocation and any attributable infrastructure cost were unavailable for **each** pilot. No defensible monetary total follows. This research imposed no release condition. Observed incremental delivery delay still needs a matched timeline.

**Separate provenance check, 31 December, 04:57:01–04:58:13 UTC.** The 72 seconds from assignment lookup to receipt of the release metadata included 6.2 seconds for the query. No jar was downloaded or proof repeated. This excludes writing the note, review and CI. Tokens and cost were unmetered.

## What to budget

Planning estimates in **engineering hours** for one engineer with the tools and a settled rule. These are separate from the measured agent and command times. They exclude human review, setup, CI, queue and provider qualification. Confidence is low until a second person repeats the work.

| Rule | Build a comparable check from scratch | Routine refresh | Changed rule | What drives the range |
| --- | ---: | ---: | ---: | --- |
| Runner admission | 8–16 h | 0.5–1 h | 4–12 h | Re-derive statement order, shared key and returned answers. A new storage primitive changes the model. |
| Tickets ownership | 16–24 h | 1–2 h | 8–16 h | Reconstruct children and receipts, vary expiry, compare all ten operations and confirm the importer independently. |
| Review links | 8–16 h | 0.5–1 h | 4–8 h | Recheck the policy split and theorem hypotheses. Changing the definition of an eligible approval may require a separate rule. |

These narrow the [original estimates](MEASUREMENT.md#what-verify-can-claim) using an eight-hour day. Allow one session for the specification, one for the checker and controls, and more for an evolving store or counterexample. Reuse the existing checks before budgeting new work. The earlier **36–72 engineering hours** covered the first inventory and independent review across all groups. That estimate cannot predict the marginal delay of a PR.

For the next run record each affected rule’s base and head, checker and tool versions, changed assumptions, start and stop times, human active minutes, queue wait, CI duration, input/output/cache usage, priced charges or unknown, and independently confirmed defects. Record aborted runs as well. Compare the time the same revision was otherwise ready with the time a required correction or decision actually released it. Count only the part not overlapping other work. If neither timeline is available, leave delay unknown. Keep routine refreshes parallel. Raise an actual wrong answer to its existing owner.

## Reproduce without changing a component

Use a trusted copy of [fe1a9760](https://github.com/aiur-team/aiur/tree/fe1a9760bffbb00b2ea109f267511bf9f5d59687) in a disposable environment with no credentials. Match the [tool and source pins](../2026-12-25-component-proofs/CURRENT.md#pins). The local replay used Node 24.22.3, Bash 5.2.37, OpenJDK 21.0.13, Lean 4.37.1 and the pinned TLC jar. Check archive bytes before use.

**Check the jar before running TLC.** For Runner and Work Claims, `sha256sum "$TLA_JAR"` on a trusted copy must match `660e7b331afbf57249801377f8352d12d953c838bf94e1dedd6b4c42bc6766c8`. On 31 December 2026, [GitHub’s v1.8.0 metadata](https://api.github.com/repos/tlaplus/tlaplus/releases/tags/v1.8.0) listed `tla2tools.jar` asset `975008454` with SHA-256 `649f217632db06cd5ae2f6e4fc82a0ea0872e6471f7b6b59fe19a3e02db5abdf`. GitHub recorded the asset update at 00:38:53 UTC and release publication at 00:42:02 UTC.

If the pinned jar is unavailable, leave the independent repeat of those bounded checks unverified. A different binary needs a separate run record with its own digest, bounds, controls and results, even if the counts match. The Lean checks and the standalone Runner reservation comparison can run independently of TLC. The Work Claims comparison needs the graph from its corresponding TLC run.

With matching inputs, run the [current commands and controls](../2026-12-25-component-proofs/CURRENT.md#reproduce) first. Keep their `here`, `out`, tables and graph.

For each new fault copy only the listed files under a separate temporary `components/` directory, retaining paths. Use [replace.mts](../2026-12-25-component-proofs/replace.mts) to require one exact substitution. Pass the copy as the first argument to `compare.mts` in place of `components`. Run `node --test` on the listed test files before and after. A crash, missing import or incomplete domain is never a detected fault.

| Comparison | Files relative to the component | Single edit in the disposable source |
| --- | --- | --- |
| `attempts` · [group-runner](../../../components/group-runner/src) | `src/{attempt,admission,identity,attempt.test}.ts` | Wrap the reservation INSERT statement’s existing call as `if (db.prepare(…).run(…).changes === 0) return 'conflict'`. Keep the original arguments. |
| `attempts` · fresh copy | Same files | Remove the `grant.host !== true` clause and its following OR from the grant check. |
| `review` · [review-policy](../../../components/review-policy) | `policy.ts`, `policy.test.ts` | Remove `reviewed === head &&` from the approval filter. |
| `claims-current` · [work-claims](../../../components/work-claims/src) | `src/{lease-store,claim,transfer,claim.test,transfer.test}.ts` | Remove the final `now < last` alternative including its preceding OR from `observeTime`. |

After these checks, try the scratch comparison change above. Keep the historical baseline unchanged. Record a versioned result and the assumptions behind it using [Verify](../../../components/verify/SKILL.md). Leave presentation with [#10332](https://github.com/aiur-team/aiur/issues/10332).

**Defer a promise of eventual progress.** Once the cross-component review contract settles, ask whether every unanswered review reaches recovery or **visible escalation**. First specify who persists the outstanding wait, how time advances, when an eligible worker must be scheduled and which observer can see the escalation. Stop the scheduler or withhold a reply as a counterexample. Without those assumptions an indefinitely silent run is possible. The safety checks above cannot rule it out.
