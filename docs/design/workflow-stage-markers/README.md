# Build view: workflow stage markers and Stage filter (#8852)

Claude Design artifact: [Aiur Dashboard / Build workflow stage markers](https://claude.ai/design/p/5e62b9a9-39c1-4ca2-9a76-6dff123a088c?file=Build+workflow+stage+markers.html)

The page borrows the tokens and shell CSS of the `Aiur Dashboard.html` artifact.
Its markers come from the shipped `markerHTML` in
`src/priv/static/build-home/workflow.js` and the shipped
`src/priv/static/build-home/home/22-workflow.css`.

| Image | Content |
| --- | --- |
| `design.png` | Export of the Claude Design page: current stage, gate, returned round, unknown state, no instance, line tier, Stage filter, Stage filter with the engine unavailable |

- **Current stage.** A node with a workflow instance gets an accent ring and a
  pill naming its current stage. The title gives workflow, status and round.
- **Returned round.** A round that a send-back started shows `↩` in the
  attention tone; the title names the stage that sent it back.
- **Unknown state.** An engine entry without a known status reads "stage
  unknown" in a dashed muted pill, never a stage name.
- **Unavailable.** An unreadable engine shows no ring and no pill. The Stage
  popover says "Workflow stages unavailable".
- **Stage filter.** The chip appears once the engine lists a stage, or while
  the URL holds `stage=`. A choice dims cards at other stages.
