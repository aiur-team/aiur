# Start small with Aiur V1 {#build-order-and-estimates}

V1 is a proposal. The first milestone is a creator asking for a change and seeing the revised preview without having to find the worker. For the product you can install now, see [V0](/v0/).

## What changes first

<span id="start-the-pilot"></span>Imagine reviewing a new game menu.

1. **Make a preview.** [Agent Runner](/components/group-runner) starts one task. Reconnect after a dropped session and check that the preview belongs to the same attempt.
2. **Choose a change.** The agent opens a [Request](/components/request) with the preview. You answer with a Command such as “Move Play above Settings.”
3. **Check the handoff.** [Message Delivery](/components/message-delivery) tells you whether the intended worker picked up the instruction. Open the revised preview and try the Play button.

## Choose one component

<span id="what-to-keep-and-remove"></span><span id="reuse-options"></span>Keep your current editor, tracker and coding agent. If your agent already resumes reliably, start with the first problem it leaves unresolved. The [directory](/#browse) shows which other tools each component can use.

## When to add more {#delivery-sequence}

| Problem | Next step | A useful outcome |
| --- | --- | --- |
| Two agents start the same fix | [Request Intake](/components/group-intake) and [Work Claims](/components/work-claims) | The second agent finds the existing work. |
| Changes fall behind the main branch | [PR Check](/components/pr-evidence-check) and [Merge Queue](/components/merge-queue) | The queued change passes against the current target. |
| Heavy builds slow down every agent | [Host Capacity](/components/host-capacity) | The next build waits while a light review continues. |
| A second machine joins the project | [Machine Gateway](/components/group-gateway) and [Fleet View](/components/fleet-view) | You can see which report is current and where work can run. |

## Keep the views you rely on {#reuse-without-rebuilding}

The proposed [Dashboard](/components/dashboard) keeps the release timeline, ticket details and conversation controls together. When you switch projects, a late response stays with its original ticket. A missing update leaves the last authorized view visibly dated.

The [CLI](/components/cli) and [Session Launcher](/components/session-launcher) can work independently. The [TUI](/components/tui) comes last. Its saved queue would work offline without tmux, with a read-only view of a live agent when available.

## Measure the benefit {#estimates}

<span id="planning-ranges"></span><span id="audit-totals"></span><span id="why-90-percent-needs-a-denominator"></span>Compare the time from your request to a verified result with direct delegation. Count failed runs, repeat work, cost and the times you had to intervene. Keep the simpler workflow if extra coordination adds delay.

[See the comparison method](/v1/benchmark) or [walk through parallel work](/v1/verification#when-parallel-work-meets).
