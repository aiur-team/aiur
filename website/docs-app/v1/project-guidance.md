# Project guidance

A design preference can change from one game to the next, even in the same repository. Give the agent the relevant example at the start of a task. V1 proposes a way to keep those choices separate from permissions and spending limits.

## Start with one example

Put the instruction in the brief your agent reads today. If your team uses it often, link to a reviewed example in the project guide.

> **Garden** — Keep the screen quiet. Put status at the edge. During the tutorial, bring a newly unlocked item to the center. Show before and after frames.

> **Sprint** — Put the split time in the center at each checkpoint. Leave the track clear for the final lap. Include a short clip if the timing changes.

A Sprint task that mentions Garden still follows Sprint’s guidance. Select the project before looking for matching examples.

## Choose where a change lives

| What you mean | Where it belongs |
| --- | --- |
| “Try a quieter menu for this build.” | The current brief. Let the exception end with the build. |
| “Show me color choices after shipping.” | A personal preference for this game. |
| “Our studio prefers one status line.” | The team’s reviewed design guide. |
| “Use at most two workers.” | A limit the execution host can enforce. |
| “Wait for me before replacing hero art.” | A required [Request](/components/request) for that artwork revision. Other steps continue. |

## How a preference changes

Repeated corrections can suggest that you want an earlier preview. First check for an outdated image or a missed instruction. A batch of approvals counts as one interaction. Silence grants no permission.

In V1, [Configuration Optimizer](/components/configuration-optimizer) could suggest a change with examples and the time lost. You could try it once, save it for one game, narrow it or remove it. Check waiting time and rework together before keeping it.

## Embed Aiur in another product

A game editor supplies the game, creator and playable scene. A newsroom supplies the publication, editor and article preview. Both can pass the relevant instructions to [Agent Runner](/components/group-runner) and show a decision in their own interface.

### Test the host boundary

Open two projects with the same local ticket number. Switch projects while a preview loads. A late reply must stay with its original project. A chat message saying “approved” leaves a formal Request open until the user or authorized Executor gives a Command for the right revision.

For current integrations, see [V0](/v0/), [embedded Commands](/guide/embedded-commands) and [conversation components](/guide/conversation-components).
