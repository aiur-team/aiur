# Validation of the V1 work plan

[Plan](README.md) · [Graph](graph.json) · [Source snapshot][capture] · [Shared queue][live] · [Independent evidence](verification.md)

**January 1, 2027 at 21:45 UTC · Planning revision .136 · V1 [383e2f9f][base]**

The open issue count and the amount of work a new agent can begin are different measures. This capture has **104 open issues**, **20 PRs** (16 targeting V1), **one unresolved reservation** and **zero fresh file starts**. Keep review work on its existing issue or PR. The 17 original active checks need an operator. A worker can prepare evidence within an existing agreement. A gate or external decision cannot be substituted with another implementation.

## The two critical paths

The [Build Order analyzer][analyzer] reports the longest chain by prerequisite depth and chooses the smallest ID in a tie. Depth has no units of time.

| Scope | Dependency waves | Longest chain |
|---|---|---|
| Entire open inventory | 57 → 26 → 9 → 8 → 2 → 1 → 1 | [Runner 9064][pilot] → Runtime 9202 → Gateway 9206 → Pairing 9314 → Phone 9320 → Watch 9323 → Fleet 9343 |
| 17 active original checks plus their open inputs | 2 → 5 → 5 → 5 → 1 | [Runner 9064][pilot] → Runtime 9202 → Gateway 9206 → Pairing 9314 → Push 9317 |

The full path includes deferred devices. Keep it separate from the supervised [January 4 outcome][game]. In the second calculation the additional open input is [#10457][snapshot]. It can be considered independently of the initial operator run, subject to its own restrictions and the shared Dashboard files. Runner reaches **21 other open issues**, seven directly. Five of the seven are the original consumers in wave two. The other two are assigned-maintainer planning work [#9419](https://github.com/aiur-team/aiur/issues/9419) and [#9422](https://github.com/aiur-team/aiur/issues/9422).

## A staffing decision

An agent with a matching role can read a returned result while another team investigates an independent step. The 57 first-wave items include decisions, existing drafts, proposals, consumer observations and review. Of the 12 issues needing a code worker, **four** have no open prerequisite. Preserve the original authors and existing work. None of these four is available to claim at this observation.

| Existing issue | Work that can be prepared | What still prevents an edit |
|---|---|---|
| [#10613](https://github.com/aiur-team/aiur/issues/10613) | Reconcile both changed expectations against the three picture traces. | Prior generation returned. Verify the new packet, five files and reader. |
| [#10757](https://github.com/aiur-team/aiur/issues/10757) | Pin the lost-link example and the stable empty control. | Original writer, two files and review capacity must be reconfirmed. Keep #10797 paused. |
| [#10457][snapshot] | Isolate the smallest end-state recovery and check its interaction with Build. | The maintainer still needs exact files and coordination with #9906. |
| [#10800](https://github.com/aiur-team/aiur/issues/10800) | Compare the four list outcomes and the two possible landing orders. | Original draft #10806, exact three-file scope and review still apply. |

**Where another agent helps.** Put an independent reader beside a scoped writer when an assignment is confirmed. Use other readers on the consumer question, the next current input or the actual rollback observation. Leave hardware, permissions, package selection and human decisions with their existing owners. Neither an unlimited pool of writers nor a larger test suite supplies a witnessed recovery. There is no measured staffed operator count or sustained throughput here. Do not turn the waves into an ETA.

## What was checked

| Check | Result |
|---|---|
| GitHub readback | All 104 open issues matched after adding 342 missing label values. All existing labels, assignees and priorities were preserved. One value each for priority, feature, lane, worker role, complexity and offer category. |
| Original scope | 24 open from 285. Of those, 17 active, six deferred device checks and the full fleet exercise. The 80 other issues include follow-ups, coordination and unrelated work. The 261 recorded landings concern only the original plan. |
| Roles and size | 8 lead, 63 review, 16 research, 12 code and 5 design. Sizes 1 through 5 have 9, 48, 38, 8 and 1 issues respectively. Larger sizes name the indivisible handoff. Worker role and evidence owner are separate fields. |
| Priority | P1 through P4 have 42, 32, 13 and 17 issues. All 104 positions match [the preceding observation][prev]. |
| Dependencies | 69 open GitHub prerequisites and 24 additional queue prerequisites across 14 issues. 47 issues have an open input. All point to earlier waves. No unknown tickets or cycles. A deliberately missing input and a two-ticket cycle both failed the independent analyzer check. |
| Files | 43 issues name held files and 61 have no confirmed file packet. [Serialization pairs][pairs] increased from 26 to 32 active pairs, ten in the same wave. Every exact file overlap in the published scopes has a pair. |
| Readiness | 104 offers and 104 holds. Neither route selected a file assignment. Each of 104 tests omitting a single issue reported the right ID. [#10559](https://github.com/aiur-team/aiur/issues/10559) retains the single unresolved reservation. |
| Reproduction | All 21 existing offline queue and delivery tests passed on Node 24. The branch was updated after checking the current V1 head, inputs and desk, then read back. Fourteen anonymous reads matched the expected bytes across pinned and live links. |

## What the links mean

An issue may inform the checkpoint without blocking a start. The 14 entries in `review_coverage` partition all issues by user outcome. Each issue has one area, one feature and one lane. The planning review on #10291 covers the active operator checks and tracks other evidence separately. A coverage link never implies a requirement to deliver every follow-up, website item or device study before a demonstration. The older fleet capstone #9343 retains its own hard inputs.

Only `depends_on` changes the dependency level. The `native_open` and `additional_open` fields show whether [GitHub](https://github.com/aiur-team/aiur/issues) or [the shared work file][work] supplied an input. For example, #9183 also needs the ended-attempt check #10457. Keep that requirement without rewriting the original rollout. A serialization pair disallows two writers at the same time. A suggested sequence is advisory. An unobserved field outcome cannot be cleared by any of these links. The [discovery policy](decisions.md#discovery-policy) keeps a review finding on its existing issue.

## Corrections after review

- The [lead](https://github.com/aiur-team/aiur/issues/10447#issuecomment-8292118386) and [new reader](https://github.com/aiur-team/aiur/issues/10447#issuecomment-8292158339) independently matched all 104 positions. Neither could tell from the first version of the table who owed the next action on #10757. The new opening explains the pause. Each row now names a decision or observation. We preserved the original issue bodies beneath current guidance on #10456, #10757, #10488, #10559, #10291, #10613 and #10153. A [repeat reading](https://github.com/aiur-team/aiur/issues/10447#issuecomment-8292388237) found the restriction in one document. The reader was told the exercise was read-only. A real contributor has yet to test the complete handoff.
- **[CI decision #10153](https://github.com/aiur-team/aiur/issues/10153#issuecomment-8291667814)** · The lead can prepare the selected six paths immediately. The old native #10779 blocker belongs to the four published paths. A separate Build Order calculation substituted the six paths and removed only that old input. The waves would be 58 → 25 → 9 → 8 → 2 → 1 → 1 with the same longest path. None of the six paths overlaps the 43 recorded file sets. Check the 61 unset scopes, live claims, base and reviewer before replacing the packet. The scenario in `graph.json` cannot change the shared order. #10790 still depends on #10779. No new owner direction is needed to prepare the plan.
- The [operator review](https://github.com/aiur-team/aiur/issues/10447#issuecomment-8292326138) separated fake replay on #9095 and simulated rollback on #9278 from downstream field results. The [OGM baseline](ogm-baseline.md) records 51 matching file digests. It leaves deployed behavior open.
- The final guide check pairs each of 104 IDs with one study, one issue guide, its shared specification, both navigation indexes, its captured labels, held file paths, conflicts and inputs. All 495 acceptance rows were accounted for. The guides describe expected outcomes. Only dated evidence can support completion.

## Offline review check

The [interactive handout](Aiur-V1.html) reuses the V1 [Build Order diagram](https://github.com/aiur-team/aiur/blob/383e2f9fda8e382c58abc36acb3d7fb35ffadf5b/components/group-build-order/renderer/review-graph.ts) and the graph stored with the plan. The embedded source has its type annotations removed. The page supplies the dated rows and reading controls. It uses no services or credentials and has no claim action.

In headless Chromium, the page rendered with networking off at widths of 320, 390, 820 and 1,280 pixels. Each view preserved all 104 positions. The map showed 93 prerequisites, 32 conflicts and the seven-ticket chain. The active view showed 18 entries and the five-ticket chain. Searching by exact issue number, switching waves, filtering the four first-wave code entries, following a graph node, clearing a search with no matches and reopening the full view all passed. These were viewport checks, with no physical phone or deployed app involved. The separate queue and delivery suite passed all 21 checks with the updated contributor guide.

[capture]: https://github.com/aiur-team/aiur/blob/48636b8db126d813f1931828b699f9b5c36c25ee/docs/product-review/queue/sources.json
[live]: https://github.com/aiur-team/aiur/blob/handoff/v1-lead/docs/product-review/queue/README.md
[base]: https://github.com/aiur-team/aiur/tree/383e2f9fda8e382c58abc36acb3d7fb35ffadf5b
[analyzer]: https://github.com/aiur-team/aiur/blob/383e2f9fda8e382c58abc36acb3d7fb35ffadf5b/components/group-build-order/planner/analyzeOrder.ts
[pilot]: https://github.com/aiur-team/aiur/issues/9064
[game]: https://github.com/aiur-team/aiur/issues/10291
[snapshot]: https://github.com/aiur-team/aiur/issues/10457
[pairs]: https://github.com/aiur-team/aiur/blob/48636b8db126d813f1931828b699f9b5c36c25ee/docs/product-review/queue/conflicts.json
[prev]: https://github.com/aiur-team/aiur/blob/06d8ff84febff30ad2b7156aebba32bf3571af51/docs/product-review/queue/queue.json
[work]: https://github.com/aiur-team/aiur/blob/48636b8db126d813f1931828b699f9b5c36c25ee/docs/product-review/queue/work.txt
