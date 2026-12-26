# Ship the operation the caller chose

**26 December 2026 · V1 design recommendation.** Start the factory with a [thin Aiur entry](../../spec/aiur.md) or use one component directly. Discover available tools from data. On each host, install only what the selected job requires and the operator approved. First use can offer setup. A missing command cannot authorize its own download, activation or new permissions.

This extends the [assembly study](../2026-12-15-aiur-v1-component-review/implementation/integration/ASSEMBLY.md) and [package requirements](../2026-12-15-aiur-v1-component-review/implementation/requirements.md#component-packages). It changes no package name, owner, hold, release or build dependency. [#9422](https://github.com/aiur-team/aiur/issues/9422) owns the distribution decision.

## Apply one rule across the catalog

Start from the [smallest useful job per owner](../2026-12-15-aiur-v1-component-review/implementation/integration/INDEPENDENT.md). Use its existing input, documented outcome and adverse case. Direct jobs run alone. Integrations keep their specified account, device or service. Companion jobs receive the named capability or a compatible substitute. Keep later integration checks. Never infer installation requirements from a build edge, dashboard group, workflow example or link within a skill.

| Existing selection | What ships | What to try removing |
| --- | --- | --- |
| Single tool or browsing group | The selected owner’s public operation or guide | Its siblings, global CLI, factory and Executor |
| Optional setup | The subset approved by the operator for this machine | Voice capture from narration, write grants from a ticket lookup |
| Candidate for sharing | Independent entries with a common runtime, dependency budget, permissions and release cycle | The collector from replay, warming from cold checkout, policy decisions from check selection |
| Composition or new overlay | Existing operations behind a data profile, helper or selected reader | Background scheduling from a saved update comparison, proof checkers from displaying evidence |

Use [group choices](../2026-12-15-aiur-v1-component-review/implementation/integration/groups.json) for presentation. Phone and Watch remain on hold. Their future checks confer no installation or test approval. Keep [account helpers](../2026-12-15-aiur-v1-component-review/implementation/components/BO-79.md) behind Models. A model lookup needs no login scripts.

| Composition | Smallest check | Keep out of that path |
| --- | --- | --- |
| [Aiur](../../spec/aiur.md) | List commands from saved metadata | Handlers, service connections and worker launch |
| [Verify](../../spec/verify.md#dashboard) | Read a scoped saved report | Evaluation, model runners, proof tools and the Dashboard host |
| [Donate](../../spec/volunteer-agents.md) | Preview spare usage from a local snapshot | A running worker, tracker writes and a recurring job |
| [Updates](../../spec/updates.md) | Compare saved inventories | Provider requests, a scheduler and model calls |

**One source per decision.** The owner supplies its operation declaration, supported entry points, inputs, effects and defaults. Shared Contracts validates. Derive catalog and host projections from those declarations. The owner’s package manifest defines actual required libraries and public files. Release binds the precise artifacts and target to a revision. The consuming project or isolated profile lock fixes transitive versions. Setup records the approved plan and that lock’s digest. No second dependency catalog. Configuration resolves settings and bounds only for selected owners.

## Keep expensive code optional

- **TypeScript.** Ship built ESM with narrow named exports, matching declarations and explicit [subpaths](https://github.com/nodejs/node/blob/v24.22.3/doc/api/packages.md#L375-L412). Compile consumers against the packed types with library checking enabled. Type-only references can still require a missing peer. Keep optional types behind their own entries. Avoid umbrella re-exports, unconditional registration, credential reads, timers or client construction on import.
- **UI.** Publish selected styles or mounting code explicitly. Declare `sideEffects` only for verified files. Preserve required CSS and any registration module. Check one mounted consumer. An inert reader must open without browser globals, server handlers or a checker. Build only approved browser bindings. No filesystem scanning in the browser.
- **Extras.** Split a heavy provider, privileged integration, native binary or independently released adapter into an explicit selection. A subpath can trim a bundle but still ships its package’s files. Use an [optional peer](https://github.com/npm/cli/blob/v11.19.1/docs/lib/content/configuring-npm/package-json.md#L771-L786) for compatible host-provided software. Ordinary peers may auto-install. npm tries `optionalDependencies` by default. Reserve platform variants for an explicitly selected native wrapper, with only its compatible binary installed.
- **Hosts.** CLI help uses catalog data, with zero operation handlers. Resolve exact identity, major, target and grants before loading only the requested trusted binding. Inject the binding in the consuming host’s resolution context. The SDK, API and MCP host expose only selected operations. An external import moves resolution to runtime. It supplies no dependency. Distinguish absent, incompatible, denied and broken. A missing file inside an installed handler is broken. In the Node 24 fixture, check for the peer package before importing it. Even a failed entry lookup can mean a present package has a missing `main` file.
- **Bash, Rust and skills.** Verify only the selected scripts, assets, interpreter and required tools. Direct shell or native use stays independent. For Rust, test the approved OS, architecture and ABI artifact without requiring Cargo on the Node consumer. Show a remedy for an unsupported target. Keep checkers, test hosts, compilers and build scripts outside production installs.

## What a clean consumer must establish

Use a fresh directory outside the checkout, no parent modules, common caches, global fallback, credentials or network, and no automatic lifecycle scripts. Exercise a reviewed artifact in a trusted job. Package-manager offline mode alone cannot prevent arbitrary code from using the network.

| Distinct check | Evidence on the exact release | Smallest control |
| --- | --- | --- |
| What ships and installs? | Pack file list, compressed bytes, lock, actual installed files including transitives, binaries, scripts, target and installed bytes. Compare direct, assembled and removed selections against a fresh baseline. | Add an unused adapter file or unnecessary dependency. Detect it even if no code runs. Distinguish lock-only entries. |
| What type-checks? | Import each advertised entry under supported resolution modes without unrelated peers or their types. Test browser and Node targets when claimed. | Let a root declaration mention the missing voice peer. Node still runs but TypeScript must fail. |
| What gets emitted? | For one real use, measure the complete output directory, external imports, code contributions, styles, assets and static versus dynamic reachability. Compare the same entry with and without optional siblings installed. | Leave a dead loader in a shared entry. Count orphan files even if a reachability walk misses them. Compare against the direct subpath. |
| What actually runs? | In separate cold processes record loaded modules and observed reads, writes, processes, timers, handlers and network attempts on help, import and explicit use. Compare outcomes, permissions and failures directly and via the root. | Cause status to load a provider while returning the same answer. Drop a necessary UI initializer while retaining its CSS. Both must be caught. |
| What happens on change? | Check installation, removal, stale approval, changed defaults, missing dependencies, unsupported targets and interrupted upgrades. Reconcile files and receipts before retrying. Recheck authority and minimum versions. | Select one adapter on one host. Break its internal file. The affected action reports broken, help still works and no silent install or duplicate action occurs. |

Record measured bytes and latency by target. Reject an unselected feature, new permission or lost required behavior regardless of size. Review other growth against the same previous caller and toolchain. A non-applicable browser check needs an explanation. A missing required manager, target or tool stays unverified.

## Private V1 packages

[Pack and test an implemented library](../../../TESTING.md#check-a-package) without registry access. The owner manifest defines exported entries, types and dependencies. The examples below describe the original baseline. Local tarballs now exercise real callers. Shipping to a registry, enabling providers and changing grants remain separate decisions.

## Who checks what

At [the V1 baseline](https://github.com/aiur-team/aiur/tree/deafd20ffde61b53d2a15c22bd117c6e9add77f5/components), the component folders have no release manifests. The Runner example packs a local fixture. Release evidence still needs actual artifacts. Use the [existing tickets](../2026-12-15-aiur-v1-component-review/implementation/tracker.json) to locate the contract. Keep filed scopes and approved implementation work intact.

| Boundary | Next evidence |
| --- | --- |
| Shared Contracts, SDK · #9076, #9230 | The declaration check validates metadata. Also prove a clean caller resolves the advertised binding and its public types without unrelated peers. |
| Configuration, Setup · #9137, #9266–9268 | The setup preview accepts a host inventory. Bind the host, origin, lock and artifact digests, grants and script changes to the approved preview. Recheck before applying. Read back effects after interruption. |
| CLI, API, MCP · #9231, #9234, #9235, #9262 | Exercise discovery, selection, denial and removal. Keep help available with zero handler loads. |
| Skill Manager, native SDK, UI Kit · #9215, #9228, #9242 | Verify the exact guide assets, platform binary and mounted browser output on their respective targets. |
| Component Tests · #9340–9343 | Compare every supported consumer on the same artifact digest. Extend the [clean project fixture](https://github.com/aiur-team/aiur/blob/v1/components/group-testing/test/consumer.test.ts) with the owner's real caller and the checks above. |
| Verify · #9544 | Keep the reader and styles separately selectable. Ship evaluation with its required Tests operation. Keep native tools and solver setup in the explicitly selected check. |
| Release, Code Health · #9223, #9226, #9107 | Bind tested revision, target, artifact digest, lock and rollback to the release. Show size and startup changes without moving the verdict out of Component Tests. |

Keep offline component tests independent of publishing. Reuse trusted pack and type-check techniques from [V0](https://github.com/aiur-team/aiur/blob/de0276661730a57efb508e438d5cf2ad716e40c4/packages/aiur-contracts/scripts/check-package.mjs) without importing the V0 launcher or its install hooks. Run pinned build tools in a separate trusted job. No packaging evidence here authorizes publishing.

## Offline fixture

Run [probe.mts](probe.mts) from an isolated writable folder on Node 24 with npm beside Node and absolute paths to already installed, trusted executables. The probe rejects ancestor package roots, module directories and npm configuration. Run only in a trusted, offline environment.

```sh
node probe.mts "$ESBUILD" "$TSC"
```

Synthetic local packs on Linux x64, Node 24.22.3, npm 11.19.1, TypeScript 5.9.3, esbuild 0.25.12. All assertions passed. The counts below are minified output bytes. No production code, remote downloads or release credentials participated.

| Trial | Observation |
| --- | --- |
| Install host only | One package, five installed files. Both Node entries and the direct bundle return `ready`. Direct status types compile. The aggregate entry fails both TypeScript (TS2307) and bundling because voice is missing. |
| Select voice | Two packages, eight installed files. Status evaluates voice zero times. An eager control evaluates it once. Two speech calls evaluate it once in that process. |
| Import only status from the aggregate entry with splitting | 16,490 bytes across two files. Neither file imports another. The unused voice input still contributes 16,434 bytes. |
| Use the direct status entry with splitting | One file, 36 bytes before adding voice, with it installed, and after removing it. Removal restores the original five installed files. |
| Use the aggregate status entry without splitting, with voice installed | One file, 36 bytes. No voice contribution. |
| Use speech with splitting | 16,547 bytes across two files with one real import. |
| Declare all modules pure or exempt only CSS | Both builds emit CSS, both lose the required JS registration. Explicitly retaining the registration module and CSS restores both. |

An unreferenced file costs build output and can cost distribution when publishing an entire directory. It does not establish a browser download. This synthetic test measures neither live latency nor other bundlers, package managers, native targets or mounted UI behavior. Use the deployed toolchain and actual release for each claim.

## Verify reader check

At [210d85e3](https://github.com/aiur-team/aiur/tree/210d85e33f4733af306cff6b2a81650cd8daef23/components/verify/src), esbuild 0.25.12 bundled `page.ts` and `page.css` for the browser with ESM, splitting and minification. Only `view.ts` joined them. Output totaled 6,889 JS bytes and 8,329 CSS bytes. This measured the source entry before packaging.

Adding an eager import of `./evidence.ts` to the page kept ordinary Node rendering green but broke the browser build on `node:crypto` and `node:util`. The [cold-reader test](../../../components/verify/test/page.test.ts) rejects that import without a bundler. Recheck browser output and public declarations on the eventual release.
