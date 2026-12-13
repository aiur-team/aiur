# Build page Priority list (#8768, slice 1)

Claude Design source: the **Aiur Dashboard** project, file
[`Build Priority queue sets.html`](https://claude.ai/design/p/5e62b9a9-39c1-4ca2-9a76-6dff123a088c?file=Build+Priority+queue+sets.html).
It borrows the dashboard artifact's tokens and shell CSS (Aiur design system), and renders
each frame with a verbatim copy of the shipped `priorityHTML` from
`src/priv/static/build-home/priority.js`.

`build-priority-queue-sets.html` is the exported source. Open it inside the design project;
it reads `assets/build.css` and `Aiur Dashboard.html` from there.

| Image | Case |
| --- | --- |
| `priority-sheet-dark.png`, `priority-sheet-light.png` | All ten frames: writable, drag over, move pending, moved, refused, read-only, loading, unavailable, empty, 390 px |
| `priority-writable-dark.png`, `priority-writable-light.png` | Writable list at desktop width |
| `priority-390-dark.png`, `priority-390-light.png` | 390 px: Kind column hidden, tab labels collapsed to icons |

Feature rows inside a set are a later slice of #8768.
