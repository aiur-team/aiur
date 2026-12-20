# Aiur homepage

The public page lives at `/`. Its V1 directory and factory animation illustrate proposed behavior. Current installation instructions and supported skills stay at [Quick start](https://aiur.team/docs/guide/quick-start) and [Skills](https://aiur.team/docs/skills). The agent guide remains `public/llms.txt`.

## Maintaining the page

- `index.html` and `src/home.ts` load the shared Aiur theme, fonts and assets. The entry point loads the directory separately so a failed response leaves the docs, factory tour and comparison available.
- The hero renders one SVG factory. The five model marks on round crane bases illustrate changing providers. Their placement has no effect on scheduling. Message, microphone and attached image symbols travel on the incoming train. The motion control pauses the only clock.
- Keep the ten [source stories](src/home/stories.js) for reference. Their order follows the [products](src/home/projects.js). They are checked offline and stay out of the homepage bundle.
- Regenerate `public/directory.json` from the [reviewed V1 snapshot](DOCUMENTATION.md#publish-a-v1-change). Keep each component’s ID in sync with its entry in `src/home/examples.js` and its glyph in `src/home/glyphs.js`. Preserve the proposal label until implementation and availability have been verified.
- `src/home/atlas.js` draws the catalog map and its searchable list from the same snapshot. The angle is the category. The distance from the centre is the determinism level. Its lines are the build prerequisites in `src/home/needs.js`, which `scripts/check-homepage.mjs` compares with the ticket graph in the research. Regenerate that file when the graph changes. `src/home/directory.js` keeps the search rule and the component dialog.
- The [research library](../docs/research/2026-12-15-aiur-v1-component-review/library/) runs separately. The site shares the catalog, policy data and proposed skill routes at build time. Its public bundle excludes the research UI.
- `src/home/factories.js` exports the [four project revisions](../docs/research/2026-12-15-aiur-v1-component-review/library/src/home/factories.js) shared with the trial worksheet. When changing a pin, verify every linked line range in `src/home/compare.js`. Speed and cost comparisons require separate measurements.
- `/#workflows` illustrates the proposed workflows in [the verification guide](docs-app/v1/verification.md). Keep the source proof and the JavaScript test count consistent with [the transfer experiment](../docs/research/2026-12-17-reuse-options/probes/TRANSFER.md).
- Heroicons and Lobe Icons notices ship in `public/`. Brand mark sources and licensing are also recorded in `src/home/model-marks.js`.

## Ticket examples for future illustrations

Keep proposed functionality visibly separate from shipped commands. Each project has a request, scope, tickets, a build order, implementation and verification. A review can approve the change or send it through a correction, retest and new review. Keep both paths coherent and link each step to the component responsible.

- [Skyport](src/home/stories.js) shows the handoff from mockup to prototype to implementation. Block tower links two tickets through a received sample and a verified replay. The DeFi design uses synthetic balances and recovers a hosted run after a lost reply.
- [Web products](src/home/stories-middle.js) illustrate deduplicating marketing work, parallel e-commerce decisions, data export review and staged delivery across two repositories.
- [Browser and service stories](src/home/stories-last.js) show offline audio, merge-batch bisection and recovery of a missed dashboard event. The stories illustrate proposed behavior. They provide no benchmark evidence.

Older story and tour bookmarks return to the factory. The map accepts shareable filters such as `?category=ship&level=3#components`. Select a category or search to reveal names. Search accepts issue numbers and V1 ticket IDs. Levels 1 through 5 follow the reviewed component research. Align changes in `public/directory.json` with the source reviews before pushing.

## Verification

From `website/`, run the standard checks in [AGENTS.md](AGENTS.md), then run the following commands.

```sh
node scripts/check-homepage.mjs
node scripts/check-factory.mjs
npx playwright test --project=brand tests/homepage.spec.ts
```

Check `/#factory-tour`, `/?category=ship#components`, `/#component/request`, `/?try=group-workflow#example` and `/#compare` on desktop and mobile. Verify back navigation, keyboard controls, both themes and reduced motion.
