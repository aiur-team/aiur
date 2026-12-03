# Voice handoff: the aiur and Game Maker rework talk

This is a context pack for a spoken talk with Kevin, who owns aiur and Open Game Maker. It sums up three research spikes and a written synthesis, and ends with questions for Kevin.

## Why we are talking

Kevin's concern, in his words: aiur may have been left to design itself for too long, and it may now be too messy and too nested to make stable.

The research says he is partly right. "Messy" fits. The parts are tangled, ticket state is spread out, and the rules have piled up. "Deeply nested" fits less well. The code itself is not very deep, and there is almost no copy-paste. The real problem is coupling: one big process, one big state, and one knot of dependencies.

Kevin has also set firm limits for this talk. Games come first. Building Open Game Maker and the games repo fast is the top goal, and every aiur change must serve that. He likes most of aiur. There is no full rewrite, because it costs too many tokens and would repeat the same mistakes. There is no big cutover. In-flight features keep going. New or rewritten parts go in Rust, or TypeScript for front ends. The token budget is two Claude subscriptions and one Codex subscription, mostly spent on Game Maker. So aiur rework gets a small slice, one component at a time.

## The problems, by theme

Both retrospectives, one for aiur and one for Game Maker, found the same root causes. Game Maker is aiur's main customer, so most aiur faults show up again as game delays.

**First, ticket state is remembered, not checked against facts.** A ticket's state is a pile of GitHub labels that many writers change. aiur has 27 agent states, plus 20 copies for the second machine. About three in four open aiur issues are parked, and about one in five has no state label at all, so nothing can dispatch it. On the Game Maker side, tickets stayed "active" after their pull request had merged. That cost about 5,700 ticket-hours and more than a thousand wasted agent turns. This is the lifecycle thrash Kevin feels.

**Second, fences with no owner and no expiry.** Every incident added a gate, hold or pause. aiur now has about 276 modules of that kind. Game Maker core sat with zero workers while ready work waited, for about 70 fleet-hours. One new gate held four top-priority UI tickets for six hours, and nobody was told why.

**Third, approved work cannot land.** aiur logged at least 18 hours with zero merges. Up to 40 approved pull requests waited at once. Flake and quarantine items are about one in ten of the whole tracker. In Game Maker, about one CI run in five fails, and a green run takes about half an hour. About one in three game publishes failed. More than a quarter of all games merges were core bumps, each holding a shared lock for about an hour and a half.

**Fourth, supervision lives in chat sessions.** On the days it was measured, only about one merge in five was feature work. The target was 95 percent. The rest was repair, CI and flake work. The Executor wrote 465 reviews by hand and keeps 127 lesson notes that workers cannot read. On the Game Maker side, about 190 hours passed with no hourly audit, because the duties died when the chat session compacted.

**Fifth, one coupled daemon.** The Elixir code grew about twelve times in under six months, to about 460,000 lines. One orchestrator process holds a state with 100 fields. In September, 35 of 36 possible module boundaries formed one knot. A 500-line file limit split the files but left the knot. The orchestrator stopped answering 168 times in four days, and each restart costs about 20 to 26 minutes with no dispatch.

**Sixth, GitHub is the database.** Every state read costs API budget. There were two full-fleet pauses from budget, and at peak about 600 holds in half an hour. Kevin says the dashboard burns GitHub budget. The research did not measure the dashboard's share alone, so that needs a number first.

**Seventh, rules grow faster than fixes.** aiur carries about four and a half megabytes of skills. The Game Maker project rules grew from about one kilobyte to about 41 kilobytes in five weeks. The clearest sign: after the Rust and TypeScript cutoff started, about nine in ten new lines were still Elixir. A rule written in prose does not hold.

**Eighth, checks that pass while the real thing is broken.** Game Maker production was broken for about two weeks in total, across at least six outages, while checks passed on a stand-in path. On aiur, merged code sometimes sat unused for a day, because nothing compared the running build with main.

And under all of it: about one in three merged aiur pull requests repairs earlier work. That share has not dropped since May.

## What is worth keeping

Throughput was never the problem. aiur merged about 3,700 pull requests. Game Maker core merged about 900 in six weeks, and the games repo about 800 in a month. So keep the basic loop: one ticket, one agent, one branch, one pull request, review, merge.

Also keep these. The hourly check that names the biggest bottleneck, but run it as a service, not as a chat duty. Measure first, then fix. Quarantine flakes at once, with a real expiry. Research, then plan, then tickets. The small standalone packages, such as contracts, Commands, conversation and the Stream Deck package. The Stream Deck package shows why: about twenty bugs in its life, and it never stopped the fleet.

From Game Maker, keep batch merging with bisect, CI per game, picks that do not block the fleet, contracts kept as data with good and bad examples, real-device checks on iPhone Safari, and systemd services with resource caps. The systemd move was the one fix that never came back.

And keep Kevin's scope: ticket workflows, Commands, the dashboard, and one-way and two-way voice.

## What to drop

Drop labels as the real record of ticket state; labels become a view. Drop the habit of adding a gate for each new failure. Drop line count as the test of good structure. Drop lessons that live only in Executor memory. Drop deploying every merge straight to every live machine. Drop ops scripts outside git, and always-on duties inside chat sessions. Drop gates that ship as hard blocks with no trial run. The TUI and its OpenCode lock-in are small items for later.

## What we learned from Yegge's factory

Steve Yegge built Gas Town, then Gas City, then a closed factory called Wheelhouse. Most of his lessons hold up.

Every factory becomes what he calls "garbage mountain", and he rebuilds his about every two months. So keep the core small and easy to replace.

A factory that builds itself dies. Gas Town fell apart partly because its agents kept improving Gas Town instead of the product. That matches aiur's one-in-five feature share, and it backs Kevin's "games first" rule.

Over-fencing freezes a factory. He had about 2,000 open tickets and 20 idle agents, because the rules left no legal work. His later factory runs fourteen mechanical fences.

Prune the instruction pile on a schedule. Keep the merge queue and CI layer boring, and own it. Put supervision in plain code and judgment in agents. Let the orchestrator decide when work is done, by checking evidence, not by trusting the agent. And humans are the last bottleneck.

Two claims we were told did not hold up. "Over a hundred gates, cut to fourteen" mixes two essays. The hundred-plus number was the size of his fence system in August, not the cause of the freeze, and no source links the two. "Forty-six features a week" is in no source; he says fifty to a hundred features a day, with no definition of a feature. We also found no post dated December first.

On licences: Gas Town, Gas City, Beads and Wasteland are MIT. The Gas City packs have no licence, so ideas only. The Gas City metrics stack is Apache, so it may be copied with its notice. The verdict is to use them as specifications, not to run them.

## The options

All of these respect "no full rewrite" and "no big cutover". Token costs are rough guesses in tickets, because no token totals exist.

**Option one: clean up the lifecycle and the fences, in place.** A merged pull request always frees its slot. Every waiting state gets an age alarm and an owner. Short-lived failures retry once main is green. A "frozen fleet" alarm fires when ready work, idle slots and budget all exist, and it names the gate. Every gate gets an owner, an expiry and a trial mode. Gates that never caught a real fault go away. The 27 states shrink toward about eight. The dashboard reads only from the daemon's cache. Cost: low, about 15 to 25 small tickets. Game speed: the highest and soonest gain, because the two biggest Game Maker losses are lifecycle and gate losses. Risk: low to medium; it does not cut the knot.

**Option two: a QA upgrade that stops spaghetti.** These are mechanical guards, so quality does not depend on Kevin watching. A CI check that fails a change that adds a dependency in the wrong direction; this measures tangling, not file size. A CI check for the language cutoff. A staged rollout: new builds run on one machine first, crash loops roll back on their own, and an alarm fires when the running build falls behind main. Gates ship in trial mode first. One schema source for every seam between parts. A test harness that runs old and new code side by side and allows zero differences. Flake expiry enforced. A scheduled prune of rules whose fix has landed. And two agent reviewers on different providers before the Executor sees a pull request. Cost: low to medium, about 10 to 15 tickets. Game speed: medium and lasting, with fewer red merges, fewer crash loops and fewer silent production breaks. Fit with Rust: strong, because these guards make a step-by-step move safe.

**Option three: carve out one part at a time into Rust.** Rewrite one component behind a contract, run it beside the old code in shadow mode, compare, switch, then delete the old code. Finish one before the next. The proposed order is this. First, a ticket lifecycle service: one state per ticket with legal moves, a local store per machine, labels as a view, one ready-work query that explains itself, and claims with leases. It is first because it is the biggest thrash, it drives many GitHub reads, and the reconciled multi-machine view needs exactly this data. Second, one GitHub sync and budget owner that holds the token, takes webhooks, caches reads, meters every caller and feeds the dashboard. Third, a lander that confirms a merge is really on main before dependents start, turns conflicts into tickets, and retries a flake once before blaming anyone. Cost: medium, about 15 to 30 tickets each, plus shadow time, so this runs over months. Game speed: small at first, high after each switch. The main risk is stopping halfway; the module-split program and the gateway work both stalled before switch-over.

**Option four: a Gas City hybrid.** Gas City would run worker sessions and health checks. aiur would keep what Gas City lacks: GitHub as the tracker, Commands, the dashboard, voice, the build-order planner, the multi-machine view, the GitHub merge queue link, and Executor review. Cost: medium to high, mostly glue. Game speed: uncertain, with a slow migration. Risk: high. It brings Go and its database into the stack, against the Rust goal. Two systems could both think they own a ticket, which is the worst theme again. And Gas City changes fast.

**Option five: Beads as the ticket store.** It has the ready query and the leases already. But it brings its database cost, a short history of storage changes, a Go dependency, and a clash with Kevin's decisions on GitHub-based ownership and no shared store. Copying its ideas into the Rust lifecycle service gets most of the value.

## Where the evidence leans

The evidence leans toward options one and two now, then option three one carve-out at a time, with Gas City and Beads used as specifications. Option one hits the largest measured game losses for the least tokens. Option two is the process Kevin asked for. Option three meets the Rust goal without a cutover. Options four and five add Go and a second owner of ticket state. This is a lean, not a decision. A short Gas City trial on a sandbox repo is a fair hedge if Kevin wants to see it first-hand.

On the Game Maker side, outside the aiur budget, one change stands out: let games load a versioned core from the host instead of copying core into every game. That would remove the daily core bumps, more than a quarter of all games merges. It may be the single biggest game-speed lever in the whole data set.

## Risks we see

Go in the stack, if we run Gas City or Beads. Seams where two systems write the same ticket state. Carve-outs that stop halfway. A shadow service that reads GitHub on its own and doubles the budget burn. Rules that do not stick unless a check enforces them. aiur rework crowding out games, unless its share is capped. New seams that drift unless one schema feeds both sides. And some costs, such as free CI runners, one shared API budget and one busy host, stay under any design.

Gaps: no token totals, the knot was last measured in September, and the dashboard's budget share is unknown.

## Questions for Kevin

1. What share of fleet capacity can aiur rework take each week? For example, one merge in ten?
2. Should the lifecycle and fence cleanup, and the QA guards, start now, before any Rust work?
3. For the first carve-out, do you want the ticket lifecycle service, or the GitHub sync and budget owner?
4. Is a local store on each machine fine as the real record of ticket state, with GitHub labels as a view?
5. Can the agent states drop from 27 to about eight?
6. Gas City: ideas only, or a short trial on a sandbox repo?
7. Is any Go acceptable long term, or only as a temporary black box?
8. Can one machine run new builds first, as a canary?
9. Should "games load core from the host" move up the Game Maker queue?
10. Which gates can we delete or make advisory today? For example, the design gate.
11. The TUI: keep it small, drop it, or replace it later with a bring-your-own-harness option?

## Sources

These links point to the review branches (pull requests #8605 and #8604). After they merge, the same paths are on main.

### Synthesis
- [synthesis.md](https://github.com/aiur-team/aiur/blob/docs/aiur-retrospective/docs/research/2026-12-03-aiur-retrospective/synthesis.md): the written version of this handoff

### aiur retrospective (PR #8605)
- [README.md](https://github.com/aiur-team/aiur/blob/docs/aiur-retrospective/docs/research/2026-12-03-aiur-retrospective/README.md)
- [01-growth-and-structure.md](https://github.com/aiur-team/aiur/blob/docs/aiur-retrospective/docs/research/2026-12-03-aiur-retrospective/01-growth-and-structure.md)
- [02-defects-and-fix-chains.md](https://github.com/aiur-team/aiur/blob/docs/aiur-retrospective/docs/research/2026-12-03-aiur-retrospective/02-defects-and-fix-chains.md)
- [03-daemon-stability.md](https://github.com/aiur-team/aiur/blob/docs/aiur-retrospective/docs/research/2026-12-03-aiur-retrospective/03-daemon-stability.md)
- [04-merge-queue-and-ci.md](https://github.com/aiur-team/aiur/blob/docs/aiur-retrospective/docs/research/2026-12-03-aiur-retrospective/04-merge-queue-and-ci.md)
- [05-gates-labels-and-state.md](https://github.com/aiur-team/aiur/blob/docs/aiur-retrospective/docs/research/2026-12-03-aiur-retrospective/05-gates-labels-and-state.md)
- [06-config-skill-and-instruction-bloat.md](https://github.com/aiur-team/aiur/blob/docs/aiur-retrospective/docs/research/2026-12-03-aiur-retrospective/06-config-skill-and-instruction-bloat.md)
- [07-github-budget.md](https://github.com/aiur-team/aiur/blob/docs/aiur-retrospective/docs/research/2026-12-03-aiur-retrospective/07-github-budget.md)
- [08-executor-interventions.md](https://github.com/aiur-team/aiur/blob/docs/aiur-retrospective/docs/research/2026-12-03-aiur-retrospective/08-executor-interventions.md)
- [09-multi-machine.md](https://github.com/aiur-team/aiur/blob/docs/aiur-retrospective/docs/research/2026-12-03-aiur-retrospective/09-multi-machine.md)
- [10-what-worked.md](https://github.com/aiur-team/aiur/blob/docs/aiur-retrospective/docs/research/2026-12-03-aiur-retrospective/10-what-worked.md)
- [11-keep-and-drop.md](https://github.com/aiur-team/aiur/blob/docs/aiur-retrospective/docs/research/2026-12-03-aiur-retrospective/11-keep-and-drop.md)
- [methods.md](https://github.com/aiur-team/aiur/blob/docs/aiur-retrospective/docs/research/2026-12-03-aiur-retrospective/methods.md)

### Open Game Maker and Open Games retrospective (open-game-maker, research branch)
- [README.md](https://github.com/its-everdred/open-game-maker/blob/research/docs/research/2026-12-03-ogm-retrospective/README.md)
- [ops.md](https://github.com/its-everdred/open-game-maker/blob/research/docs/research/2026-12-03-ogm-retrospective/ops.md)
- [core.md](https://github.com/its-everdred/open-game-maker/blob/research/docs/research/2026-12-03-ogm-retrospective/core.md)
- [games.md](https://github.com/its-everdred/open-game-maker/blob/research/docs/research/2026-12-03-ogm-retrospective/games.md)

### Yegge factory research (PR #8604)
- [README.md](https://github.com/aiur-team/aiur/blob/docs/yegge-factory-research/docs/research/2026-12-03-yegge-factory/README.md)
- [gastown.md](https://github.com/aiur-team/aiur/blob/docs/yegge-factory-research/docs/research/2026-12-03-yegge-factory/gastown.md)
- [gascity.md](https://github.com/aiur-team/aiur/blob/docs/yegge-factory-research/docs/research/2026-12-03-yegge-factory/gascity.md)
- [beads.md](https://github.com/aiur-team/aiur/blob/docs/yegge-factory-research/docs/research/2026-12-03-yegge-factory/beads.md)
- [wasteland.md](https://github.com/aiur-team/aiur/blob/docs/yegge-factory-research/docs/research/2026-12-03-yegge-factory/wasteland.md)
- [otel.md](https://github.com/aiur-team/aiur/blob/docs/yegge-factory-research/docs/research/2026-12-03-yegge-factory/otel.md)
- [essays-and-talks.md](https://github.com/aiur-team/aiur/blob/docs/yegge-factory-research/docs/research/2026-12-03-yegge-factory/essays-and-talks.md)
- [aiur-mapping.md](https://github.com/aiur-team/aiur/blob/docs/yegge-factory-research/docs/research/2026-12-03-yegge-factory/aiur-mapping.md)

### Recorded decisions
- [product-decisions.md](https://github.com/aiur-team/aiur/blob/docs/aiur-retrospective/docs/research/product-decisions.md) (the 2026-12-03 entry is on this branch)
- [multi-gateway/intent.md](https://github.com/aiur-team/aiur/blob/main/docs/research/multi-gateway/intent.md)
