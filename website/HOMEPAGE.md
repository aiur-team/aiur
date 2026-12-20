# Aiur homepage

The public page lives at `/`. Its V1 directory and ticket playback are simulations. Current installation instructions and supported skills stay at [Quick start](https://aiur.team/docs/guide/quick-start) and [Skills](https://aiur.team/docs/skills). The agent guide remains `public/llms.txt`.

## Maintaining the page

- `index.html` and `src/home.ts` load the shared Aiur theme, fonts and assets. The entry point loads the directory separately so a failed response leaves the docs, factory tour and comparison available.
- `src/home/` contains the interactive examples and original SVG assembly line. The five [flows](src/home/stories.js) each follow one plain prompt through the components it touches. The yard still carries [ten illustrated loads](src/home/projects.js), two per flow. The four overview stops and ten stations read the same steps. Roles describe a handoff. A model mark travels only with its example output. The archived research library retains its earlier simulation in `fleet.js`. It makes no requests to live workers or GitHub.
- `public/directory.json` is a reviewed snapshot of the proposed V1 components. It includes only public examples. Keep each component’s ID in sync with its entry in `src/home/examples.js` and its glyph in `src/home/glyphs.js`. Preserve the proposal label until implementation and availability have been verified.
- The research library stays in [the research directory](../docs/research/2026-12-15-aiur-v1-component-review/library/). The deploy does not need its files or serve its review UI.
- `src/home/factories.js` pins four project revisions. When changing the date or revision, verify every linked line range in `src/home/compare.js`. Speed and cost comparisons require separate measurements.
- `/#workflows` illustrates the proposed workflows in [the verification guide](docs-app/v1/verification.md). Keep the source proof and the JavaScript test count consistent with [the transfer experiment](../docs/research/2026-12-17-reuse-options/probes/TRANSFER.md).
- Heroicons and Lobe Icons notices ship in `public/`. Brand mark sources and licensing are also recorded in `src/home/model-marks.js`.

## Factory flows

Keep proposed functionality visibly separate from shipped commands. A flow starts from a short prompt and explains the factory: which component acts, what it receives and what it hands on. Leave out invented product detail, characters and lore. A ticket appears only where the flow needs one.

- **Direct request** has no ticket, plan, placement or coordinator. It skips four stations and has one path.
- **Executor delegates** splits one goal into tickets and runs three jobs in parallel. The Executor delegates and reports. It runs none of the jobs.
- **Listener, no Executor** starts from a repository event. A trigger asks Ticket Handling what may happen next.
- **Crash recovery** loses its caller mid-run. A second machine recovers the same attempt and launches nothing.
- **Two gateways** places two tickets on two machines that share one claim store, one queue and one merge target.

A flow with a review can approve the change or send it through a correction, retest and new review. Keep both paths coherent and link each step to the component responsible. A flow may skip stations. The page dims the ones it skips.

Open `/?story=executor-delegates&step=13#lifecycle` or `/?story=direct-request#lifecycle` to inspect a flow. The category directory accepts `?category=all&level=3#components`. Levels 1 through 5 follow the reviewed component research. Align changes in `public/directory.json` with the source reviews before pushing.

## Verification

From `website/`, run the standard checks in [AGENTS.md](AGENTS.md), then run the following commands.

```sh
node scripts/check-homepage.mjs
node scripts/check-factory.mjs
npx playwright test --project=brand tests/homepage.spec.ts
```

Check `/#factory-tour`, `/?category=all#components`, `/#component/request`, `/?try=group-workflow#example` and `/#compare` on desktop and mobile. Verify back navigation, keyboard controls, both themes and reduced motion.
