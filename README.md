# Aiur V1

The first question is whether a caller can start one supervised task and recover its result without repeating the work. Measure time to verified delivery.

**Planning only.** No runtime or implementation is active. The component specifications own the design. A GitHub issue limits the authorized work. A proposal or a passing research check never starts it.

## Get a clean checkout

```sh
git clone --single-branch --branch v1 --depth 1 https://github.com/aiur-team/aiur.git aiur-v1
cd aiur-v1
node --test checks/*.test.mjs
```

The research checks need Node 24. No package installation, service, provider account or V0 checkout is required.

## Keep the branches separate

Use a topic branch based on `v1` and target `v1` for review. [The website](https://github.com/aiur-team/aiur/tree/main/website) publishes from `main`. Carry reviewed documentation inputs there in a separate site PR. Never merge these branches into each other.

V0 is available at [the archived source checkpoint](https://github.com/aiur-team/aiur/tree/be8676b3be01919d599e82492bc8e64ec71921fc). To inspect one cited file without bringing V0 into the working tree, run the following commands.

```sh
git fetch --no-tags --depth 1 origin refs/tags/archive/v0-be8676b3
git show FETCH_HEAD:src/lib/aiur/agent_runner.ex
```

Use historical evidence to investigate a failure or evaluate a specific reuse candidate. V1 has no V0 compatibility requirement.
