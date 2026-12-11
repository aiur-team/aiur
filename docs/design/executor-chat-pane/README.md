# Executor chat pane (#8771)

Claude Design artifact: [Aiur Dashboard / Executor chat pane](https://claude.ai/design/p/5e62b9a9-39c1-4ca2-9a76-6dff123a088c?file=Executor+chat+pane.html)

The page borrows the tokens and shell CSS of the `Aiur Dashboard.html` artifact
and inlines the `packages/aiur-style` chat rules (`aiur-chat`, `aiur-composer`).

| Image | Content |
| --- | --- |
| `design.png` | Export of the Claude Design page: live at 1440 px, a message in flight, not attached, and 390 px |
| `footer-1440.png` | The PR's expanded footer at 1440 x 900 (`/executor` on the browser fixture) |
| `footer-390.png` | The same at 390 x 844 |

- **Layout.** The expanded footer is a narrow rail (status, blockers, background
  agents, latest events) beside the conversation. On a phone the rail stacks
  above the conversation and takes at most 30% of the panel.
- **Messages.** Your messages and the Executor's replies are `aiur-chat__message`
  bubbles with author and time. Session starts, gaps and system notes are
  centred `system` bubbles.
- **Activity.** Commands, tool results, diffs and reasoning are quiet rows with
  a left rule; output stays collapsed and a failed command shows its exit code.
- **Composer.** One `aiur-composer` field with **Send** inline, pinned below the
  thread. The listener mode sits below it; pending deliveries sit above it.
- **Height.** The panel grows to min(56vh, 520 px) on desktop; the phone keeps
  50dvh.
- The full conversation page (`/conversations/:id`) is unchanged.
