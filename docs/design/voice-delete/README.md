# Delete a voice conversation (#4141)

Claude Design artifact: [Aiur Dashboard / Voice delete](https://claude.ai/design/p/5e62b9a9-39c1-4ca2-9a76-6dff123a088c?file=Voice+delete.html)

| File | Content |
| --- | --- |
| `voice-delete.html` | Source of the Claude Design page; it uses `../voice-history/aiur-style-voice.css` |
| `design.png` | Export of the page at 1440 px |

E6-OQ5 (approved 2026-10-30): only the operator deletes, one whole conversation
at a time, with confirmation; never automatic.

- The history detail view (`/voice/history/<id>`) has a **Delete** danger
  button beside **All sessions**. Read-only dashboards do not show it.
- **Delete** opens an aiur-style dialog: "Delete this conversation?" with
  **Cancel** and **Delete conversation**. Only the second button deletes.
- An active conversation cannot be deleted: the button is disabled and the
  page says "End the conversation first."
- After a delete the page returns to the list for the same target with
  "Conversation deleted." The transcript is gone; a content-free tombstone
  (id, time, actor) stays.
- A failed delete keeps the transcript and names the cause.
- Components: aiur-style `aiur-dialog`, `aiur-button--danger`,
  `aiur-button--ghost`. None is added.
