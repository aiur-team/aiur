# UI component inventory (#8326)

As of 2026-11-29. Each reusable UI component across Aiur is mapped to `packages/aiur-style`. **In library** means the surface consumes the package. **Duplicated** means the surface re-implements something the package has. **Missing** means the package did not have it before #8326.

**Design source.** The Claude Design artifacts named in #8326 (the Aiur design system and the dashboard pass) could not be read from the agent session. The component list below comes from the issue, the in-repo design exports (`docs/design/`, `src/test/fixtures/build_home/design-source/`) and the code. Checking fidelity against the artifacts, and the `/design-sync` push back to the design system, still need an operator session.

## Library status after #8326

| Component | Library | Gallery | Consumers now | Still duplicated in |
|---|---|---|---|---|
| App shell, sidebar, nav | `shell.css`, `dashboard-shell.css`, `AiurShell` | `shell.html` | Dashboard, build home, Khala app | Docs `ProductSwitcher.vue` (VitePress nav) |
| Page frame | `page.css`, `PageFrame` | `shell.html` | Dashboard shell | Dashboard `.page-head` |
| Buttons | `button.css`, `dashboard-button.css`, `Button` | `index.html` | Dashboard, website | Build home `.btn`; legacy `btn`/`ghost`/`tool-btn` beside `.aiur-button--dashboard`; `@aiur/commands` actions |
| Tabs, segmented control | `tabs.css`, `initTabs` | `command.html` | Website | Build home `.bm-tabs`, `.bd-seg` |
| Banner, top bar, footer, theme toggle, command box, prose, features, scroll cue, flow field | existing 0.1.0 set | `index.html`, `topbar.html`, `command.html`, `content.html`, `field.html` | Website, docs | Website `top.css`/`hero.css`/`footer.css` (**deleted by #8326**); dashboard `.theme-icon` |
| Status chip | `chip.css`, `Chip` (new) | `chip.html` | none yet | Dashboard `.chip`, `.status-badge`, `.cmd-status-badge`, `.filter-chip`, `.run-summary-badge`, `.provider-meter-badge`, `.usage-summary-badge`, `.exp-chip`, `.u-pill`; `@aiur/commands` `.aiur-command-chip`; docs `.badge` |
| Card | `card.css`, `Card` (new) | `card.html` | none yet | Dashboard `.run-summary-card`, `.provider-meters-card`, `.current-run-outcomes-card`, `.usage-summary-card`, `.outcome-card`, `.recent-card`, `.error-card`; build order `.bo-layout-card`, `.bd-card`, `.aiur-bo-card` |
| Command/review card | `card.css` `aiur-review__*`, `ReviewCard` (new) | `card.html` | none yet | Dashboard `.decision-card`, `.decision-action`, `.option-card`; `@aiur/commands` `.aiur-command*` (its name collides with the library's command box); build home `.cv-cmd` |
| Table | `table.css` (new) | `table.html` | none yet | Dashboard `.bo-catalog-table`, `.table-wrap`, `.history-table`, `.usage-*-table`, `.exp-table`; build order `.aiur-bo-table` |
| Meter | `meter.css`, `Meter` (new) | `meter.html` | none yet | Dashboard `.run-summary-progress-*`, `.provider-meter-bar`, `.units-progress-track`, `.bo-catalog-progress-track`, `.bo-bar`; build order `.aiur-bo-bar`; build home `.bd-bar` |
| Timeline | `timeline.css`, `Timeline` (new) | `timeline.html` | none yet | Dashboard `.decision-timeline`, `.override-timeline`; build home `.phase-rail`; docs `LifecycleTimeline.vue` |
| Workflow stage map | `stages.css`, `StageMap` (new) | `stages.html` | none yet | Dashboard `lifecycle_stepper/1`; the build-order graphs (`.bo-graph-*`, `.aiur-bo-graph*`, build home edges) are graph renderers, not stage maps |
| Chat transcript | `chat.css`, `ChatMessage` (new) | `chat.html` | none yet | Dashboard `.conversation-entry`, `.chat-log-panel`; `@aiur/conversation` thread; build home `.cv-*` |
| Composer | `chat.css`, `Composer` (new) | `chat.html` | none yet | Dashboard `.agent-chat-composer`; `@aiur/conversation` `<aiur-composer>` (the OGM reskin demo); build home `.cv-send` |
| Voice orb | `orb.css`, `VoiceOrb` (new) | `orb.html` | none yet | Dashboard `.agent-voice-button`/`-waveform`; `@aiur/conversation` mic part; Stream Deck voice panel (device-drawn, no CSS) |
| Form fields | `form.css`, `FormField` (new) | `form.html` | none yet | Dashboard `.field-select`, `.command-search`, `.decision-action-field`, `.agent-chat-textarea`; `@aiur/commands` response textarea |
| Dialog | `dialog.css`, `Dialog` (new) | `dialog.html` | none yet | Dashboard `.modal-backdrop`/`.modal-panel`, `.sd-install-modal`; build home `.tk-modal` |
| Toast | `toast.css`, `showToast` (new) | `toast.html` | none yet | No surface renders toasts or flash today |
| Empty state | `empty.css`, `EmptyState` (new) | `empty.html` | none yet | Dashboard `.empty-state`, `.an-empty`, `.events-empty`, `.conversation-drawer-empty`; build order `.aiur-bo-state` |
| Visually hidden | `base.css` `.aiur-visually-hidden` | none | Website | Dashboard and build home `.sr-only` |
| Tooltip | not built | none | none | Only `title=` attributes exist anywhere |

Surfaces not in this repository: Khala web and Archon have only docs pages here. The mobile app (`packages/aiur-mobile`) is a stub. OGM's only in-repo code is the composer reskin demo.

## Adoption order

No live page adopts a new component until the Claude Design export (aiur design canvas, see #8326) is approved. Then do one surface per PR, deleting each duplicate it replaces. Suggested order, smallest risk first:

1. Dashboard status chips, empty states and tables, then cards and meters.
2. `@aiur/commands` cards and chips, renamed off `.aiur-command`.
3. `@aiur/conversation` transcript and composer.
4. Build-home buttons, tabs and modals.

Dashboard tokens that copy `--aiur-*` values in `src/priv/static/css/00-base.css` (`--surface*`, `--muted`, `--faint`, `--line*`, and others) can become aliases once the gruvbox palette's drift values (`--hairline`, `--pill-bg`, `--pill-bd`, the shadows and radii) have had a visual check.
