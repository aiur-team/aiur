# aiur dashboard: design canvas export

This is the latest aiur dashboard design canvas, exported for offline viewing.

- Source: Claude Design canvas "Aiur + OGM: dashboard, app UI and build queues",
  https://claude.ai/artifact/JrE7mq8B8eqtGwkah4MBic, version `1796363918-9b88`.
- Exported 2026-12-15.
- It supersedes two older artifacts that hold earlier copies of the same boards:
  "aiur: all pages (consolidated 2026-12-02)" (https://claude.ai/artifact/349EpzR8aCC81EXMGexAy7) and
  "Aiur Dashboard" (https://claude.ai/artifact/DUDFw4Vea9PSF9aTw44oBH).

The source canvas also holds the Open Game Maker (OGM) boards. Only the aiur pages are here.

## Pages and boards

- **aiur · Pages · desktop**: Build (`Main`), Commands, Commands · open card, Ticket chat (`Chat`),
  Workflow types, Workflow instance (OGM feature), Workflow instance (backend), Gateways and build queue,
  Allocation, Voice, Analytics, Khala, Streamdeck.
- **aiur · Pages · phone**: Commands (all, one waiting, answered, empty), Ticket chat, Workflow instance,
  Allocation.
- **aiur · Voice states**: Idle, Listening, Speaking, BargeIn, Text, Error, TimeOut, each on desktop and phone.
- **aiur · Components**: Sidebar.
- **aiur · Open choices**: Open choices.
- **aiur · Build Queue**: aiur Build Queue (`AiurBuildQueue`), aiur build queues (`BuildQueueAiur`).

The export lives in `vendored/` (kept byte for byte, so the repo file-size gate skips it). Support files: `aiur.css`, `ax-mobile.css`, `ds/aiur/tokens.json`. The phone and voice-state boards are
thin wrappers that mount Commands, Chat, Allocation, Voice and Sidebar with `<dc-import>`.

`project/canvas.json` is filtered: it keeps the six aiur pages, their 38 boards and notes, in the same
shape. `BuildQueueAiur` was on the OGM build-queue page in the source; here it sits on the aiur Build
Queue page.

## Viewing offline

```sh
python3 -m http.server 8765 --bind 127.0.0.1 --directory docs/design/aiur-dashboard-prototype/vendored
```

Open http://127.0.0.1:8765/ for `index.html`, which shows every board by page. `project/support.js` is a
local stand-in for the canvas runtime, copied from Open Game Maker's `docs/design/ux-canvas` export. It fills
the `{{holes}}`, runs `<sc-if>`/`<sc-for>`, and mounts `<dc-import>` components. `index.html` uses the same
viewer format, regenerated from this `canvas.json`.

**Known gap:** the boards link six `/_blob/<id>` files that the canvas runtime serves: the main dashboard
stylesheet (`8241c08eae4991313d566278660f6e41`, linked by 29 boards) and five model logos. The artifact
does not list them and `read_file` refuses them, so they are not here. Offline, the boards that use that
stylesheet (Build, Commands, Chat, Allocation, Voice, Analytics, Khala, Streamdeck, and the phone and voice
wrappers) render their content but without the dashboard styles. The Workflow, Gateways, Sidebar and Open
choices boards use `aiur.css` and render styled.

## Integrity check

Every copied file's sha256 equals the artifact's file list (41 of 41 match). `project/canvas.json` is
filtered on purpose; the original's sha256 was
`878452892dd282b5cf5be7a88715f0d965e5e82c60a901f4043d2fb9f83a9e8a` (48,845 bytes) and matched before
filtering. `support.js` and `index.html` do not come from the artifact.
