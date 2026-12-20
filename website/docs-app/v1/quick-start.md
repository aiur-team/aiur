# Getting started with V1

Aiur is a collection of tools for delegating work to agents. **V1 is a design you can explore today.** The components and commands marked *proposed* are still being designed. To run the earlier product, use the [V0 quick start](/guide/quick-start).

## Start with one result

Imagine asking a second agent to reproduce a failing test. Halfway through, your laptop disconnects. How can you find out what happened without starting the job twice?

1. **Delegate once.** [Agent Runner](/components/group-runner) gives the attempt an identity. Reserving that identity alone starts nothing.
2. **Reconnect.** Use the same identity to retrieve the missing events. If the provider can’t confirm the original attempt, show the uncertainty. Starting a replacement could duplicate the work.
3. **Check the result.** The test is *supposed* to fail. Look for the observed failure and the promised file from that attempt. The agent saying “done” proves neither.

A single worker can do this without a ticket, dashboard or Executor. If your coding agent already handles recovery, start there.

## Try a working path

With Git and Node 24, read the first task and its acceptance example. These commands download the V1 plans and print a brief. They launch no agents.

```sh
git clone --branch v1 --single-branch --depth 1 https://github.com/aiur-team/aiur.git aiur-v1
cd aiur-v1
node docs/v1.mts review 9061
```

Try `node docs/v1.mts reuse BO-48` to see which parts of the [existing dashboard](/guide/dashboard-and-telemetry) can be reused. For a working tool you can run separately, see the [GitHub reader](/v1/architecture#try-a-current-operation).

## When a person needs to decide

An agent can show two mockups for a game menu and recommend the one that gets players into the game faster. If the creator needs to choose, the agent opens a [Request](/components/request). The creator answers with a **Command**.

Only the prototype waits. Sound design continues. A small, reversible spacing change can ship with optional feedback.

## Choose an entry point

| What do you need? | Start here |
| --- | --- |
| Hand a task to an agent and recover the result | [Agent Runner](/components/group-runner) |
| Find related work before opening a ticket | [Request Intake](/components/group-intake) |
| Ask for a decision without holding up unrelated work | [Request](/components/request) |
| Let the dashboard open without spending GitHub quota | [GitHub Access](/components/github-access) |
| Decide which change to build first | [Build Order](/components/group-build-order) |

## Read the plan

Start with [Agent Runner](/?component=group-runner#component-detail). Choose **Orchestrate** in the [guide](/#browse) to see related components. Use **Human** for a short explanation or **Agent** for proposed interfaces and acceptance tests. Each guide links to the next component in build order.

<span class="guide-links">[Compare readiness and effort](/components/matrix) [See how components connect](/components/graph) [Read the full V1 plan](https://github.com/aiur-team/aiur/blob/v1/V1.md)</span>
