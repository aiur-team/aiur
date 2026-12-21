# Getting started with V1

Aiur helps you give agents work and check what they deliver. **V1 is a proposed set of tools.** To install or run Aiur today, open the [V0 guide](/v0/).

## Start with one result

Give your coding agent a small task with a clear finish line. Try this in a project with a known failing test.

> Reproduce the failing checkout test on this commit. Save the command, the failure and the commit ID in a report. Leave the code unchanged.

In the V1 design, [Agent Runner](/components/group-runner) would let you reconnect to the same attempt if you lost the session. Compare the report with the failure you expected. A missing report still needs investigation.

One agent can do this without a tracker, dashboard or supervising [Executor](/components/executor-fallback). You could use an eligible [Claude or ChatGPT subscription](/v1/providers#subscriptions) without a developer API key.

## Try a working example {#try-a-working-path}

[Open the game example](/v1/verification#workflow-graph) and choose **Stale display**. Which part needs a fix? Select **Both pass** to see what still needs testing. The example runs in your browser without a provider account.

## When a person needs to decide

An agent opens a [Request](/components/request) with the options and a recommendation. You or an authorized Executor answer with a **Command**.

For example, a creator wants to approve a game menu before prototyping. Only that step waits. Sound design continues. For a reversible spacing change, the agent can ship within its permissions and ask for feedback later.

## Choose an entry point

| I want to… | Start with |
| --- | --- |
| Find work that already covers my idea | [Request Intake](/components/group-intake) |
| Decide what can run in parallel | [Build Order](/components/group-build-order) |
| Check another machine’s queue | [Machine Gateway](/components/group-gateway) |
| Open a board without using GitHub quota | [Dashboard reads](/v1/architecture#dashboard-reads-under-load) |
| Set preferences for one project | [Project guidance](/v1/project-guidance) |

## Find a component {#read-the-plan}

[Browse groups](/components/) by task or [search](/#browse) for a tool or skill. In [Voice](/?group=voice#component-detail), choose [Speech Synthesis](/components/speech-synthesis) for narration. The planned tool takes text alone, with no need for a recording or live conversation.

**Human** gives a short overview. **Agent** adds proposed interfaces, [configuration examples](/v1/architecture#configuration) and recovery instructions.

[Choose the tools you need](/v1/decisions) or [follow a game preview from request to review](/v1/roadmap).
