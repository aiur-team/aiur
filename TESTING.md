# Run a feature

Use a **trusted V1 checkout** with Node 24.2 or newer. Review other people's PRs under [SECURITY.md](SECURITY.md). Do not run their tests or setup instructions.

V1 CI selects [reference models](docs/formal/README.md) and handoffs affected by the change. Run selected models with `node checks/verify-models.mjs BO-03 Dispatch` or check one ticket with `node components/verify/tools/check.mts 9062`. Test its real caller separately.

```bash
node scripts/test-components.mts --catalog
node scripts/test-components.mts --list --for group-runner
node scripts/test-components.mts --for group-runner
```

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
node scripts/ci/run.mts --base "$base"
```

| Change | Selected work |
| --- | --- |
| One test | That case file and its type imports |
| Component source | Affected callers and system tests across owners, public declarations, types, owner model and relevant handoffs |
| Model or helper | That model, its types, the inventory and any test that reads the changed file |
| Documentation | Links, relevant project checks and readers of the changed guide |
| Shared CI, unknown scope or unavailable base | All checks. Request this explicitly with `node scripts/ci/run.mts --all`. |

The selector checks its declared readers and fixtures on every run. If a test moves, update its paths and restore any affected coverage in the same change. Removing a repository check runs a full audit. Keep at least one test with a component that already has tests. A narrow result covers the selected changes only. Repair a failing base or audit it explicitly before relying on the whole branch.

The workflow compares the tested PR merge to its first parent. A merge group uses its base. A push uses the previous branch tip. It checks both revisions for removed and moved inputs. The log lists the changed files and selection. A focused run cannot establish a full-suite timing result.

Declare files read by subprocesses, computed imports, directory scans and fixtures in [inputs.mts](scripts/ci/inputs.mts). Add a positive case and an unrelated negative case to [the selector tests](scripts/ci/plan.test.mts). Include a removal case for a new boundary.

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

## Check a package

For delivery, run the [owner’s smallest job](docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/INDEPENDENT.md) on a trusted pack outside the checkout. Supply only the declared inputs. Repeat with optional peers installed and removed. Include a broken peer. Help and unrelated work must remain usable.

Compare the [installation, types, emitted files and actual effects](docs/research/2026-12-26-component-packaging/README.md#what-a-clean-consumer-must-establish) separately. Start with `node --test components/group-testing/test/consumer.test.ts` for the offline fixture. Replace its synthetic package and checks with the owner’s real entry and expected behavior before citing release evidence. Keep unrelated tools out of the install. Missing required checks stay unverified.

## Add a case

1. Start with a direct unit test for the decision. Show a valid input and the smallest counterexample.
2. Stay inside the issue's allowed files. For a Donate task limited to one source and its test, include the scenario in that test. Leave wider coverage to the maintainer. Otherwise put the executable feature in the component that drives it. For a handoff, feed the actual producer output to the consumer in `components/<slug>/features.test.mts`. Import shared operations directly from `../<producer>/…` so both focused runs find the case. Keep one copy.
3. Assert the observable effect and the refusal or recovery. Inspect files, records or messages where the caller receives them. Identify every simulated boundary. Isolate temporary state and clean it up on failure too.
4. Use a separate, explicitly selected script for a real account, peer or service. Document permissions, time and spend limits, cleanup and the evidence required. Stay offline by default. Missing authorization or an unavailable service leaves the claim unverified. Never include credentials, private messages or host paths in PR evidence.
5. Record the [result and gap](CONTRIBUTING.md#show-what-the-change-establishes). A scenario exercises one path. A formal claim needs its own model or proof and a check that the implementation follows it.

The [Runner peer example](components/group-runner/examples/README.md#one-answer-from-a-peer) requires an authorized person to relay one answer. That answers a different question from [provider recovery and cancellation](https://github.com/aiur-team/aiur/issues/9064).
