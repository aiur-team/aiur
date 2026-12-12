# Build page: Kanban board view (#8111)

Claude Design artifact: [Aiur Dashboard / Build Kanban](https://claude.ai/design/p/5e62b9a9-39c1-4ca2-9a76-6dff123a088c?file=Build+Kanban.html)

The page borrows the tokens and shell CSS of the `Aiur Dashboard.html` artifact
and its `assets/build.css` card styles. Its board rules are the PR's
`src/priv/static/build-home/home/21-kanban.css`.

| Image | Content |
| --- | --- |
| `design.png` | Export of the Claude Design page: desktop default, desktop with all four columns, phone |
| `build-home.png` | The PR's Build page at 1440 x 900 (`/build-fixture/live?view=kanban`): To do and In progress, medium cards |
| `build-home-phone.png` | The same page at 390 x 844: small cards, two columns in view |

- **Columns.** Backlog (open, not queued), To do (queue order), In progress
  (running), Done (closed, newest first, 40 at a time with "Show 40 more").
- **Defaults.** To do and In progress show. The toolbar toggles Backlog and
  Done; the last visible column cannot be hidden.
- **Cards.** The timeline's own cards (`makeCard`) at the small (`line`) or
  medium (`full`) tier. The S/M switch picks one; small is the default below a
  700 px board. Click or Enter opens the ticket.
- **Scrolling.** Columns are at most 340 px and snap to their start as the board
  scrolls sideways: two to three columns on a phone, up to four on a desktop.
- **URL.** Kanban opens with `view=kanban`. A Build URL with no view opens
  the Priority list (#8768).
