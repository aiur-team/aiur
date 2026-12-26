# One installation for the factory

**22 December 2026.** Offer [Aiur](../../../../spec/aiur.md) as a selectable distribution. Reuse [CLI](../components/BO-45.md#design) and [Project Setup](../components/BO-54.md#design). Preserve [independent installation](../requirements.md#component-packages). The profile adds no runtime owner.

## What ships together?

| Layer | Include | Exclude |
| --- | --- | --- |
| Entry package | Verified command entry, setup preview, small generated index and supported profile revision | All provider handlers, rendering code, platform binaries and project credentials |
| Factory profile | References to operations, compatible majors, suggested connections and activation conditions | A second settings file, copied commands, model versions or independent policy |
| Selected tools | Compatible native capability or approved package and its necessary dependencies for that machine | Unselected interfaces, binaries for other platforms and developer-only tests |

**Start with the intended job.** Expand required inputs of chosen operations. Prefer compatible installed or authorized native bindings. Deduplicate by owner, operation, version and host. Resolve alternatives and detect conflicts or installation cycles before effects.

An event can travel in both directions without creating a circular package dependency. A profile can make an adapter discoverable without importing it. Show which features are selected, installed, available and authorized separately.

## One source of settings

- [Shared Contracts](../components/BO-04.md) declares operations and effects. Generate the small catalog from those declarations. A profile names the suggested owner of each connection.
- Each owner publishes its schema and suggested defaults, or declares no settings. [Configuration](../components/BO-21.md) resolves narrow overrides and applies current bounds. A preset references its owner and revision. It copies no model preferences, intervals, budget or merge policy.
- [Skill Directory](../components/BO-42.md) discovers instructions. `/aiur-init` proposes setup. `aiur --help` lists commands. [Executor](../components/BO-78.md) can coordinate after a task arrives. [Project Runtime](../components/BO-37.md) owns the project lifecycle.
- [Updates](../../../../spec/updates.md) and the existing native updater own release changes. No extra timer. A changed default invalidates a prior setup preview, even if the project file stays unchanged.

**Example.** A team selects scheduled checks. Both direct and assembled installations read the owner's suggested interval. The project later sets its own interval. An updated default affects only consumers still inheriting it. A gateway denying execution stays authoritative.

## Open Game Maker

This example is prospective. OGM currently uses its own coordination.

1. Keep factory tooling separate from the game build. Use a project-local development tool or an isolated tool environment.
2. Select the existing tracker, planning, workspaces and review. Resolve agents and machines for the first task. Keep the required account, role and review restrictions.
3. Check delivery, replies and history before preferring cheaper native messages. Keep the existing channel when it serves requirements the native route cannot meet.
4. A creator can later add [Stream Deck](../components/BO-76.md) controls to one workstation. No device plugin belongs on the other machines. A disconnected device leaves the CLI usable. Publishing on Steam is a different permission.

## Three costs, three different controls

| Goal | Use | What the trial exposed |
|---|---|---|
| Download less | Separate packages, explicit selection | npm installs ordinary optional dependencies by default. |
| Evaluate less | Data-only discovery and lazy imports | Help evaluated zero handlers. Two calls to the loader evaluated the module once. |
| Bundle less | Direct ESM exports and a build containing only selected bindings | Tree shaking can drop unused code. Splitting an active import still emits its code. |

The [follow-up fixture](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-26-component-packaging/README.md#offline-fixture) checks what a working JavaScript import can miss, including broken declarations, unused split chunks and removed UI initialization.

## Install trial

These offline tests used Node 24.22.3, npm 11.19.1 and esbuild 0.25.12. The fixture adds 64 KiB of synthetic text and a visible load counter. Each consumer installs packed local tarballs in an isolated folder.

| Consumer | Installed packages | Add-on in npm lock | Handler loads on help |
|---|---:|---|---:|
| Coordinator alone | 1 | No | 0 |
| Coordinator with selected add-on | 2 | Yes | 0 |
| Standalone add-on, no coordinator | 1 | Yes | — |
| `optionalDependencies` | 2 | Yes | — |
| Same with `--omit=optional` | 1 | Yes | — |
| Optional peer only | 1 | No | — |
| One package, import just `/core` | 1, including add-on files | Same package | 0 |
| Same package, root re-exports both | 1, including add-on files | Same package | 1 |

Dashes mark unmeasured runtime cases. [Optional dependencies](https://github.com/npm/cli/blob/v11.19.1/docs/lib/content/configuring-npm/package-json.md#L836-L843) tolerate failed installation. [Omitting them](https://github.com/npm/cli/blob/v11.19.1/workspaces/config/lib/definitions/definitions.js#L1605-L1617) still resolves lock entries. Reserve them for genuinely optional companions whose default installation makes sense, such as platform-specific binaries behind a selected native wrapper. [Optional peers](https://github.com/npm/cli/blob/v11.19.1/docs/lib/content/configuring-npm/package-json.md#L771-L786) express compatibility with something the host may already have. Keep these local to integrations. Listing every component as a coordinator peer would couple unrelated releases.

[Subpath exports](https://github.com/nodejs/node/blob/v24.22.3/doc/api/packages.md#L375-L412) select entry points. The [packed file list](https://github.com/npm/cli/blob/v11.19.1/docs/lib/content/configuring-npm/package-json.md#L267-L274) determines what ships together. Use subpaths for lightweight related exports with the same dependencies and release cadence. Separate expensive adapters, permissions and runtimes.

## Bundle trial

| Minified ESM build | Bytes across all output | Observation |
|---|---:|---|
| Help with installed, unused loader | 51 | Payload removed |
| Reachable dynamic import | 65,851 | Payload inside the entry file |
| Same with splitting | 65,705 | Separate payload chunk, two files total |
| Same with add-on external | 66 | Runtime must provide the add-on |
| Direct core subpath | 30 | No add-on effect |
| Root re-export | 73 | Unused text removed, side effect retained |

Even the help-only build failed when esbuild resolved an absent literal `import("trial-addon")` before eliminating unused code. Marking that package external succeeded. Use [Node module resolution](https://github.com/nodejs/node/blob/v24.22.3/doc/api/esm.md#L474-L490) at the selected host or generate only approved bindings for a build. A CLI in a separate installation root failed to find the app’s add-on. The app’s own binding loaded it successfully. Pass that approved binding to the coordinator. Keep arbitrary imports from the working directory disabled. For web clients, include only selected browser-safe modules at build time. Never rely on npm resolution in the browser. [esbuild options](https://github.com/evanw/esbuild/blob/v0.25.12/lib/shared/types.ts#L114-L131)

## Bootstrap and recovery

1. **Discover offline.** Generate the catalog from existing owner declarations. Show planned, installed and usable separately. Keep help independent of handler imports. Project text cannot nominate executable code. Resolve duplicates and incompatible operation versions before importing.
2. **Preview the smallest selection.** List exact package sources, target, versions, transitive additions, files, lifecycle scripts and permissions. Let BO-54 apply an approved plan through the project’s package manager. Recheck the target and plan after interruptions. Keep installs explicit. Avoid automatic downloads on a missing command.
3. **Keep one dependency lock.** The [root lock](https://github.com/npm/cli/blob/v11.19.1/docs/lib/content/configuring-npm/package-lock-json.md#L26-L35) belongs to the selected project or isolated profile. Record the approved selection and lock digest alongside the existing setup receipt. A component’s own lock does not pin downstream installs. Use [npm ci](https://github.com/npm/cli/blob/v11.19.1/docs/lib/content/commands/npm-ci.md#L15-L30) only in clean staging or CI. It removes existing dependencies and reinstalls the whole project.
4. **Check trust before dispatch.** Verify approved origin, locked artifact integrity, operation compatibility, current security minimum, target and grants. A deliberately wrong [tarball digest](https://github.com/npm/cli/blob/v11.19.1/docs/lib/content/configuring-npm/package-lock-json.md#L101-L104) failed with `EINTEGRITY`.

   An older compatible 1.0.0 passed strict `npm ci` under `^1.0.0` even with 1.2.0 available locally. Lock integrity alone cannot detect an approved version that has since become unsafe.

   Keep minimum versions and revocations in trusted policy outside the candidate lock. Reject unapproved downgrades, including during rollback. Preserve the last safe selection when an upgrade fails. Disable only affected operations if none remains safe.
5. **Report failures precisely.** Absent package and missing internal file both raised `ERR_MODULE_NOT_FOUND`. Check the selected installation and manifest before execution. A valid manifest in the broken package still resolved without evaluating the handler. Distinguish unselected, absent, incompatible, denied and broken. Once execution may have started, reconcile the original effect before retrying.

For **TypeScript**, expose ESM and types. For **Bash**, ship the guide or script with explicit interpreter and tool checks. For **Rust**, supply approved prebuilt artifacts by OS, architecture and ABI. A Node user should need no Cargo. Preserve direct non-Node use. A missing binary disables its operation with a remedy. Reuse the same owner contracts across languages.

### Limits of this test

This historical experiment used Python’s standard library, a private temporary cache, npm offline mode and [disabled install scripts](https://github.com/npm/cli/blob/v11.19.1/workspaces/config/lib/definitions/definitions.js#L997-L1009). It built no Aiur code and downloaded nothing. Any V1 packaging check uses Node or Bash. The bytes illustrate mechanics only. They exclude compression, runtime and application dependencies. The trial covers npm on this Linux host. It does not establish parity for other installers, web bundles, native platforms, package provenance or actual startup latency.

## Distribution and migration

The [npm name aiur](https://registry.npmjs.org/aiur/latest) resolved to an unrelated style guide generator, version 0.11.0. It also exposes an `aiur` executable. The [existing distribution](https://registry.npmjs.org/aiur-cli) resolved to 0.0.8. Its [V0 launcher](https://github.com/aiur-team/aiur/blob/28f92b3a35cdbf67ff358e720fe0152e0703e7b3/packaging/npm/aiur-cli/bin/aiur.js) is a different product generation.

Prefer a verified V1 version of `aiur-cli` with an explicit migration. A verified organization scope is an option if both generations need separate packages. Keep one binary owner per environment. Check package identity before invoking it. Avoid unqualified downloads, global fallback and V0 setup side effects.

[Review #9422](https://github.com/aiur-team/aiur/issues/9422) holds the distribution choice. Before implementation, scope the release manifest and consumer checks separately. No existing worker gains new paths.

Require a [clean consumer](../components/BO-77.md) and [release receipt](../components/BO-43.md) per advertised target. Test direct and assembled behavior, side-by-side V0, offline help, an interrupted upgrade, stale preview, conflicting executable, broken add-on and removal. Keep install instructions unavailable until those proofs exist.
