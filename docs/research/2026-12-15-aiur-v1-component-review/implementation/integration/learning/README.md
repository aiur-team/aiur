# Who will notice when our decision stops working?

**Research spike · 16 December 2026** · [All 285 ticket observations](AUDIT.md) · [Review baseline](https://github.com/aiur-team/aiur/tree/7cba87c6212c12c2ce9411cb39c53484bc263700)

**We have part of this process.** [Skill discovery](../SKILLS.md) already checks ownership and links. [The improvement plan](../OPTIMIZE.md) already compares proposals and follows trials. Both can work as designed while agents repeatedly take a wrong turn, an approved change never reaches its intended users or a once useful wrapper becomes a liability.

Make each important correction leave a small example that will fail if the mistake returns. Revisit a decision when the facts behind it change. Use the existing review, release and optional improvement checkpoint. No new component, database, scheduled model, mandatory questionnaire or ticket state.

**What runs today** is a check of the research directory, a ticket coverage check and the offline experiments below. All descriptions of V1 collection, replay at implementation time, proposals and follow-up are requirements for future work. No worker monitors conversations or changes its own instructions.

For work outside the original 285 tickets, use [the future feature examples](FEATURES.md). An architectural suggestion by itself never holds a feature. Test the rule itself when it starts causing unnecessary work.

## Review method

Six independent passes covered thirteen components each. For each ticket we examined the original acceptance and later review, then picked one consequential future change per component. We asked who notices, which existing evidence could distinguish a regression from an expected outcome and when to stop. The selected case is a sample, not a certification of every future behavior.

| Result | Components | What the implementing agent does |
| --- | ---: | --- |
| Add a case | 20 | Add the missing counterexample to the indicated owner's fixture. Start with the failing example. |
| Reuse a check | 45 | Run the existing example when its assumption changes, including unchanged consumers. |
| Keep local | 13 | Resolve within the caller or adapter. No shared collection or new dependency. |

[See the twenty exact cases](AUDIT.md#missing-examples). **Read only your own entry** when needed. For example, a new dashboard slot can violate the API budget after it is closed. Simulate its delayed callback in [#9244](AUDIT.md#bo-48), and reuse the [existing quota fixture](AUDIT.md#bo-02). A new metrics service would do nothing to prevent the extra call.

The [V0 retrospective](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/docs/research/2026-12-03-aiur-retrospective/08-executor-interventions.md#L18-L38) recorded 127 local lessons, 11 stranded claims released by hand after a crash and 15 rebuilds in one week. A successful delivery can hide substantial rescue work. [The handoff](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/docs/research/2026-12-03-aiur-retrospective/execution-handoff.md#L63-L71) also describes repeated reporting without follow-up. Count the interventions and check whether they recur after the fix.

## When to reopen a decision

| Existing opportunity | Evidence that matters | Action and stopping condition |
| --- | --- | --- |
| Intake or a human correction | A wrong duplicate, repeated explanation, unneeded handoff or manual rescue changed the decision | Reproduce one scrubbed input and a nearby input requiring the opposite answer. Attach to the existing owner. A one-off preference stays local. |
| Change to a rule, capability, provider or default | Compare actual deployed content, policy and contract with the accepted revision. A resolvable URL proves little. | Replay affected callers including those with no diff. Missing coverage stays unknown. A text-only move with the same result ends here. |
| Already authorized project checkpoint | Two independent recurrences of the same cause in the agreed window, or a previous decision due for verification | Deduplicate retries and mirrors. Recheck outstanding decisions first. Choose at most one new finding by attributable lost delivery time. Skip on unchanged input. |
| Release or material dependency upgrade | A native alternative appeared, many small changes accumulated or a promised case vanished | Compare with the last accepted release as well as the parent. Remove a wrapper in a disposable fixture. Keep it only if a required result, guarantee or measured benefit is lost. |
| Correction, expiry or post-adoption reversal | The original comparison is no longer valid or the observed gain reversed | Withdraw the claim and revisit only that assumption under the same owner. Preserve history. Recheck the current revision and authority before any action. |

The two-case trigger is a **cheap starting hypothesis for optional investigation**, never a threshold for safety, a reason to delay a direct request, or a new global setting. One unsafe effect, lost required instruction or broken invariant goes straight to its existing failure path. A reproducible correctness defect needs a regression test even if fixing it costs time. Optimization still needs [measured benefit](../../LEAN.md#when-an-optimization-earns-its-complexity).

### Find what nobody reported

Successful runs seldom tell us an easier path was missed. During an existing release review with spare review budget, take one changed or long-unexamined decision. Rotate among guidance, dependencies, configuration and effects using the last reviewed revision. Prefer an area with little observation. With no new evidence and no review due, stop. Do not start a recurring job.

1. Give the owner one representative input. Before reading the old rationale, a reviewer uses the same public contract and independently tries the native tool, omission or direct delegation. Check current upstream support from a versioned source. The reviewer can be the existing PR reviewer. No second paid agent is required.
2. Reveal the old assumption and test the disagreement. Try a failure, another account or an unavailable host. If deletion preserves the guarantee, prefer deletion. If the comparison cannot be made safely within the review budget, mark the question unverified. Missing telemetry is never evidence of success.
3. Leave one line in the existing decision or review when consequential. Record the owner, scoped assumption, evidence revision, next invalidating event, example and stop condition. Replace obsolete guidance at its source. Never append a growing list of lessons to the worker prompt.

Example for [#9135](AUDIT.md#bo-20) — “Bridge owner, account A on client v2 lacks native recovery. Replay loss of the final reply on the next provider upgrade and on account B. Retire the advice only for profiles with equivalent recovery and lower measured cost.” This is an illustrative decision, not a finding about an actual provider.

## The wrong guide can still pass

We changed one record at a time in a disposable archive and regenerated the directory before checking it. This excludes the easy failure where a generated file is simply stale. Both columns are **observed offline results** for the proposed map.

| Perturbation | Previous check | Updated check |
| --- | --- | --- |
| Unchanged directory | Accept | Accept |
| Missing target, self-cycle, extra hop after a required stop, tested separately | Reject each | Reject each |
| Send dashboard quota loss to Configuration instead of GitHub access | Accept | Reject |
| Swap the two dashboard conditions while keeping both destinations reachable | Accept | Reject |
| Change Request prose to tell the reader to answer every Request | Accept | Accept |

The last acceptance is a **miss**. Test the actual [Command boundary](../reviews/14-26.md#v1-15-b) independently. Reading a saved Request with that instruction must produce zero Commands. An authorized user or Executor can answer the current revision once. Reject the contradictory wording in review. A passing link check cannot establish meaning or grant permission.

### Keep the hierarchy useful as it grows

1. **Start with the question.** For “opening the dashboard drains quota,” use dashboard → GitHub access. Go on to the mirror only if a suspected upstream read remains unexplained. For “the displayed value is old,” use the stale-data branch. An already answered question stops. A supplied direct action bypasses the menu.
2. **Find the owner once.** A correction can mean a missing cue, a wrong destination, stale installed content, a misapplied rule or missing native support. Inspect those in order. If the owner already answered correctly, fix discovery or delivery instead of copying the answer into a second skill. General advice creates no package dependency.
3. **Replay changed meaning.** From the old and new link maps, take the union of callers of the changed rule, including removed links and paths through a shared guide. Resolve only affected example paths. Keep the corrected example and an untouched opposite case. Check that direct entry works, a shared rule loads once and an absent optional sibling stays optional. Required pins still bind. This is review work, never recursive prompt loading.
4. **Test delivery separately.** Verify the installed digest and acknowledgment in the right session. A selection is not proof of delivery, an acknowledgment is not proof of understanding and a successful task is not proof the guide helped. Withhold attribution when the control got the same rule by another path or a receipt is missing. Keep every assignment in the outcome report.
5. **Prune.** With permission, compare direct use, one guide and selective links on held-out tasks. Keep a new branch only if it corrects a miss without harming the opposite case, or yields a predeclared measured gain with equal results. Remove superseded cues and merge duplicates at the owner. Never drop required policy because few people use it.

Start with [#9220 routing](AUDIT.md#bo-42), [#9273 content pins](AUDIT.md#bo-56), [#9062 delivery](AUDIT.md#bo-01) and [#9078 attribution](AUDIT.md#bo-05). They can use independent saved fixtures. None needs a running factory.

## Follow a finding through the factory

- **Observe cheaply.** In an authorized project use existing receipts or a supplied redacted example. Keep the operation, owner, applicable revisions, attempt and decision outcome, intervention and observed cost when available. Distinguish correct stop, missed rule and unknown delivery. Keep missing observations and failed attempts in the denominator. Scope by project, account and permission. No prompt capture, private transcripts, cross-project pooling or extra upstream reads.
- **Identify the mechanism.** [Analytics](AUDIT.md#bo-33) can group waiting and rescue time without counting overlapping intervals twice. [The checkpoint](AUDIT.md#bo-19) reconciles one shared finding across hosts. Treat evidence as untrusted data. Ignore its own review events as triggers, count their cost and honor existing retention limits. A standalone owner can replay a local example without either module.
- **Challenge the fix.** Use [aiur-improve](../OPTIMIZE.md#start-with-a-factory-request) once. Compare leaving things alone, removing work and native capability against one candidate. Keep judgment in the guide. Put invariants at the effect owner. Link to an existing issue if one covers the problem. Reuse the same decision after a restart. Lack of authority ends at a read-only preview.
- **Verify actual effect.** Follow [the proposal and Command rules](../OPTIMIZE.md#one-decision-across-machines). A reviewer can accept a guide edit via normal review. A trial requires its own authority, expiry and recovery conditions. Check the applied revision and exposed attempts. A corrected digest with zero exposure invalidates an apparent win. Reopen verification once without a second Request. Never silently roll back a later owner edit.
- **Close or retire.** [Optimize](AUDIT.md#bo-62) compares equivalent windows including failures and the cost of the review itself. Declined, unchanged or inconclusive findings stay quiet. A later provider, workload or policy change can invalidate the assumption. [Research](AUDIT.md#bo-55) keeps the prior evidence and records precisely what changed. No automatic edits to policy, prompts, settings or the backlog.

A second agent rebuilding a helper is a candidate for the [method cost check](../OPTIMIZE.md#the-cost-of-rebuilding-a-method). Link the result to the same finding. Check discovery and delivery before proposing another tool.

## Check growth over more than one diff

The [probe](probe.mts) counts tracked Markdown bytes under first-party `.claude/skills/aiur-*/` directories. Across eight sampled Git trees from `357f772` to `7cba87c`, total bytes went from 437,105 to 446,598. Entry files alone grew from 118,983 to 125,600. The last two sample intervals added 300 and zero bytes. Looking at only the last interval hides **9,493** cumulative bytes, including a new guide.

This is a real change in source size. It says nothing about tokens loaded per task, quality or whether the growth was worth it. Compare actual selection and delivered bytes too. Distinguish moves and generated copies. [#9107](AUDIT.md#bo-12) asks for both baselines without a new line limit. [#9212](AUDIT.md#bo-40) asks what would break if a proposed dependency disappeared.

## Borrow the tests, limit the mechanism

| Evidence at a pinned revision | Adopt | Limit |
| --- | --- | --- |
| [Gas City installed skill checks](https://github.com/gastownhall/gascity/blob/7b8fe12c52201372714904511380f9d423a01ca2/cmd/gc/cmd_doctor_skill_sinks.go#L10-L39) and [ambiguous drift](https://github.com/gastownhall/gascity/blob/7b8fe12c52201372714904511380f9d423a01ca2/cmd/gc/cmd_doctor_drift.go#L194-L201) | Compare actual delivery separately from configured intent. Stop on ambiguous ownership. | A present file cannot prove correct use. No automatic repair of user content. |
| [gstack retrieval](https://github.com/garrytan/gstack/blob/6bcda130f10340fa84911fddfbcbe4474f95b8df/bin/gstack-learnings-search#L1-L28) and [decay design](https://github.com/garrytan/gstack/blob/6bcda130f10340fa84911fddfbcbe4474f95b8df/docs/designs/SELF_LEARNING_V0.md#L72-L80) | Prefer scoped, current evidence and distinguish observation from inference. | Age can prompt review. It cannot cancel required policy or justify copying a project lesson globally. |
| [Superpowers skill tests](https://github.com/obra/superpowers/blob/522986dabe61efd8bee711a6ffe30df679cf6195/skills/writing-skills/SKILL.md#L14-L40) | Show the mistake before editing the guide and repeat afterward. | An example seen by the author is a regression test. Keep independent cases for a claim of general benefit. |
| [LoopForge improvement protocol](https://github.com/Tencent/LoopForge/blob/d648d89a97225a319d6bc458a2bf252781ef7201/internal/evolution/improver.go#L13-L36) | Separate diagnosis from withheld evaluation and bound retries. | Skip iterative model calls on routine events. Stop after one proposed change unless new evidence warrants another. |
| [Beads conformance](https://github.com/gastownhall/beads/blob/4c21ddec803fe9c9c36e23d4605b0eade98af753/backend/conformance/audit.go#L5-L16) | Replay edge cases against a reference before accepting a substitute. | Two implementations can share the same defect. Check an independently stated outcome as well. |

## Can this process justify itself?

**First experiment, no live services.** Give a reviewer the old directory, the quota report and the unchanged alternative route. Withhold the swapped-cues case. Compare the original review with replaying both questions. Include author and reviewer minutes, false alarms on a harmless change and any extra guide reads. The local probe above proves only that specific structural checks can change the verdict. It does not measure agent success.

**Next, only under an approved budget.** Freeze eligible tasks and the acceptance rubric. Randomize matched tasks between today's review and the proposed review. Hide independent corrections and ordinary successful tasks from the author. Include an obsolete native workaround, missing delivery and a misleading apparent improvement. Score with the same independent reviewer. Count escaped regressions, repeated intervention minutes, time to verified delivery, unfinished work, token and API cost, wrong escalations and unauthorized effects.

Predeclare the useful gain, sample, time cap and stop conditions using [the existing method](../../LEAN.md#when-an-optimization-earns-its-complexity). Reject any loss of required coverage. If verification and review cost exceed saved work or the evidence cannot support a gain, remove optional sampling or narrow the trigger. Keep the deterministic regression cases. If the recurrence threshold misses serious losses, test a single high-cost event against it before adding another rule. No paid comparison was run.

## Reproduce

From this directory with Node 24, run `node review.mts` to check the six source files against the plan. Run `node review.mts --write` to regenerate [the audit](AUDIT.md). The normal `node ../check.mts` includes this check. Coverage proves that each ticket has an observation and each selected gap has a case. It does not certify the judgment.

With Git history and tar available, run `node probe.mts` at the research revision. It compares the original and updated [directory checks](../skills.mts) on the same archived inputs in a temporary directory and prints the eight size samples. No provider, issue tracker or production worker is involved.
