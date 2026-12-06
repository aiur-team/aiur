# What to keep, what to drop

These are observations from the evidence in this folder. They do not decide between a rewrite and a repair. That decision comes later.

## Keep

| What | Why (evidence) |
| --- | --- |
| The ticket-to-PR loop: an issue, one agent, one branch, one PR, review, merge | It produced 3,701 merged PRs. Throughput was never the limit ([10](10-what-worked.md)). |
| Hourly meta-checks with a named bottleneck and numbers | Almost every cost in this retrospective comes from them. Without them, the failures would be invisible ([10](10-what-worked.md)). |
| Quarantine-first for flakes, with an owner ticket and an expiry date | It keeps the queue moving. Expiry needs enforcing: 13 of 39 entries are past date ([04](04-merge-queue-and-ci.md), [05](05-gates-labels-and-state.md)). |
| Measure-then-fix for budget and load | The 08-21 GraphQL burn was fixed in about a day; #8456 cut `blocked_by` REST calls by 78% ([07](07-github-budget.md)). |
| Splitting shared hot files into per-item files | `components.json` overlap fell from 23 PRs to 1 after #4295 ([01](01-growth-and-structure.md)). |
| Research, then plan, then build order, then tickets | It produced reviewable specs. The module-boundary research is accurate and still current ([01](01-growth-and-structure.md)). |
| The separately usable packages | `@aiur/contracts`, `@aiur/commands`, `@aiur/conversation`, `aiur-build-order`, `aiur-style` and the Stream Deck package already stand alone and fail alone. |
| Provider fallback between model vendors | It kept the fleet alive through single-provider limits ([03](03-daemon-stability.md)). |
| "Verify the loaded artifact" as a rule | Merged code was inert for up to a day several times ([03](03-daemon-stability.md)). |

## Drop or replace

| What | Why (evidence) |
| --- | --- |
| GitHub labels as the store of record for ticket state | 27 `agent:` plus 20 `nuc:` states, non-atomic writes, zero-label strands, 74% of open issues parked, 21% invisible. Every state read costs API budget ([05](05-gates-labels-and-state.md), [07](07-github-budget.md)). |
| One orchestrator process with one 100-field state | 168 unresponsive episodes in 4 days. Any slow call stops all dispatch ([03](03-daemon-stability.md), [01](01-growth-and-structure.md)). |
| A gate, hold or sweep for each new failure | 276 modules of this kind. Each one fixes a symptom and adds a state that can strand ([05](05-gates-labels-and-state.md)). |
| Line count as the measure of modularity | The 500-line gate split files but left the dependency knot ([01](01-growth-and-structure.md)). |
| Live-reloaded config with hundreds of keys | 313 to about 406 keys, 105 env vars, two crashes in one day, 151 backups ([06](06-config-skill-and-instruction-bloat.md)). |
| Lessons kept in the Executor's private memory | 127 notes and a 137 KB handoff that workers never see; `docs/solutions/` is empty ([06](06-config-skill-and-instruction-bloat.md), [08](08-executor-interventions.md)). |
| Deploying every merge straight to the live fleet on all machines | Crash loops reached both machines; 15 restarts in one week, each 20 to 26 min without dispatch ([03](03-daemon-stability.md)). |
| Two machines writing the same labels without a lock | Crossed relabels and duplicate work on the first day; gateway work 0% enabled after 89 tickets ([09](09-multi-machine.md)). |
| Unbounded concurrency on a capped CI | The best hours came after the fleet was paused; mass rebases and runner caps produced zero-merge windows ([04](04-merge-queue-and-ci.md), [10](10-what-worked.md)). |

## Open questions for the decision

- Which parts carry most of the repair load? This retrospective names areas (orchestrator, label writers, CI lifecycle, budget layers), not a per-module defect rate. A blame-weighted defect map would sharpen any plan.
- Is the dependency knot still one component? It was last measured on 09-26.
- How much of the cost is the design, and how much is the operating model (one AI supervisor, free CI runners, one shared API budget)? Some costs in [04](04-merge-queue-and-ci.md) and [07](07-github-budget.md) would stay under any code base.
