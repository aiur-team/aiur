# aiur retrospective, 2026-03 to 2026-12

Research spike, 2026-12-03. Status: **evidence only**. This document does not decide between a rewrite and a repair.

## The question

The operator asked whether aiur was left to design itself for too long, and whether the code base is now too messy and nested to make stable. This spike reads the whole history: 4,519 commits, 4,336 issues, 4,265 PRs, 389 hourly meta-check logs, Executor handoffs and lesson notes, and the daemon's alert feed. Sources and limits are in [methods.md](methods.md).

## Summary

1. **aiur is productive but not self-running.** It merged 3,701 PRs. But on the days it was measured, only about 18% of merges were feature work (target: 95%). Most of the rest was repair, CI and flake work. A supervising AI session, the Executor, does manual work that the system cannot do for itself: 465 hand-written reviews, 27 workaround scripts, 127 incident notes.
2. **The landing path is the main bottleneck.** Logged zero-merge windows add up to at least 18 h. Up to 40 approved PRs waited at once. Flake and quarantine items make up about 10% of the tracker.
3. **State is implicit and spread out.** Ticket state lives in 198 GitHub labels (27 `agent:` states, 20 `nuc:` copies), in 276 gate, guard, hold and lease modules, and in prose rules. Tickets strand in states that nothing moves: 74% of open issues are parked and 21% have no state label.
4. **The code is coupled, not copy-pasted.** Elixir grew about 12 times in under six months, to 459,527 lines in 3,123 files. Duplication is low (0.14%). But the daemon is one Mix app around one orchestrator process with a 100-field state. In September, 35 of 36 candidate boundaries formed one dependency knot. A 500-line file gate split files without cutting that knot.
5. **Repair work does not shrink.** About one third of merged PRs repair earlier behaviour, every month since May. Fixes come in chains ("still", "after #N": 179 titles). Change requests rose from about 0% to 42-49% of PRs once formal review began.
6. **Stability costs come from the design and from operations together.** The orchestrator stopped answering 168 times in 4 days. Each restart costs 20 to 26 min without dispatch. API budget, model limits, host load and free CI runners each stopped the fleet more than once.
7. **The operator's sense is partly right.** "Messy" fits the coupling, the state sprawl and the rule bloat. "Deeply nested" fits the directory tree (up to 6 levels) and the call paths, but code nesting is moderate: 7.4% of files break the 2-level rule.

## Patterns ranked by cost

The rank is a judgement. It weighs lost fleet time, lost operator and Executor time, and how often the pattern recurs. One headline cost is given for each pattern; the theme files have the rest.

| Rank | Pattern | Headline cost | Theme file |
| --- | --- | --- | --- |
| 1 | The system needs a full-time supervisor | Feature share about 18% of merges (range 5-33%) against a 95% target | [08](08-executor-interventions.md) |
| 2 | Approved work cannot land (merge queue, CI, flakes, stale bases) | At least 18 h of logged zero-merge windows; recent p90 time to merge 7.3 days | [04](04-merge-queue-and-ci.md) |
| 3 | Gate, label and state sprawl | 74% of open issues parked; about 68 worker-hours lost on one permission gate | [05](05-gates-labels-and-state.md) |
| 4 | One coupled daemon (one app, one process, one state) | 35 of 36 boundaries in one knot; 12 times growth in under six months | [01](01-growth-and-structure.md) |
| 5 | Repair work that does not shrink; fix chains | About 1 in 3 merged PRs is a repair, flat since May | [02](02-defects-and-fix-chains.md) |
| 6 | Daemon stalls, crashes and restart cost | 168 unresponsive episodes in 4 days; 5 to 6.5 h a week without dispatch from restarts | [03](03-daemon-stability.md) |
| 7 | GitHub API budget exhaustion | 237 budget items; 2 full-fleet pauses; 605 holds in 30 min at peak | [07](07-github-budget.md) |
| 8 | Model-provider limits stop the fleet and the Executor together | About 7 h offline on one day (10-22) | [03](03-daemon-stability.md) |
| 9 | Config, skill and instruction bloat | 313 to about 406 config keys; 4.5 MB of skills; 2 config crashes in one day | [06](06-config-skill-and-instruction-bloat.md) |
| 10 | Multi-machine coordination | 89 gateway tickets, about 0% enabled in production | [09](09-multi-machine.md) |

Also: [what worked](10-what-worked.md) and [what to keep, what to drop](11-keep-and-drop.md).

## Timeline in brief

- **March to May.** First commits (March); GitHub tracker from 05-18. 113 of 156 May PRs closed without merge.
- **June to August.** Fast growth with almost no review (median 0 reviews per PR until August). A long-lived `develop` branch merged back in huge PRs (#1331, 269 commits). First budget crisis (08-21). The Executor role and hourly meta-checks begin.
- **September.** Slower month (195 commits). Host crash on 09-22. Refactor research (09-26) maps the dependency knot and the top recurring problems; most fixes "did not hold".
- **October.** The peak: 1,824 commits, 1,825 merged PRs, 56% of all issues ever filed. File-size gate and file split. Flakes, merge-queue stalls and slot holds dominate the meta logs. Second machine joins (10-22). Operator asks for 95% feature work (10-24).
- **November.** Multi-project gateway work (89 tickets). Language cutoff: new features in Rust or TypeScript (11-29). Crash loop from two approved PRs (11-28). No meta logs survive.
- **December 1-3.** Root-cause pass: the Executor finds it was patching instances, not causes (META/20261202T2335Z-root-causes.md). U8 module-split acceptance "incomplete".

## Files

| File | Theme |
| --- | --- |
| [01-growth-and-structure.md](01-growth-and-structure.md) | Size, churn, rewrites, complexity measures, earlier refactor research |
| [02-defects-and-fix-chains.md](02-defects-and-fix-chains.md) | Defects, regressions, repair share, fix chains, review load |
| [03-daemon-stability.md](03-daemon-stability.md) | Restarts, unresponsiveness, crashes, fleet at zero, model limits, host failures |
| [04-merge-queue-and-ci.md](04-merge-queue-and-ci.md) | Zero-merge windows, flakes, stale bases, runners |
| [05-gates-labels-and-state.md](05-gates-labels-and-state.md) | Labels, gates, strands, slot holds, human gates |
| [06-config-skill-and-instruction-bloat.md](06-config-skill-and-instruction-bloat.md) | Config keys, skills, AGENTS.md, lessons |
| [07-github-budget.md](07-github-budget.md) | API budget incidents |
| [08-executor-interventions.md](08-executor-interventions.md) | Manual work, feature share, blind spots |
| [09-multi-machine.md](09-multi-machine.md) | Second machine and gateways |
| [10-what-worked.md](10-what-worked.md) | Successes |
| [11-keep-and-drop.md](11-keep-and-drop.md) | Observations for the later decision |
| [methods.md](methods.md) | Sources, counting rules, limits |

## Not measured

Token and dollar totals; total idle hours (only logged windows); November operations (no meta logs); alert history before 11-29; push-level review rounds; the current state of the dependency knot (last measured 09-26); a per-module defect rate. See [methods.md](methods.md).
