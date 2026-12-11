# aiur-style visual regression

Moved unchanged from `docs/aiur-style/plan.md` §11 "Capture recipe" at `c91bfa87a1` (U8-P25-T02). Section numbers (§) refer to that plan.

### Capture recipe (shared by every consumer)

- **Runner:** Playwright Test ≥ 1.54 with `expect(page).toHaveScreenshot()`, Chromium only.
- **Container:** run inside the pinned **`mcr.microsoft.com/playwright:v<same-version>-noble`** image (in CI and via `npm run test:visual:docker` locally), so font rasterisation matches.
- **Snapshot location:** snapshots live next to the spec (`*-snapshots/`). The platform suffix is linux.
- **Matrix:**

  | Dimension | Values |
  |---|---|
  | Theme | `light`, `dark` (set via `localStorage` + the init script, not by clicking) |
  | Viewport | `1280×800`, `390×844` (DPR 3, `isMobile`) |
  | Extra (sites with the field) | `844×390` |

- **Determinism:**
  - `reducedMotion: 'reduce'`, which draws the field's final state with no entrance.
  - `await document.fonts.ready`.
  - `animations: 'disabled'`, `caret: 'hide'`.
  - Mask truly dynamic regions: the aiur.team terminal sim `#termScreen` (it has its own text golden), timestamps and live data on the dashboard (the fixture server already fixes data).
  - Fonts must be served locally or routed: `page.route('https://fonts.g*/**')` serves files from `node_modules/aiur-style/dist/fonts` until the consumer migrates, so Google Fonts latency cannot flake baselines.
- **Tolerance:** `maxDiffPixelRatio: 0.002`, `threshold: 0.2`. Tighter is flaky on the canvas's anti-aliased lines; looser hides 1px spacing drift.
- **Element shots** in addition to full page, for each component on the page (banner, topbar, command box per tab, feature grid, footer, shell nav, expanded and collapsed). This localises a diff to one component.

