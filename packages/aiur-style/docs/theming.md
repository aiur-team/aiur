# aiur-style theming

Moved unchanged from `docs/aiur-style/plan.md` §8 at `c91bfa87a1` (U8-P25-T02). Section numbers (§) refer to that plan.

## 8. Theming contract

1. **State lives on `<html>`:**
   - `data-theme="light"` or `"dark"` is an explicit choice.
   - **No attribute** means follow `prefers-color-scheme`.
   - `tokens.css` implements this as three blocks: bare `:root` holds the light values, `@media (prefers-color-scheme: dark) { :root:not([data-theme="light"]) {…dark} }`, and `:root[data-theme="dark"] {…dark}`. Each block also sets `color-scheme`.
2. **Pre-paint init is a classic, render-blocking, same-origin file.** It is `aiur-style/init/theme-init.js`, copied to each site's public root and referenced as `<script src="/aiur-style/theme-init.js" data-default="dark" data-legacy-keys="khala.theme"></script>` as the first child of `<head>` (before stylesheets). It never runs inline, so it is valid under Khala's CSP. It reads `document.currentScript.dataset`:
   - `data-default="system|dark|light"`, default `system`. aiur.team, the docs and the dashboard use `dark`.
   - `data-storage-key`, default `aiur-theme`.
   - `data-legacy-keys`: space-separated keys read once, copied into the new key, then deleted.
   - `data-banner`: the id of the page's one announcement banner (a page has at most one). If storage key `aiur-banner:<id>` is `dismissed`, it sets `html[data-aiur-banner="dismissed"]`, and `banner.css` hides `.aiur-banner` under that attribute. This is khala's proven pattern: flash-free, with no `hidden` attribute and no JS reveal.
   - Every storage access is `try`/`catch` guarded.
   - Size budget: 1 KB minified.
3. **Runtime** (`aiur-style/theme`):
   - `getTheme()`, `setTheme(t)`: persists the choice and sets the attribute.
   - `onThemeChange(cb)`.
   - `initThemeToggle(button)`.
   - `setTheme` dispatches `aiur:themechange` on `document` (`detail: {theme}`); the field and VitePress sync listen for it.
   - A toggle while in "system" mode flips relative to the current resolved theme and stores the result.
4. **VitePress** keeps its own `.dark` class. `vitepress.css` maps `--vp-*` onto `--aiur-*` under both `html.dark` and `[data-theme="dark"]`, and the docs theme `Layout` (existing MutationObserver in `theme/index.ts`) keeps `data-theme` and `.dark` in step. The existing `aiur-theme` / `vitepress-theme-appearance` bridge moves from the inline script in `config.ts` into `aiur-style/init/theme-init.js` via `data-vitepress="true"`.
5. **Dashboard:** LiveView keeps `data-theme` on `<html>` (never patched by LiveView, since it sits outside the LV root). The `ThemeToggle` hook calls `setTheme` from `/aiur-style/js/theme.js` (loaded as a module script).
6. **Per-origin storage:** aiur.team + docs share an origin; archon, khala and 127.0.0.1 each have their own. So one key name is safe, and a choice does not sync across products. That is expected.

