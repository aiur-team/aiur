# Aiur module boundary audit

Aiur baseline `191c6493d1a7c4baebc673f34583414e4a0131b9` (2026-11-29).
The [language cutoff](../../CONTRIBUTING.md#language-cutoff) applies as new
features ship. This audit follows the capability groups in the
[component registry](../../components.json) and includes the packages and
external products a consumer can already use. At the audited revisions, no
tracked Cargo manifest surfaced in Aiur, Khala, Archon, or the
[Claude app server](https://github.com/aiur-team/aiur-claude/tree/95dd761b8ad3c14d96085f6f2f15f02f02fbd41b).

## What counts as an independent boundary

- **Import** means a fresh host can install and invoke the capability with its
  declared dependencies and supplied adapters. A same-app namespace, private
  workspace export, vendored copy, CLI or wire API is identified as such.
- **Test** identifies the smallest evidenced test environment. An ExUnit case
  that exercises one module still compiles the parent Mix project.
- **Replace** means an existing caller can switch behind an interface while
  preserving behavior, including state and recovery where applicable.
  “Adapter first” means the current seam needs the work described in that row.

Local links name implementation or test evidence. External source links pin
the observed revision. A test citation identifies existing coverage. The PR
records which of those checks this audit actually ran.

## Aiur daemon

[`src/mix.exs`](../../src/mix.exs) builds the daemon and Phoenix host as one
`:aiur` application. The
[child list](../../src/lib/aiur/application/children.ex) shows the registered
processes, named ETS tables, PubSub, and startup ordering. The
[project child list](../../src/lib/aiur/application/project_children.ex) scopes
some pollers by project inside that same application. All rows below lack a
standalone daemon-module import today. A package consumer could first exist
after the listed inputs, effects, or state ownership move behind a contract.

| Capability and boundary evidence | Smallest test seam today | Replacement verdict and blocker |
| --- | --- | --- |
| [Config, init and workflow](../../src/lib/aiur/config.ex) | [Schema validation fixtures](../../src/test/aiur/config/schema_test.exs) within Aiur | Adapter first. Separate parsing and validation from process env, workflow discovery, defaults, secret resolution and reload state. |
| [Kernel and supervision](../../src/lib/aiur/application/children.ex) | [Child order tests](../../src/test/aiur/application/children_order_test.exs) with explicit options | Last. Registered names, table lifetimes, restart order and boot-time config make the host the composition root. |
| [Orchestration and queue](../../src/lib/aiur/orchestrator.ex) | [Orchestrator cases](../../src/test/aiur/orchestrator) with test trackers and stores | Adapter first. Extract scheduling policy over a snapshot before moving dispatch, retry timers, leases or task ownership. |
| [PR lifecycle and build queue](../../src/lib/aiur/pr_lifecycle), [build queue](../../src/lib/aiur/build_queue.ex) | [CI poller verdict tests](../../src/test/aiur/events/github_ci_poller_required_verdict_test.exs) | Replace verdicts first. Polling and writes share tracker labels, approval state, current head/base and merge queue effects. |
| [PR body and test evidence](../../src/lib/aiur/pr_body_lint.ex) | [Mix task fixtures](../../src/test/mix/tasks/pr_body_check_test.exs) | Ready for a value-only adapter. Template, body, expected policy and head are inputs. The current lint calls the sibling evidence parser. |
| [Tracker](../../src/lib/aiur/tracker.ex), [GitHub access](../../src/lib/aiur/github/access.ex), [Linear](../../src/lib/aiur/linear), [webhooks](../../src/lib/aiur/webhooks.ex) | [Webhook and poll parity](../../src/test/aiur/events/github_webhook_equivalence_test.exs) and tracker doubles | Replace providers behind the tracker contract. Shared credential selection, budget, cache, receipts and delivery mode need explicit owners first. The separately packaged guard covers a narrower process boundary below. |
| [Workspace and sandbox](../../src/lib/aiur/workspace.ex), [sandbox implementation](../../src/lib/aiur/sandbox) | [Provisioner](../../src/test/aiur/workspace/provisioner_test.exs) and [ownership tests](../../src/test/aiur/workspace/ownership_test.exs) | Adapter first. Hooks, worktree paths, ownership records, host locks and cleanup belong to the workspace service. A launch policy can move before that service does. |
| [Agent runner and harness adapters](../../src/lib/aiur/agent_runner.ex), [backend behaviour](../../src/lib/aiur/coding_agent/backend.ex) | [Runner cases](../../src/test/aiur/agent_runner) with fake sessions | Replace a harness behind the existing backend behaviour. Moving the runner also requires session resume, port and process ownership, task supervision and transcript writes. |
| [Listener and delivery modes](../../src/lib/aiur/listener/spec.ex), [mode store](../../src/lib/aiur/listener/mode_store.ex) | [Spec fixture parity](../../src/test/aiur/listener/spec_test.exs) and [mode store tests](../../src/test/aiur/listener/mode_store_test.exs) | Replace wire codecs independently via the Khala spec. Mode state and fallback delivery still use the daemon registry, runtime configuration and agent targets. |
| [Event bus and telemetry](../../src/lib/aiur/events.ex), [telemetry supervisor](../../src/lib/aiur/run_telemetry) | [Exchange tests](../../src/test/aiur/events/exchange_test.exs) and [restart/rebind tests](../../src/test/aiur/events/exchange_restart_rebind_test.exs) | External consumption via event wire contracts. Adapter first for internal replacement because subscriber identity, ID floors, journal replay and ordering are shared. |
| [Commands, intent and Executor attention](../../src/lib/aiur/commands.ex), [decision store](../../src/lib/aiur/decision_store.ex), [intent](../../src/lib/aiur/intent) | [Authenticated real API path](../../src/test/aiur_web/controllers/commands_api_controller_real_path_test.exs) | Replace the renderer via scoped data. Keep answer authority, revisions, idempotency, persistence and dispatch in one backend owner. |
| [Conversation journals and resolution](../../src/lib/aiur/conversation), [host access](../../src/lib/aiur_web/conversation/access.ex) | [Conversation API controller cases](../../src/test/aiur_web/conversation_api_controller_test.exs) | Replace a view via the authenticated API. Resolver, journal registry, anchors and live events tie backend replacement to daemon supervision and durable cursors. |
| [Voice and provider integration](../../src/lib/aiur/voice.ex), [host config](../../src/lib/aiur/voice_converse/host/config.ex) | [Host tests](../../src/test/aiur/voice_converse) and standalone core tests below | Replace the core behind its ports and wire protocol. The Aiur host still owns auth, targets, provider credentials, context, and Command routing. |
| [Build orders, ticket context and history](../../src/lib/aiur/build_order/ticket_detail_coordinator.ex), [history provider](../../src/lib/aiur/build_order/ticket_history_provider.ex) | [Build Order controller](../../src/test/aiur_web/controllers/build_order_api_controller_test.exs) and [context presenter](../../src/test/aiur_web/build_order/ticket_context_presenter_test.exs) | Build Order rendering is already portable. Ticket detail needs a stable read contract over tracker facts, cached graph, activity, and closed-ticket history. |
| [Usage, projections and experiments](../../src/lib/aiur/usage_ledger.ex), [projections](../../src/lib/aiur/projections), [experiments](../../src/lib/aiur/experiments.ex) | [Accounting response tests](../../src/test/aiur_web/controllers/usage_accounting_api_controller_test.exs) | Move read models over explicit snapshots and clocks first. Ledger writers, provider meters, durable experiment records and freshness remain host-owned. |
| [Identity and multi-instance coordination](../../src/lib/aiur/identity.ex), [ownership](../../src/lib/aiur/ownership.ex), [gateway](../../src/lib/aiur/gateway) | [Gateway enrollment](../../src/test/aiur_web/controllers/gateway_enroll_controller_test.exs) and [lease tests](../../src/test/aiur/orchestrator/ownership_lease_optional_test.exs) | Adapter first. Preserve principal scope, lease fencing and heartbeat semantics across GitHub and PostgreSQL modes, including concurrent instances and restart. |
| [Push, signal and device server](../../src/lib/aiur/push), [Signal](../../src/lib/aiur/signal.ex), [Stream Deck channel](../../src/lib/aiur_web/streamdeck_channel.ex) | [Device Command channel cases](../../src/test/aiur_web/streamdeck_channel_commands_test.exs) | Replace delivery clients by wire contract. Pairing, device routing, receipts and policy depend on daemon credentials, PubSub and registered state. |
| [Dashboard, web kit and API shell](../../src/lib/aiur_web/router.ex), [kit](../../src/lib/aiur_web/kit.ex) | [Endpoint/controller and LiveView cases](../../src/test/aiur_web) | Replace one view at a time behind JSON and channel adapters. HEEx and LiveView depend on socket assigns, host auth, router, and daemon projections. Shared assets already have a separate package. |
| [Launcher, control CLI and TUI](../../packaging/npm/aiur-cli/libexec/aiur-engine.sh), [control CLI](../../src/lib/aiur/control_cli), [agent list](../../src/lib/aiur/agent_list) | [Engine command tests](../../src/test/aiur_engine_commands_test.exs) and [renderer cases](../../src/test/aiur/agent_list/renderer) | CLI is a process boundary. Replace rendering before changing tmux/process orchestration, release discovery, daemon RPC or the input loop. |
| [Skills and docs shell](../../src/lib/aiur/agent_skills.ex), [docs app](../../website/docs-app/package.json) | [Website workflow](../../.github/workflows/website.yml) and workspace tests | Docs site builds separately. Skill text can be distributed as files, but install, discovery and ticket routing run through workspace hooks and configuration. |

## Aiur packages and shipped tools

| Capability | Import and test evidence | Replacement verdict and blocker |
| --- | --- | --- |
| `@aiur/contracts` schemas, types and webhook example | Yes. The [tarball consumer](../../packages/aiur-contracts/scripts/check-package.mjs) compiles a type import and runs runtime, schema and webhook imports. The [manifest](../../packages/aiur-contracts/package.json) declares `standardwebhooks`. | Replace generator or implementation with fixture and schema parity. Keep export paths and versioned wire semantics. |
| `@aiur/commands` | Yes. A [clean consumer](#clean-consumer-probe) renders through the public export. The [minimal host](../../packages/aiur-commands/examples/host.mjs) demonstrates scoped API use. No runtime dependencies. | Renderer is replaceable. The host supplies scoped reads/answers and media access. |
| `@aiur/conversation` | Yes by tarball or pinned source. [OGM adapter tests][ogm-composer] exercise the vendored composer. A [clean consumer](#clean-consumer-probe) also loads a fixture through the current thread controller. | Composer and thread view are replaceable behind controllers and adapters. A consistent distribution pin and an OGM thread integration test are still needed. |
| `aiur-build-order` | Yes. The [tarball test](../../packages/aiur-build-order/scripts/check-package.mjs) parses and renders graph and review in a fresh host. The [manifest](../../packages/aiur-build-order/package.json) declares the style peer. | Replace renderer against the Build Order document, status and interaction contract. Data authority and writes stay with the host. |
| `aiur-style` | Yes. The [clean consumer test](../../packages/aiur-style/test/pack.test.mjs) resolves the tarball exports and loads JS with the declared React peer. | Use tokens, CSS and scripts independently. Preserve markup behavior when replacing styles and check the rendered consumers. |
| `voice_converse` | Yes at a Mix path boundary. The [local host](../../packages/elixir/voice_converse/examples/local_host/mix.exs) is built from an archived package subtree by [CI](../../.github/workflows/voice-converse-standalone.yml). | Replace provider adapters or the wire implementation independently. Preserve host callbacks, session events and transcript policy. Tagged sparse-git consumption is a separate proof. |
| `voice_transcribe` | Yes. [Aiur is a path consumer](../../src/mix.exs), and the [standalone workflow](../../.github/workflows/voice-transcribe-standalone.yml) tests without Aiur. | Replace STT behind the package API and provider options, including partial/final ordering and cancellation. |
| Push relay | Independently runnable Mix release, with [relay tests](../../packages/aiur-push-relay/test/relay_test.exs) using a fake provider. The consumer boundary is HTTP, documented in its [README](../../packages/aiur-push-relay/README.md). | Replace as a service once registration, deduplication, rate limits, credential handling and APNs/FCM results match. |
| GitHub access guard | Executable artifact. [Standalone test](../../packages/gh-access/test/standalone_test.sh) exercises the guard without a daemon. | Replace at the process interface with matching exit codes, broker protocol and attribution. In-daemon access stays a separate concern. |
| Newsletter | Source-runnable Python app with a [documented workflow](../../packages/newsletter/README.md) and [render tests](../../scripts/test-newsletter-render.py). No supported dependency API. | Replace offline rendering against captured inputs first. Collection needs injected state paths, telemetry, tracker and publishing adapters. |
| Stream Deck sidecar | [Private app](../../packages/streamdeck/package.json) with standalone Vitest and packaging tests. No library exports. | Replace by the gateway/channel and sidecar lifecycle contracts. Real device behavior depends on USB, audio and pairing. |
| Mobile and watch clients | [Private Expo app](../../packages/aiur-mobile/package.json) with Jest and prebuild checks. No reusable app export. | Replace screens or clients against wire and notification contracts. Native configuration, secure storage and OS entitlements are app responsibilities. |
| Nightly release tooling | [Private script package](../../packages/nightly-release/package.json) with Node tests. No supported imports. | Replace at script inputs and artifact outputs. Publishing requires platform tooling and deploy credentials. |
| npm CLI | [Launcher manifest](../../packaging/npm/aiur-cli/package.json) exposes an executable. [Engine tests](../../src/test/aiur_engine_commands_test.exs) exercise its control behavior. | Replace under the stable command/exit-code contract, including release lookup and compatibility with a running daemon. |

## Khala and Archon

Both have their own build and deployment. Aiur consumes Khala's listener
contract by a [vendored spec and integrity check](../../src/lib/aiur/listener/spec.ex).
Archon is consumed as a separate document tool and hosted publisher, as shown
in the [Archon quick start](../../website/docs-app/archon/quick-start.md).
Shared `aiur-style` is a UI dependency between products. Each product owns
its own runtime state.

| Capability | Import and test evidence | Replacement verdict and blocker |
| --- | --- | --- |
| Khala listener codecs | [Private workspace export][khala-listener], with [spec tests][khala-spec]. Aiur's Elixir consumer tests the vendored goldens. A standalone TS installation would need a distributable artifact, including the schema and fixtures it resolves. | Replace one codec behind versioned hook, wake, delivery and receipt fixtures. Preserve transport and carrier semantics. |
| Khala contracts and messaging | Private workspace imports from [contracts][khala-contracts] and [messaging][khala-messaging]. The [web composition test][khala-browser-test] exercises the room adapter in the workspace. Messaging depends on contracts and libsodium. | Replace via the room, channel and browser-device ports. Persisted crypto/device identity and history cursors need compatibility coverage. |
| Khala agent and harness delivery | [Private agent internals][khala-agent] with a shipped CLI and [package smoke][khala-agent-smoke]. [Wire compatibility tests][khala-wire] use frozen peers. | Replace harness adapters first. The agent owns local SQLite state, Matrix sessions and the wake lifecycle. Keep CLI and wire compatible across versions. |
| Khala control and web apps | [Workspace apps][khala-workspace], with [control tests][khala-control-test] and [web conversation browser coverage][khala-web-test]. App shells have no independent library entrypoint. | Replace one endpoint or view against existing ports. Auth, room membership, browser crypto and deployment config belong to the respective hosts. |
| Archon document builder | Yes. [`aiur-archon` exports][archon-package] include a Node entrypoint plus builder and publisher commands. [Builder fixtures][archon-builder-test] test generated output and [publish package checks][archon-package-test] cover the distributable. | Replace the builder behind document inputs, section anchors and generated HTML. Preserve regular and hosted profiles, including the inlined assets. |
| Archon hosted publishing, access and site | HTTP/service boundary. The [private functions manifest][archon-host] declares Netlify Blobs and auth dependencies. [Agent publication contract tests][archon-host-test] can exercise the hosted path with fixtures. | Replace route by route with the same auth, publication request/approval states and receipt contract. Session identity and blob state need explicit migration and rollback. |
| Claude app server | Separate [Node manifest][claude-manifest] and [app-server protocol tests][claude-protocol]. Aiur integrates through its [Claude adapter](../../src/lib/aiur/claude). The reusable boundary is the process protocol. | Replace independently if JSON-RPC turn handling, steering, tool calls, deferred questions and process cleanup match. Real sessions still need a Claude CLI profile. |

## Replacement order

Build each replacement beside the current implementation. Keep adapters in the
host and make inputs explicit. Install the new artifact in a minimal external
consumer and replay the same fixtures against both implementations. Compare
read-only outputs before routing callers. For writes or migrations, use a
single authoritative writer and prove rollback against compatible persisted
state before switching it. A move into a new directory does not change any
of these boundaries.

| Order and module | Proposed interface | Compatibility gate before switch-over |
| --- | --- | --- |
| **1. PR body and local test evidence validator (Rust).** It is a small backend slice with explicit inputs, no daemon boot or state migration, and existing entrypoints to compare. | A crate validates template, body, required policy and expected SHA. A versioned JSON stdin/stdout executable returns ordered diagnostics to the existing Mix task and handoff wrapper. | Run the existing Mix fixtures against both implementations, including missing, stale and malformed evidence, section order and diagnostic order. Install the crate and the executable in separate clean consumers. Switch both callers only when exit status and messages match. |
| **2. Conversation view and controller (TypeScript, #7488).** A host has already integrated the composer. The packaged thread and existing conversation API give the next slice a concrete consumer. | Extend the versioned `@aiur/conversation` controller and custom-element contract. Host adapters resolve a conversation, page by cursor, follow live entries, send turns, and supply voice and scoped Command actions. | Install the pinned tarball into an OGM fixture. Compare initial load, paging and live-tail deduplication, anchors, reconnect, voice, attachment and Command behavior with the corresponding dashboard paths. Run the same interactions with default and OGM styling. |
| **3. Ticket detail view and read model (TypeScript, #8043).** Reuses the conversation surface and scoped Command/media patterns. It adds a clear host boundary for completed work as well as active tickets. | A TypeScript view/controller takes a versioned ticket detail document and a history cursor. A host adapter supplies identity-scoped summary, state, media references and history. Keep existing tracker/history access behind the daemon adapter. | Feed it identical active, closed, unavailable and unauthorized fixtures. Compare dashboard state and ordering, including pagination. An OGM host test must verify permitted media renders and rejects expired or out-of-scope access. |
| 4. Listener codec and delivery policy (TypeScript) | Versioned decode, effective-mode and delivery-decision functions over the pinned Khala schemas and explicit capability snapshots. | Run both readers over Khala goldens, including malformed frames, fallback and replay receipts, before moving a caller. Retain one mode-state owner. |
| 5. Workspace launch policy (Rust, #8047 scope to reconcile) | Typed launch request and normalized policy result over platform capabilities, paths, argv and an explicit environment. Host owns execution and cleanup. | Compare policy decisions and failure behavior in isolated workspaces, including reboot/recovery, path ownership and permission failures. Preserve process and workspace ownership during rollout. |
| 6. Tracker normalization and scheduling/merge policy (Rust) | Separate tracker observation types, policy decisions over snapshots, and an effect port for writes. | Replay webhook and poll equivalence, required-check and retry fixtures. Shadow decisions until base/head and lease fencing agree. Keep the existing writer until contention and restart tests pass. |
| 7. Journals and long-lived services (Rust where suitable) | Versioned event exchange and replay, then explicit storage/lease APIs and per-service health and shutdown. | Prove restart/rebind, monotonic IDs, replay order and mixed-version reads over persisted fixtures. Move one owner at a time and compose them from the existing supervisor until the last cutover. |

[#7488](https://github.com/aiur-team/aiur/issues/7488) and
[#8043](https://github.com/aiur-team/aiur/issues/8043) should carry the TypeScript
frontend work. [#8047](https://github.com/aiur-team/aiur/issues/8047) describes an
Elixir sandbox package. Its proposed package language predates the cutoff.
[#5936](https://github.com/aiur-team/aiur/issues/5936) tracks distribution proofs.
The current clean-consumer and archived-tree checks cover parts of that issue.
Use [U8 acceptance #3487](https://github.com/aiur-team/aiur/issues/3487) and the
related U8 refactors (#3250–3252 and #3446) to verify independent consumption.
Component names and internal reference checks alone do not meet that acceptance.

## What OGM should consume

- **Composer and thread.** Adopt the pinned `@aiur/conversation` artifact and
  keep OGM's upload, mic, voice and message adapters. OGM currently pins a
  [vendored composer snapshot][ogm-vendored] through its
  [app manifest][ogm-manifest]. The upstream thread can follow after a clean
  host test exercises both paging and live updates against the host adapter. Style with CSS custom
  properties, shadow parts and slots, or use the DOM-free controllers for an
  OGM-owned view. Verify keyboard order, focus, disabled state and announcements
  when replacing controls. [Conversation component contract](../../packages/aiur-conversation/README.md)
- **Command cards.** Consume `@aiur/commands` for the standard renderer and
  supply the optional theme stylesheet or OGM-owned CSS. Keep credential
  exchange in the host server and media and answers behind the same scoped
  API. [Commands embedding contract](../../packages/aiur-commands/README.md)
- **Ticket detail.** Consume the proposed #8043 view and read contract in the
  hammer panel once available. Expose theme variables and slots or a headless
  controller from the start. Reuse the thread and Command components for their
  actions. [Ticket detail scope](https://github.com/aiur-team/aiur/issues/8043)
- **Build Order review.** Use `aiur-build-order` for graph and review embeds
  where OGM displays a Build Order document. Use its CSS with OGM tokens or
  supply host styles. Take the schema/types from `@aiur/contracts` where they
  cover the corresponding wire API. [Build Order embedding contract](../../packages/aiur-build-order/README.md)

## Clean consumer probe

From the Aiur root, install the Commands and conversation tarballs into a
fresh directory. This checks the package exports and a fixture read through
the thread controller. The OGM integration adds app and browser behavior.

```sh
consumer="$(mktemp -d "${TMPDIR:-/tmp}/aiur-boundary.XXXXXX")"
npm pack ./packages/aiur-commands ./packages/aiur-conversation --pack-destination "$consumer" --silent
npm --prefix "$consumer" install --ignore-scripts --no-audit --no-fund "$consumer"/*.tgz
(
  cd "$consumer" && node --input-type=module <<'JS'
import assert from 'node:assert/strict';
import { renderList } from '@aiur/commands';
import { ThreadController } from '@aiur/conversation';
import { ComposerController } from '@aiur/conversation/composer';

assert.match(renderList({ status: 'empty', commands: [], count: 0 }), /No Commands/);
assert.ok(new ComposerController());
const thread = new ThreadController({
  read: async () => ({ entries: [{ id: 'entry-1' }], cursor: 'next' }),
});
assert.equal(await thread.load(), true);
assert.equal(thread.state.entries[0].id, 'entry-1');
assert.equal(thread.state.cursor, 'next');
JS
)
```

[khala-listener]: https://github.com/aiur-team/khala/blob/4dd28e8fa7bfcad3d7a8c1df671c6c5f94564383/packages/listener/package.json
[khala-spec]: https://github.com/aiur-team/khala/blob/4dd28e8fa7bfcad3d7a8c1df671c6c5f94564383/packages/listener/src/spec.test.ts
[khala-contracts]: https://github.com/aiur-team/khala/blob/4dd28e8fa7bfcad3d7a8c1df671c6c5f94564383/packages/contracts/package.json
[khala-messaging]: https://github.com/aiur-team/khala/blob/4dd28e8fa7bfcad3d7a8c1df671c6c5f94564383/packages/messaging/package.json
[khala-browser-test]: https://github.com/aiur-team/khala/blob/4dd28e8fa7bfcad3d7a8c1df671c6c5f94564383/apps/web/src/composition/human/room.test.ts
[khala-agent]: https://github.com/aiur-team/khala/blob/4dd28e8fa7bfcad3d7a8c1df671c6c5f94564383/packages/agent/package.json
[khala-agent-smoke]: https://github.com/aiur-team/khala/blob/4dd28e8fa7bfcad3d7a8c1df671c6c5f94564383/packages/agent/scripts/smoke-package.mjs
[khala-wire]: https://github.com/aiur-team/khala/blob/4dd28e8fa7bfcad3d7a8c1df671c6c5f94564383/packages/agent/src/compat/wire-compat.test.ts
[khala-workspace]: https://github.com/aiur-team/khala/blob/4dd28e8fa7bfcad3d7a8c1df671c6c5f94564383/pnpm-workspace.yaml
[khala-control-test]: https://github.com/aiur-team/khala/blob/4dd28e8fa7bfcad3d7a8c1df671c6c5f94564383/apps/control/src/composition/hosted-production.test.ts
[khala-web-test]: https://github.com/aiur-team/khala/blob/4dd28e8fa7bfcad3d7a8c1df671c6c5f94564383/apps/web/src/ui/conversation/detail.browser.spec.ts
[archon-package]: https://github.com/aiur-team/archon/blob/f6cb7b49314a66073f4c885ecfb48e1e7cd5de58/templates/docbuild/package.json
[archon-builder-test]: https://github.com/aiur-team/archon/blob/f6cb7b49314a66073f4c885ecfb48e1e7cd5de58/templates/docbuild/src/index.test.ts
[archon-package-test]: https://github.com/aiur-team/archon/blob/f6cb7b49314a66073f4c885ecfb48e1e7cd5de58/scripts/test-publish-package.mjs
[archon-host]: https://github.com/aiur-team/archon/blob/f6cb7b49314a66073f4c885ecfb48e1e7cd5de58/package.json
[archon-host-test]: https://github.com/aiur-team/archon/blob/f6cb7b49314a66073f4c885ecfb48e1e7cd5de58/netlify/test/hosted/publications-agent.test.mjs
[ogm-composer]: https://github.com/its-everdred/open-game-maker/blob/ec9a941caebf53cafe60b1392ce25ab2ee388592/apps/web/src/features/build-chat/AiurComposer.test.tsx
[ogm-manifest]: https://github.com/its-everdred/open-game-maker/blob/ec9a941caebf53cafe60b1392ce25ab2ee388592/apps/web/package.json
[ogm-vendored]: https://github.com/its-everdred/open-game-maker/blob/ec9a941caebf53cafe60b1392ce25ab2ee388592/apps/web/vendor/aiur-conversation/VENDORED.md
[claude-manifest]: https://github.com/aiur-team/aiur-claude/blob/95dd761b8ad3c14d96085f6f2f15f02f02fbd41b/package.json
[claude-protocol]: https://github.com/aiur-team/aiur-claude/blob/95dd761b8ad3c14d96085f6f2f15f02f02fbd41b/test/protocol.test.mjs
