# Project guidance

**Keep taste close to the product.** Two games in the same repository may need opposite advice. The same factory can make Garden feel calm and Sprint feel energetic. Neither team needs to change Aiur.

## Start with one example

Today, put one example in the brief your agent receives. If you use it often, move it to the project instructions your agent already reads. Keep a link to the example there. A good example also tells the agent when to make an exception.

> **Garden HUD**
>
> Keep play quiet. Prefer one status line at the edge of the screen. During the tutorial, bring a newly unlocked item to the center. Include a before and after frame when you change the layout. Keep shipping reversible edits.

> **Sprint HUD**
>
> Put the current split time in the middle at each checkpoint. During the final lap, leave the track clear. Send a short clip if the transition changes.

In an existing V0 art lane, a [recommended skill](/skills#recommended-skills) can point to that guide. Use a distinct skill name and verify the target client can see it. This fragment assumes the project has installed a skill called `garden-art` and the lane belongs to Garden.

```yaml
agent:
  skills:
    recommended:
      by_lane:
        art: [garden-art]
```

For a shared lane, let the product choose the applicable game before passing the brief. A ticket titled “Compare Sprint with Garden” is still a Sprint task if that is where it was opened. A title can help find examples once the project is known.

::: warning Current behavior
V0 can use a [settled answer](/reference/configuration-daemon#settled-answers) to suppress a repeat question. Keep flexible preferences out of that file. In a local test, mentioning a second project in a title changed the selected answer. A recommended skill cue also disappeared from a resumed prompt. Verify the selected source when it matters.
:::

## Choose where a change lives

The rest of this guide describes the proposed V1 flow.

Each component guide has a **Project guidance** section with a concrete boundary and test.

| What the owner means | Where to put it |
| --- | --- |
| “Try a quieter HUD for this build.” | The current brief. Let the exception expire with this build. |
| “I like to see palette previews.” | A private preference for this person and game. Show it with delivery. |
| “Our studio favors one status line.” | An example in the team's reviewed guide. Link it from a skill if needed. |
| “Use at most two workers.” | A supported, typed limit enforced where capacity is reserved. |
| “Wait for my approval before replacing the hero.” | A required decision for the affected action. Check the approver and artwork revision. |

Private preferences stay with their owner. A team can review a short proposed edit without publishing a person's feedback history. A shared guide cannot authorize spending, publishing or a change to another game.

## How a preference changes

A creator approves a batch of menu changes. Later, they ask twice for character previews earlier. What happens next?

1. Count the batch once. Exclude retries, automatic replies and silence from human approvals.
2. Check whether a stale preview or a missed instruction caused the rework. If it did, repair that first.
3. At a normal review, [Optimize](/components/configuration-optimizer#project-guidance) may suggest one change with examples and the time lost. For example, “Show sketches earlier for Garden characters. Keep menu decisions local.”
4. The owner can try it once, keep it for this project, narrow the scope or dismiss it. A lasting change needs explicit direction. Shared edits follow the repository's review process.
5. Check comparable deliveries for both waiting and rework. Let the owner inspect the reason, remove the note or revert the edit. Retain unrelated settings.

This needs no automatic approval threshold. A creator can give a direct instruction at any time, even with no analytics. For an optional opinion, [ship the reversible choice](/v1/architecture#when-to-wait). If the user later chooses something else, compare with the actual result before opening any follow-up.

## Embed Aiur in another product

Open Game Maker already supplies game facts and selected skills to its workers. A publishing app might supply a publication, a headline and a house style. Both can use the same operations.

The application knows which people and work belong together.

| Stage | Game editor | Newsroom | Shared responsibility in Aiur |
| --- | --- | --- | --- |
| Select | Game and creator | Publication and editor | Preserve the supplied scope. Avoid cross-project matches. |
| Brief | Playtest example | House style excerpt | Record which reference reached the [agent](/components/group-runner#project-guidance). |
| Verify | Playable scene and clip | Rendered headline in context | Link the exact artifact to the attempt and show missing evidence. |
| Judge | Is the unlock clear? | Does the headline reflect the story? | Separate an opinion from a required [Command](/components/request#project-guidance). |
| Recover | Creator switches games | Editor changes publications | Ignore the old view's response. Recheck access and prior delivery before retry. |

A working build proves something different from a good game. The host supplies an example or a rubric before comparison. Keep test results, a person's judgment and permission to release separate. Preserve a missing judgment as unknown. A required review still holds its own action.

### Test the host boundary

Open the [conversation widget](/components/conversation-widget#project-guidance) in both apps with the same local ticket number. Saying “approved” in chat must leave a formal Request untouched. A visible control identifies what happens without a reply, what the reviewer saw and which approval is required.

A [two-host experiment][probe] found that the renderer exposed the wait distinction only as a data attribute. One combination of composer and thread callbacks also cleared a draft on an unsuccessful send. Check the host's pinned package and wiring before attributing either finding to it.

For current interfaces see [embedded Commands](/guide/embedded-commands), [conversation components](/guide/conversation-components) and [build activity](/apis/build-activity).

<span class="guide-links">[Prior art and reproducible tests][sources] [Embedding study][hosts] [All 78 decisions][map]</span>

[probe]: https://github.com/aiur-team/aiur/blob/1874b92167736753919f2ee59cd5448d792f4101/docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/steering/HOST-PROBE.md

[sources]: https://github.com/aiur-team/aiur/blob/1874b92167736753919f2ee59cd5448d792f4101/docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/STEERING-EVIDENCE.md

[hosts]: https://github.com/aiur-team/aiur/blob/1874b92167736753919f2ee59cd5448d792f4101/docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/EMBEDDED.md

[map]: https://github.com/aiur-team/aiur/blob/1874b92167736753919f2ee59cd5448d792f4101/docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/steering/README.md
