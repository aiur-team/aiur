# Getting started with V1

Aiur V1 is a proposed collection of standalone tools. Choose one job first. The V1 commands and packages shown in the component guides describe the plan. For a working installation, follow the [V0 quick start](/guide/quick-start).

## Start with one result

Suppose a test fails only after an agent reconnects. Ask an agent to reproduce the failure in a clean checkout. Agree on the file it must return and the test that verifies it. You can start with direct delegation.

1. Open [Agent Runner](/components/group-runner). Read **Using it today** for the current limits. Compare the proposed handoff with your agent's native session recovery.
2. Look at [Work Claims](/components/work-claims) if two machines can publish the same result. A single local attempt has no reason to coordinate with a fleet.
3. Use [PR Evidence Check](/components/pr-evidence-check) to see which checks belong to the exact change. A successful exit alone cannot show that the reported failure is fixed.

If you already have a worker, check [how Khala reaches that session](/v1/providers#claude-and-khala) before launching another. For a client that needs a local Claude Code endpoint, use the existing [Claude App Server](/v1/aiur-claude) independently.

## Choose an entry point

| Goal | First guide | Check before adding anything else |
| --- | --- | --- |
| Find duplicate work | [Request Intake](/components/group-intake) | Which acceptance case is missing? |
| Ask a person to decide | [Request](/components/request) | Who can answer this revision with a Command? |
| Control API costs | [GitHub Access](/components/github-access) | Can the viewer reuse a saved result? |
| Compare delivery speed | [Analytics](/components/group-delivery) | Are unfinished attempts included? |
| Find a guide for an agent | [Skill Directory](/components/group-discovery) | Can one guide answer the question? |

## Try a working path

For a read-only tour from the [V1 checkout](/v1/roadmap#start-the-pilot), run `node docs/v1.mts reuse BO-48`. Follow the [dashboard example](/v1/roadmap#reuse-without-rebuilding) to see what you can carry forward from V0.

With Aiur already running, inspect its current status using the [V0 CLI](/reference/cli-operations).

```sh
aiur status
```

For a standalone example without a running factory, try the [GitHub reader from a checkout](/v1/architecture#try-a-current-operation). Each component page distinguishes released features, source-only examples and proposed behavior.

## Read the plan

The [matrix](/components/matrix) evaluates the existing implementation and standalone readiness separately. In the [graph](/components/graph), a link means that a result feeds another integration test. The consumer might still work with supplied data or a native equivalent.

The determinism scale runs from 1 for agent judgment with existing tools to 5 for an operation that runs entirely in code. The page for each component explains the tradeoff. Use [the design principles](/v1/architecture) to decide where to enforce permissions, recovery and limits.
