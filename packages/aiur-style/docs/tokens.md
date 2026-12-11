# aiur-style tokens

Moved unchanged from `docs/aiur-style/plan.md` §7 at `c91bfa87a1` (U8-P25-T02). Section numbers (§) refer to that plan.

## 7. Tokens

**Naming:** `--aiur-{group}-{role}[-{variant}]`.

- Groups: `color`, `font`, `text`, `space`, `radius`, `shadow`, `motion`, `layout`, `z`.
- Component-private custom properties use `--aiur-{component}-{prop}`, for example `--aiur-button-bg`. Consumers may override them per instance.

**Legacy names:** they are provided only as aliases in consumer glue during migration, and the dedupe tickets delete them. Examples: `--bg`, `--accent`, `--khala-*`, `--aiur-bg` in docs.

### 7.1 Colour (light → dark)

| Token | Light | Dark | Source / note |
|---|---|---|---|
| `--aiur-color-bg` | `#e7d6b2` | `#1a1b1e` | sites |
| `--aiur-color-bg-2` | `#e2cfa6` | `#161719` | W `--bg-2`, D bg-soft |
| `--aiur-color-bg-app` | `#e7d6b2` | `#16171a` | dashboard `--bg` |
| `--aiur-color-surface` | `#f4ecd9` | `#1e2025` | dashboard |
| `--aiur-color-surface-2` | `#efe5cd` | `#23262c` | dashboard |
| `--aiur-color-surface-3` | `#e9dcbf` | `#292d34` | dashboard |
| `--aiur-color-fg` | `#2a2520` | `#edeef0` | all |
| `--aiur-color-muted` | `#5f5645` | `#8c8d93` | sites (DR-6) |
| `--aiur-color-muted-app` | `#635a48` | `#969aa4` | dashboard, removed in AS-43 |
| `--aiur-color-faint` | `#6d6450` | `#8b8f99` | dashboard, ≥4.5:1 |
| `--aiur-color-hairline` | `rgba(42,37,26,.12)` | `rgba(221,226,235,.10)` | sites |
| `--aiur-color-line` | `rgba(42,37,26,.16)` | `rgba(221,226,235,.12)` | borders (dashboard `--line`) |
| `--aiur-color-line-strong` | `rgba(42,37,26,.28)` | `rgba(221,226,235,.20)` | dashboard |
| `--aiur-color-pill-bd` | `rgba(42,37,26,.16)` | `rgba(221,226,235,.13)` | sites |
| `--aiur-color-pill-bg` | `rgba(42,37,26,.035)` | `rgba(221,226,235,.03)` | sites |
| `--aiur-color-field-line` | `rgba(42,37,26,.17)` | `rgba(221,226,235,.14)` | canvas stroke (was `--line` on sites) |
| `--aiur-color-accent` | `#1f57c4` | `#2f86ff` | all |
| `--aiur-color-accent-ink` | `#1a4aa8` | `#8fbcff` | accent text on surfaces |
| `--aiur-color-accent-soft` | `rgba(31,87,196,.11)` | `rgba(47,134,255,.15)` | active nav fill |
| `--aiur-color-accent-line` | `rgba(31,87,196,.30)` | `rgba(47,134,255,.34)` | |
| `--aiur-color-focus` | `#1f57c4` | `#2f86ff` | DR-3 |
| `--aiur-color-on-fill` | `#ffffff` | `#ffffff` | |
| `--aiur-color-fill` | `#1f57c4` | `#1f57c4` | DR-2, theme-independent |
| `--aiur-color-fill-hover` | `#1a4aa8` | `#1a4aa8` | |
| `--aiur-color-fill-pressed` | `#163e8c` | `#163e8c` | |
| `--aiur-color-{good,attention,blocking,super}` | copied from `dashboard.css:82-145` | copied from `dashboard.css:11-80` | + `-ink`, `-soft`, `-line`; `--aiur-color-on-blocking` (`#fff` / `#2a0906`) |
| `--aiur-color-ack` | copied from the `dashboard.css` light block | `#4fd6c4` | |

AS-11 copies the dashboard's status-family values exactly from `dashboard.css:11-145`. The table names the source rather than repeating ~40 values.

### 7.2 Type, space, shape, motion, layout

| Token | Value |
|---|---|
| `--aiur-font-display` | `"Bungee", system-ui, sans-serif` |
| `--aiur-font-body` | `"Space Grotesk", "Avenir Next", "Segoe UI", system-ui, sans-serif` |
| `--aiur-font-mono` | `"JetBrains Mono", ui-monospace, SFMono-Regular, Consolas, monospace` |
| `--aiur-text-xs / sm / md / lg` | `12px / 13px / 15px / 17px` |
| `--aiur-text-banner` | `clamp(11px, 1.5vw, 13px)` |
| `--aiur-text-summary` | `clamp(25px, 3.6vw, 42px)` |
| `--aiur-text-signoff` | `clamp(27px, 4.4vw, 52px)` |
| `--aiur-space-1…8` | `4, 8, 12, 16, 20, 24, 32, 48px` |
| `--aiur-radius-sm` | `7px` (icon buttons, copy, banner X) |
| `--aiur-radius-md` | `10px` (app buttons, nav items) |
| `--aiur-radius-box` | `11px` (command box) |
| `--aiur-radius-lg / xl` | `16px / 24px` (panels, dialogs) |
| `--aiur-radius-pill` | `999px` |
| `--aiur-shadow-sm / md / lg` | dashboard values |
| `--aiur-motion-fast` | `.2s` |
| `--aiur-ease-rise` | `cubic-bezier(.2,.85,.3,1)` |
| `--aiur-ease-standard` | `cubic-bezier(.4,0,.2,1)` |
| `--aiur-layout-nav` / `--aiur-layout-nav-collapsed` | `15rem` / `2.6rem` |
| `--aiur-layout-measure` | `75rem` |
| `--aiur-layout-page-max` | `1440px` |
| `--aiur-z-topbar / banner / stage` | `20 / 3 / 6` |

The breakpoints can't be custom properties inside media queries, so they are documented constants, and `tokens.js` exports them for JS and tests:

| Constant | Value | Controls |
|---|---|---|
| `BP_SHELL` | 960px | desktop shell vs bottom pill |
| `BP_FEATURES_2` | 720px | feature grid to 2 columns |
| `BP_FEATURES_1` | 440px | feature grid to 1 column |

`tokens.js` also exports every colour pair that §7.3 checks.

### 7.3 Contrast pairs (asserted by AS-11)

These pairs are enforced at ≥4.5:1 for text and ≥3:1 for non-text, in both themes:

- fg / muted / faint / accent / accent-ink on bg, bg-2, bg-app, surface and surface-2
- on-fill on fill, fill-hover and fill-pressed
- focus on bg and bg-app (3:1)
- `on-blocking` on blocking

**Known failure to resolve inside AS-11:** light accent `#1f57c4` on bg-2 `#e2cfa6` is 4.26:1. Decision: accent-coloured *text* must use `--aiur-color-accent-ink` (`#1a4aa8`, which passes) on bg-2. The test encodes that rule.

