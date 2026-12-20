# Aiur homepage

The public page lives at `/`. Its V1 directory and ticket playback are simulations. Current installation instructions and supported skills stay at [Quick start](https://aiur.team/docs/guide/quick-start) and [Skills](https://aiur.team/docs/skills). The agent guide remains `public/llms.txt`.

## Maintaining the page

- `index.html` and `src/home.ts` load the shared Aiur theme, fonts and assets. The entry point loads the directory separately so a failed response leaves the docs, factory tour and comparison available.
- `src/home/` contains the interactive examples and original SVG assembly line. The ten [stories](src/home/stories.js) follow the order of [the illustrated products](src/home/projects.js). The four overview stops and ten ticket stations read the same steps. Roles describe a handoff. A model mark travels only with its example output. The archived research library retains its earlier simulation in `fleet.js`. It makes no requests to live workers or GitHub.
- Regenerate `public/directory.json` from the [reviewed V1 snapshot](DOCUMENTATION.md#publish-a-v1-change). Keep each component’s ID in sync with its entry in `src/home/examples.js` and its glyph in `src/home/glyphs.js`. Preserve the proposal label until implementation and availability have been verified.
- The [research library](../docs/research/2026-12-15-aiur-v1-component-review/library/) runs separately. The site shares the catalog, policy data and proposed skill routes at build time. Its public bundle excludes the research UI.
- `src/home/factories.js` exports the [four project revisions](../docs/research/2026-12-15-aiur-v1-component-review/library/src/home/factories.js) shared with the trial worksheet. When changing a pin, verify every linked line range in `src/home/compare.js`. Speed and cost comparisons require separate measurements.
- `/#workflows` illustrates the proposed workflows in [the verification guide](docs-app/v1/verification.md). Keep the source proof and the JavaScript test count consistent with [the transfer experiment](../docs/research/2026-12-17-reuse-options/probes/TRANSFER.md).
- Heroicons and Lobe Icons notices ship in `public/`. Brand mark sources and licensing are also recorded in `src/home/model-marks.js`.

## Ticket examples

Keep proposed functionality visibly separate from shipped commands. Each project has a request, scope, tickets, a build order, implementation and verification. A review can approve the change or send it through a correction, retest and new review. Keep both paths coherent and link each step to the component responsible.

- [Skyport](src/home/stories.js) shows the handoff from mockup to prototype to implementation. Block tower links two tickets through a received sample and a verified replay. The DeFi design uses synthetic balances and recovers a hosted run after a lost reply.
- [Web products](src/home/stories-middle.js) illustrate deduplicating marketing work, parallel e-commerce decisions, data export review and staged delivery across two repositories.
- [Browser and service stories](src/home/stories-last.js) show offline audio, merge-batch bisection and recovery of a missed dashboard event. The stories illustrate proposed behavior. They provide no benchmark evidence.

Open `/?story=skyport&step=11#lifecycle` or `/?story=lighthouse#lifecycle` to inspect a story. The category directory accepts `?category=all&level=3#components`. Levels 1 through 5 follow the reviewed component research. Align changes in `public/directory.json` with the source reviews before pushing.

## Verification

From `website/`, run the standard checks in [AGENTS.md](AGENTS.md), then run the following commands.

```sh
node scripts/check-homepage.mjs
node scripts/check-factory.mjs
npx playwright test --project=brand tests/homepage.spec.ts
```

Check `/#factory-tour`, `/?category=all#components`, `/#component/request`, `/?try=group-workflow#example` and `/#compare` on desktop and mobile. Verify back navigation, keyboard controls, both themes and reduced motion.
