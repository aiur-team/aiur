# Aiur V1

The first question is whether a caller can start one supervised task and recover its result without repeating the work. Measure time to verified delivery.

**[Donate](components/donate/)** uses one local agent and a GitHub account. See [live issues](https://github.com/aiur-team/aiur/issues?q=is%3Aissue%20is%3Aopen%20label%3Adonate%3Aopen). No assignment needed. Contributions are draft fork PRs only. Follow the [review policy](SECURITY.md). Every change, donated or not, [says what it establishes](CONTRIBUTING.md).

**Reviewing the design?** [Choose one component](docs/research/2026-12-15-aiur-v1-component-review/implementation/REVIEW.md) or run `node docs/v1.mts review BO-01` for its proposed starting point and the tradeoff. [The A/B/C/D test](docs/research/2026-12-15-aiur-v1-component-review/benchmark/ABCD.md) is on hold. Prepare a proposal only on request. Even a free trial needs separate owner approval.

**[Start with the agent handoff](V1.md)** · [78 current component specifications](docs/research/2026-12-15-aiur-v1-component-review/implementation/README.md) · [Build order](docs/research/2026-12-15-aiur-v1-component-review/implementation/launch/ORDER.md) · [Design decisions](docs/research/2026-12-15-aiur-v1-component-review/implementation/requirements.md)

## Get a clean checkout

```sh
git clone --single-branch --branch v1 --depth 1 https://github.com/aiur-team/aiur.git aiur-v1
cd aiur-v1
node docs/v1.mts 9061
node --test checks/*.test.mjs
```

The research checks need Node 24. No package installation, service, provider account or V0 checkout is required.

Use `node docs/v1.mts BO-01` for both Agent Runner implementation choices or `node docs/v1.mts handoffs` for the coordination example. The [creator pilot](docs/research/2026-12-15-aiur-v1-component-review/implementation/launch/PILOT.md) focuses on one component at a time, starting with Agent Runner, then Request and Message Delivery. Examples use original ticket IDs and the reviewed amendments. The factory runtime remains in design.

## Reuse existing work

Run `node docs/v1.mts reuse BO-48` for the dashboard or supply any of the 285 issue numbers. The [reuse guide](docs/research/2026-12-15-aiur-v1-component-review/implementation/launch/V0-REUSE.md) links working views, controls, known failure cases and the exact source checkpoint. Start with the existing UI and keep what works. Test only the affected behavior in V1.

## Evidence and checks

The offline suite checks the generated specs, briefs, skills, dependencies, frozen filing, proposed issue links and recovery examples. It runs the plan checks with filesystem reads limited to this tree. The publishing checkout separately verifies citations against the archived files and builds the [site](https://github.com/aiur-team/aiur/tree/main/website). Historical probes describe their own environments and may refer to files at older revisions. They are optional research reproductions.

Only the approved research data enters the website. For a change, follow [the update sequence](V1.md#keep-the-four-views-current). Current specs take precedence over original study assignments, archived prompts and the first ticket filings. Compare historical evidence when explicitly relevant to the selected decision.

## Keep the branches separate

Use a topic branch based on `v1` and target `v1` for review. [The website](https://github.com/aiur-team/aiur/tree/main/website) publishes from `main`. Carry reviewed documentation inputs there in a separate site PR. Never merge these branches into each other.

V0 is available at [the archived source checkpoint](https://github.com/aiur-team/aiur/tree/be8676b3be01919d599e82492bc8e64ec71921fc). To inspect one cited file without bringing V0 into the working tree, run the following commands.

```sh
git fetch --no-tags --depth 1 origin refs/tags/archive/v0-be8676b3
git show FETCH_HEAD:src/lib/aiur/agent_runner.ex
```

Use historical evidence to investigate a failure or evaluate a specific reuse candidate. V1 has no V0 compatibility requirement.
