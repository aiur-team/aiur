# How can new features stay simple without getting stuck?

**16 December 2026** · [Everyday guidance](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/CONTRIBUTING.md#reuse-before-invention) · [Initial ticket audit](AUDIT.md) · [When to revisit a decision](README.md#when-to-reopen-a-decision)

**Decision.** Apply the same engineering principles to every future Aiur feature. Leave the design open to the engineer. Keep the original 285 packets as a dated plan. No feature needs to enter that plan to qualify for ordinary development. Carry the short guidance into the V1 branch even if the research archive is absent.

**Scope.** The contributor and worker guidance is usable today. The four examples below specify future V1 behavior. This study adds no runtime, bot, permission, PR field, mandatory check, ticket state or background scan. Every repository keeps its own policy.

## What we learned from V0

- [The structure review](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/docs/research/2026-12-03-aiur-retrospective/01-growth-and-structure.md#L37-L65) found only 0.14% of normalized six-line windows repeated. An earlier analysis put 35 of 36 candidate boundaries in one cycle. These are different snapshots. Splitting files left shared state in place. A duplicate-line threshold would miss the harder problem of multiple paths making the same decision.
- [A second reconciler](../history/landing.md#land-03) kept acting on stale review evidence after the first repair. When a rule changes, check unchanged callers too. Keep the decision at one owner and let each interface present the result.
- [One permission question](../history/lifecycle.md#life-09) reportedly delayed four workers for about 17 hours each. [Pauses consumed all ten slots](../history/lifecycle.md#life-08) in another incident. A suggestion must never create a wait. A necessary decision stops only its dependent action. Preserve reservations for a worker whose termination is uncertain.
- [A local hold](../history/budget.md#api-04) fired with 4,447 requests left upstream. Show which limit actually fired, who can change it and what clears it. Repeating the same attempt cannot resolve a policy decision.

[gstack's review](https://github.com/garrytan/gstack/blob/6bcda130f10340fa84911fddfbcbe4474f95b8df/review/SKILL.md#L115-L123) separates concrete failures from simplification advice. [Superpowers](https://github.com/obra/superpowers/blob/522986dabe61efd8bee711a6ffe30df679cf6195/skills/receiving-code-review/SKILL.md#L67-L83) asks the engineer to verify a suggestion against actual callers and constraints. Borrow those distinctions. Neither needs to become a required review stage.

## A practical limit on the launch rules

The [packet checker](../../tools/scope.mts#L7-L16) accepts an assigned path and at most one adjacent test. We ran the same path under two names. The assigned ID passed and the invented ID failed with `Unknown V1 ticket`. That is correct for reserved launch work. Applying that check to general engineering would rule out a new feature before seeing its behavior.

We counted paths in the last 100 first-parent, non-merge commits ending at [3061bea](https://github.com/aiur-team/aiur/commit/3061bea2a70e43f7fd0993188b2b34c8ef95f4ae). **27 changed one path, 30 changed two and 43 changed more than two.** All seven commits touching the sampled TypeScript or Rust extensions changed more than two. A universal two-path limit would flag at least 43 of these historical changes. The sample mixes features, fixes, tests and docs. It cannot establish a false-positive rate or predict V1 performance.

The [stage filter](https://github.com/aiur-team/aiur/commit/d5eb9d3e5cb4c783d093da362cfb1be849d4b24f) touched 26 paths including tests and user docs. Even [weighted scheduling](https://github.com/aiur-team/aiur/commit/f27f959aa6d18894c2b08488230acee507684794) used only two paths but placed its tests elsewhere. Review the behavior, ownership and affected paths together. A cohesive change can cross files. A one-line change can violate authority.

## What the agent does next

| Situation | Default action | When to stop |
| --- | --- | --- |
| Small feature within an existing owner | Reuse the closest implementation and focused tests. With no historical match, use the requested example. | Finish through normal review. No research pass. |
| Similar-looking code or a larger diff | Check whether the same rule must change together. Use the existing PR to explain a material tradeoff. | Once resolved, move on. No waiver, retry loop or new approval for a preference. |
| New boundary, writer, dependency, option or persistent cost | Try omission or the native path. Keep the smallest alternative that satisfies the guarantee. Reuse the owner's failure case and check an existing caller. | If the added surface is necessary and in scope, proceed. A new capability needs a cost bound. A claimed optimization needs [comparative evidence](../../LEAN.md#when-an-optimization-earns-its-complexity). |
| New information invalidates an assigned plan | Preserve the goal and working evidence. Update assumptions within authorized scope. For a reserved path conflict, coordinate only the overlapping edit. | The agent can still explore in isolation, prepare tests and deliver independent work. Never rename a launch task to bypass its scope. |
| Required evidence unavailable or binding rule broken | Name the affected action, source rule, observed result, owner and smallest legitimate recovery. Unknown required evidence cannot authorize the effect. | Resume after fresh proof or an authorized decision. Ordinary repository checks, grants and merge protections always apply. |

A tentative similarity, missing optional guide or stale historical link cannot create a block. An existing required check may fail for a tooling reason. Report that distinction, repair the checker or use the repository's supported resolution path. Never weaken an assertion, manufacture evidence or silently change policy.

## Four acceptance examples

These use saved inputs in existing tickets. No fixture needs another module installed. Each has a legitimate path forward as well as an adverse case.

### Intake

[#9088](https://github.com/aiur-team/aiur/issues/9088) — Add a local filter for paused tickets without a BO identifier. The tracker already supplies the visible causes. A similar active issue changes who may resume work. Recommend the filter as distinct and reuse the read result. For a second request for the identical filter, extend or reuse the first proposal. Make no tracker writes. No launch ID or design escalation is needed.

### Code health

[#9108](https://github.com/aiur-team/aiur/issues/9108) — A new CLI formatter, a test and a help page change together. A display fallback and an authorization check look similar but treat unknown data differently. With a complete baseline and no boundary violation, report similarity as advice with no blocking finding. In the same fixture add a forbidden private import. Identify that exact edge. Remove it and only the advice remains. Never recommend sharing a fallback that would grant access.

### Review policy

[#9114](https://github.com/aiur-team/aiur/issues/9114) — With all current required checks satisfied, replay a nonbinding simplification suggestion twice. It creates no unmet requirement, dismissal or Request. Add an actual finding at the configured blocking threshold. The requirement remains unmet despite the same suggestion or the author's dismissal. Recompute after a valid correction under the effective policy. The check grants no landing authority.

### Improvement checkpoint

[#9132](https://github.com/aiur-team/aiur/issues/9132) — Replay two independent reviews in which the same heuristic caused unnecessary work, plus one mirrored observation. Attribute two occurrences to one rule owner. Reuse one finding and propose narrowing the heuristic. A later window with no exposure proves nothing. Replaying the finding must add no wait, worker, policy edit or duplicate question.

## How a rule earns its place

1. **Start locally.** Preserve the smallest correction at the owner and one counterexample where the original behavior was right. For example, a new saved dashboard view must not trigger remote reads, while the authorized refresh still reaches the fake transport. A recurrence through another interface extends that same test.
2. **Try advice first.** At the existing [checkpoint](../OPTIMIZE.md#where-the-judgement-lives), compare matched changes with and without the suggestion on saved examples. Count genuine failures caught, escaped regressions, legitimate changes delayed, retries, intervention minutes and time to verified delivery including unfinished work. Include the cost of acting on bad advice. Without comparable exposure, report uncertainty.
3. **Require a counterexample before proposing stronger enforcement.** Demonstrate a specific binding guarantee, a repeatable failure and a safe case that still passes. Show how a legitimate alternative can satisfy the same outcome. If the distinction needs judgment, keep it advisory. Only the authorized policy owner can change required checks. Existing safety obligations apply immediately.
4. **Correct the process itself.** When equivalent warnings repeatedly lead to workarounds, check whether the rule is the defect. Review one suggested revision against both cases. Remove optional guidance that adds cost without demonstrated value. Repair an overbroad required check at its owner while preserving the guarantee. Do not accumulate per-ticket exceptions.

**Smallest disproof.** In the same offline review, try the three-path formatter and a one-line forbidden import. If the first needs a waiver, the second goes undetected, or an advisory alone changes eligibility, revise the proposed process before activation. The path experiment below ran. The four V1 behavior examples remain unimplemented and no throughput gain is claimed.

## Reproduce the measurements

Run these from the repository root with Git history and Node 24. The second invocation inside the loop intentionally fails on the unknown ID.

```sh
plan=docs/research/2026-12-15-aiur-v1-component-review/implementation
for id in V1-01-A future-feature; do
  printf '%s\0' components/group-runner/src/attempt.ts | node "$plan/tools/scope.mts" "$id"
done
```

Count paths with Python 3. Renames count both paths. The sample ends at `6d21f42` when walking backward.

```python
import collections, subprocess
def git(*args):
    return subprocess.check_output(["git", *args])
tip = "3061bea2a70e43f7fd0993188b2b34c8ef95f4ae"
revs = git("rev-list", "--first-parent", "--no-merges", "-100", tip).decode().split()
counts = collections.Counter()
for rev in revs:
    files = git("diff", "--no-renames", "--name-only", "-z", rev+"^", rev).split(b"\0")[:-1]
    label = "one" if len(files)==1 else "two" if len(files)==2 else "over two" if files else "empty"
    counts[label] += 1
    if any(p.endswith((b".ts", b".tsx", b".mts", b".cts", b".rs")) for p in files):
        counts["TS/Rust "+label] += 1
print(len(revs), revs[-1], sorted(counts.items()))
```
