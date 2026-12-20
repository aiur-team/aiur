# Aiur homepage

Aiur stands for **AI Unit Runtime**. The [homepage](index.html) at `/` shows one factory scene, a directory of 78 proposed V1 components and a prompt to copy into an agent. [Docs](docs-app/) explain each proposal. Current installation instructions and supported skills stay in [Quick start](https://aiur.team/docs/guide/quick-start) and [Skills](https://aiur.team/docs/skills). The prompt points to [the agent guide](public/llms.txt).

## First screen

- [The entry point](src/home.ts) initializes the theme, navigation and animation before loading the directory. If the directory fails, visitors can still open Docs, change themes and control motion.
- In [the scene](src/home/scene.js), the train carries text, voice notes and image attachments. Two gateways represent computers coming online. Cranes illustrate agents. A ticket can move between providers. A model mark on a crane illustrates an example, without imposing routing policy.
- The [six buildings](src/home/yard-art.js) on each gateway use Request Intake, Request, Skill Manager, Agent Runner, Analytics and Component Tests as examples. Both the symbol and its category color come from the directory. A building represents a family of operations. These examples do not prescribe an order for every task. The [five storyboard proposals](STORYBOARDS.md) are review material.
- [Factory playback](src/home/factory.js) uses one clock. Pause it when the scene is offscreen, the tab is hidden or the visitor requests less motion. Keep the still view understandable, the two embedded [gateway drawings](public/images/gateway.svg) independently addressable and the text description on the parent image. [The local gateway preview](review/gateway/index.html) exercises the same asset with Offline, Online and Loop controls.
- [Projects](src/home/projects.js) define the products, routes and input symbols. [Movement](src/home/yard-motion.js) drives the train, stations, switches and loads. Check physical handoffs with [the factory checks](scripts/check-factory.mjs). Keep component badges consistent with the directory icons. Heroicons and Lobe Icons notices ship in `public/`. Brand sources are in [model marks](src/home/model-marks.js).

## Browse and select

[The map and list](src/home/atlas.js) use the same directory. The six sectors correspond to Plan, Orchestrate, Ship, Measure, Message and Integrate. Distance from the centre shows [five levels of determinism](src/home/balance.js), from agent judgment to code. Lines show [build prerequisites](src/home/needs.js). The overview uses named icon buttons. Search or filter to reveal the labels.

- Press `/` to search by name, skill, issue number or V1 ticket ID. Enter opens the first match. Down moves focus to the results. On the map, arrow keys move between matching components.
- Choose a category or a ring label. The active category shows an X. Selecting it again clears that category without moving the controls. The All button clears the category and level. An empty search offers a reset that also clears the query.
- The link under the list opens the V1 guide. Choose **Review in build order** there to start with Agent Runner.
- Select a component to open [its inline article](src/home/directory.js). It shows the proposal, example, skill and links to the guide, ticket examples and verification plan. Escape or the article’s X closes it. The copyable workflow prompt lives in Ask your agent.

| Bookmark | Destination |
| --- | --- |
| `/?category=ship&level=5#components` | Code-level components in Ship |
| `/#component/request` or `/#component/group-commands` | Request article |
| `/?try=group-workflow#example` | Workflow Engine article |
| `/#factory-tour` or `/#lifecycle` | Top of the factory |
| `/#workflows` or `/#parallel-work` | [Workflow guide](docs-app/v1/verification.md) or its section on converging work |
| `/#compare` | [Documented factory comparison](docs-app/v1/benchmark.md#compare-documented-behavior) |

## Update the sources

Regenerate `public/directory.json` from the [reviewed V1 snapshot](DOCUMENTATION.md#publish-a-v1-change). Keep IDs in sync with [examples](src/home/examples.js), [glyphs](src/home/glyphs.js) and the component guides. Keep proposal labels until availability is verified. [The homepage checker](scripts/check-homepage.mjs) compares the projection and prerequisites with the plan. The [research library](../docs/research/2026-12-15-aiur-v1-component-review/library/) runs separately.

[The comparison in Docs](docs-app/components/Comparison.vue) uses the four [pinned projects](src/home/factories.js) and [feature sources](src/home/compare.js). Verify every linked line range when changing a pin. The table compares documented behavior. Claims about speed and cost need independent measurements.

Keep the original ten product stories as offline references. The [first stories](src/home/stories.js) show a three-model handoff, linked tickets and a DeFi design with synthetic balances. [Web examples](src/home/stories-middle.js) cover marketing, commerce, export review and two repositories. [The last stories](src/home/stories-last.js) cover offline audio, merge-batch bisection and a missed dashboard event. Keep both approval and correction paths coherent. The stories stay outside the public bundle.

## Verify changes

Follow [the website checks](DOCUMENTATION.md#check-a-change) and build both the homepage and Docs in that order before testing navigation. From `website/` run the focused checks.

```sh
node scripts/check-homepage.mjs
node scripts/check-factory.mjs
npx playwright test --project=brand tests/homepage.spec.ts
```

Check the complete circle at desktop widths, category changes on both desktop and phone, keyboard focus after closing the article, Back, light and dark themes, and reduced motion. The browser tests load the gateway preview from local files. Only the SVG needs a public URL.
