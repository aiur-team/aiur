# Embedding Aiur in a product

**16 December 2026 · V1 recommendation.** A game studio can ask an agent for a better map. A publisher can ask for a better headline. Both can reuse the same attempt, feedback and delivery machinery. Each product decides what evidence is meaningful, who can see it and what constitutes delivery.

**Start with two ordinary callers.** Keep product language, [taste](STEERING.md) and private records in the caller. Pass only what the selected operation needs. No new service, global context object, configuration key, plugin loader or dependency on the dashboard. Keep a checkout and prompt sufficient for a direct run.

## What Open Game Maker already does

In V1 the agent opens a Request and a user or authorized Executor answers with a Command. Source names below use V0 terminology.

The review compares [Open Game Maker (OGM)][ogm] with [Aiur V0][aiur].

| Observed path | Implication |
| --- | --- |
| [OGM builds a job bundle][bundle] with [game facts, attachments, skill version and energy preference][schema]. [Planner answers][answers] can be refreshed separately. | A repository alone cannot identify one creator, game or active decision. Distinguish facts captured at launch from facts that must be current at use. |
| [gm context][inject] ranks related tickets, approved work and review material. It [clears stale output before refreshing][clear]. [Preference refresh][prefs] preserves game-specific context. | Inject the relevant excerpt into the job workspace. Keep the installed factory skill unchanged. Fetching sibling history on every event or page view would multiply GitHub reads. |
| [The game adapter][choice] retains decision ID, version and blocking flag. It reads gameplay markers from Markdown and omits a choice if required play evidence is missing. | The game owns playability. Attach a versioned evidence reference to the product record. Let an authorized producer see the missing evidence and repair it. An empty viewer inbox cannot prove all required decisions were answered. |
| [Activity routes][activity] check the game, viewer, returned repository, members and edges. [Tests][limits] retain the newest tickets that fit. | A scoped view can be correct but incomplete. Show the authorized window or a partial indicator. Never use a visible subset to decide that dependencies are clear. |
| OGM [pins][pin] a [0.1.0 composer][vendor] and supplies [attachment and dictation adapters][adapters] plus [delivery handling][delivery]. Aiur's [current checkout][current] declares 0.2.0. | Run consumer tests against both the installed artifact and candidate. A passing test of today's source gives no evidence about an older deployed binding. |

There is a real distinction between offering a component and adopting it. OGM's [element binding][fallback] renders children if the element is absent. Its [web manifest][pin] has no direct Build Activity dependency at this revision. The [shared views decision][decision] and working server route alone cannot establish UI parity.

## A thin boundary

| Caller supplies | Aiur owns | Prohibited inference |
| --- | --- | --- |
| A scoped read, language and authorized product actions | [Activity](../components/BO-58.md), [details](../components/BO-59.md) and [conversation](../components/BO-60.md) expose independent views and lifecycle controls. | A selected card or chat reply cannot answer a Request. |
| A task, approved excerpts or skill references and success evidence | [Runner](../components/BO-01.md) records the attempt and delivered inputs. [Skill Directory](../components/BO-42.md) selects relevant guidance. | A taste example cannot grant a capability or imply a mandatory review. |
| Authority over product membership and evidence for this version | [Request](../components/BO-15.md) checks authority and revision, records at most one effect per accepted response and returns the receipt. | A provisional default, expired wait or accepted message cannot establish approval. |
| A product check for the promised result | [Component Tests](../components/BO-77.md) compare client effects. [Release Automation](../components/BO-43.md) can carry delivery evidence when used. | A successful tool exit, merge or passing schema check cannot establish that a playable game or readable publication reached its audience. |

**Keep three things separate.** The app can look up a creator's private workspace. The model sees only the selected brief and approved examples. A viewer receives only their authorized result. The [OpenAI Agents SDK][peer] separates local application data from model-visible input. Borrow the distinction. Keep the binding independent of the provider.

- **Judgment, levels 1–2.** The project skill can prefer a familiar map location or a shorter headline. One correction updates this output. At an existing review, propose a scoped preference with examples and a reset path. Keep private creator preferences in the product. Share only approved, reusable direction in the repository.
- **Mixed, level 3.** A person or agent evaluates feel, clarity or tone against the actual preview. Record what was inspected and by whom when review is required. Implement [optional feedback](REQUEST.md) without forcing a conversation or Executor.
- **Code, level 5.** Enforce permissions, mandatory checks, scope and retry identity. Pass a typed operation and caller-supplied adapter in TypeScript. Add a [remote binding](../components/BO-44.md) only where a process boundary exists. Keep playability and editorial rules outside the shared contract.

### Bind only what matters

1. **Launch.** Use the existing attempt record to name the product scope, repository and revision where relevant, selected skill and guidance revisions, and references to the actual evidence. Keep private content with its owner. No tracker is necessary. A shared repository with two games must produce distinct scopes.
2. **Preview.** Bind the action to the version the viewer saw. Preserve repository, object kind, ID and product scope across navigation. A new scope clears the previous selection, drafts and in-flight results from view. Retain unsent text within its original scope if recovery is supported.
3. **Act.** Recheck current membership, permissions, hard rules and evidence before each effect. A changed taste preference applies at the next relevant decision. It need not invalidate unrelated work. A changed preview needs fresh confirmation for an action that depended on it.
4. **Recover.** On another machine, resolve the same attempt and ask the product for current authorized facts. Look up the earlier receipt before retrying a write. If material evidence is unavailable, hold that effect and continue safe work. Check [what shipped](REQUEST.md#a-command-arrives-after-delivery) before filing any correction.

Use the host's existing versioned records. A simple visual preference can live in a checked-in guide. A user's private choices in a shared repository need a separate owner. Cache reusable guidance by scope and revision. Loading an optional view must not start a runner, fetch issue history or require a second model call.

## What survives a host switch today

Ran these offline checks on Node 24.22.3 from the Aiur repository root. They exercise current packages and in-memory adapters. No production OGM session, provider run or V1 implementation was exercised.

```sh
node packages/aiur-commands/examples/host.mjs --self-check
node --test --test-isolation=none packages/aiur-commands/test/*.test.mjs \
  packages/aiur-conversation/test/thread-controller.test.mjs \
  packages/aiur-ticket-detail/test/controller.test.mjs
node docs/research/2026-12-15-aiur-v1-component-review/audit/request-widget.mts
```

The example and 41 tests passed. The [version probe](../../audit/request-widget.mts) found identical HTML for all three revision pairs. Nine change controls passed. The [host API tests][host] cover stale versions and repeated answers. Hosts must retain the displayed revision separately.

See [the two-host probe](steering/HOST-PROBE.md) for visibility and draft handling.

**Same number, different product.** This replay passed. The old read resolved last and the [controller][controller] ignored it. This tests local adapter replacement only. Server authorization and cancellation of external effects require separate checks.

```sh
node --input-type=module <<'JS'
import assert from 'node:assert/strict'
import { TicketDetailController } from './packages/aiur-ticket-detail/src/controller.mjs'
let finish
const detail = new TicketDetailController({read: () => new Promise(r => { finish = r })})
const previous = detail.load()
detail.adapters = {read: async () => ({identifier:'42', title:'Masthead'})}
assert.ok(await detail.load())
finish({identifier:'42', title:'HUD'})
assert.equal(await previous, false)
assert.equal(detail.state.detail.title, 'Masthead')
JS
```

## What would disprove this design?

Direct delegation can be simpler for one-off work. A shared platform could help if two independent hosts duplicate the same recovery logic. A custom fork could ship a unique experience faster but would have to carry every future correction. Prefer direct use, then one adapter. Extract only a repeated guarantee demonstrated by both callers.

Run [one parity fixture](../tickets/V1-77-C.md) with a game and a newsroom. Keep the operation code fixed. Swap the instructions, preview and host adapters.

Test the selected component alone with simulated peers.

| Test | Failure condition |
| --- | --- |
| Use the same ID in both products. Switch viewers mid-read. Remove access before submit. Repeat with two games in one repo. | Old content appears, a stale answer acts, or the missing item reveals another viewer's work. |
| Ask about a reversible map location and headline. Reserve final hero art and front-page publication. Drop the worker after the preview. | Cheap choices wait, a reserved effect proceeds, or another machine cannot explain the wait. |
| Lose the reply after a successful correction. Change the preview. Retry from a second client. Remove the optional widget and repeat headlessly. | Duplicate work, confirmation against unseen evidence, or a required UI dependency. |
| Compare the direct path with the adapter using identical acceptance criteria. Charge setup, prompts, retries, reviews and later edits. | Product-specific branches enter Aiur, the adapter adds calls on the direct path, or measured end-to-end benefit cannot cover its cost. |

Keep the smallest passing path. Reopen the contract only when an actual second consumer needs the same guarantee. No performance or adoption gain has been measured here.


[ogm]: https://github.com/its-everdred/open-game-maker/tree/5cbc73687bbacbd30c404f57112269df20d18871

[aiur]: https://github.com/aiur-team/aiur/tree/be8676b3be01919d599e82492bc8e64ec71921fc

[bundle]: https://github.com/its-everdred/open-game-maker/blob/5cbc73687bbacbd30c404f57112269df20d18871/services/api/src/internal/bundle.ts#L229-L258

[schema]: https://github.com/its-everdred/open-game-maker/blob/5cbc73687bbacbd30c404f57112269df20d18871/packages/contracts/src/job-bundle.ts#L21-L63

[answers]: https://github.com/its-everdred/open-game-maker/blob/5cbc73687bbacbd30c404f57112269df20d18871/services/api/src/internal/bundle.ts#L260-L274

[inject]: https://github.com/its-everdred/open-game-maker/blob/5cbc73687bbacbd30c404f57112269df20d18871/packages/gm-cli/src/commands/context/index.ts#L249-L307

[clear]: https://github.com/its-everdred/open-game-maker/blob/5cbc73687bbacbd30c404f57112269df20d18871/packages/gm-cli/src/commands/context/index.ts#L224-L237

[prefs]: https://github.com/its-everdred/open-game-maker/blob/5cbc73687bbacbd30c404f57112269df20d18871/packages/gm-cli/src/preferences.ts#L258-L292

[choice]: https://github.com/its-everdred/open-game-maker/blob/5cbc73687bbacbd30c404f57112269df20d18871/services/api/src/commands/aiur.ts#L53-L111

[activity]: https://github.com/its-everdred/open-game-maker/blob/5cbc73687bbacbd30c404f57112269df20d18871/services/api/src/build-activity/routes.ts#L69-L126

[limits]: https://github.com/its-everdred/open-game-maker/blob/5cbc73687bbacbd30c404f57112269df20d18871/services/api/test/build-activity/routes.test.ts#L126-L145

[pin]: https://github.com/its-everdred/open-game-maker/blob/5cbc73687bbacbd30c404f57112269df20d18871/apps/web/package.json#L24-L27

[vendor]: https://github.com/its-everdred/open-game-maker/blob/5cbc73687bbacbd30c404f57112269df20d18871/apps/web/vendor/aiur-conversation/package.json#L1-L5

[adapters]: https://github.com/its-everdred/open-game-maker/blob/5cbc73687bbacbd30c404f57112269df20d18871/apps/web/src/features/build-chat/AiurComposer.tsx#L270-L288

[delivery]: https://github.com/its-everdred/open-game-maker/blob/5cbc73687bbacbd30c404f57112269df20d18871/apps/web/src/features/build-chat/AiurComposer.tsx#L648-L693

[fallback]: https://github.com/its-everdred/open-game-maker/blob/5cbc73687bbacbd30c404f57112269df20d18871/apps/web/src/features/aiur/embed.tsx#L95-L134

[current]: https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/packages/aiur-conversation/package.json#L1-L4

[decision]: https://github.com/aiur-team/aiur/blob/main/docs/research/product-decisions.md#aiur-supplies-the-shared-activity-views

[peer]: https://github.com/openai/openai-agents-js/blob/e3ac5dc0fa62ee86625570843b2aba4e585e02f9/docs/src/content/docs/guides/context.mdx#L9-L37

[host]: https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/test/aiur/commands/host_api_test.exs#L138-L181

[controller]: https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/packages/aiur-ticket-detail/src/controller.mjs#L18-L49
