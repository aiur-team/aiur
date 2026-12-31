# What should the next agent pick?

**Runner [#9064](https://github.com/aiur-team/aiur/issues/9064) is the first open ticket in the recommended order.** It is the only one of the 17 active original tickets with no outstanding hard prerequisite. The other 16 depend on it directly or transitively. This reading preserves the live pilot hold, the requirement for a current claim and the independent acceptance checks.

Aiur's installed Build Order reader ran on its own [285-ticket plan](https://github.com/aiur-team/aiur/blob/d2faed5f0f98d0d5e08a2a8dacf3b30e1248255b/docs/research/2026-12-15-aiur-v1-component-review/implementation/launch/ORDER.md), using issue records collected on December 31, 2026 at 22:32 UTC and merged history through [d2faed5f](https://github.com/aiur-team/aiur/commit/d2faed5f0f98d0d5e08a2a8dacf3b30e1248255b). A fresh installation gave [the same results](results.json).

## Rank, prerequisites and priority

One view answers what to do first. The other says what could proceed together on dependency grounds. Flattening the nine dependency waves would move **279 of 285 positions** and put deferred Phone [#9318](https://github.com/aiur-team/aiur/issues/9318) first among the open tickets. The reader preserved all 285 ranked rows, even with the input reversed. For two independent tasks (`T5`, `T10`), the first ranked item is `T5` and the first member of the shared wave is `T10`. Both orders are correct for their own purpose.

| Evidence supplied to the reader | Observed prerequisite links |
|---|---|
| Just the states of all 285 tickets | 34 open, 349 closed with landing unconfirmed |
| Add the 261 matched landings | 34 open |
| Same reading after its five-minute lifetime | All 383 historical |
| Mark Runner closed in a copy, with no additional landing evidence | 29 open, five unconfirmed |

The 34 links have repeated endpoints. They are not 34 outstanding tickets. Among the 24 open originals, three have no open parents. Two are deferred Phone and Watch tasks. Nineteen depend on Runner through open tasks, including two deferred checks and the last fleet exercise. Only looking at open tickets hides 73 distinct closed prerequisites. Keeping the original links yields 18 outside-list notices. Cutting the links silently erases those notices.

If Runner qualifies, the five direct follow-ups with no other open hard prerequisite are [#9095](https://github.com/aiur-team/aiur/issues/9095) ticket replay, [#9254](https://github.com/aiur-team/aiur/issues/9254) message delivery, [#9133](https://github.com/aiur-team/aiur/issues/9133) design handoff, [#9179](https://github.com/aiur-team/aiur/issues/9179) run history and [#9202](https://github.com/aiur-team/aiur/issues/9202) project restart. This list excludes later integration issues. Existing holds, product decisions, staffing and the original component order still apply. No agent was launched by the comparison.

## What counts as landed here

All 261 closed GitHub issues had a single closure with no directly attached closer. For each one, I matched a same-repository issue cross-reference to a PR merged into `v1`. Its exact merge commit is on the pinned first-parent history and introduced that issue's unique [planned file](https://github.com/aiur-team/aiur/blob/d2faed5f0f98d0d5e08a2a8dacf3b30e1248255b/docs/research/2026-12-15-aiur-v1-component-review/implementation/graph.json) at or before closure. All 44 entries in the project's [accepted contribution register](https://github.com/aiur-team/aiur/blob/d2faed5f0f98d0d5e08a2a8dacf3b30e1248255b/components/donate/project.json) agreed with the corresponding PR numbers.

The 261 original tickets correspond to **216 distinct merged changes**. Thirty-nine PRs covered multiple original tickets. For example, [#9759](https://github.com/aiur-team/aiur/pull/9759) covered #9277, #9297, #9304 and #9310. The [first](landings-1.csv), [second](landings-2.csv) and [third](landings-3.csv) tables record ticket, PR, merge commit and three UTC Unix timestamps in seconds. The last fields give the cross-reference event, the merge and the ticket closure. [Open tickets](open.json) are recorded separately.

Two reasons to keep landing and current acceptance separate follow.

- [#9091](https://github.com/aiur-team/aiur/issues/9091) introduced its planned file in [#9925](https://github.com/aiur-team/aiur/pull/9925). [#9941](https://github.com/aiur-team/aiur/pull/9941) removed that file and added the [installed test](https://github.com/aiur-team/aiur/blob/d2faed5f0f98d0d5e08a2a8dacf3b30e1248255b/components/group-intake/test/packed-intake.test.mts). A present-day filename search alone would miss that history.
- [#9064](https://github.com/aiur-team/aiur/issues/9064) already has [a file](https://github.com/aiur-team/aiur/blob/d2faed5f0f98d0d5e08a2a8dacf3b30e1248255b/components/group-runner/examples/delegate.mts) from [#9501](https://github.com/aiur-team/aiur/pull/9501). The ticket remains open. Its presence supplies no qualification evidence on its own.

## Open Game Maker

The [asset plan](https://github.com/aiur-team/open-game-maker/blob/bc4ea11151fa2c807fff7d9c1105f6b61c37229f/docs/research/2026-12-16-agent-made-assets/graph.json) provides a real change in the answer. At 16:22 UTC the already closed [#3220](https://github.com/aiur-team/open-game-maker/issues/3220) still depended on open [#3216](https://github.com/aiur-team/open-game-maker/issues/3216). [#4139](https://github.com/aiur-team/open-game-maker/pull/4139) merged at 21:57:32 UTC, becoming [the observed main commit](https://github.com/aiur-team/open-game-maker/commit/bc4ea11151fa2c807fff7d9c1105f6b61c37229f). The issue closed one second later. I checked the closing event and that the earlier main is an ancestor of the later one. The project file and the four vendored readers stayed unchanged.

| Seven core rows | What the installed reader reported |
|---|---|
| Earlier state and six verified landings | One open prerequisite, three outside-list notices |
| Later state with landing data withheld | Eight unconfirmed links, three outside notices |
| Later state with only the six earlier landings | One unconfirmed link, three outside notices |
| Later state and all seven matching landings | Only the three outside notices |

The [recorded input](game.json) uses the graph's priority bands, preserves source order within each band and substitutes two anonymous external keys. The three outside notices refer to rows with links beyond this seven-ticket view. No full wave order or live result was inferred. The test did not run the OGM app.

The [OGM adapter](https://github.com/aiur-team/open-game-maker/blob/bc4ea11151fa2c807fff7d9c1105f6b61c37229f/apps/web/src/features/worker-builds/ranked-order.ts#L94-L117) checks the ranked rows and deliberately omits waiting notes on closed steps. Its [test](https://github.com/aiur-team/open-game-maker/blob/bc4ea11151fa2c807fff7d9c1105f6b61c37229f/apps/web/src/features/worker-builds/RankedBuildOrder.test.tsx#L334) describes that choice. For [#4797](https://github.com/aiur-team/open-game-maker/issues/4797), compare what the creator sees with the complete dependency report separately. A closed card may legitimately show fewer notes. Record where a maintainer would still notice a missing prerequisite before calling the plan delivered.

## Repeat offline

Use [the package prerequisites](https://github.com/aiur-team/aiur/blob/d2faed5f0f98d0d5e08a2a8dacf3b30e1248255b/TESTING.md#check-a-package), a clean trusted checkout at `d2faed5f0f98d0d5e08a2a8dacf3b30e1248255b`, Node 24.22.3 and Git with `--no-lazy-fetch` (tested with 2.56.1). Put this evidence directory outside the checkout. At least 665 first-parent commits are needed to check all additions. For a shallow checkout set `HISTORY` to an absolute path to a second trusted repository with that history. The script never fetches it.

```bash
(cd "$EVIDENCE" && sha256sum -c evidence.sha256)
out=$(mktemp -d)
HISTORY="${HISTORY:-$PWD}" bash "$EVIDENCE/replay.sh" "$out/results"
```

[Replay](replay.sh) checks the plan and accepted mappings, reads only names, changes, commit IDs and times from Git, builds a private package and installs it offline. [Evidence matching](evidence.mjs) and [comparison](compare.mjs) use the saved tracker observations. Rechecking a later live tracker requires a separate read. The package archive matched the [OGM pin](https://github.com/aiur-team/open-game-maker/blob/bc4ea11151fa2c807fff7d9c1105f6b61c37229f/apps/web/vendor/aiur-group-build-order/VENDORED.md). An independent installation reproduced the results in seven seconds.

This is a retrospective. The reader received the matches from the caller. It did not discover them, change tickets or dispatch work. The replays check Git against saved public issue observations. They do not establish that each implementation is still correct, that a build was released or that anyone played it.
