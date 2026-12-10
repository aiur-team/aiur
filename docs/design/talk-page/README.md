# Talk page: standalone voice conversation (#4104)

Claude Design artifact: [Aiur Dashboard / Talk page](https://claude.ai/design/p/5e62b9a9-39c1-4ca2-9a76-6dff123a088c?file=Talk+page.html)

`talk-page.html` is the exported source. It uses the `packages/aiur-style`
tokens (tan light theme, charcoal dark theme, blue accent) and components.
The page (`packages/elixir/voice_converse/priv/static/talk.html` and `talk.css`)
is built from it with the library CSS served under `/aiur-style/css/`.

| Image | Content |
| --- | --- |
| `design.png` | Export of the Claude Design page: idle, listening, streaming and text only, desktop and 390 px |
| `build-1440.png` | The built page at 1440 px from the browser review test: idle, listening, streaming, text only |
| `build-390.png` | The same four states at 390 px |

- **Voice mode.** An `aiur-orb` carries the state label. Its colour follows
  the state: grey idle or ended, blue with rings while listening, purple while
  thinking, green while speaking. Live dictation shows under the orb; the reply
  streams letter by letter below it with an accent caret.
- **Controls.** `Voice` / `Text only` is a pair of `aiur-button--tool`
  toggles. Start is the primary `aiur-button`, Mute is ghost, End is danger.
- **Text only.** The orb and its listening label go. The transcript shows as
  chat messages (You, Assistant), draft cards are `aiur-card`s with Edit,
  Confirm and Discard, and the message box is an `aiur-composer`. The bar under
  it shows only the action that applies: Start text conversation, then End.
