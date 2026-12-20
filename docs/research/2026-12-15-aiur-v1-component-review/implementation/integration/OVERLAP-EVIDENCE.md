# When separate tickets need the same unfinished work

**Dusk Helm, November–December 2026.** The convergence problem was recorded in [Open Game Maker #1399](https://github.com/its-everdred/open-game-maker/issues/1399). The [earlier Aiur study](../../archive/ogm-integration.md#a-repeat-request-reaches-the-right-worker) covered a repeat request reaching the active owner. The missing V1 case is two *different* outcomes discovering a common prerequisite after both workers have started.

## What happened in the game

- **Reported.** [Open Games #1052](https://github.com/its-everdred/open-games/issues/1052) placed combat across roughly 20 tickets in two repositories. The [November 26 consolidation map][map] recorded five combat paths, two knockback implementations and approved attacks still outside the game. [Epic #1050](https://github.com/its-everdred/open-games/issues/1050) grouped the streams and gave one child responsibility for the playable arena.
- **Checked in source at the same revision.** The five paths differ. The [actor][actor] handles pose and timing, the [warrior][warrior] has separate combat state, the [ranger][ranger] controls firing cadence and the [mini-boss][mini-boss] checks range. The [arena][arena] already applied damage and emitted a hit. A new impact sound could consume that event. Counting five files as five redundant implementations would erase real distinctions.
- **A later example of reuse.** [PR #1061](https://github.com/its-everdred/open-games/pull/1061) connected the goblin cave to the arena. The [encounter calls the shared duel](https://github.com/its-everdred/open-games/blob/1b137a28e17c6109d56cbcea2c778123926658cf/games/dusk-helm/src/features/goblin-cave/encounter.ts#L140-L164) for player and enemy turns. [#1107](https://github.com/its-everdred/open-games/issues/1107) separately specifies presentation work. These sources establish reuse. They do not establish how much time it saved or whether all duplicate work disappeared.

## What already existed

The [OGM planning skill][planning] names an integration prototype, lets streams work against interfaces and rechecks current work each round. The [design skill][design] asks for a build, extend or fold decision.

The [ticket text filter][search] requires every query term, and the [PR overlap check][check] looks for shared files. A successful check can miss different words and paths referring to the same unfinished operation.

The [earlier V1 inventory](../OVERLAP.md#reconcile-these-scopes-first) linked [Aiur #8136](https://github.com/aiur-team/aiur/issues/8136) on repeated checks and [#8497](https://github.com/aiur-team/aiur/issues/8497) on a false recommendation to combine similar tasks for different games. [#8228](https://github.com/aiur-team/aiur/issues/8228) reports two paused workers holding slots for five hours.

Another relevant issue, [#8312](https://github.com/aiur-team/aiur/issues/8312), explicitly covered active workers across repositories and machines. The [live matcher][matcher] uses components, paths and title similarity. [Coordination][coordination] can advise both sides. Neither establishes who promised a result the other side now needs.

## Where V1 needs a stronger example

| Existing proposal | Test missed by the earlier example |
| --- | --- |
| [Intake #9088–91](reviews/01-13.md#v1-08-a) searches related work, checks ownership changes and recovers a repeated creation. | Sound and combat have different keys. Identify a shared producer partway through work, preserve both outcomes and reuse any applicable prior decision. A different game with similar terms stays separate. |
| [Work Claims #9069](../components/BO-03.md#v1-03-a) excludes competing owners on a known key. [Open PR admission](OGM-FLOW.md#amend-the-existing-fixtures) handles contested files. | Two valid claims can have disjoint paths. [Build Order #9212–13](../components/BO-40.md#v1-40-b) must represent the confirmed prerequisite across features. Only integration needs the real event. Sound design can proceed independently. |
| [Message Delivery #9253](../components/BO-50.md#v1-50-c) tracks delivery. [Workflow Engine #9131](../components/BO-19.md#v1-19-b) preserves valid sibling work. | Deliver an update while the producer changes hands. A notification cannot satisfy the prerequisite. Verify the playable result with the current producer output and retain unaffected work. |

[map]: https://github.com/its-everdred/open-games/blob/9777f7fada3f8a3e088974732de21ff8e88fbc75/docs/dusk-helm/combat-consolidation.md#L61-L80
[actor]: https://github.com/its-everdred/open-games/blob/9777f7fada3f8a3e088974732de21ff8e88fbc75/games/dusk-helm/src/actors/combat.ts#L14-L32
[warrior]: https://github.com/its-everdred/open-games/blob/9777f7fada3f8a3e088974732de21ff8e88fbc75/games/dusk-helm/src/features/warrior/combat.ts#L43-L76
[ranger]: https://github.com/its-everdred/open-games/blob/9777f7fada3f8a3e088974732de21ff8e88fbc75/games/dusk-helm/src/features/ranger/attacks.ts#L9-L17
[mini-boss]: https://github.com/its-everdred/open-games/blob/9777f7fada3f8a3e088974732de21ff8e88fbc75/games/dusk-helm/src/features/miniboss/combat.ts#L12-L23
[arena]: https://github.com/its-everdred/open-games/blob/9777f7fada3f8a3e088974732de21ff8e88fbc75/games/dusk-helm/src/features/arena/duel.ts#L67-L78
[planning]: https://github.com/its-everdred/open-game-maker/blob/e63156404f94ce45bbbd722527109d51371b9dcc/skills/gm-new-game/references/planning.md#L103-L124
[design]: https://github.com/its-everdred/open-game-maker/blob/e63156404f94ce45bbbd722527109d51371b9dcc/skills/gm-design-loop/SKILL.md#L54-L61
[search]: https://github.com/its-everdred/open-game-maker/blob/e63156404f94ce45bbbd722527109d51371b9dcc/packages/gm-cli/src/commands/work/search.ts#L139-L160
[check]: https://github.com/its-everdred/open-game-maker/blob/e63156404f94ce45bbbd722527109d51371b9dcc/packages/gm-cli/src/related-work-check.ts#L31-L54
[matcher]: https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/priv/overlap/index.ts#L60-L85
[coordination]: https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/overlap_reviewer/coordination.ex#L51-L78
