# Aiur homepage

The public page lives at `/`. Its V1 directory and ticket playback are simulations. Current installation instructions and supported skills stay at [Quick start](https://aiur.team/docs/guide/quick-start) and [Skills](https://aiur.team/docs/skills). The agent guide remains `public/llms.txt`.

## Maintaining the page

- `index.html` and `src/home.ts` load the shared Aiur theme, fonts and assets. The entry point loads the directory separately so a failed response leaves the docs, factory tour and comparison available.
- `src/home/` contains the interactive examples and original SVG assembly line. The [lifecycle data](docs-app/.vitepress/theme/components/lifecycle-data.ts) informed the example event topics. The demonstration uses synthetic tickets and worker names. It makes no requests to live workers or GitHub.
- `public/directory.json` is a reviewed snapshot of the proposed V1 components. It includes only public examples. Keep each component’s ID in sync with its entry in `src/home/examples.js` and its glyph in `src/home/glyphs.js`. Preserve the proposal label until implementation and availability have been verified.
- The research library stays in [the research directory](../docs/research/2026-12-15-aiur-v1-component-review/library/). The deploy does not need its files or serve its review UI.
- `src/home/factories.js` pins four project revisions. When changing the date or revision, verify every linked line range in `src/home/compare.js`. Speed and cost comparisons require separate measurements.
- Heroicons and Lobe Icons notices ship in `public/`. Brand mark sources and licensing are also recorded in `src/home/model-marks.js`.

## Verification

From `website/`, run the standard checks in [AGENTS.md](AGENTS.md), then run the following commands.

```sh
node scripts/check-homepage.mjs
node scripts/check-factory.mjs
npx playwright test --project=brand tests/homepage.spec.ts
```

Check `/#factory-tour`, `/?category=all#components`, `/#component/request`, `/?try=group-workflow#example` and `/#compare` on desktop and mobile. Verify back navigation, keyboard controls, both themes and reduced motion.
