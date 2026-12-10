# Converse panel (#4143)

Claude Design artifact: [Aiur Dashboard / Converse panel](https://claude.ai/design/p/5e62b9a9-39c1-4ca2-9a76-6dff123a088c?file=Converse+panel.html)

`converse-panel.html` is the exported source. Like the other dashboard frames
it borrows the tokens and drawer CSS of the `Aiur Dashboard.html` artifact.
`AiurWeb.Components.ConversePanel`, `src/priv/static/css/39-converse-panel.css`
and `src/priv/static/voice-converse.js` are built from it.

| Image | Content |
| --- | --- |
| `design.png` | Export of the Claude Design page: opened, listening, consulting with a context gap, connection lost (390 px) |
| `build-*.png` | The built panel in the browser fixture (`/converse-panel-fixture`) |

- **Placement.** The panel opens in the worker conversation drawer and on the
  Executor conversation page from the voice input menu. Opening never asks for
  the microphone; Start does.
- **Status.** One mono status line with a state dot: grey idle or ended, blue
  while listening, thinking or speaking, purple while consulting the agent, red
  on error or reconnect. Provider, cost and minutes left, and the consult wait,
  sit under it in small mono text. Context gaps are a note with a solid hairline border (the dashboard forbids dashed borders).
- **Controls.** `aiur-button--dashboard` for Start and Retry;
  `aiur-button--dashboard aiur-button--ghost` for End, Refresh briefing,
  Resume microphone and Close Converse.
- **Transcript.** `aiur-chat` with `aiur-chat__message` turns: You on the
  right (`data-role="operator"`), Assistant on the left. The live partial is a
  muted italic line under it. Errors keep the transcript and show Review
  transcript.
