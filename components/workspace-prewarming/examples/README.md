# Prepare a writer checkout

Run `node --test components/workspace-prewarming/examples/ready.test.mts` on a trusted checkout with Node 24 and Git. The [working example](ready.test.mts) creates a disposable repository and unpacks a small local dependency. It runs no repository scripts and needs no network. Two cold writers each unpack it. Two parallel writers using the same host build once and restore two private copies. Both routes generate each writer’s path-bound file and run Node’s syntax check twice. The test reports elapsed time, without claiming a speedup.

For Aiur we reused the existing Git and Node 24 installations and the isolated CI tools outside the checkout. The four direct tool versions matched [the CI lock](../../../.github/ci/package-lock.json). The focused checks used Git, Node and TypeScript 5.9.3 with the Node declarations. This was native reuse with zero dependency installs or seed copies. The private-copy comparison uses the separate fixture.

## Connect a trusted lead

Create one [host](ready.mts) per approved project. Pass the Workspace Manager’s shared ownership journal as `managed`. Supply an absolute repository path, a fresh attempt and path, and the exact full ref and commit already fetched by the lead.

```ts
import { createReadyHost } from './ready.mts'

const ready = createReadyHost({
  managed, project: 'aiur', recipe: 'approved-ci-tools-v1',
  inputs: ['.github/ci/package.json', '.github/ci/package-lock.json'],
  current: stillAssigned, tools: probeInstalledTools, verify: checkRequiredFeatures,
})
const result = await ready({
  mode: 'managed', repo, path, attempt, ref: 'refs/heads/v1', revision, deadlineMs,
})
```

- Bind `current` to the live assignment, approved recipe and target. `tools` returns measured toolchain and nonsecret environment identities and whether native tools suffice. Return `undefined` for a missing required tool. `verify` must run the actual required checks in every checkout, even on a native or restored hit.
- For a repeatable install, use the approved native package cache. List exact, nonsecret, regular input files and ignored output files. Set `native: false` and supply `portable`, `setup` and optionally `bound` for path-specific files. A private, existing, canonical `root` outside the repository and worktrees plus a build-slot `admit` callback opt into seed publication. On a miss the portable step runs in fresh staging with only the declared committed inputs. Only declared files enter the generation. Run the bound step locally on each checkout.
- Without a seed directory, or if a verified seed disappears, normal portable setup runs in the new checkout. Use trusted, offline steps with a clean environment, no secrets or user configuration, and no dependency scripts. The host must enforce capacity and the absolute deadline in milliseconds, wait for helpers and confirm success. Use absolute paths with no directory aliases. Keep the cache outside all checkouts and keep the workspace exclusive until handoff. A repeat caller cannot run setup on a previously reserved workspace. The example simulates admission and the shared journal in one process.
- Hand off only a `ready` receipt while authorization is still current. A `held` result grants no launch. Recheck the original scope after ref or recipe movement. Leave an interrupted checkout, unresolved reservation or undrained builder to its owner for recovery. Use a fresh attempt for new work. This example never publishes a branch or starts a worker.
