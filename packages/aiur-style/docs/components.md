# aiur-style components

Moved unchanged from `docs/aiur-style/plan.md` §6.1 and §9 at `c91bfa87a1` (U8-P25-T02). Section numbers (§) refer to that plan.

### 6.1 `exports`

```json
{
  ".":                 "./dist/js/index.js",
  "./aiur-style.css":  "./dist/aiur-style.css",
  "./tokens.css":      "./dist/tokens.css",
  "./tokens":          "./dist/tokens.js",
  "./fonts.css":       "./dist/fonts.css",
  "./css/*":           "./dist/css/*",
  "./vitepress.css":   "./dist/vitepress.css",
  "./theme":           "./dist/js/theme.js",
  "./field":           "./dist/js/field.js",
  "./command":         "./dist/js/command.js",
  "./banner":          "./dist/js/banner.js",
  "./topbar":          "./dist/js/brand-reveal.js",
  "./auto":            "./dist/js/auto.js",
  "./init/theme-init.js": "./dist/init/theme-init.js",
  "./react":           "./dist/react/index.js",
  "./fonts/*":         "./dist/fonts/*",
  "./assets/*":        "./dist/assets/*",
  "./package.json":    "./package.json"
}
```

- `react` is an **optional peer dependency**, and nothing else has dependencies.
- `files`: `["dist", "README.md", "CHANGELOG.md", "LICENSE"]`.

## 9. Component APIs

Each component has these parts:

- **CSS** in `css/<name>.css`.
- **Canonical markup** in `markup/<name>.html`.
- An optional **behaviour** exported from the named module. Signatures are TypeScript. Every `init*` is idempotent (a second call on the same element is a no-op), returns `{ destroy(): void }`, and never throws when optional parts are missing.

`aiur-style/auto` scans `[data-aiur]` on `DOMContentLoaded` and calls the matching `init*`. Static sites use it; React, Vue and LiveView call `init*` themselves (in `useEffect`, `onMounted` or a hook's `mounted`).

### 9.1 Button (`aiur-button`)

```html
<a class="aiur-button" href="…">Example Doc <svg class="aiur-button__icon" aria-hidden="true">…</svg></a>
<button type="button" class="aiur-button aiur-button--sm">Docs</button>
<button type="button" class="aiur-button aiur-button--ghost">Cancel</button>
<button type="button" class="aiur-button aiur-button--icon" aria-label="Copy"><svg aria-hidden="true">…</svg></button>
```

| Part | Values |
|---|---|
| Variants | default (filled), `--ghost`, `--danger` (dashboard), `--tool` (dashboard 1.9rem mono pill) |
| Sizes | `--sm` (Docs; padding .55rem 1rem, .95rem), default (15px, padding .6rem 1.1rem), `--lg` (CTA; padding 13px 22px) |
| Shape | `--rounded` (radius-md, app), `--icon` (square/circle icon-only; requires `aria-label`) |
| States | `:hover` → fill-hover; `:active` / `[aria-pressed=true]` → fill-pressed; `:focus-visible` → ring (DR-3); `:disabled` / `[aria-disabled=true]` → 45% opacity, `cursor:not-allowed`, no hover change |
| Motion | `--lg` arrow icon nudges 3px on hover; no hover lift; `prefers-reduced-motion` removes transitions |

**React:** `<Button variant size shape as="a"|"button" …>` renders the same classes.

### 9.2 Banner (`aiur-banner`)

```html
<aside class="aiur-banner" data-aiur="banner" data-aiur-banner="archon-launch" aria-label="Announcement">
  <p class="aiur-banner__text"><strong>Introducing Archon:</strong> Always-on Architecture Docs.</p>
  <a class="aiur-banner__link" href="https://archon.aiur.team">Learn More</a>
  <button type="button" class="aiur-banner__close" aria-label="Dismiss announcement">
    <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>
  </button>
</aside>
```

- **JS:** `initBanner(el, { storageKeyPrefix?: 'aiur-banner:' }): {destroy}`. On close it:
  1. sets storage `aiur-banner:<id>` = `dismissed`;
  2. sets `html[data-aiur-banner="dismissed"]`;
  3. moves focus to the next focusable element after the banner, or to `<main>`;
  4. dispatches `aiur:bannerdismiss`.
- **CSS:**
  - The band is `linear-gradient(pill-bg,pill-bg), var(--aiur-color-bg)` with a `--aiur-color-hairline` bottom border.
  - Text is mono `--aiur-text-banner`.
  - The close button follows DR-1.
  - `:root[data-aiur-banner="dismissed"] .aiur-banner { display: none }`. The init script only sets the attribute when the stored id equals the page's `data-banner` id, so a new campaign id re-shows the banner.
- **Ids:** one id per campaign. A new campaign re-shows the banner, and legacy keys are migrated by `data-legacy-keys` only for the current campaign.

### 9.3 Top bar, brand and scroll-reveal (`aiur-topbar`)

```html
<header class="aiur-topbar" data-aiur="topbar" data-aiur-reveal-after=".hero">
  <a class="aiur-brand" href="/" aria-label="Aiur home"><img class="aiur-brand__logo" src="/aiur-style/assets/aiur-logo-512.png" alt=""><span class="aiur-brand__word">aiur</span></a>
  <nav class="aiur-topbar__actions" aria-label="Primary">
    <a class="aiur-button aiur-button--sm" href="/docs/">Docs</a>
    <button type="button" class="aiur-theme-toggle aiur-button aiur-button--icon aiur-button--sm" data-aiur="theme-toggle" aria-label="Dark mode" aria-pressed="true">…sun/moon svgs aria-hidden…</button>
  </nav>
</header>
```

| Part | Detail |
|---|---|
| Modifiers | `--sticky` (aiur.team), `--end` (right-aligned, no brand: archon, khala) |
| `initBrandReveal(topbar, { after: Element \| string })` | Ports `main.ts:121-150` exactly: IntersectionObserver with `rootMargin:-barHeight`; synchronous initial state; `aria-hidden` + `tabindex=-1` while tucked; blur if focused. Without IO → brand visible |
| `initTopbarPin(topbar, { banner })` | Ports the `.pinned` behaviour (`main.ts:168-181`) |
| Slots | archon's Sign-in/account menu stays archon-owned markup inside `aiur-topbar__actions`, after the package controls |

### 9.4 Theme toggle (`aiur-theme-toggle`)

- **Markup:** the button in §9.3.
- **CSS:** shows the moon when `aria-pressed=false` (light) and the sun when `true` (dark).
- **JS:** `initThemeToggle(btn)`:
  - syncs `aria-pressed` to the resolved theme, including system changes via `matchMedia` listeners;
  - on click, calls `setTheme(opposite)`;
  - removes `hidden` if the button ships hidden (archon's pattern).
- **React:** `<ThemeToggle />`.
- **Dashboard:** the existing hook calls `initThemeToggle(this.el)`.

### 9.5 Footer (`aiur-footer`)

```html
<footer class="aiur-footer">
  <span class="aiur-footer__brand"><span class="aiur-footer__dot" aria-hidden="true"></span>aiur</span>   <!-- aiur.team only -->
  <nav class="aiur-footer__links" aria-label="Footer">…</nav>                                              <!-- optional -->
  <p class="aiur-footer__credit aiur-keepout">built with <a href="https://aiur.team">Aiur</a></p>             <!-- products -->
</footer>
```

- The credit sits on the flow field, so it is a keepout.
- Whether aiur.team omits the credit remains open (Q7 in §15).

### 9.6 Command box and tabs (`aiur-command`, `aiur-tabs`)

```html
<div class="aiur-command aiur-keepout" data-aiur="command">
  <div class="aiur-tabs" role="tablist" aria-label="Get started">
    <button type="button" role="tab" id="t-prompt" aria-selected="true"  aria-controls="cmd-panel" data-aiur-text="Let's run parallel agents with: https://aiur.team/" data-aiur-kind="prompt">Prompt</button>
    <button type="button" role="tab" id="t-npm"    aria-selected="false" aria-controls="cmd-panel" tabindex="-1" data-aiur-text="npm i -g aiur-cli">npm</button>
    …
  </div>
  <div class="aiur-command__row" id="cmd-panel" role="tabpanel" aria-labelledby="t-prompt">
    <span class="aiur-command__prompt" aria-hidden="true">$</span>
    <code class="aiur-command__text">Let's run parallel agents with: https://aiur.team/</code>
    <button type="button" class="aiur-command__copy aiur-button aiur-button--ghost aiur-button--icon" aria-label="Copy prompt">…</button>
    <span class="aiur-visually-hidden" role="status" aria-live="polite"></span>
  </div>
</div>
```

**JS:** `initCommand(el, { onCopy?(text, kind), copiedMs = 1500, labels?: {prompt, command} })`.

- **Tabs:** roving tabindex, ←/→/Home/End, activation on click, Enter or Space.
- **Copy:** the Clipboard API with the textarea fallback (ported from `main.ts:78-101`). The status region announces "Copied".
- **Prompt symbol:** the `$` is hidden when `data-aiur-kind="prompt"`, and the prompt character (`$` / `>`) is set by `data-aiur-prompt`.
- **Coming soon:** `aria-disabled="true"` on the root plus `.aiur-command--soon` renders the greyed state with a `.aiur-command__soon` label. Copy and tab buttons are then `disabled`.
- **Next steps:** the aiur.team next-steps drop-down stays aiur.team markup. It is driven by `onCopy`.

**R-TAB-1 (operator requirement): the box follows the selected tab.**

1. `.aiur-command` is `display:inline-flex; flex-direction:column; width:max-content; max-width:100%`. Its rendered width is `max(tablist intrinsic width, current row intrinsic width)`, recomputed on every tab change. No width, `min-width` or grid track may be pinned to the widest tab.
2. Tabs are `flex: 1 0 auto`. The tablist never exceeds the row unless its own content is wider.
3. On tab change the command dispatches `aiur:layoutchange` on the element. The field module (§9.8) also observes every keepout with `ResizeObserver`. So the canvas keepout re-hugs the box **within one animation frame** of the resize, with no wait for a window resize.
4. Tested at **each** tab:
   - `|box.width − max(tablist.scrollWidth, row.scrollWidth)| ≤ 1px`
   - for npm vs Prompt: `box(npm).width < box(Prompt).width − 40px` at a 1280px viewport
   - the field's obstacle for the box has `hx*2 − 2*padX` equal to `box.width` (±1px). The field exposes `field.debug().obstacles` only when `data-aiur-debug` is set on the canvas.

### 9.7 Scroll cue, features and prose

- **`aiur-scrollcue`:**
  - Markup: `<div class="aiur-scrollcue" data-aiur="scrollcue" aria-hidden="true"><span>scroll</span><svg class="aiur-scrollcue__chev">…</svg></div>`.
  - `initScrollCue(el, { hideAfter = 60, hideWhen?: () => boolean })`.
  - Colour is `--aiur-color-muted` (DR-8). Reduced motion removes the nudge and the fade.
- **`aiur-features`** > `article.aiur-feature`:
  - Children: `.aiur-feature__head` (`.aiur-feature__icon` 26px accent SVG + `.aiur-feature__index` "01"), `h3.aiur-feature__title`, `p.aiur-feature__body`.
  - `--aiur-features-cols` defaults to 3; the grid drops to 2 columns at ≤720px and 1 at ≤440px (DR-11).
- **Prose:** `p.aiur-summary`, `.aiur-hl` (accent highlight), `.aiur-signoff`, `.aiur-hint` ("tell your agent:").
- **Hero lockup** (`.aiur-lockup`, `.aiur-lockup__logo`, `.aiur-wordmark` with per-letter spans):
  - Sizes come from `--aiur-lockup-logo-size` and `--aiur-wordmark-size`, which each product overrides.
  - Screen-reader text: `aria-label` on the `h1` with the spans `aria-hidden` (DR-13).

### 9.8 Flow field and diagonal lines (`aiur-field`)

```html
<section class="aiur-hero">
  <canvas class="aiur-field" data-aiur="field" aria-hidden="true"></canvas>
  … elements with class aiur-keepout (and aiur-hug for per-line text) …
</section>
```

```ts
createFlowField(canvas: HTMLCanvasElement, opts?: {
  host?: HTMLElement;            // default canvas.parentElement
  keepouts?: string;             // default '.aiur-keepout, .keepout'
  hug?: string;                  // default '.aiur-hug, .hug'
  angleDeg?: number;             // -118
  spacing?: number;              // 23
  step?: number;                 // 7
  gap?: number;                  // 9
  fade?: number;                 // 260 (CSS mask via --aiur-field-fade)
  logoSelector?: string;         // '.aiur-lockup__logo, .logo' → pad 3/1, radius .95
  entranceMs?: number;           // 1500, 0 under prefers-reduced-motion
}): { redraw(): void; rebuild(): void; destroy(): void; debug(): { obstacles: Obstacle[] } }
```

The module merges the three forks:

- the aiur.team algorithm, bit-for-bit, verified by a pixel test against the old module at the same inputs;
- khala's `Range.getClientRects()` per-line hugging;
- archon's theme-event redraw;
- **plus** a `ResizeObserver` on every keepout and on the host, and a `MutationObserver` for keepouts added or removed (DR-9, R-TAB-1).

It reads `--aiur-color-field-line` live, caps DPR at 2, and draws once and stops (no idle rAF).

**CSS-only variant** `.aiur-lines`: the docs' `repeating-linear-gradient(112deg)` with a radial mask, for places that cannot run the canvas (VitePress home hero).

### 9.9 Shell and page frame (`aiur-shell`, `aiur-page`), extracted from the dashboard

```html
<div class="aiur-shell" data-nav-collapsed="false">
  <header class="aiur-shell__topbar">…aiur-brand, status slot, aiur-shell__controls…</header>
  <div class="aiur-shell__body">
    <aside class="aiur-shell__sidebar">
      <nav class="aiur-shell__nav" aria-label="Primary">
        <a class="aiur-shell__item" aria-current="page" href="…">
          <span class="aiur-shell__icon" aria-hidden="true"><svg…/></span><span class="aiur-shell__label">Units</span><span class="aiur-shell__count">3</span></a>
      </nav>
      <button type="button" class="aiur-shell__toggle" aria-pressed="false" aria-label="Collapse navigation">…</button>
    </aside>
    <main class="aiur-shell__main">
      <section class="aiur-page" aria-labelledby="page-title">
        <header class="aiur-page__header"><h1 id="page-title" class="aiur-page__title"><span class="aiur-page__icon">…</span>Units</h1><p class="aiur-page__description">…</p></header>
        <div class="aiur-page__banner" role="status">…</div>
        <div class="aiur-page__body">…</div>
      </section>
    </main>
  </div>
  <nav class="aiur-shell__nav aiur-shell__nav--pill" aria-label="Primary">…same items…</nav>   <!-- ≤959px -->
</div>
```

- **CSS:** lifted from `dashboard.css` lines 227-400, 1865-2063 and 6055-6234, with the values unchanged (15rem / 2.6rem, 75rem measure, bottom pill max 26rem, radius 16px, 960px breakpoint).
- **JS:** `initShellNav(shell, { storageKey = 'aiur-nav-collapsed', onToggle?(collapsed) })`. The dashboard keeps its server-owned state and calls only the storage part through its hook.
- **React** (`aiur-style/react`):
  - `<AiurShell brand navItems={[{href,label,icon?,count?,attention?,current?}]} controls collapsed? onCollapsedChange? mode?: 'standalone'|'hosted-content'>`
  - `<PageFrame title icon? description? banner?>`
  - These replace Khala's `AiurShell.tsx` and `KhalaPageFrame.tsx`. The props are a superset of Khala's existing `types.ts`, so call sites change only their imports.
- **HEEx:** `dashboard_shell.ex` keeps its function component and switches to the `aiur-shell__*` classes.

### 9.10 Assets and fonts

- `fonts.css` declares `@font-face` for `Bungee` (400), `Space Grotesk` (300–700 variable) and `JetBrains Mono` (100–800 variable) with `font-display: swap`. URLs are relative (`./fonts/…`), so the file works wherever `dist/` is copied.
- The favicon set and `site.webmanifest` template are in `assets/`.
- **Logo:** the original `aiur-logo.png` is 594 KB and is loaded by four products. AS-12 adds `aiur-logo-512.png` and `aiur-logo-512.webp`. They pass a pixel test at rendered sizes ≤224px against the original (max ΔE < 2), so swapping the logo is a no-visual-change PR.

