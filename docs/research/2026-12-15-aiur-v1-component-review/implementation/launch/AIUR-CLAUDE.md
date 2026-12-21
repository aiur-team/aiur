# Claude App Server

[Provider guide](PROVIDERS.md) · [Agent Runner](../components/BO-01.md) · [Launch proof](PROVIDER.md)

<!-- #region public -->
**Use Claude Code from an app-server client without running the Aiur factory.** The existing `aiur-claude` executable translates the client's requests for Claude Code. A client can send turns and receive events without embedding its own Claude subprocess logic.

| Scope | Assessment |
| --- | --- |
| Standalone package | Built in a [sibling repository](https://github.com/aiur-team/aiur-claude/blob/123b5f5a446cc4fd8fa6d243277db5f6b9bd8849/README.md). V0 uses it for headless Claude. |
| V1 monorepo | Proposed independent component at `packages/aiur-claude`. The move and recovery guarantee are unverified. |
| Ownership | Keep the npm name and executable `aiur-claude`. Keep one release owner. BO-01 remains responsible for attempt recovery. |
| Implementation | Reuse TypeScript. Determinism 5/5 for protocol translation, process cleanup and error reporting. The model chooses the content of the answer. |

## Use it today

For an existing app-server client, use a supported Node release meeting the [package requirements](https://github.com/aiur-team/aiur-claude/blob/123b5f5a446cc4fd8fa6d243277db5f6b9bd8849/package.json) and an installed, authenticated Claude Code CLI. The sibling documents this installation. Run the last command as a child of the client with stdin and stdout connected.

```sh
npm install -g aiur-claude
aiur-claude --version
aiur-claude
```

The default transport carries newline-delimited JSON-RPC 2.0 over stdio. It expects a protocol client. The [optional WebSocket server](https://github.com/aiur-team/aiur-claude/blob/123b5f5a446cc4fd8fa6d243277db5f6b9bd8849/README.md#quick-start) adds a network boundary. Keep local work on stdio. A WebSocket connection cannot turn a local CLI into a hosted Claude Cloud worker.

**Before relying on a feature**, record the installed binary version, its supported operations and the CLI version. The inspected source manifest says 1.3.1. The npm latest tag observed during review pointed to [1.3.0](https://www.npmjs.com/package/aiur-claude/v/1.3.0). Check the actual installed build. Never infer its capabilities from the source tree.

## What the component owns

| Interface | Responsibility |
| --- | --- |
| Command and package | Keep the existing executable, standard streams, error behavior and independent installation. The [entry point](https://github.com/aiur-team/aiur-claude/blob/123b5f5a446cc4fd8fa6d243277db5f6b9bd8849/src/index.ts#L192-L219) starts a process. Use the binary rather than importing it as a client SDK. |
| Protocol | Adapt initialize, thread and turn operations, tools, errors and cancellation. The consumer negotiates only the subset it can use. Preserve provider error provenance. |
| Configuration | Keep transport and server options with the executable. The caller selects the permitted account and workspace. Check [effective billing](CLOUD.md#subscription-only) in the child before launch. In print mode an ambient key can win, and even a keyless Console login may bill the API. Hold a subscription-only run if the plan is uncertain. Keep credentials inside Claude Code. |
| Skills and MCP | Link from the Runner skill for headless Claude. Use the existing tool bridge within the granted scope. Khala owns its plugin and channel tools. No second install guide per consumer. |
| Dashboard and analytics | The consumer can show the effective transport, version and exit reason from saved evidence. Measure setup, time to first event, cancellation, missing exits and duplicate launches. Keep prompts and credentials out of measurements. |

A client can use the package alone. Agent Runner may supervise a selected headless session and bind the worker to one attempt. Selecting an account, approving a Command, joining a Khala channel or authorizing publication stays with the corresponding caller. Those components need no dependency on the executable merely to display provider facts.

## What a successful call proves

- **Thread resume** reads the [server's live thread map](https://github.com/aiur-team/aiur-claude/blob/123b5f5a446cc4fd8fa6d243277db5f6b9bd8849/src/server.ts#L415-L431). [Stdio EOF](https://github.com/aiur-team/aiur-claude/blob/123b5f5a446cc4fd8fa6d243277db5f6b9bd8849/src/transport.ts#L39-L53) can end that server. V0 can keep a live process across a planned daemon restart. After server loss, a previous thread ID alone cannot recover the execution.
- **Turn steering** can [queue text for later](https://github.com/aiur-team/aiur-claude/blob/123b5f5a446cc4fd8fa6d243277db5f6b9bd8849/src/server.ts#L517-L526). Preserve the [V0 protocol restriction](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/test/fixtures/aiur_claude/PROTOCOL.md) on sending steer. A queued response cannot prove that an intended turn saw the message.
- **Headless completion** must remain possible with the Khala plugin present. A [wake-hook incident](https://github.com/aiur-team/khala/issues/1388) left a completed CLI waiting for input. The wrapper uses [print mode](https://github.com/aiur-team/aiur-claude/blob/123b5f5a446cc4fd8fa6d243277db5f6b9bd8849/src/claude-args.ts#L3-L38). Khala [skips interactive wake](https://github.com/aiur-team/khala/blob/8976644782a667ea4f0872ab1a8b45724b703ba0/packages/agent/hooks/claude-wake.ts#L91-L101) for SDK CLI entry. Verify exit and message consumption independently.

## Move once, keep the package

**Recommended first step** · Consume the existing executable as supplied. If it meets the caller's needs, keep its code intact. A later monorepo move can unify maintenance while preserving the same package contract. Continue with the sibling if the release or compatibility checks fail.

1. Pin the imported revision, retain upstream history or a reproducible import record, and preserve the full [MIT notice](https://github.com/aiur-team/aiur-claude/blob/123b5f5a446cc4fd8fa6d243277db5f6b9bd8849/LICENSE). Keep package metadata, lockfile intent, tests, installed filenames, entry points and prior releases traceable. Do not copy user state.
2. Pack old and proposed builds separately. Run each in an empty consumer with a fake Claude CLI and no Aiur installation. Compare the same protocol transcript, malformed input, tool refusal, interrupt, CLI failure, EOF cleanup and server restart. Exercise the installed executable separately from the dispatcher fixture.
3. Replay the [Aiur protocol tests](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/test/aiur/claude/protocol_fixture_test.exs). The checked-in 1.1.0 recording has known omissions. Keep the old fixture, review differences explicitly and test the targeted release separately. Confirm that removing the wrapper leaves unrelated routes and Khala chat usable.
4. Only after a separately authorized cutover, transfer publishing to one pipeline, update package source links and retire duplicate publication. Retain the prior known-good package and a documented rollback to its release owner. Never publish from both repositories.

**Effort** · No rewrite proposed. Allow roughly 2–5 engineering days for a packaging-only transfer and parity checks, low confidence. Assumes access to the existing publisher and unchanged CLI, license and build requirements. Excludes hosted access and durable recovery. A new implementation would have to reproduce protocol quirks, tool isolation and lifecycle behavior. Reconsider it only for a demonstrated gap.

**Status** · Companion to the filed 78-component plan. No additional runtime dependency, ticket prerequisite, package transfer or release is implied.
<!-- #endregion public -->
