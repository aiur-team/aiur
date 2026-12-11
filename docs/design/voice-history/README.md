# Voice conversation history (#4146)

Claude Design artifact: [Aiur Dashboard / Voice history](https://claude.ai/design/p/5e62b9a9-39c1-4ca2-9a76-6dff123a088c?file=Voice+history.html)

| File | Content |
| --- | --- |
| `voice-history.html` | Source of the Claude Design page: list, detail and every state |
| `aiur-style-voice.css` | The aiur-style tokens and components the page uses (copied from `packages/aiur-style`) |
| `design.png` | Export of the page at 1440 px |

- `/voice/history` lists past conversations, newest first, in an aiur-style
  table. `?target=` keeps one target. Drafts show counts per outcome; a daemon
  restart is its own end reason.
- `/voice/history/<id>` shows the full transcript in aiur-style chat bubbles:
  turns, context blocks (collapsed), tool calls and results, drafts with their
  final outcome chip, deliveries and the end reason. It loads 200 records at a
  time with **Load more**. An unknown record kind shows its raw JSON line. A
  torn last record is noted, not shown.
- States: loading skeleton (never a false empty list), **No past sessions for
  this target**, and **Voice history unavailable** with the cause.
- No element offers to summarise a conversation.
- Components: aiur-style `aiur-table`, `aiur-chat`, `aiur-chip`, `aiur-empty`
  and `aiur-button--tool`. None is added.
