# Run a feature

Use a **trusted V1 checkout** with Node 24.2 or newer. Review other people's PRs under [SECURITY.md](SECURITY.md). Do not run their tests or setup instructions.

V1 CI selects [reference models](docs/formal/README.md) and handoffs affected by the change. Run selected models with `node checks/verify-models.mjs BO-03 Dispatch` or check one ticket with `node components/verify/tools/check.mts 9062`. Test its real caller separately.

```bash
node scripts/test-components.mts --catalog
node scripts/test-components.mts --list --for group-runner
node scripts/test-components.mts --for group-runner
```

Rust components own a standalone `Cargo.toml` and tracked `Cargo.lock`. Use an installed stable Rust toolchain. `node scripts/ci/run.mts --list --base "$base"` lists affected crates alongside Node checks. Rust changes follow local path dependencies to callers. An unknown local edge widens the Rust selection. Ordinary Node, Markdown and shell edits need no Cargo. CI tests all features with a frozen lock and an empty cache, then packs and builds each independent crate offline. Path-dependent crate packaging needs separate release evidence. Never run incoming code to review its package.

Use `.test.ts` or `.test.mts` for Node cases. A component's `test/` directory also accepts `.spec.ts` and `.spec.mts` with the same Node test interface. A browser driver needs its own explicit setup.

The first two commands only read filenames, registrations and imports. The catalog lists direct examples under each component they import. The third runs Runner's tests and the Work Claims example that uses Runner. Change the directory name to test another component. Folders containing only plans have no runnable cases.

For a single scenario use `node --test components/work-claims/features.test.mts`. Read the inputs and assertions in that file. Focused selection follows one level of direct relative TypeScript and JavaScript imports. It includes consumers that import a producer in their source. For changes that cross owners or read data files, use the CI selection below. The focused command prints the cases and a summary. A skip stays unverified. Only the [full suite](CONTRIBUTING.md#measure-a-change) produces timing evidence for comparison.

If Node reports only a file name or omits case totals, the run is unverified. For a trusted local diagnostic, try `node --test --test-isolation=none components/message-delivery/*.test.*` with the affected test paths. Confirm named cases ran. Repeat the isolated suite with child processes available before reporting suite success. Never use this workaround on incoming PR code.

## Check the changed components

In a trusted, clean checkout compare a committed head to its base. Install the reviewed CI tools once outside the repository. A component install never requires them.

```bash
tools=$(mktemp -d)
cp .github/ci/package{,-lock}.json "$tools/"
(cd "$tools" && npm ci --ignore-scripts --no-fund --no-audit)
export PATH="$tools/node_modules/.bin:$PATH"
export AIUR_TYPESCRIPT="$tools/node_modules/typescript/lib/typescript.js"
base=$(git merge-base HEAD origin/v1)
node scripts/ci/run.mts --list --base "$base"
AIUR_PREPARE_WIRE=1 node scripts/ci/run.mts --base "$base"
```

| Change | Selected work |
| --- | --- |
| One test or an unchanged move inside its package | That case file and its type imports |
| Removed component test | Remaining tests in that package. Removing the last case requires review. |
| Component source | Affected callers and system tests across owners, public declarations, types, owner model and relevant handoffs |
| Library or manifest | Pack affected libraries and exercise installed callers. Shared packaging tools check every package. |
| [Rust wire check](checks/shared-contracts-rust/reader.rs), its manifest, lock, [original bytes](components/shared-contracts/fixtures/versions.json), [BO-04](docs/formal/BO-04.mts) or the [Node consumer](components/shared-contracts/test/outside-consumer.mts) and its test | Run both readers and BO-04. Neither reader adds a runtime dependency. |
| Model or helper | That model, its types, the inventory and any test that reads the changed file |
| Documentation | Links, relevant project checks and readers of the changed guide |
| [API index](docs/api.md) | Check the saved output when the index or its generator changes. An index-only edit runs the generator and selector checks. A generator test alone builds no packages. |
| Existing [selector test](scripts/ci/plan.test.mts) | Run and type-check the selector test. Other edits retain their normal scope. |
| Shared CI logic, adding or removing the selector test, or unknown scope | All test suites. Check the saved API index only if it or its generator changed. |
| Missing base or explicit `node scripts/ci/run.mts --all` | All test suites and the saved API index. |

The selector checks its declared readers and fixtures on every run. If a test moves, update its paths and restore any affected coverage in the same change. Removing a repository check runs all suites. Keep at least one test with a component that already has tests. A narrow result covers the selected changes only. Repair a failing base or audit it explicitly before relying on the whole branch.

The workflow compares the tested PR merge to its first parent. A merge group uses its base. A push uses the previous branch tip. It checks both revisions for removed and moved inputs. The log lists the changed files and selection. A focused run cannot establish a full-suite timing result.

**Jobs of a hosted run**

`V1 selection` makes the selection and runs no check. The other jobs make the same selection again and stop if it differs. Contributors set nothing.

| Selection | What follows |
| --- | --- |
| Focused | `V1 verification` does all of it |
| Full | `V1 full run, part A`, `part B` and `part C` at the same time. Then `V1 verification` checks that all three finished |

- **Only `V1 verification` is the result.** It fails if another job failed, was cancelled, is missing, or proves another commit, selection or attempt. A green `V1 selection` alone says nothing. V1 has no result yet while the last job is missing.
- **After a failed test**, use **Re-run all jobs**, also for a focused change. **Re-run failed jobs** stays red, because an older success never counts. The one exception is an outside change that was held before checkout. Nothing has run there yet, so both buttons start every job.
- **If the base is unavailable in every job**, all checks and the API index run, divided into the same three parts. Every current check then runs, but nothing is compared with the base. If a component's last test or a package manifest is removed, or a public entry changes without a package migration, no comparison reports it. Missing, inconsistent, partial or stale evidence still fails `V1 verification`, and so does a base that only some jobs could read.
- **A new kind of check** needs its part in [groups.mts](scripts/ci/groups.mts). Without one a full run stops. It also stops if a test file on disk is in no part, or in two.
- **A hosted full run is divided, so it gives no full-suite timing result.** Run `node scripts/test-components.mts` for one.

To see one part on your machine, use `node scripts/ci/run.mts --list --group part_a --base "$base"`.

Declare files read by subprocesses, computed imports, directory scans and fixtures in [inputs.mts](scripts/ci/inputs.mts). Add a positive case and an unrelated negative case to [the selector tests](scripts/ci/plan.test.mts). Include a removal case for a new boundary.

### Check the Rust reader

For the standalone Node check, set `AIUR_TYPESCRIPT` as above and run `node --test components/shared-contracts/test/outside-consumer.test.mts`. It builds the local archive and two data-only example packages. The outside process gets read access to that installation with an empty executable search path. It needs no Rust tools. A packer change selects this consumer alongside the package checks.

When `wire` is true, use stable Cargo and rustc on `PATH`. With rustup, first run `export PATH="$(dirname "$(rustup which --toolchain stable cargo)"):$PATH"`. A missing reader or an ignored comparison fails the check.

- **Prepare and run** with `AIUR_PREPARE_WIRE=1`. CI checks the two file digests, fetches locked dependencies into an empty temporary home and runs `cargo test --frozen` on a copy of the original inputs. Cargo’s offline flag leaves build scripts free to use the network. Review the locked crates and their build scripts before changing the [pinned digests](scripts/ci/wire.mts).
- **Reuse downloaded files** by omitting that flag and setting `AIUR_WIRE_HOME` to an absolute, dedicated Cargo home previously populated from this reviewed lock by a trusted build. Only the registry archives and index are copied. Both paths check the complete set of 11 archive hashes against the lock before running tests. Keep temporary storage outside projects with Cargo settings. Use the same environment for `--all`.

This checks Rust against known outcomes. Agreement with a separately installed Node consumer needs its own run.

## Choose a boundary

| Start here | Observe | Challenge |
| --- | --- | --- |
| [Runner](components/group-runner/examples/README.md) | Install locally, start a child and recover its report | Lose the caller or alter the output |
| [Claims](components/work-claims/features.test.mts) | Follow a real reservation through a worker handoff | Expire the lease while a helper is still running |
| [Workspaces](components/workspace-manager/features.test.mts) | Pin a borrowed checkout and restrict the worker | Preserve local changes on refusal |
| [Skills](components/group-skills/features.test.mts) | Discover and stage one guide | Change its content after selection |
| [Intake](components/group-intake/features.test.mts) | Extend reviewed work | Replace its tracker revision |
| [Build order](components/group-build-order/features.test.mts) | Recompute the filed graph | Withhold a prerequisite |
| [Tickets](components/group-tickets/features.test.mts) | Turn a trusted label into a grant | Supply lookalike text or a foreign label |
| [Landing pressure](components/group-scheduler/features.test.mts) | Trace [capacity, intake and pacing](docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/LANDING.md#decide-intake) | Let a checked PR land with no CI allocation, then restore capacity |
| [Requests](components/request/features.test.mts) | Resume a step on approval | Replay an obsolete answer |
| [Messages](components/message-delivery/features.test.mts) | Route an actual request ID with fixture listener settings | Mute a delivery or queue it |
| [GitHub access](components/github-access/features.test.mts) | Use a shared snapshot | Simulate a rate limit on an independent read |
| [Merge queue](components/merge-queue/features.test.mts) | Evaluate review and main health before splitting a batch | Change the head or lose a page |
| [Code health](components/group-code-health/features.test.mts) | Follow a moved module | Remove the destination owner |
| [Telemetry](components/group-telemetry/features.test.mts) | Measure a delivery once across two copies | Dispute the same revision in either order |
| [Analytics](components/group-delivery/features.test.mts) | Compare actual runner timing and coverage | Omit a result or change the selection |
| [Usage](components/group-usage/features.test.mts) | Send observed totals to Analytics | Distinguish zero from missing usage |
| [Profiled worker](components/group-runner/test/profile.test.mts) | Resolve the active role and required guide files for one turn | Evict Verify during an optional read |
| [Worker handoff](components/group-runner/test/handoff.test.mts) | Deliver a real code role, ticket and Verify guide | Substitute a receipt from an older step |
| [Verify](components/verify/test/segment.test.ts) | Compare a speech commit with eight independent rows | Let a rival segment replace an open preview |
| [Contracts](components/shared-contracts/features.test.mts) | Grade a transcript result against its required cases | Require live evidence from a fixture |
| [Donate](components/donate/) | Run registered offline checks with `--for donate` | Reject stale allowance and unauthorized review input |

For landing pressure, use the original packets with Verify.
[Analytics #9184](docs/research/2026-12-15-aiur-v1-component-review/implementation/tickets/V1-33-A.md) measures capacity (#9787).
[Tickets #9092](docs/research/2026-12-15-aiur-v1-component-review/implementation/tickets/V1-09-A.md) assesses intake (#9788).
[Scheduler #9173](docs/research/2026-12-15-aiur-v1-component-review/implementation/tickets/V1-30-B.md) previews starts (#9794, #9802).
Run `node --test components/group-scheduler/features.test.mts` for the handoff with simulated inputs.
The component models cover narrower rules. The Landing model follows one PR. Fleet pacing remains unproven.

## Check a package

Each implemented TypeScript library owns its `package.json`. Public component names group related capabilities. Install boundaries follow the caller. For example, [Request's service](components/request/request-service/package.json) and [its widget](components/request/request-widget/package.json) ship separately. Private `@aiur/*` names at `0.0.0-local` are for offline testing. They do not imply a registry release. Keep standalone guides, design files and repository scripts on their own delivery paths.

Use Node 24.2 or later in the 24 series, its npm and the [isolated check tools](#check-the-changed-components) above. The packer writes JavaScript, public declarations, selected styles and attribution into a new directory. Use the tarball for installation. The source folder has no prebuilt output.

```bash
node scripts/packages/check.mts verify
node scripts/packages/check.mts group-runner work-claims
out=$(mktemp -d)
node scripts/packages/pack.mts "$out" verify
caller=$(mktemp -d)
(
  cd "$caller" || exit 1
  printf '%s\n' '{"private":true,"type":"module"}' > package.json
  npm install --offline --ignore-scripts --no-fund --no-audit "$out"/*.tgz
  node --input-type=module -e "import { readProofs } from '@aiur/verify/page'; console.log(typeof readProofs)"
)
```

| Job | Required install |
| --- | --- |
| Read a saved proof | `verify` alone. Import `@aiur/verify/page.css` separately for styling. |
| Check evidence or run a decision table | Pack `verify group-testing` together. Missing Tests disables evaluation. A damaged install is a different fault. |
| Open a Runner session | `group-runner` alone. Add `group-discovery group-skills` for profile loading. |
| Measure delivery | `group-delivery` alone. Add `group-telemetry` for check observations. |
| Read a run snapshot | Packing `run-snapshots` includes Telemetry because the declaration uses its scope type. Install both tarballs. |

An installed import must type-check with ES2024 alone by default. For an entry that uses platform types, add `"aiurTypes": { "./dialog": "web" }` to its package manifest. Use `node` for Node declarations such as SQLite and declare the optional `@types/node` peer. Use `web+node` for APIs such as Fetch that both platforms provide. This checks the entry twice, once per platform. It installs no extra runtime dependencies. Stylesheets have no type profile.

Every new import must work with just the package and its required dependencies. For an integration, declare only the optional Aiur peers that entry needs, such as `"aiurPeers": { "./checks": ["@aiur/group-telemetry"] }`. Keep versions in `peerDependencies` and mark each peer optional in `peerDependenciesMeta`. A peer used only to build the source needs no entry here. CI checks both the import and its types in the smallest declared install and again with all peers. TypeScript can reuse the first copy of a declaration it sees. CI keeps installations with any package in common in separate compiler runs.

Local packages can add public entries. Removing or redirecting an existing entry requires a maintainer to update the caller and version checks first.

Register an ordinary cross-package test once by naming it `scripts/packages/cases/<name>.handoff.test.mjs`. Use a unique lowercase name starting with a letter. Digits and hyphens are allowed. Keep existing named cases and special installs such as missing or damaged peers in [the package tools](scripts/packages/index.mts).

Write one `test('description', ...)` with direct static imports from at least two public `@aiur/<owner>/<entry>` packages. Use `node:` for built-ins. CI installs each case offline with those packages, their required dependencies and the peers declared for the imported entries. Run one example from the V1 root.

| Command | What the check exercises |
| --- | --- |
| `node scripts/packages/check.mts cli group-build-order request-service shared-contracts` | [Follow a held ticket](scripts/packages/cases/operator.handoff.test.mjs) from the saved graph to a Request. Answer through the owner. Reopen the CLI and check both the decision and revoked access. |
| `node scripts/packages/check.mts project-setup group-skills configuration` | [Resume setup](scripts/packages/cases/setup.test.mjs) after losing a skill receipt. Preserve a newer edit and check the current limit before writing settings. |
| `node scripts/packages/check.mts group-build-order group-tickets group-scheduler` | [Preview placement](scripts/packages/cases/placement.test.mjs) with missing delivery evidence, an expired observation and a restarted host. |
| `node scripts/packages/check.mts event-journal repository-mirror` | [Replay a comment](scripts/packages/cases/replay.test.mjs) after losing the journal reply. Keep the cursor during a missing page and deliver the next edit once. |
| `node scripts/packages/check.mts group-queue group-runner group-tickets group-workflow` | [Resume one step](scripts/packages/cases/resume.test.mjs) from two callers. Respect a hold, admit the saved key once and keep the original deadline after a restart. |
| `node scripts/packages/check.mts merge-queue review-policy` | [Recover a queue entry](scripts/packages/cases/landing.test.mjs) after a lost reply. Reject stale approval and confirm only the tested tree. |

The command skips a handoff case if a package that it imports is neither named nor brought in by a named package, and still exits 0. To report a handoff case, require exit 0 and its own line, such as `handoff passed resume.test.mjs`. The number of typed consumers says nothing about a case.

The examples use temporary files or SQLite where needed. Permissions, host state, remote pages and worker outcomes are simulated. No worker launches. A matching file alone cannot confirm skill ownership.

For a nested package use `node scripts/packages/check.mts request-widget` for the installed entry or `node --test components/request/request-widget/card.test.ts` for its source. The broader `--for request` includes both the service and widget.

Run `node scripts/packages/check.mts --all` to audit all libraries. It installs each package in a fresh npm project, checks the exact files and lock, then imports the public entries and checks their declarations. The Verify reader and evaluator also run against the same tarballs in pnpm and Yarn Classic, with working, missing and damaged peers. [Named caller tests](scripts/packages/cases) cover access, stale evidence, reconnect and admission. They do not demonstrate live provider access or browser rendering.

Keep the [synthetic fixture](components/group-testing/test/consumer.test.ts) for the test harness itself. For delivery, exercise the [owner’s smallest job](docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/INDEPENDENT.md) and report [installation, types, emitted files and effects](docs/research/2026-12-26-component-packaging/README.md#what-a-clean-consumer-must-establish) separately.

### Reproduce a private handoff

Name the owners explicitly in `pack.mts`. Each compiles separately so adding Tracker cannot reorder Build Order's declaration unions. Required dependencies join the output automatically. Name optional peers only for entries that use them. The imported CI packer and `--all` batch their compiler inputs. A passing check on those archives covers only their exact digests.

Use the approved clean V1 commit and [isolated tools](#check-the-changed-components). Pin the full commit, platform, Node and npm versions, `.github/ci/package-lock.json`, selected entries and complete artifact list in the handoff manifest. One Linux recipe uses Node 24.22.3, npm 11.19.1, TypeScript 5.9.3 and `@types/node` 24.10.0. Record the packer's filename, size and SHA-512 integrity for every tarball. All builds share `0.0.0-local`. Keep these private and offline.

Use the original npm entry beside Node in the private toolchain. The packer limits `PATH` to that directory, so a version manager's wrapper that calls Bash can fail. Check it first. Set `reviewed` to the approved commit and `integrities` to a separately approved JSON map of exact filenames to `sha512-…` values for the pair.

```bash
set -eu
test "$(git rev-parse HEAD)" = "$reviewed"
test -z "$(git status --porcelain --ignored)"
bin=$(node -p 'require("node:path").dirname(process.execPath)')
test "$("$bin/node" --version)" = v24.22.3
test "$(PATH="$bin" "$bin/npm" --version)" = 11.19.1
solo=$(mktemp -d)
pair=$(mktemp -d)
(umask 022 && node scripts/packages/pack.mts "$solo" group-build-order)
(umask 077 && node scripts/packages/pack.mts "$pair" group-tracker group-build-order)
cmp "$solo/aiur-group-build-order-0.0.0-local.tgz" "$pair/aiur-group-build-order-0.0.0-local.tgz"
node --input-type=module - "$pair" "$integrities" <<'JS'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { lstatSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
const [, , dir, manifest] = process.argv
const expected = JSON.parse(readFileSync(manifest, 'utf8'))
const names = ['aiur-group-build-order-0.0.0-local.tgz', 'aiur-group-tracker-0.0.0-local.tgz']
assert.deepEqual(Object.keys(expected).sort(), names)
assert.deepEqual(readdirSync(dir).sort(), names)
for (const [name, integrity] of Object.entries(expected)) {
  const file = join(dir, name)
  assert(lstatSync(file).isFile())
  assert.equal('sha512-' + createHash('sha512').update(readFileSync(file)).digest('base64'), integrity)
}
JS
reference=$(mktemp -d)
for owner in group-build-order group-tracker; do
  mkdir "$reference/$owner"
  tar -xzf "$pair/aiur-$owner-0.0.0-local.tgz" -C "$reference/$owner"
done
```

Stop on any mismatch. Keep tarballs outside source control and never publish them. In a clean host project, pass both verified local paths to `"$bin/npm" install --offline --ignore-scripts --no-fund --no-audit`. For pnpm, set `host_pnpm` to the absolute path of the host's approved CLI script. The build tools put pnpm 11 first on `PATH`. Require `test "$(node "$host_pnpm" --version)" = 10.33.0` and use `node "$host_pnpm" add --offline --ignore-scripts` with both paths.

For either manager, compare the host lockfile's integrity entries with the approved digests. Before running the caller, set `host` to the installed project root and compare both package trees with the private copies above. Resolve pnpm's package link once. GNU diff catches changed bytes, missing or extra files and nested links.

```bash
set -eu
modules=$(realpath -e -- "$host/node_modules")
for owner in group-build-order group-tracker; do
  installed=$(realpath -e -- "$modules/@aiur/$owner")
  [[ -d "$installed" && "$installed" == "$modules"/* ]]
  diff --no-dereference -qr -- "$reference/$owner/package" "$installed"
done
```

If the host requires vendoring, review the complete unpacked files against the independently verified archives. Retain the source commit, a manifest of every file path and digest, package metadata, license and notices. Keep every file unmodified.

Replay the [installed caller](scripts/packages/cases/creator-order.handoff.test.mjs) including denial and rollback on those bytes. Update or restore the entire set together, including the matching manifest and lockfile. Repeat the byte checks and caller before enabling the new or restored version.

### Keep source and installation claims separate

- A new ticket can add code before it has an installable entry. The job lists it under `unpacked` and still runs the source, type, test and model checks. Keep the owner manifest with a maintainer when the ticket allows only source and test.
- Removing a manifest or its files while the shipped source remains fails CI. An existing public entry cannot depend on a file missing from the pack. A full `node scripts/ci/run.mts --all` audit refuses outstanding packaging gaps.
- TypeScript callers of the SQLite entries need `@types/node` 24. Packages exposing SQLite types declare this optional type peer and a Node engine minimum. Other packages are checked without those types.
- Use `--offline` and the complete set of local tarballs. Never look up a private placeholder on a registry. Confirm scope ownership and release names before publication.

## Add a case

1. Start with a direct unit test for the decision. Show a valid input and the smallest counterexample.
2. Stay inside the issue's allowed files. For a Donate task limited to one source and its test, include the scenario in that test. Leave wider coverage to the maintainer. Otherwise put the executable feature in the component that drives it. For a handoff, feed the actual producer output to the consumer in `components/<slug>/features.test.mts`. Import shared operations directly from `../<producer>/…` so both focused runs find the case. Keep one copy.
3. Assert the observable effect and the refusal or recovery. Inspect files, records or messages where the caller receives them. Identify every simulated boundary. Isolate temporary state and clean it up on failure too.
4. Use a separate, explicitly selected script for a real account, peer or service. Document permissions, time and spend limits, cleanup and the evidence required. Stay offline by default. Missing authorization or an unavailable service leaves the claim unverified. Never include credentials, private messages or host paths in PR evidence.
5. Record the [result and gap](CONTRIBUTING.md#show-what-the-change-establishes). A scenario exercises one path. A formal claim needs its own model or proof and a check that the implementation follows it.

The [Runner peer example](components/group-runner/examples/README.md#one-answer-from-a-peer) requires an authorized person to relay one answer. That answers a different question from [provider recovery and cancellation](https://github.com/aiur-team/aiur/issues/9064).
