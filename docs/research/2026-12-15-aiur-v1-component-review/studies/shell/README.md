# When should Aiur use a shell?

**17 December update.** [Bash is a V1 implementation language](selection.md). The new review covers all 78 proposals and supersedes the original language restriction below.

**16 December 2026 · Original recommendation.** Let a developer or a skill call the existing command directly for a single local operation. Keep proven Unix adapters. Use TypeScript where several clients need the same decision or structured response. Reach for Rust where the owner needs native control of processes, files or resources.

The first opportunity to remove work is [BO-26 Workspace Manager](../round-1-run.md#bo-26). On the supervised path, a detached Git worktree and a revision check can replace the proposed checkout implementation. A second opportunity is [BO-65 Session Launcher](../../area-04.md#bo-65) for an operator who already has a terminal multiplexer.

## How much is Bash?

[Measurements](counts.json) · [Reproduction and limitations](METHODS.md) · [Exact revisions](pins.json) · [Offline worktree test](worktree.md) · [Launcher timings](launch.md)

Every percentage uses physical source lines in the same selected languages, including tests, comments and blanks. **Bash** counts files with a first-line Bash interpreter. **All shell** includes other Unix shells and fragments whose interpreter is unspecified. **Outside checks** recalculates the Bash share after removing likely test, CI and hook paths from both numerator and denominator. It still includes setup and development tooling.

| Snapshot | Bash files | Bash lines | Source lines | Bash | All shell | Bash outside checks |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| [Aiur](https://github.com/aiur-team/aiur/tree/357f7724c1eb47319ac595c15ae6373b71350ed7) | 150 | 17,598 | 1,302,131 | 1.35% | 2.75% | 1.81% |
| [gstack](https://github.com/garrytan/gstack/tree/6bcda130f10340fa84911fddfbcbe4474f95b8df) | 146 | 50,446 | 1,141,367 | 4.42% | 5.06% | 11.76% |
| [Symphony](https://github.com/openai/symphony/tree/be10a1b79df723d6d7612b5651c8522704dafb2e) | 1 | 16 | 29,142 | 0.05% | 0.10% | 0.12% |
| [Gas Town](https://github.com/gastownhall/gastown/tree/94cc82289d2ead275a62e1db4ef1d4ada4a1f98e) | 41 | 7,585 | 487,589 | 1.56% | 1.56% | 1.64% |
| [Gas City](https://github.com/gastownhall/gascity/tree/7b8fe12c52201372714904511380f9d423a01ca2) | 137 | 34,494 | 3,228,036 | 1.07% | 1.57% | 2.12% |
| [Beads](https://github.com/gastownhall/beads/tree/4c21ddec803fe9c9c36e23d4605b0eade98af753) | 126 | 20,095 | 1,459,597 | 1.38% | 1.41% | 1.95% |
| [Paperclip](https://github.com/paperclipai/paperclip/tree/88826b5bbc3239ab92defdacacbc62fbf8f36e8d) | 58 | 12,369 | 4,181,163 | 0.30% | 0.30% | 0.41% |
| [Agent Orchestrator](https://github.com/OrchestratorInc/agent-orchestrator/tree/221a00dd1616086fd4ef5ae3b8bb73ae05b8d222) | 17 | 2,781 | 2,326,771 | 0.12% | 0.17% | 0.11% |
| [LoopForge](https://github.com/Tencent/LoopForge/tree/d648d89a97225a319d6bc458a2bf252781ef7201) | 41 | 4,539 | 785,511 | 0.58% | 0.61% | 0.78% |
| [SuperPlane](https://github.com/superplanehq/superplane/tree/2ea160fdcf5f46808481cdcb7bc12c16e962dff8) | 131 | 11,948 | 1,771,190 | 0.67% | 0.70% | 0.80% |
| [Superpowers (skills)](https://github.com/obra/superpowers/tree/522986dabe61efd8bee711a6ffe30df679cf6195) | 60 | 11,946 | 18,367 | 65.04% | 65.86% | 55.29% |

The first four match the feature comparison. Gas City and Beads are separate architectural references. Four more projects test how far the pattern generalizes. Superpowers is a skill library and a useful warning about denominators. Its instructions live mostly in Markdown, which this code count excludes. Of its 11,946 Bash lines, 9,323 are under likely check paths. Its [workspace helper](https://github.com/obra/superpowers/blob/522986dabe61efd8bee711a6ffe30df679cf6195/skills/subagent-driven-development/scripts/sdd-workspace#L1-L12) organizes per-plan artifacts.

An independent Git search agreed on the declared Bash filenames in ten trees. LoopForge added three matches in coverage output and vendored dependencies, all explicitly excluded. Counting identical source blobs once changes no project's declared Bash share by more than 0.04 percentage points at the precision shown. No peer scripts were executed.

## What a user actually runs

| Project | Evidence and implication |
| --- | --- |
| gstack | The [review skill](https://github.com/garrytan/gstack/blob/6bcda130f10340fa84911fddfbcbe4474f95b8df/review/SKILL.md#L46-L60) invokes [Bash startup](https://github.com/garrytan/gstack/blob/6bcda130f10340fa84911fddfbcbe4474f95b8df/bin/gstack-skill-start#L1-L8). Of the 146 Bash files, 102 lack a .sh or .bash suffix. The [installer](https://github.com/garrytan/gstack/blob/6bcda130f10340fa84911fddfbcbe4474f95b8df/setup#L1-L12) alone spans 6,390 lines. [Crew](https://github.com/garrytan/gstack/blob/6bcda130f10340fa84911fddfbcbe4474f95b8df/crew/bin/gstack-crew#L1-L24) uses Bun. The [Bash lease](https://github.com/garrytan/gstack/blob/6bcda130f10340fa84911fddfbcbe4474f95b8df/bin/gstack-lease#L1-L16) protects shared installation updates, a different guarantee from exclusive publication of work. |
| Symphony | The only declared Bash file is [worktree setup](https://github.com/openai/symphony/blob/be10a1b79df723d6d7612b5651c8522704dafb2e/.codex/worktree_init.sh#L1-L16). The [Elixir launcher](https://github.com/openai/symphony/blob/be10a1b79df723d6d7612b5651c8522704dafb2e/elixir/lib/symphony_elixir/codex/app_server.ex#L192-L211) explicitly looks up Bash and invokes it with -lc. [Workspace hooks](https://github.com/openai/symphony/blob/be10a1b79df723d6d7612b5651c8522704dafb2e/elixir/lib/symphony_elixir/workspace.ex#L397-L417) use sh. A tiny Bash line count can hide a hard runtime requirement. |
| Gas Town | The [Go binary embeds wrappers](https://github.com/gastownhall/gastown/blob/94cc82289d2ead275a62e1db4ef1d4ada4a1f98e/internal/wrappers/wrappers.go#L13-L35). [gt-codex](https://github.com/gastownhall/gastown/blob/94cc82289d2ead275a62e1db4ef1d4ada4a1f98e/internal/wrappers/scripts/gt-codex#L1-L18) primes a session then replaces itself with the underlying command. This fits optional local session setup. |
| Gas City | The [embedded core pack](https://github.com/gastownhall/gascity/blob/7b8fe12c52201372714904511380f9d423a01ca2/internal/bootstrap/packs/core/embed.go#L1-L13) contains 16 Bash files with 6,404 lines. [Nudge on route](https://github.com/gastownhall/gascity/blob/7b8fe12c52201372714904511380f9d423a01ca2/internal/bootstrap/packs/core/orders/nudge-on-route.toml#L1-L14) is event-driven. A [scheduled order](https://github.com/gastownhall/gascity/blob/7b8fe12c52201372714904511380f9d423a01ca2/internal/bootstrap/packs/core/orders/reaper.toml#L1-L11) invokes a [1,726-line reaper](https://github.com/gastownhall/gascity/blob/7b8fe12c52201372714904511380f9d423a01ca2/internal/bootstrap/packs/core/assets/scripts/reaper.sh#L1-L12). These are real operations. Borrow the replaceable command boundary. Keep the cost of retries and ownership visible. |
| Beads | [Installation](https://github.com/gastownhall/beads/blob/4c21ddec803fe9c9c36e23d4605b0eade98af753/scripts/install.sh#L1-L8) uses Bash. [Go templates](https://github.com/gastownhall/beads/blob/4c21ddec803fe9c9c36e23d4605b0eade98af753/cmd/bd/setup/mux.go#L18-L44) also generate optional Bash hooks that the file count misses. The [npm entry](https://github.com/gastownhall/beads/blob/4c21ddec803fe9c9c36e23d4605b0eade98af753/npm-package/bin/bd.js#L26-L38) delegates to a packaged binary. |
| Other examples | [Paperclip artifact upload](https://github.com/paperclipai/paperclip/blob/88826b5bbc3239ab92defdacacbc62fbf8f36e8d/skills/paperclip/scripts/paperclip-upload-artifact.sh#L1-L15), [Orchestrator macOS checks](https://github.com/OrchestratorInc/agent-orchestrator/blob/221a00dd1616086fd4ef5ae3b8bb73ae05b8d222/frontend/scripts/verify-mac-artifact.sh#L1-L11), [LoopForge CLI binding](https://github.com/Tencent/LoopForge/blob/d648d89a97225a319d6bc458a2bf252781ef7201/deploy/bind-cli.sh#L1-L11) and [SuperPlane container startup](https://github.com/superplanehq/superplane/blob/2ea160fdcf5f46808481cdcb7bc12c16e962dff8/docker-entrypoint.sh#L1-L14) show how shell concentrates around the host environment. |

## What the Aiur number hides

The [Node launcher](https://github.com/aiur-team/aiur/blob/357f7724c1eb47319ac595c15ae6373b71350ed7/packaging/npm/aiur-cli/bin/aiur.js#L258-L285) calls the [Bash engine](https://github.com/aiur-team/aiur/blob/357f7724c1eb47319ac595c15ae6373b71350ed7/packaging/npm/aiur-cli/libexec/aiur-engine.sh#L59-L71). Under its libexec directory there are 54 .sh files with 10,272 lines. **52 of them, totaling 9,663 lines, have no first-line interpreter.** They already count toward all shell. Do not count them twice.

Counting these fragments as Bash alongside the explicitly declared files would raise Aiur's share from 1.35% to 2.09%. The same inference has not been applied to other projects. Trace the actual caller before choosing a language. The existing launcher also owns [locks and liveness](https://github.com/aiur-team/aiur/blob/357f7724c1eb47319ac595c15ae6373b71350ed7/packaging/npm/aiur-cli/libexec/engine/run.sh#L69-L99) and a [control watchdog](https://github.com/aiur-team/aiur/blob/357f7724c1eb47319ac595c15ae6373b71350ed7/packaging/npm/aiur-cli/libexec/engine/control.sh#L229-L266). These responsibilities make it hard to replace and test.

The [project rule](https://github.com/aiur-team/aiur/blob/357f7724c1eb47319ac595c15ae6373b71350ed7/CONTRIBUTING.md#L36-L44) keeps new features in Rust or TypeScript. This study recommends native command recipes, skill instructions and retention of useful adapters under that rule. The [updated V1 decision](https://github.com/aiur-team/aiur/blob/main/docs/research/product-decisions.md#allow-bash-components-in-v1) now permits standalone Bash commands.

## Component decisions

| Responsibility | Smallest useful path | Where to stop using shell |
| --- | --- | --- |
| BO-26 Workspace Manager | Direct Git for one local detached checkout, then verify the exact SHA. The [offline experiment](worktree.md) preserved interrupted work. | A clean checkout might belong to someone else. Require a typed ownership record before unattended reuse or removal. Isolation is a separate BO-13 responsibility. |
| BO-65 Session Launcher | A skill can offer an existing session via a native attach command. Keep the host's terminal optional. | Automatic restart, duplicate launch prevention, process trees and exit recovery belong to BO-01. Prefer native sessions and use Rust for a missing OS guarantee. |
| BO-43 Release Automation and BO-77 Component Tests | Keep the [existing workflow step](https://github.com/aiur-team/aiur/blob/357f7724c1eb47319ac595c15ae6373b71350ed7/.github/workflows/release-npm.yml#L104-L110) and [small Node handoff](https://github.com/aiur-team/aiur/blob/357f7724c1eb47319ac595c15ae6373b71350ed7/packaging/scripts/release-npm/resolve-channel.sh#L1-L14). Let a local smoke recipe call a package's own tests. | Versions, authorization, release identity, artifact verification and retries need one tested owner. A successful script exit cannot certify delivery. |
| BO-02 GitHub Access | Reuse the [existing POSIX sh and Python path](https://github.com/aiur-team/aiur/blob/357f7724c1eb47319ac595c15ae6373b71350ed7/packages/gh-access/README.md#L1-L12) for current users. One direct read needs no new Rust CLI. | Keep admission, stale-read prevention and shared quotas inside the broker. Race a blocked read against invalidation before extracting a cache. |
| BO-61 Experiment Statistics | Keep the [six-line Bash entry point](https://github.com/aiur-team/aiur/blob/357f7724c1eb47319ac595c15ae6373b71350ed7/analytics/experiment-stats#L1-L6) that forwards to the existing calculator. | Token accounting, missing measurements and statistical decisions need tested code. Preserve the same results on frozen data before replacing it. |
| BO-54 Project Setup, BO-64 Host Actions | A repository can document a local setup or validation command. Allow an operator to invoke it from the shell they already use. | Shared defaults, policy, typed inputs, remote receipts and reconciliation require the owning component. Prefer TS for the portable client. |
| BO-03 Work Claims, BO-09 Ticket Handling, BO-15 Request, BO-25 Spend Limits, BO-30 Scheduler | Give the shell a read or invocation role only. | Keep authorization, revisions, reservations, replay and concurrent writes with one authority. The [offline publication race](../../audit/lease-race.md) explains why a read followed by an unconditional write fails regardless of programming language. |

These are choices within [existing proposals](../../audit/REPORT.md). The research changes no readiness rating, package commitment or implementation budget.

## When would this recommendation change?

In [120 matched local blocks](launch.md), a precompiled Rust forwarder saved a median 0.30 ms versus Bash. The fastest median came from calling Git directly. That comparison measures launching a subprocess. It supplies no evidence about agent throughput or the cost of parsing many records. A supervisor already running Node should generally invoke a child directly instead of starting another interpreter.

A shell solution has a real advantage when an operator can understand and rerun the complete local action, the owner already validates inputs and output, and the required tools exist on every promised host. Prefer portable sh where it suffices. Require Bash explicitly for Bash-specific behavior. Check the [existing mapfile use](https://github.com/aiur-team/aiur/blob/357f7724c1eb47319ac595c15ae6373b71350ed7/packaging/npm/aiur-cli/libexec/engine/pre_pr.sh#L155-L164) before assuming compatibility with older macOS Bash.

Use a typed implementation once several callers need machine-readable failures, concurrent access, replay, billing or scoped decisions. Pick Rust for native resource control or measured compute cost. Distribute prebuilt native helpers through Node without requiring Cargo. The [current package targets](https://github.com/aiur-team/aiur/blob/357f7724c1eb47319ac595c15ae6373b71350ed7/packaging/npm/aiur-cli/package.json#L49-L62) cover Linux x64 and arm64 and Apple Silicon. Do not assume a shell exists on a native Windows host.

**Smallest follow-up.** On each promised host compare a direct skill recipe with a typed adapter for the same request. Include missing tools, spaces in paths, wrong revision, a lost reply and a clean borrowed checkout. Count setup failures, retries, manual repairs and request-to-verified-delivery time. Reject a path that touches another owner's work. Keep the recipe when it meets all requirements and the adapter adds no measured benefit.
