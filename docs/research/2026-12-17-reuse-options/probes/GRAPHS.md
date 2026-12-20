# What survives a loop, a restart or a lost reply?

**Local research · 19 December 2026** · [Candidate packages and licenses](../WORKFLOW-TOOLS.md) · [Literature](../LOOP-SOURCES.md) · [Agent Runner recovery model](RUNNER.md)

**The useful unit of reuse is the behavior a dependency can own.** Graphology calculated the plan's waves. Both SDKs ran a scripted tool loop. LangGraph retained two completed branches through a review interruption. DBOS automatically picked up an unfinished workflow. In both durable engines, a lost reply could repeat an external write. Keep the destination's action identity and reconciliation contract even when buying the whole execution engine.

These are research fixtures. All agents, human responses and external writes in the experiments were simulated. The SDKs, V0 reducer, Node processes and local database were real. No account, hosted service or model was used. No package was added to Aiur's runtime.

## V0 as the baseline

The [replay](../../2026-12-15-aiur-v1-component-review/implementation/integration/workflow-probe.mts) invokes [V0's actual reducer](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/priv/workflow_engine/engine.mts) and [design ladder](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/priv/workflow_engine/ladder.mts) from [7d439b7](https://github.com/aiur-team/aiur/commit/7d439b730386fd73a7b2a322912acb2931861850).

- A and B feed check C, then D. A hard cycle was rejected. Returning A for changes left B completed once, withheld D and rejected all 12 superseded C completions. Keep these properties.
- Same A output, same reason for every return. After 12 returns A was ready for round 13. The run contained 26 attempts at that point. A retained ten previous rounds of context. Limiting history alone did nothing to limit retries in this reducer. A separate external operator could stop work.
- The same definition revision covered staged review, final-only human review and skipping the mock. V0 stores effective choices separately. A reference to the definition alone is insufficient to reuse an approval.

## Build Order and local state

[Plan replay](graph-plan.mjs) · [Frozen ticket plan](../../2026-12-15-aiur-v1-component-review/implementation/graph.json) · [Generator](../../2026-12-15-aiur-v1-component-review/implementation/tools/graph.mts)

| Experiment | Observed | Consequence |
| --- | --- | --- |
| 285 tickets, 383 hard prerequisites | An independent breadth-first walk, graphlib topological sort with a depth calculation and Graphology's `topologicalGenerations` all matched nine **sets** of 78, 129, 20, 28, 18, 8, 2, 1 and 1. Repeating one edge preserved the sets. | Libraries can own structural analysis. Stable IDs, trusted edge selection and approved scope remain with Aiur. These are parked tickets, with no grant to launch a wave. |
| Reverse the node and edge lists | Both raw orders changed. Sorting within each wave restored agreement. | Publish a stable order. Compute [newly ready impact](../../2026-12-15-aiur-v1-component-review/implementation/integration/IMPACT.md) from live eligibility separately. |
| Add an unknown endpoint | `Graph.setEdge` and `DirectedGraph.mergeDirectedEdge` created a node. Strict `addDirectedEdge` rejected missing nodes. | Declare and validate endpoints first, including repository and generation. Never turn an inaccessible dependency into a ready root. |
| A self-loop and A ↔ B ↔ C | Both detected cycles. graphlib's strongly connected component C, B, A lacks the final A → C edge. | A list of mutually reachable nodes can explain membership. A claimed cycle needs a walk with every edge present. |
| XState JSON snapshot of an actor waiting for review | Restoring did not repeat the entry action. An explicit guard rejected an older revision and a command beyond round two. | Useful if a transition table becomes hard to audit. Storage, authority and budget comparisons were fixture responsibilities. No network invocation or durable recovery was tested for XState. |

### Cost of nine planning waves

[Timing probe](graph-time.mjs) · [First run](graph-runs.json) · [Repeat](graph-repeat.json)

A fresh Node process took far longer to return a plan than the same calculation in an already running process. The direct walk won **23 of 24** paired warm comparisons against graphlib and **24 of 24** against Graphology. At this size the median advantage is under two milliseconds per recalculation. That is a poor reason by itself to handwrite a suite of graph algorithms.

| Projection, including ordering by ID | Fresh process, ms | Repeat, ms | Warm recalculation, ms | Repeat, ms |
| --- | ---: | ---: | ---: | ---: |
| Direct indegree walk | 111.15 | 110.32 | 0.63 | 0.62 |
| graphlib + depth pass | 104.24 | 109.46 | 2.34 | 2.17 |
| Graphology + DAG | 127.99 | 119.06 | 2.08 | 2.17 |

Each column reports the **median of 12 measurements** on one Linux x64 host, Node 24.22.3, with four CPU cores of quota and 16 GiB available to the workspace. Run all six orders of the three approaches, then repeat with tickets and prerequisite lists reversed. Repeat the entire experiment once. Check every output byte against the nine recorded phases grouped and sorted by ID. Results include duplicate suppression, endpoint checks, graph construction, wave computation, sorting and serialization. The direct control checks endpoints again inside its walk.

- Fresh time runs from before starting a child through reading the result and process exit. It includes loading modules and reading the file. Filesystem caches were left in place. Spans overlap substantially. In paired fresh runs graphlib took longer 13 times out of 24 and Graphology 17 times.
- Warm time uses separate processes with the parsed input in memory. Check one result, warm up a further 12 calls, then average 60 calculations in each process. Verify all timed results outside the measurement interval. The independent unit for comparison is the process.
- These runs exclude critical path reconstruction, cycle witnesses, holds, eligibility, incremental edits and rendering. They establish no end-to-end delivery gain. The [original generator](https://github.com/aiur-team/aiur/blob/e61fcb7c03003b470d2fed0f230f3ce3aea5336d/docs/research/2026-12-15-aiur-v1-component-review/implementation/tools/graph.mts#L74-L91) selected equal-depth parents by input order. Reversing dependencies changed 68 of 285 paths without changing their lengths.

The [current planning tool](../../2026-12-15-aiur-v1-component-review/implementation/tools/graph.mts) selects the smallest immediate predecessor ID on ties. The branch check reverses both the row and dependency order and requires the same witness for each ticket. This explains one schedule. It cannot grant execution priority.

**Choice.** For waves alone, use a short deterministic walk. For a consumer editing dependencies, compare Graphology's incremental edge checks. If reporting mutually dependent sets matters, evaluate graphlib. Choose a library when it removes more maintained traversal and explanation logic than its adapter adds. Compare an actual ordered cycle witness and a scoped hidden dependency before committing to a package. Use the existing viewer in either case.

## Provider loops

[Two scripted models](provider-loop.mjs) each return two local tool calls in the first response. The second either says done or repeats the logical actions with fresh tool-call IDs. Limit the run to two model steps with `isStepCount(2)` in Vercel AI SDK or `maxTurns:2` in OpenAI Agents SDK. Disable tracing and fail any attempted fetch.

| Case, for each SDK | Model calls | Tool executions | Accepted effects | End signal |
| --- | ---: | ---: | ---: | --- |
| Second response contains text | 2 | 2 | 2 | Both return text |
| Repeated actions | 2 | 4 | 4 | Vercel returns `tool-calls`. OpenAI raises `MaxTurnsExceededError`. |
| Repeated actions with a local key per logical target | 2 | 4 | 2 | Same ceiling signals. The receiver collapsed duplicates. |

Both exposed the scripted 20 input, 4 output and 8 cached input tokens on the completed example. These numbers are fixture inputs. They convey nothing about real provider pricing or token efficiency. Call IDs identified **invocations**. A single authorized delivery to a given target needed an identity stable across both calls. A later explicitly requested delivery needs its own identity.

**Choice.** Wrap one SDK for an API-only route if it replaces tool dispatch and response collection. Prefer Vercel for a common multi-provider schema, OpenAI for a caller already using its agents or handoffs. Neither SDK belongs around an existing coding harness by default. Limit actual effects at dispatch even on the last model turn. Normalize ceiling, error and cancellation separately from verified completion.

## Durable workflow recovery

[Crash fixture](graph-recovery.mjs) creates its own Postgres database with TCP disabled. Every worker runs in a new Node process. With LangGraph JS and `PostgresSaver`, two independent branches produced art and code. A review interrupted the graph. A second process resumed the same thread with a simulated answer. Both branch bodies ran once. **The review body started twice.** The code after `interrupt` ran once. Validate the Command against both current artifacts before resuming. Never create an unkeyed Request in the pre-interrupt body.

For both engines, first save a completed preparation step. Then kill the worker with exit code 42 inside the next step. LangGraph used synchronous persistence and explicit resume with null input. DBOS used a fixed application version, `retriesAllowed:false` and startup recovery of its pending workflow. The latter option controls thrown step exceptions. A process exit leaves unfinished work.

| Receiver and crash point | Sends | Effects | Replacement worker in both engines |
| --- | ---: | ---: | --- |
| Plain receiver, exit after acceptance | 2 | **2** | Re-entered the unfinished step. The second write was accepted. |
| Same crash, atomic key at receiver | 2 | **1** | Receiver recognized the same logical effect and returned the previous success. |
| No key or lookup, caller reserved before sending, exit after acceptance | 1 | **1** | Found the prior intent and reported unknown without resending. |
| Same reservation, exit just before sending | 0 | **0** | Also reported unknown. A reservation alone cannot establish that a send occurred. |

All eight histories retained preparation exactly once. The controlled receiver used exclusive file creation as its entire atomic operation. The opaque variant simulated a saved intent in a separate file. Neither is a proposed distributed store. The last two rows have different real outcomes and the same evidence at the caller. Recovery trades speed for safety only for this unresolved effect. The caller must never interpret a successfully returned `unknown` as verified delivery.

**Choice.** In a Postgres installation, trial DBOS as the sole workflow history and recovery owner for fixed steps. For a project already using LangGraph, or one needing runtime branching with suspensions, trial its durable graph in that role. Leave the local path independent. Both still require an Aiur check at each external action. Test concurrent hosts, stale grants, retention, failed backups, schema changes and mixed versions before coordinated use. The separate [two-process experiment](#when-two-workers-see-the-same-work) addresses one overlap on one host.

### When two workers see the same work

[Two-process fixture](graph-race.mjs) · [Observed events](graph-race.txt) · [Private database setup](graph-fixture.mjs)

The packages answer different questions. DBOS can arbitrate creation of one workflow ID. A LangGraph thread identifies saved state to continue. Neither result alone establishes that the requested revision was published once. Give the backend the scheduling work it can do. Leave validation of the intended effect with the component authorized to perform it.

**Method.** Run two independent Node processes per engine with distinct identities against a fresh, private Postgres server. Start both workers before any action. A separate committed row is the whole simulated publication. Hold A after that commit, before it returns the outcome to its workflow. Let B act on the same workflow or thread. Database barriers force this order. Timeouts fail the experiment. No timing threshold counts as evidence of exclusion. Repeat the twelve cases on three new databases. All three transcripts matched byte for byte.

#### Same DBOS workflow ID

[DBOS start policy](https://github.com/dbos-inc/dbos-transact-ts/blob/3784f4994a0fc0e4b704c31df5248fd86ce33f92/src/workflow.ts#L60-L61) · [Status inputs](https://github.com/dbos-inc/dbos-transact-ts/blob/3784f4994a0fc0e4b704c31df5248fd86ce33f92/src/workflow.ts#L141-L149)

Worker A requested revision 1. B called the same registered function under the same ID while the original status was `PENDING`. Both executor IDs were checked. There was no receiver key shared between workers in this trial.

| Policy | What B requested | Observed by B | Writes |
| --- | --- | --- | ---: |
| `return-existing` | Revision 1 | Original result for revision 1 | 1 |
| `return-existing` | Revision 2 | **Original result for revision 1** | 1 |
| `reject` | Revision 1 | ID in use | 1 |
| `reject` | Revision 2 | ID in use | 1 |

**Use the backend's start protection.** A component can choose `reject` for new work and explicitly read the existing status on collision. In all four cases its recorded input named revision 1. Return the original handle only for matching scope, revision, effective plan and authorized intent. On mismatch report a conflict. If inputs are unavailable, retain uncertainty. Silently minting a new ID on conflict risks starting both revisions. For deliberate replacement, require the normal supersession decision. Key effects independently because the [crash trial](#durable-workflow-recovery) repeated an unfinished step of one workflow.

#### Same LangGraph thread

Use [PostgresSaver](https://github.com/langchain-ai/langgraphjs/blob/622fbe029085de5617c190ab4741455b6886131d/libs/checkpoint-postgres/README.md#L8-L26) and synchronous persistence. A consumed a simulated answer and reached publication. Before B acted, the latest snapshot named `publish` as the only pending node. Each row pairs two trials, one with a separate receiver identity per worker, one with a unique identity per logical publication. The receiver checks that the stored payload matches. The actual write and identity check must be inseparable.

| B’s action while A waits for its reply | Workers entering publication | Writes without shared key | Writes with shared key |
| --- | --- | ---: | ---: |
| Resume latest checkpoint with null input | A and B | 2 | 1 |
| Repeat the same answer | A and B | 2 | 1 |
| Try the same session advisory lock before resuming | A only | 1 | 1 |
| Drop A’s lock connection, then let B try the lock and resume | A and B | 2 | 1 |

The guard used a dedicated connection and one test-only key, with one case active at a time. In the last pair A stayed alive. The test closed only its lock connection and observed release before B proceeded. This is consistent with [Postgres session lock lifetime](https://www.postgresql.org/docs/current/explicit-locking.html#ADVISORY-LOCKS). A busy result can save redundant work. A newly acquired lock cannot establish that its predecessor failed before writing.

**Use one admission path per thread.** Prefer the existing claim or host admission rule. If the product already runs [LangSmith Agent Server](https://docs.langchain.com/langsmith/double-texting#reject), compare its reject strategy before adding a lock. That service documents enqueue as the default and distinguishes this feature from the open-source library. It was outside these local trials. Resolve an already delivered Command against its original receipt. A deliberate new instruction can supersede earlier work under the usual Request rules.

**Limit.** These tests exercise concurrent processes on one machine, one database, one forced order and small input values. They do not compare engine speed, simulate two physical hosts or establish behavior across partitions, server failover, restoration or retention expiry. The [Work Claims experiment](CLAIMS.md) separately tests a stale publisher after the new owner has written its result. A separate snapshot read of the generation inside a write statement failed that test. A shared key alone covers duplicates of one intent, never authorization of a different intent.

## Local installation cost

Regular file bytes under isolated `node_modules` directories on Linux x64. Excludes symlinks, npm's hidden lock, cache, database binaries and stored histories. Includes types and documentation. These counts alone say nothing about latency, working memory, bundled size or paid model performance.

| Isolated dependency tree | Packages | Bytes |
| --- | ---: | ---: |
| graphlib | 1 | 496,465 |
| Graphology + DAG | 7 | 3,336,070 |
| XState | 1 | 2,322,626 |
| Vercel AI SDK + Zod | 32 | 25,073,338 |
| OpenAI Agents SDK + Zod | 27 | 75,872,568 |
| LangGraph + core | 22 | 54,535,814 |
| LangGraph + core + Postgres saver + pg | 38 | 55,564,618 |
| DBOS + pg | 22 | 10,866,532 |

## Reproduce

Node 24.22.3, npm 11.19.1, Linux x64, non-root. Run from the repository root. The first block needs no network. The second downloads separate test dependencies to a new temporary directory. Check [resolved versions](graph-versions.json) if npm resolves transitive dependencies differently. The Linux package supplies a disposable PostgreSQL 19.0 binary for the test. Only its symlink preparation script runs. Review the package before executing. Use an environment allowing private Unix sockets and child processes. No local or hosted database credentials are needed.

```sh
R=docs/research/2026-12-15-aiur-v1-component-review
node "$R/implementation/integration/workflow-probe.mts"
```

```bash
set -e
P=docs/research/2026-12-17-reuse-options/probes
G=$(mktemp -d)
install_fixture() {
  local name=$1
  shift
  npm install --prefix "$G/$name" --cache "$G/cache" --save-exact --ignore-scripts --no-audit --no-fund "$@"
}
install_fixture graphlib @dagrejs/graphlib@4.1.0
install_fixture dag graphology@0.26.0 graphology-dag@0.4.1
install_fixture machine xstate@5.33.5
install_fixture ai-vercel ai@7.1.15 zod@4.4.3
install_fixture agents @openai/agents@0.24.0 zod@4.4.3
install_fixture langgraph @langchain/langgraph@1.8.1 @langchain/core@1.5.6
install_fixture langdb @langchain/langgraph@1.8.1 @langchain/core@1.5.6 @langchain/langgraph-checkpoint-postgres@1.2.0 pg@8.23.1
install_fixture durable @dbos-inc/dbos-sdk@5.9.0 pg@8.23.1
install_fixture db @embedded-postgres/linux-x64@19.0.0-beta.20
(cd "$G/db/node_modules/@embedded-postgres/linux-x64" && node scripts/hydrate-symlinks.js)
node "$P/graph-plan.mjs" "$G"
node "$P/graph-time.mjs" --report "$P/graph-runs.json"
node "$P/graph-time.mjs" --report "$P/graph-repeat.json"
node "$P/graph-time.mjs" "$G" > "$G/new-run.json"
node "$P/graph-time.mjs" "$G" > "$G/new-repeat.json"
env -i PATH="$PATH" HOME="$G" node "$P/provider-loop.mjs" "$G"
node "$P/graph-recovery.mjs" "$G"
for trial in 1 2 3; do
  node "$P/graph-race.mjs" "$G" > "$G/race-$trial.txt"
  diff -u "$P/graph-race.txt" "$G/race-$trial.txt"
done
```

Each recovery and concurrency trial stops and removes its private database. The temporary package directory remains available for inspecting dependencies. Keep all of these fixtures outside the end-user installation.
