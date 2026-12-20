# Does a factory beat direct delegation?

The best test is how quickly the same agent delivers a change that passes an independent check. **No performance trial has run.** Use the table to compare features and the method below to judge what a fair timing comparison would require.

## Compare documented behavior

<script setup>
import Comparison from '../components/Comparison.vue'
</script>

Choose a factory or view all three. Select any feature value to open the source for that version. Aiur’s column covers the **V0 engineering preview**. V1 features remain proposals.

<Comparison />

<span id="selection-and-popularity"></span><span id="what-each-entrant-does"></span>These tools represent different ways to organize work. [gstack](https://github.com/garrytan/gstack) runs a local crew, [Symphony](https://github.com/openai/symphony) works from a tracker and [Gas Town](https://github.com/gastownhall/gastown) coordinates persistent workspaces. Repository popularity alone cannot predict delivery time.

<span id="other-designs-worth-trying-separately"></span>For other needs, [Paperclip](https://github.com/paperclipai/paperclip) supports organizational budgets and [Beads](https://github.com/gastownhall/beads/blob/4c21ddec803fe9c9c36e23d4605b0eade98af753/README.md#L61-L78) tracks dependencies and claims.

## Compare the same small change {#prepare-identical-tasks}

The proposed four-way demonstration compares **direct delegation**, **Aiur V1**, **gstack** and **[Gas City](https://github.com/gastownhall/gascity/blob/77fde84e822c3c59d5b1741d57413aae5d684f85/README.md#L66-L109)**. Gas City is a separate project from Gas Town. Each approach would use one worker to change the same small app.

> Show both Paused and Blocked on a ticket when both apply. Remove the pause and keep Blocked visible. Show Unknown if the information is incomplete.

<span id="prepare-the-evaluator"></span>Give each worker the same starting files, prompt, hardware, model, effort, tools, permissions and limits. Pin versions, randomize order and start each from a fresh copy. Use the same independent checks, including the narrow-screen view.

<span id="run-only-after-approval"></span>Only compare a working V1 feature. The owner must first approve the exact task, time, cost, token limits and stopping rules. A retry or repeat needs separate approval.

## What to measure {#record-and-read-the-result}

| Question | Include |
| --- | --- |
| How soon did it work? | Time from the shared request to verified delivery, including setup, waiting, checks and repairs. |
| What did it cost? | All workers and controllers, input and output tokens, cached usage counted once and actual charges. Label estimates and missing readings. |
| Where did it stall? | Failed attempts, retries, idle time, human interventions and minutes spent helping. |
| Will it hold up? | Required tests passed, correctness, branching complexity, new dependencies and a blind review of maintainability. |

<span id="interrupt-the-worker-in-a-separate-campaign"></span>Test recovery separately. Interrupt the worker after its first edit. Check for lost work, duplicate output and time to a verified result.

<span id="earlier-five-entrant-study"></span>The earlier proposal compared direct delegation, Aiur, gstack, Symphony and Gas Town on two different tasks. Keep those results separate if either comparison runs.

## How to interpret a result {#what-would-change-the-recommendation}

Count failures and timeouts. If any approach never starts, label the comparison incomplete. One demonstration can reveal a problem. A consistent advantage needs repeated trials with varied tasks and balanced order.

<span id="optional-comparison-of-workflow-structure"></span>To measure the benefit of a [repair loop or workflow graph](/v1/verification), vary only that feature. Keep direct delegation when the gain is unclear or quality falls.
