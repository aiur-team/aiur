# Website Operating Notes

The marketing site uses Vite and TypeScript. Send marketing and docs changes
through a PR targeting `main`. Production deployment is a separate step.

## `docs-app/` is where the product docs live

`docs-app/` (VitePress) is the documentation every other part of this repo is
required to keep current: `reference/configuration.md` (every config key),
`reference/cli.md` (every command and flag), `guide/` (dashboard, TUI, Stream
Deck, quick start), `concepts/`. The rule that puts docs in the same PR as the
change — and the list of changes exempt from it — is
[`../AGENTS.md#docs-ship-with-the-change`](../AGENTS.md#docs-ship-with-the-change).

For changes on `main`, carry the relevant docs in the same PR. V1 has its
own history and checks. Land the spec on `v1`, then follow the
[publication steps](DOCUMENTATION.md#publish-a-v1-change) on a branch from
`main`. Keep the live ticket, spec, docs and homepage consistent.

Prefer editing an existing page over adding one; a wrong page is worse than a
missing one. A genuinely new page also needs a sidebar entry in
`docs-app/.vitepress/config.ts` or it is unreachable.

Shared UI belongs in `packages/aiur-style`; consume its tokens, fonts, assets and scripts instead of copying them into the website or docs.

For a handbook workflow, architecture or sequence diagram, use the
[website diagram skill](skills/aiur-diagram/SKILL.md). Keep editable JSON
under `diagrams/`, publish only the static SVG under `public/diagrams/`
and explain the behavior in page text. See the [current examples](DOCUMENTATION.md#handbook-diagrams).

## Guards

Run before every push:

- `npm run typecheck` — `tsc --noEmit`
- `npm run assert` — `tsx scripts/assert-sim.ts`, including a byte-identical
  88-col golden snapshot of the terminal sim. Regenerate the golden only on
  purpose: `npx tsx scripts/gen-golden.ts`.
- `npm run build` — full Vite build.

The [website workflow](../.github/workflows/website.yml) also checks public
references, V1 evidence, accessibility, responsive behavior and visual baselines.
See [the local checks](DOCUMENTATION.md#check-a-change) before submitting.

## Manual browser testing

The terminal sim (`src/dashboard.ts` + `src/sim/` + `src/styles.css`, which imports `src/styles/`) is responsive: it
measures `#termScreen` at runtime and lays the opencode pane out by aspect
ratio (taller-than-wide → stacked below; wider-than-tall → split to the
right). Verifying that requires a **real browser at real device sizes**.

**`scripts/shot.ts` is NOT sufficient for layout verification.** It renders a
frame in headless Chromium at a fixed `1100x760` window — great for eyeballing
pane *content*, useless for responsive/mobile behavior. Two failure modes make
a hand-rolled headless harness structurally blind to mobile layout bugs:

1. Plain headless clamps the window to a ~500px minimum width, so it never
   renders true phone widths (375/390px).
2. With mobile emulation that *pins* the layout viewport, horizontal overflow
   can't expand the viewport the way real iOS does — so the very bug you're
   chasing won't reproduce.

This is why a screenshot harness can report "stacked, no overflow" while a real
iPhone shows the pane wrongly side-by-side with clipped text.

### Preferred: agent-browser (compound-engineering)

If `/ce-setup` has been run, the `agent-browser` CLI drives Chrome over CDP
with proper device emulation that reaches sub-500px widths:

```sh
agent-browser open http://localhost:5173      # or https://aiur.team
agent-browser set device "iPhone 12"
agent-browser set viewport 390 844 3          # w h devicePixelRatio
agent-browser set media dark reduced-motion
agent-browser eval "<js>"                      # measure layout (see below)
agent-browser screenshot /tmp/check.png
```

Verify across at least 360x780, 375x667, 390x844 (all should stack) and
844x390 (should split right). A useful `eval` payload reports `innerWidth`,
`document.documentElement.scrollWidth`, `#termScreen` `{w,h}`, the rendered
`cols`/`rows`, whether the pane is stacked vs side-by-side, and any element
whose right edge exceeds the viewport (the overflow offender).

### Fallback: no compound-engineering

`agent-browser` ships with compound-engineering; not every agent has it. Without
it, drive Chrome/Chromium directly over CDP and **emulate the device** — do not
just set `--window-size`. Use `Emulation.setDeviceMetricsOverride` with
`mobile: true` and a real DPR (e.g. width 390, height 844, deviceScaleFactor 3),
then `Runtime.evaluate` the same measurement JS above. The real-WebKit provider
(`agent-browser -p ios`) needs Xcode and is unavailable on Linux; Chrome device
emulation is the closest substitute and reproduces these layout bugs reliably.
