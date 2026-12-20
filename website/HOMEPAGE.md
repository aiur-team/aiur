# Aiur homepage

Aiur stands for **AI Unit Runtime**. The [homepage](index.html) at `/` shows one factory scene, a directory of 78 proposed V1 components and a prompt to copy into an agent. [Docs](docs-app/) explain each proposal. Current installation instructions and supported skills stay in [Quick start](https://aiur.team/docs/guide/quick-start) and [Skills](https://aiur.team/docs/skills). The prompt names the public site. [The agent guide](public/llms.txt) explains how to assess an existing workflow.

## First screen

- [The entry point](src/home.ts) initializes the theme, navigation and animation before loading the directory. If the directory fails, visitors can still open Docs, change themes and control motion.
- In [the scene](src/home/scene.js), the train carries text, voice notes and image attachments. Two gateways represent computers coming online. Cranes illustrate agents. A ticket can move between providers. A model mark on a crane illustrates an example, without imposing routing policy.
- The [six buildings](src/home/stations.js) on each gateway share their order with the guide. Request, Skill Manager, Request Intake, Agent Runner, Component Tests and Analytics supply the category icons for Message, Integrate, Plan, Orchestrate, Ship and Measure. The captions describe the work at each stop. Real tasks can skip unnecessary stops.
- **Follow a ticket** takes the next inbound load. Each new click selects one of [ten examples](src/home/journeys.js). Replay keeps that example. Keep the original input icon through Ingest. The [model](src/home/app-art.js) grows during the next four stops. Measure observes the finished product. The crane uses the height of the actual model. The [storyboard notes](STORYBOARDS.md) explain how the illustrations differ from execution.
- [The stage meters](src/home/ticket-progress.js) count work, including time spent on each component. Travel to Ingest earns no progress. Each stage contributes one sixth. The overall counter stops at 99% until the crane sets the product on the train. Show Delivered and 100% together at that moment. Between buildings the belt keeps moving. Inside a building the [tour](src/home/follow.js) slows down to let readers follow the names. Pause, seek with the arrows or close with Escape. Reduced motion starts at the first stop.
- [Factory playback](src/home/factory.js) uses one clock. Pause it when the scene is offscreen, the tab is hidden or the visitor requests less motion. Keep the still view understandable, the two embedded [gateway drawings](public/images/gateway.svg) independently addressable and the text description on the parent image. [The local gateway preview](review/gateway/index.html) exercises the same asset with Offline, Online and Loop controls.
- [Projects](src/home/projects.js) define the products, routes and input symbols. [Movement](src/home/yard-motion.js) drives the train, stations, switches and loads. Check physical handoffs with [the factory checks](scripts/check-factory.mjs). Keep component badges consistent with the directory icons. Heroicons and Lobe Icons notices ship in `public/`. Brand sources are in [model marks](src/home/model-marks.js).

## Browse and select

[The map and list](src/home/atlas.js) use the same directory. The six sectors correspond to Plan, Orchestrate, Ship, Measure, Message and Integrate. Distance from the centre shows [five levels of determinism](src/home/balance.js), from agent judgment to code. Categories run clockwise from red to indigo. The five violet labels gain contrast toward Code. Lines show [build prerequisites](src/home/needs.js). Filtering a category keeps its outgoing lines faint until you inspect one component. The overview uses named icon buttons. Search or filter to reveal the labels.

- Press `/` to search by name, skill, issue number or V1 ticket ID. Enter opens the first match. Down moves focus to the results. On the map, arrow keys move between matching components.
- Choose a category, a ring label or a level in the Determinism menu beside search. Both level controls share the same filter. Each active filter has an X to clear just that choice. Hovering a dot fills its matching tile and turns its icon white. Related tiles keep their tint. The All button clears the category and level. An empty search offers a reset that also clears the query.
- The link under the list opens the V1 guide. Choose **Review in build order** there to start with Agent Runner. Opening a card hides this general link.
- Choose an icon or a map point to replace the results with [the component card](src/home/directory.js). On desktop the map shrinks to roughly a third of the row. The card occupies the other two thirds below the search field and filters. On a phone the controls come first, followed by the map and card. The selected icon has a white glyph on its category color. A one-pixel rim fades along the sides of the glass card.
- Pinning a point keeps the page at its current scroll position. Hover a different point to see its name, or click it to switch components. A dimmed point still works. Switching clears only filters that exclude the new selection. Lines run toward build prerequisites. The hover tables and card use [the same edges](src/home/dependencies.js).
- Close with the card’s X or Escape to return to the same query, filters and icons. Focus returns to the control that opened the card. Clicking the blank center of the map or outside the directory also dismisses the selection. Editing the query or changing a filter brings back matching results. Animate opening and closing smoothly and respect reduced motion. Keep [background icons](src/home/backdrop.js) softly blurred behind the [glass card](src/home/families.css).
- Lead with one sentence that names the main actions and result. Use the reviewed V1 summary on the homepage and docs card. Keep safeguards, limits and recovery examples in the expanded guide.
- Show proposed Skill, CLI and Library entry points as separate labels above the commands or exported function names. Under Interfaces, pills identify other ways to reach the component, such as Dashboard or Embed. Omit absent fields.
- Pair the summary and proposed interfaces with a short [illustration](src/home/examples.js). In the [Agent Runner diagram](src/home/run-diagram.js) a prompt enters from the left. Progress flows up to the calling app. Three arrows on the right distinguish output, summary and exit status. Keep instructions, limits and recovery controls in the guide. Keep skill invocations and CLI examples distinct. Only show interfaces and commands declared in the reviewed plan.
- Each card has one **Read docs** link at the bottom right under the diagram. It opens the selected component’s guide. Expand **Verification and tickets** there for the verification plan and ticket examples. Links inside **Follow a ticket** still lead directly to the relevant component guides.
- The workflow prompt in **Ask your agent** stays independent of the selected component. End with one copy icon and **Get started**. Keep site navigation in the header. Respect the operating system’s reduced-motion setting.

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
npx playwright test --project=brand tests/homepage.spec.ts tests/catalog-card.spec.ts tests/catalog-selection.spec.ts tests/ticket-follow.spec.ts tests/ticket-products.spec.ts
```

Check the complete circle at desktop widths, category changes on both desktop and phone, keyboard focus after closing the article, Back, light and dark themes, and reduced motion. The browser tests load the gateway preview from local files. Only the SVG needs a public URL.
