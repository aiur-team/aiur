# Package evidence for Aiur V1

**2026-12-20** · 123 packages across 64 components. [Find a component](#components) · [npm](#npm) · [PyPI](#pypi) · [Cargo](#cargo) · [Renew the evidence](#renew-the-evidence)

Compare an adapter with the [direct approach](REPORT.md) for the same caller. A registry listing carries no approval to install, copy, ship or start a trial. No candidate was installed or run for this registry survey.

Package names open the reviewed releases. Download counts open the current package pages, where the totals may have changed. Source links open the upstream repositories.

## What changes a decision

- **Host fit** · Node 24.22.3 satisfies 72 declared ranges. 38 packages omit the range. Packages excluding this runtime include `@companion-module/base`. Keep [Stream Deck](#bo-76) on its existing sidecar. Evaluate Companion only in a supported host.
- **Native code** · Check the target OS, CPU, ABI, permissions and bundled executables for DuckDB, Codex and HID drivers. Confirm the selected binary works on a clean consumer machine without Cargo. Keep Python tools isolated from the Node entry point.
- **Maintenance** · 0 npm deprecation notices and 0 yanked PyPI or Cargo releases in this sample. The npm manifests did not include publication dates. Check recent fixes, advisory history and open compatibility issues before selecting a version.
- **Trust** · 111 npm records contain an integrity digest. 79 advertise an attestation pointer. We did not verify digests or attestations. Check publisher identity, the exact artifact and its provenance separately. Missing repository metadata for `@ricky0123/vad-web`.
- **Install hooks** · Inspect `@modelcontextprotocol/inspector`, `pnpm`, `ssh2` before enabling scripts. The table shows declared preinstall, install and postinstall hooks on the selected package only. Transitive scripts and implicit native builds can still run.
- **Terms** · Read the exact license files for `@anthropic-ai/claude-agent-sdk`, `@modelcontextprotocol/inspector`, `ssh2`, `optuna`, `scipy`. A label alone cannot establish reuse rights. Check attribution, redistribution, bundled assets and any separate provider or service terms.
- **Runtime support** · The Codex CLI manifest identifies a distribution. Check the installed server for [quota](#bo-23), [model selection](#bo-24) and [history](#bo-51) support separately. MCP server and HTTP adapter versions advance independently. Check peer ranges. The optional Inspector has stricter Node requirements and an install hook.

## npm

Weekly downloads cover **2026-12-12 through 2026-12-18** inclusive across **all versions**. Automation, transitive installs and caches affect totals. They cannot establish quality, distinct users, maintenance or adoption of the linked version.

The direct count covers keys in `dependencies`. The size comes from `dist.unpackedSize` for the package alone. For [Artifact Bridge](#bo-63), [googleapis 191.0.0](https://www.npmjs.com/package/googleapis/v/191.0.0) declares 2 direct dependencies but occupies 246,139,002 bytes unpacked before dependencies. Measure the resolved tree, optional binaries, startup time and installed size separately.

**Measured examples** · In the [Linux x64 installation study](probes/GRAPHS.md#local-installation-cost), [OpenAI Agents](#bo-01) 0.24.0 plus Zod occupied 75,872,568 bytes across 27 packages. Its manifest alone reports 23,685 unpacked bytes for the top-level package. [LangGraph](#bo-19) 1.8.1 with core, the Postgres saver and pg occupied 55,564,618 bytes across 38 packages, excluding the database.

The optional [Build Order](#bo-40) comparison paired graphology-dag with Graphology. The study measured 3,336,070 bytes for the pair and its dependencies. The direct walk remains the default. Use the [historical versions](probes/graph-versions.json) for reproduction. A newer registry entry does not extend a previous result to that version.

| Package and registry version | Component | Weekly downloads | Node 24.22.3 | Direct | Bytes | Terms and source | Attestation and hooks |
| --- | --- | ---: | --- | ---: | ---: | --- | --- |
| [@agentclientprotocol/sdk 2.15.0](https://www.npmjs.com/package/@agentclientprotocol/sdk/v/2.15.0) | [BO-20](#bo-20) | [9,524,623](https://www.npmjs.com/package/@agentclientprotocol/sdk) | Unspecified | 0 | 5,550,982 | Apache-2.0 · [source](https://github.com/agentclientprotocol/typescript-sdk) | Pointer |
| [@ai-sdk/elevenlabs 3.0.101](https://www.npmjs.com/package/@ai-sdk/elevenlabs/v/3.0.101) | [BO-74](#bo-74) | [454,518](https://www.npmjs.com/package/@ai-sdk/elevenlabs) | Yes `>=22` | 2 | 472,179 | Apache-2.0 · [source](https://github.com/vercel/ai) | Pointer |
| [@ai-sdk/react 4.0.211](https://www.npmjs.com/package/@ai-sdk/react/v/4.0.211) | [BO-60](#bo-60) | [14,969,276](https://www.npmjs.com/package/@ai-sdk/react) | Yes `>=22` | 6 | 356,233 | Apache-2.0 · [source](https://github.com/vercel/ai) | Pointer |
| [@anthropic-ai/claude-agent-sdk 0.3.353](https://www.npmjs.com/package/@anthropic-ai/claude-agent-sdk/v/0.3.353) | [BO-01](#bo-01) [BO-51](#bo-51) [BO-78](#bo-78) | [22,859,725](https://www.npmjs.com/package/@anthropic-ai/claude-agent-sdk) | Yes `>=18.14.0` | 0 | 5,557,650 | SEE LICENSE IN README.md · [source](https://github.com/anthropics/claude-agent-sdk-typescript) | No pointer |
| [@arethetypeswrong/cli 0.18.6](https://www.npmjs.com/package/@arethetypeswrong/cli/v/0.18.6) | [BO-77](#bo-77) | [1,869,604](https://www.npmjs.com/package/@arethetypeswrong/cli) | Yes `>=20` | 7 | 66,483 | MIT · [source](https://github.com/arethetypeswrong/arethetypeswrong.github.io) | Pointer |
| [@assistant-ui/react 0.15.43](https://www.npmjs.com/package/@assistant-ui/react/v/0.15.43) | [BO-60](#bo-60) | [3,945,275](https://www.npmjs.com/package/@assistant-ui/react) | Unspecified | 10 | 3,012,038 | MIT · [source](https://github.com/assistant-ui/assistant-ui) | Pointer |
| [@astrojs/starlight 0.43.3](https://www.npmjs.com/package/@astrojs/starlight/v/0.43.3) | [BO-56](#bo-56) | [2,939,015](https://www.npmjs.com/package/@astrojs/starlight) | Unspecified | 26 | 1,176,164 | MIT · [source](https://github.com/withastro/starlight) | Pointer |
| [@aws-sdk/client-s3 3.1194.0](https://www.npmjs.com/package/@aws-sdk/client-s3/v/3.1194.0) | [BO-63](#bo-63) | [85,720,107](https://www.npmjs.com/package/@aws-sdk/client-s3) | Yes `>=20.0.0` | 11 | 3,038,369 | Apache-2.0 · [source](https://github.com/aws/aws-sdk-js-v3) | No pointer |
| [@capacitor/app 9.0.2](https://www.npmjs.com/package/@capacitor/app/v/9.0.2) | [BO-70](#bo-70) | [5,918,479](https://www.npmjs.com/package/@capacitor/app) | Unspecified | 0 | 104,502 | MIT · [source](https://github.com/ionic-team/capacitor-plugins) | Pointer |
| [@changesets/cli 3.2.0](https://www.npmjs.com/package/@changesets/cli/v/3.2.0) | [BO-43](#bo-43) | [9,525,677](https://www.npmjs.com/package/@changesets/cli) | Yes `^22.11 \|\| ^24 \|\| >=26` | 21 | 91,112 | MIT · [source](https://github.com/changesets/changesets) | Pointer |
| [@clack/prompts 1.9.0](https://www.npmjs.com/package/@clack/prompts/v/1.9.0) | [BO-54](#bo-54) | [52,793,317](https://www.npmjs.com/package/@clack/prompts) | Yes `>= 20.12.0` | 4 | 94,642 | MIT · [source](https://github.com/bombshell-dev/clack) | Pointer |
| [@companion-module/base 2.2.2](https://www.npmjs.com/package/@companion-module/base/v/2.2.2) | [BO-76](#bo-76) | [30,503](https://www.npmjs.com/package/@companion-module/base) | **No** `^22.20 \|\| ^26.5` | 2 | 371,114 | MIT · [source](https://github.com/bitfocus/companion-module-base) | Pointer |
| [@dagrejs/graphlib 4.1.0](https://www.npmjs.com/package/@dagrejs/graphlib/v/4.1.0) | [BO-40](#bo-40) | [11,246,298](https://www.npmjs.com/package/@dagrejs/graphlib) | Unspecified | 0 | 496,465 | MIT · [source](https://github.com/dagrejs/graphlib) | No pointer |
| [@dbos-inc/dbos-sdk 5.9.0](https://www.npmjs.com/package/@dbos-inc/dbos-sdk/v/5.9.0) | [BO-19](#bo-19) | [917,454](https://www.npmjs.com/package/@dbos-inc/dbos-sdk) | Yes `>=20` | 5 | 2,350,117 | MIT · [source](https://github.com/dbos-inc/dbos-transact-ts) | Pointer |
| [@deepgram/sdk 5.24.0](https://www.npmjs.com/package/@deepgram/sdk/v/5.24.0) | [BO-72](#bo-72) | [1,397,875](https://www.npmjs.com/package/@deepgram/sdk) | Yes `>=18.0.0` | 1 | 2,994,233 | MIT · [source](https://github.com/deepgram/deepgram-js-sdk) | Pointer |
| [@duckdb/node-api 2.0.1-r.1](https://www.npmjs.com/package/@duckdb/node-api/v/2.0.1-r.1) | [BO-33](#bo-33) | [5,129,793](https://www.npmjs.com/package/@duckdb/node-api) | Unspecified | 1 | 689,507 | MIT · [source](https://github.com/duckdb/duckdb-node-neo) | Pointer |
| [@elevenlabs/elevenlabs-js 2.85.0](https://www.npmjs.com/package/@elevenlabs/elevenlabs-js/v/2.85.0) | [BO-74](#bo-74) | [1,819,419](https://www.npmjs.com/package/@elevenlabs/elevenlabs-js) | Yes `>=18.0.0` | 1 | 37,005,568 | MIT · [source](https://github.com/elevenlabs/elevenlabs-js) | Pointer |
| [@elgato-stream-deck/node 7.9.0](https://www.npmjs.com/package/@elgato-stream-deck/node/v/7.9.0) | [BO-76](#bo-76) | [4,010](https://www.npmjs.com/package/@elgato-stream-deck/node) | Yes `>=18.18` | 6 | 43,116 | MIT · [source](https://github.com/Julusian/node-elgato-stream-deck) | Pointer |
| [@elgato/streamdeck 3.0.8](https://www.npmjs.com/package/@elgato/streamdeck/v/3.0.8) | [BO-76](#bo-76) | [32,376](https://www.npmjs.com/package/@elgato/streamdeck) | Yes `>=20.5.1` | 3 | 23,695,630 | MIT · [source](https://github.com/elgatosf/streamdeck) | Pointer |
| [@fastify/sse 0.7.0](https://www.npmjs.com/package/@fastify/sse/v/0.7.0) | [BO-46](#bo-46) | [494,423](https://www.npmjs.com/package/@fastify/sse) | Yes `>=20.20.2` | 2 | 168,830 | MIT · [source](https://github.com/fastify/sse) | Pointer |
| [@fission-ai/openspec 2.4.1](https://www.npmjs.com/package/@fission-ai/openspec/v/2.4.1) | [BO-55](#bo-55) | [2,086,790](https://www.npmjs.com/package/@fission-ai/openspec) | Yes `>=22.20.0` | 13 | 2,753,043 | MIT · [source](https://github.com/Fission-AI/OpenSpec) | Pointer |
| [@hotwired/stimulus 3.2.2](https://www.npmjs.com/package/@hotwired/stimulus/v/3.2.2) | [BO-48](#bo-48) | [1,359,312](https://www.npmjs.com/package/@hotwired/stimulus) | Unspecified | 0 | 268,466 | MIT · [source](https://github.com/hotwired/stimulus) | No pointer |
| [@knocklabs/node 1.44.0](https://www.npmjs.com/package/@knocklabs/node/v/1.44.0) | [BO-66](#bo-66) | [992,632](https://www.npmjs.com/package/@knocklabs/node) | Unspecified | 1 | 1,993,259 | Apache-2.0 · [source](https://github.com/knocklabs/knock-node) | Pointer |
| [@knocklabs/react 0.15.1](https://www.npmjs.com/package/@knocklabs/react/v/0.15.1) | [BO-36](#bo-36) | [466,269](https://www.npmjs.com/package/@knocklabs/react) | Unspecified | 17 | 1,060,224 | MIT · [source](https://github.com/knocklabs/javascript) | Pointer |
| [@kubernetes/client-node 2.0.3](https://www.npmjs.com/package/@kubernetes/client-node/v/2.0.3) | [BO-64](#bo-64) | [5,459,444](https://www.npmjs.com/package/@kubernetes/client-node) | Unspecified | 15 | 55,546,910 | Apache-2.0 · [source](https://github.com/kubernetes-client/javascript) | Pointer |
| [@langchain/langgraph 1.8.1](https://www.npmjs.com/package/@langchain/langgraph/v/1.8.1) | [BO-19](#bo-19) | [5,906,216](https://www.npmjs.com/package/@langchain/langgraph) | Yes `>=18` | 4 | 4,738,301 | MIT · [source](https://github.com/langchain-ai/langgraphjs) | Pointer |
| [@linear/sdk 104.3.0](https://www.npmjs.com/package/@linear/sdk/v/104.3.0) | [BO-07](#bo-07) | [5,039,878](https://www.npmjs.com/package/@linear/sdk) | Yes `^20.19.0 \|\| >=22.12.0` | 1 | 8,882,267 | MIT · [source](https://github.com/linear/linear) | Pointer |
| [@livekit/agents 1.12.1](https://www.npmjs.com/package/@livekit/agents/v/1.12.1) | [BO-75](#bo-75) | [1,557,937](https://www.npmjs.com/package/@livekit/agents) | Yes `>=22` | 38 | 44,611,029 | Apache-2.0 · [source](https://github.com/livekit/agents-js) | Pointer |
| [@modelcontextprotocol/client 2.6.0](https://www.npmjs.com/package/@modelcontextprotocol/client/v/2.6.0) | [BO-20](#bo-20) | [26,386,819](https://www.npmjs.com/package/@modelcontextprotocol/client) | Yes `>=20` | 8 | 8,154,717 | Apache-2.0 · [source](https://github.com/modelcontextprotocol/typescript-sdk) | Pointer |
| [@modelcontextprotocol/inspector 2.20.0](https://www.npmjs.com/package/@modelcontextprotocol/inspector/v/2.20.0) | [BO-67](#bo-67) | [764,888](https://www.npmjs.com/package/@modelcontextprotocol/inspector) | Yes `^22.23.4 \|\| ^24.22.1 \|\| >=26.12.1` | 22 | 7,333,636 | SEE LICENSE IN LICENSE · [source](https://github.com/modelcontextprotocol/inspector) | Pointer · **postinstall** |
| [@modelcontextprotocol/node 2.1.3](https://www.npmjs.com/package/@modelcontextprotocol/node/v/2.1.3) | [BO-53](#bo-53) | [10,504,692](https://www.npmjs.com/package/@modelcontextprotocol/node) | Yes `>=20` | 2 | 160,780 | Apache-2.0 · [source](https://github.com/modelcontextprotocol/typescript-sdk) | Pointer |
| [@modelcontextprotocol/server 2.6.0](https://www.npmjs.com/package/@modelcontextprotocol/server/v/2.6.0) | [BO-20](#bo-20) [BO-53](#bo-53) [BO-67](#bo-67) | [42,945,953](https://www.npmjs.com/package/@modelcontextprotocol/server) | Yes `>=20` | 3 | 8,593,835 | Apache-2.0 · [source](https://github.com/modelcontextprotocol/typescript-sdk) | Pointer |
| [@napi-rs/cli 3.12.0](https://www.npmjs.com/package/@napi-rs/cli/v/3.12.0) | [BO-39](#bo-39) | [1,801,609](https://www.npmjs.com/package/@napi-rs/cli) | Yes `^20.17.0 \|\| ^22.13.0 \|\| >= 23.5.0` | 12 | 11,517,008 | MIT · [source](https://github.com/napi-rs/napi-rs) | Pointer |
| [@nats-io/jetstream 3.5.0](https://www.npmjs.com/package/@nats-io/jetstream/v/3.5.0) | [BO-16](#bo-16) [BO-50](#bo-50) | [1,280,592](https://www.npmjs.com/package/@nats-io/jetstream) | Yes `>= 22` | 1 | 907,193 | Apache-2.0 · [source](https://github.com/nats-io/nats.js) | Pointer |
| [@nats-io/transport-node 3.5.0](https://www.npmjs.com/package/@nats-io/transport-node/v/3.5.0) | [BO-16](#bo-16) | [1,409,548](https://www.npmjs.com/package/@nats-io/transport-node) | Yes `>= 22` | 3 | 97,179 | Apache-2.0 · [source](https://github.com/nats-io/nats.js) | Pointer |
| [@novu/react 3.22.0](https://www.npmjs.com/package/@novu/react/v/3.22.0) | [BO-36](#bo-36) | [214,031](https://www.npmjs.com/package/@novu/react) | Unspecified | 1 | 1,132,385 | ISC · [source](https://github.com/novuhq/novu) | Pointer |
| [@octokit/plugin-retry 8.1.1](https://www.npmjs.com/package/@octokit/plugin-retry/v/8.1.1) | [BO-02](#bo-02) | [12,027,119](https://www.npmjs.com/package/@octokit/plugin-retry) | Yes `>= 20` | 3 | 17,549 | MIT · [source](https://github.com/octokit/plugin-retry.js) | Pointer |
| [@octokit/plugin-throttling 11.0.5](https://www.npmjs.com/package/@octokit/plugin-throttling/v/11.0.5) | [BO-02](#bo-02) | [9,880,672](https://www.npmjs.com/package/@octokit/plugin-throttling) | Yes `>= 20` | 2 | 44,782 | MIT · [source](https://github.com/octokit/plugin-throttling.js) | Pointer |
| [@octokit/request 10.0.19](https://www.npmjs.com/package/@octokit/request/v/10.0.19) | [BO-02](#bo-02) | [59,626,236](https://www.npmjs.com/package/@octokit/request) | Yes `>= 20` | 6 | 47,374 | MIT · [source](https://github.com/octokit/request.js) | Pointer |
| [@octokit/rest 22.0.1](https://www.npmjs.com/package/@octokit/rest/v/22.0.1) | [BO-06](#bo-06) | [30,158,015](https://www.npmjs.com/package/@octokit/rest) | Yes `>= 20` | 4 | 8,276 | MIT · [source](https://github.com/octokit/rest.js) | Pointer |
| [@octokit/webhooks 14.4.0](https://www.npmjs.com/package/@octokit/webhooks/v/14.4.0) | [BO-17](#bo-17) | [6,600,769](https://www.npmjs.com/package/@octokit/webhooks) | Yes `>= 20` | 3 | 193,128 | MIT · [source](https://github.com/octokit/webhooks.js) | Pointer |
| [@octokit/webhooks-methods 6.0.0](https://www.npmjs.com/package/@octokit/webhooks-methods/v/6.0.0) | [BO-17](#bo-17) | [6,659,116](https://www.npmjs.com/package/@octokit/webhooks-methods) | Yes `>= 20` | 0 | 23,731 | MIT · [source](https://github.com/octokit/webhooks-methods.js) | Pointer |
| [@open-policy-agent/opa-wasm 1.10.0](https://www.npmjs.com/package/@open-policy-agent/opa-wasm/v/1.10.0) | [BO-14](#bo-14) | [142,126](https://www.npmjs.com/package/@open-policy-agent/opa-wasm) | Unspecified | 2 | 972,961 | Apache-2.0 · [source](https://github.com/open-policy-agent/npm-opa-wasm) | No pointer |
| [@openai/agents 0.24.0](https://www.npmjs.com/package/@openai/agents/v/0.24.0) | [BO-01](#bo-01) [BO-75](#bo-75) [BO-78](#bo-78) | [2,155,207](https://www.npmjs.com/package/@openai/agents) | Unspecified | 4 | 23,685 | MIT · [source](https://github.com/openai/openai-agents-js) | Pointer |
| [@openai/codex 0.179.0](https://www.npmjs.com/package/@openai/codex/v/0.179.0) | [BO-01](#bo-01) [BO-23](#bo-23) [BO-24](#bo-24) [BO-51](#bo-51) | [32,741,907](https://www.npmjs.com/package/@openai/codex) | Yes `>=16` | 0 | 13,706 | Apache-2.0 · [source](https://github.com/openai/codex) | Pointer |
| [@openai/codex-sdk 0.179.0](https://www.npmjs.com/package/@openai/codex-sdk/v/0.179.0) | [BO-01](#bo-01) [BO-78](#bo-78) | [2,316,745](https://www.npmjs.com/package/@openai/codex-sdk) | Yes `>=18` | 1 | 80,453 | Apache-2.0 · [source](https://github.com/openai/codex) | Pointer |
| [@openfeature/server-sdk 1.23.0](https://www.npmjs.com/package/@openfeature/server-sdk/v/1.23.0) | [BO-62](#bo-62) | [5,915,971](https://www.npmjs.com/package/@openfeature/server-sdk) | Yes `>=20` | 0 | 306,446 | Apache-2.0 · [source](https://github.com/open-feature/js-sdk) | Pointer |
| [@opentelemetry/api 1.10.0](https://www.npmjs.com/package/@opentelemetry/api/v/1.10.0) | [BO-31](#bo-31) | [179,036,417](https://www.npmjs.com/package/@opentelemetry/api) | Yes `>=8.0.0` | 0 | 622,898 | Apache-2.0 · [source](https://github.com/open-telemetry/opentelemetry-js) | Pointer |
| [@opentelemetry/sdk-node 0.303.0](https://www.npmjs.com/package/@opentelemetry/sdk-node/v/0.303.0) | [BO-31](#bo-31) | [31,688,976](https://www.npmjs.com/package/@opentelemetry/sdk-node) | Yes `>=22.15.0` | 24 | 577,733 | Apache-2.0 · [source](https://github.com/open-telemetry/opentelemetry-js) | Pointer |
| [@playwright/test 1.66.1](https://www.npmjs.com/package/@playwright/test/v/1.66.1) | [BO-77](#bo-77) | [134,898,780](https://www.npmjs.com/package/@playwright/test) | Yes `>=20` | 1 | 28,546 | Apache-2.0 · [source](https://github.com/microsoft/playwright) | Pointer |
| [@radix-ui/react-dialog 1.3.6](https://www.npmjs.com/package/@radix-ui/react-dialog/v/1.3.6) | [BO-47](#bo-47) [BO-59](#bo-59) | [106,420,279](https://www.npmjs.com/package/@radix-ui/react-dialog) | Unspecified | 14 | 157,320 | MIT · [source](https://github.com/radix-ui/primitives) | Pointer |
| [@reduxjs/toolkit 2.16.0](https://www.npmjs.com/package/@reduxjs/toolkit/v/2.16.0) | [BO-32](#bo-32) | [56,053,769](https://www.npmjs.com/package/@reduxjs/toolkit) | Unspecified | 6 | 7,320,679 | MIT · [source](https://github.com/reduxjs/redux-toolkit) | Pointer |
| [@ricky0123/vad-web 0.0.31](https://www.npmjs.com/package/@ricky0123/vad-web/v/0.0.31) | [BO-75](#bo-75) | [874,195](https://www.npmjs.com/package/@ricky0123/vad-web) | Unspecified | 1 | 6,755,237 | ISC · **missing repo** | No pointer |
| [@standard-schema/spec 1.1.0](https://www.npmjs.com/package/@standard-schema/spec/v/1.1.0) | [BO-21](#bo-21) | [206,449,774](https://www.npmjs.com/package/@standard-schema/spec) | Unspecified | 0 | 22,634 | MIT · [source](https://github.com/standard-schema/standard-schema) | Pointer |
| [@tanstack/virtual-core 3.22.2](https://www.npmjs.com/package/@tanstack/virtual-core/v/3.22.2) | [BO-58](#bo-58) | [63,058,615](https://www.npmjs.com/package/@tanstack/virtual-core) | Unspecified | 0 | 874,041 | MIT · [source](https://github.com/TanStack/virtual) | Pointer |
| [@tanstack/vue-query 5.108.9](https://www.npmjs.com/package/@tanstack/vue-query/v/5.108.9) | [BO-39](#bo-39) | [1,493,560](https://www.npmjs.com/package/@tanstack/vue-query) | Unspecified | 4 | 1,724,955 | MIT · [source](https://github.com/TanStack/query) | Pointer |
| [@temporalio/workflow 1.28.0](https://www.npmjs.com/package/@temporalio/workflow/v/1.28.0) | [BO-09](#bo-09) [BO-19](#bo-19) | [7,148,417](https://www.npmjs.com/package/@temporalio/workflow) | Yes `>= 20.3.0` | 3 | 890,465 | MIT · [source](https://github.com/temporalio/sdk-typescript) | Pointer |
| [@xyflow/react 13.1.0](https://www.npmjs.com/package/@xyflow/react/v/13.1.0) | [BO-58](#bo-58) | [26,066,761](https://www.npmjs.com/package/@xyflow/react) | Yes `>=20` | 4 | 1,340,551 | MIT · [source](https://github.com/xyflow/xyflow) | Pointer |
| [@zag-js/dialog 1.49.5](https://www.npmjs.com/package/@zag-js/dialog/v/1.49.5) | [BO-59](#bo-59) | [2,104,005](https://www.npmjs.com/package/@zag-js/dialog) | Unspecified | 9 | 50,385 | MIT · [source](https://github.com/chakra-ui/zag/tree/main/packages/dialog) | No pointer |
| [ai 7.1.15](https://www.npmjs.com/package/ai/v/7.1.15) | [BO-01](#bo-01) [BO-22](#bo-22) [BO-24](#bo-24) | [51,706,937](https://www.npmjs.com/package/ai) | Yes `>=22` | 3 | 8,912,255 | Apache-2.0 · [source](https://github.com/vercel/ai) | Pointer |
| [ajv 8.20.0](https://www.npmjs.com/package/ajv/v/8.20.0) | [BO-04](#bo-04) [BO-21](#bo-21) | [579,838,277](https://www.npmjs.com/package/ajv) | Unspecified | 4 | 1,033,496 | MIT · [source](https://github.com/ajv-validator/ajv) | No pointer |
| [amqplib 2.4.4](https://www.npmjs.com/package/amqplib/v/2.4.4) | [BO-50](#bo-50) | [4,757,768](https://www.npmjs.com/package/amqplib) | Yes `>=18` | 0 | 384,444 | MIT · [source](https://github.com/amqp-node/amqplib) | Pointer |
| [arquero 8.0.3](https://www.npmjs.com/package/arquero/v/8.0.3) | [BO-33](#bo-33) | [101,318](https://www.npmjs.com/package/arquero) | Unspecified | 2 | 2,727,604 | BSD-3-Clause · [source](https://github.com/uwdata/arquero) | No pointer |
| [bullmq 6.9.0](https://www.npmjs.com/package/bullmq/v/6.9.0) | [BO-50](#bo-50) | [14,895,157](https://www.npmjs.com/package/bullmq) | Yes `>=14.18.0` | 5 | 3,642,012 | MIT · [source](https://github.com/taskforcesh/bullmq) | Pointer |
| [cacache 21.0.2](https://www.npmjs.com/package/cacache/v/21.0.2) | [BO-02](#bo-02) | [45,280,538](https://www.npmjs.com/package/cacache) | Yes `^22.22.2 \|\| ^24.15.0 \|\| >=26.0.0` | 10 | 64,916 | ISC · [source](https://github.com/npm/cacache) | Pointer |
| [cacheable-request 14.0.0](https://www.npmjs.com/package/cacheable-request/v/14.0.0) | [BO-02](#bo-02) | [50,884,964](https://www.npmjs.com/package/cacheable-request) | Yes `>=20` | 7 | 82,434 | MIT · [source](https://github.com/jaredwray/cacheable) | Pointer |
| [citty 0.2.2](https://www.npmjs.com/package/citty/v/0.2.2) | [BO-45](#bo-45) | [50,617,001](https://www.npmjs.com/package/citty) | Unspecified | 0 | 34,558 | MIT · [source](https://github.com/unjs/citty) | No pointer |
| [commander 15.1.0](https://www.npmjs.com/package/commander/v/15.1.0) | [BO-45](#bo-45) | [882,136,746](https://www.npmjs.com/package/commander) | Yes `>=22.12.0` | 0 | 207,052 | MIT · [source](https://github.com/tj/commander.js) | No pointer |
| [croner 11.2.0](https://www.npmjs.com/package/croner/v/11.2.0) | [BO-18](#bo-18) | [17,887,440](https://www.npmjs.com/package/croner) | Yes `>=18.0` | 0 | 241,748 | MIT · [source](https://github.com/Hexagon/croner) | Pointer |
| [cytoscape 3.35.1](https://www.npmjs.com/package/cytoscape/v/3.35.1) | [BO-58](#bo-58) | [31,656,132](https://www.npmjs.com/package/cytoscape) | Yes `>=0.10` | 0 | 5,835,687 | MIT · [source](https://github.com/cytoscape/cytoscape.js) | Pointer |
| [dependency-cruiser 18.9.1](https://www.npmjs.com/package/dependency-cruiser/v/18.9.1) | [BO-12](#bo-12) | [11,631,165](https://www.npmjs.com/package/dependency-cruiser) | Yes `^22\|\|^24\|\|>=26` | 18 | 1,068,851 | MIT · [source](https://github.com/sverweij/dependency-cruiser) | Pointer |
| [dependency-graph 1.0.0](https://www.npmjs.com/package/dependency-graph/v/1.0.0) | [BO-40](#bo-40) | [24,367,989](https://www.npmjs.com/package/dependency-graph) | Yes `>=4` | 0 | 40,715 | MIT · [source](https://github.com/jriecken/dependency-graph) | No pointer |
| [eslint 10.17.0](https://www.npmjs.com/package/eslint/v/10.17.0) | [BO-12](#bo-12) | [227,841,237](https://www.npmjs.com/package/eslint) | Yes `^20.19.0 \|\| ^22.13.0 \|\| >=24` | 30 | 2,990,121 | MIT · [source](https://github.com/eslint/eslint) | No pointer |
| [expo-linking 58.0.17](https://www.npmjs.com/package/expo-linking/v/58.0.17) | [BO-70](#bo-70) | [14,989,569](https://www.npmjs.com/package/expo-linking) | Unspecified | 2 | 143,920 | MIT · [source](https://github.com/expo/expo) | Pointer |
| [expo-server-sdk 8.0.0](https://www.npmjs.com/package/expo-server-sdk/v/8.0.0) | [BO-69](#bo-69) | [2,243,483](https://www.npmjs.com/package/expo-server-sdk) | Yes `>=22.12.0` | 2 | 28,746 | MIT · [source](https://github.com/expo/expo-server-sdk-node) | Pointer |
| [firebase-admin 14.7.0](https://www.npmjs.com/package/firebase-admin/v/14.7.0) | [BO-69](#bo-69) | [16,888,806](https://www.npmjs.com/package/firebase-admin) | Yes `>=22` | 7 | 1,437,699 | Apache-2.0 · [source](https://github.com/firebase/firebase-admin-node) | No pointer |
| [focus-trap 8.2.6](https://www.npmjs.com/package/focus-trap/v/8.2.6) | [BO-47](#bo-47) [BO-59](#bo-59) | [11,190,651](https://www.npmjs.com/package/focus-trap) | Unspecified | 1 | 920,234 | MIT · [source](https://github.com/focus-trap/focus-trap) | Pointer |
| [fuse.js 7.5.0](https://www.npmjs.com/package/fuse.js/v/7.5.0) | [BO-42](#bo-42) | [21,577,666](https://www.npmjs.com/package/fuse.js) | Yes `>=10` | 0 | 417,199 | Apache-2.0 · [source](https://github.com/krisk/Fuse) | No pointer |
| [googleapis 191.0.0](https://www.npmjs.com/package/googleapis/v/191.0.0) | [BO-63](#bo-63) | [14,349,812](https://www.npmjs.com/package/googleapis) | Yes `>=22.0.0` | 2 | 246,139,002 | Apache-2.0 · [source](https://github.com/googleapis/google-api-nodejs-client) | No pointer |
| [graphology-dag 0.4.1](https://www.npmjs.com/package/graphology-dag/v/0.4.1) | [BO-40](#bo-40) | [290,155](https://www.npmjs.com/package/graphology-dag) | Unspecified | 2 | 15,733 | MIT · [source](https://github.com/graphology/graphology) | No pointer |
| [h3 2.1.2](https://www.npmjs.com/package/h3/v/2.1.2) | [BO-46](#bo-46) | [46,318,961](https://www.npmjs.com/package/h3) | Yes `>=20.19.0` | 2 | 504,533 | MIT · [source](https://github.com/h3js/h3) | No pointer |
| [hono 5.0.3](https://www.npmjs.com/package/hono/v/5.0.3) | [BO-46](#bo-46) | [128,186,083](https://www.npmjs.com/package/hono) | Yes `>=22.12.0` | 0 | 716,602 | MIT · [source](https://github.com/honojs/hono) | Pointer |
| [howler 2.2.4](https://www.npmjs.com/package/howler/v/2.2.4) | [BO-73](#bo-73) | [1,646,706](https://www.npmjs.com/package/howler) | Unspecified | 0 | 318,465 | MIT · [source](https://github.com/goldfire/howler.js) | No pointer |
| [http-cache-semantics 4.3.0](https://www.npmjs.com/package/http-cache-semantics/v/4.3.0) | [BO-02](#bo-02) | [75,283,793](https://www.npmjs.com/package/http-cache-semantics) | Unspecified | 0 | 50,444 | BSD-2-Clause · [source](https://github.com/kornelski/http-cache-semantics) | No pointer |
| [jscpd 5.4.4](https://www.npmjs.com/package/jscpd/v/5.4.4) | [BO-12](#bo-12) | [8,029,861](https://www.npmjs.com/package/jscpd) | Yes `>=18` | 0 | 28,858 | MIT · [source](https://github.com/kucherenko/jscpd) | Pointer |
| [ky 2.3.0](https://www.npmjs.com/package/ky/v/2.3.0) | [BO-44](#bo-44) | [10,913,046](https://www.npmjs.com/package/ky) | Yes `>=22` | 0 | 605,752 | MIT · [source](https://github.com/sindresorhus/ky) | No pointer |
| [lit 3.3.3](https://www.npmjs.com/package/lit/v/3.3.3) | [BO-48](#bo-48) | [11,950,614](https://www.npmjs.com/package/lit) | Unspecified | 3 | 106,390 | BSD-3-Clause · [source](https://github.com/lit/lit) | Pointer |
| [matrix-js-sdk 45.4.0](https://www.npmjs.com/package/matrix-js-sdk/v/45.4.0) | [BO-49](#bo-49) | [487,382](https://www.npmjs.com/package/matrix-js-sdk) | Yes `>=22.0.0` | 12 | 11,907,578 | Apache-2.0 · [source](https://github.com/matrix-org/matrix-js-sdk) | Pointer |
| [minisearch 7.2.0](https://www.npmjs.com/package/minisearch/v/7.2.0) | [BO-08](#bo-08) [BO-42](#bo-42) | [7,813,456](https://www.npmjs.com/package/minisearch) | Unspecified | 0 | 826,513 | MIT · [source](https://github.com/lucaong/minisearch) | No pointer |
| [npm 12.2.3](https://www.npmjs.com/package/npm/v/12.2.3) | [BO-43](#bo-43) [BO-54](#bo-54) | [25,100,216](https://www.npmjs.com/package/npm) | Yes `^22.22.2 \|\| ^24.15.0 \|\| >=26.0.0` | 68 | 12,467,986 | Artistic-2.0 · [source](https://github.com/npm/cli) | No pointer |
| [octokit 5.0.7](https://www.npmjs.com/package/octokit/v/5.0.7) | [BO-07](#bo-07) | [4,214,975](https://www.npmjs.com/package/octokit) | Yes `>= 20` | 11 | 51,905 | MIT · [source](https://github.com/octokit/octokit.js) | Pointer |
| [openapi-fetch 0.17.0](https://www.npmjs.com/package/openapi-fetch/v/0.17.0) | [BO-44](#bo-44) | [20,115,738](https://www.npmjs.com/package/openapi-fetch) | Unspecified | 1 | 228,795 | MIT · [source](https://github.com/openapi-ts/openapi-typescript) | Pointer |
| [openid-client 6.9.1](https://www.npmjs.com/package/openid-client/v/6.9.1) | [BO-68](#bo-68) | [29,054,260](https://www.npmjs.com/package/openid-client) | Unspecified | 2 | 230,522 | MIT · [source](https://github.com/panva/openid-client) | Pointer |
| [openskills 1.5.0](https://www.npmjs.com/package/openskills/v/1.5.0) | [BO-41](#bo-41) | [3,257](https://www.npmjs.com/package/openskills) | Yes `>=20.6.0` | 4 | 51,007 | Apache-2.0 · [source](https://github.com/numman-ali/openskills) | No pointer |
| [orval 8.54.0](https://www.npmjs.com/package/orval/v/8.54.0) | [BO-44](#bo-44) | [5,547,926](https://www.npmjs.com/package/orval) | Yes `>=22.19.0` | 26 | 938,446 | MIT · [source](https://github.com/orval-labs/orval) | No pointer |
| [p-queue 10.0.0](https://www.npmjs.com/package/p-queue/v/10.0.0) | [BO-30](#bo-30) | [64,233,860](https://www.npmjs.com/package/p-queue) | Yes `>=22` | 0 | 103,398 | MIT · [source](https://github.com/sindresorhus/p-queue) | No pointer |
| [pnpm 12.30.1](https://www.npmjs.com/package/pnpm/v/12.30.1) | [BO-27](#bo-27) | [393,454,259](https://www.npmjs.com/package/pnpm) | Yes `>=18` | 0 | 5,067,988 | MIT · [source](https://github.com/pnpm/pnpm) | Pointer · **preinstall** · **postinstall** |
| [promptfoo 0.128.0](https://www.npmjs.com/package/promptfoo/v/0.128.0) | [BO-05](#bo-05) | [1,150,341](https://www.npmjs.com/package/promptfoo) | Yes `^22.22.2 \|\| ^24.15.0 \|\| >=26` | 73 | 36,522,845 | MIT · [source](https://github.com/promptfoo/promptfoo) | Pointer |
| [publint 0.3.25](https://www.npmjs.com/package/publint/v/0.3.25) | [BO-77](#bo-77) | [3,244,374](https://www.npmjs.com/package/publint) | Yes `>=18` | 4 | 117,447 | MIT · [source](https://github.com/publint/publint) | Pointer |
| [release-please 17.13.1](https://www.npmjs.com/package/release-please/v/17.13.1) | [BO-43](#bo-43) | [648,037](https://www.npmjs.com/package/release-please) | Yes `>=22.0.0` | 31 | 938,818 | Apache-2.0 · [source](https://github.com/googleapis/release-please) | No pointer |
| [rxjs 7.8.2](https://www.npmjs.com/package/rxjs/v/7.8.2) | [BO-32](#bo-32) | [157,338,875](https://www.npmjs.com/package/rxjs) | Unspecified | 1 | 4,497,673 | Apache-2.0 · [source](https://github.com/reactivex/rxjs) | No pointer |
| [single-spa 6.0.3](https://www.npmjs.com/package/single-spa/v/6.0.3) | [BO-48](#bo-48) | [576,363](https://www.npmjs.com/package/single-spa) | Unspecified | 0 | 2,115,778 | MIT · [source](https://github.com/single-spa/single-spa) | No pointer |
| [skills 1.11.0](https://www.npmjs.com/package/skills/v/1.11.0) | [BO-41](#bo-41) | [4,392,078](https://www.npmjs.com/package/skills) | Yes `>=22.20.0` | 3 | 1,029,970 | MIT · [source](https://github.com/vercel-labs/skills) | Pointer |
| [ssh2 2.0.0](https://www.npmjs.com/package/ssh2/v/2.0.0) | [BO-38](#bo-38) | [24,797,718](https://www.npmjs.com/package/ssh2) | Yes `>=16.0.0` | 2 | 1,095,453 | **Missing terms** · [source](https://github.com/mscdex/ssh2) | No pointer · **install** |
| [turbo 2.11.17](https://www.npmjs.com/package/turbo/v/2.11.17) | [BO-27](#bo-27) | [52,107,666](https://www.npmjs.com/package/turbo) | Unspecified | 0 | 808,823 | MIT · [source](https://github.com/vercel/turborepo) | Pointer |
| [undici 8.14.1](https://www.npmjs.com/package/undici/v/8.14.1) | [BO-02](#bo-02) | [396,048,822](https://www.npmjs.com/package/undici) | Yes `>=22.19.0` | 0 | 2,234,319 | MIT · [source](https://github.com/nodejs/undici) | Pointer |
| [vitepress 1.6.4](https://www.npmjs.com/package/vitepress/v/1.6.4) | [BO-56](#bo-56) | [2,007,359](https://www.npmjs.com/package/vitepress) | Unspecified | 18 | 2,754,396 | MIT · [source](https://github.com/vuejs/vitepress) | No pointer |
| [web-push 4.0.0](https://www.npmjs.com/package/web-push/v/4.0.0) | [BO-69](#bo-69) | [14,415,553](https://www.npmjs.com/package/web-push) | Yes `>= 16` | 4 | 48,465 | MPL-2.0 · [source](https://github.com/web-push-libs/web-push) | No pointer |
| [xstate 5.33.5](https://www.npmjs.com/package/xstate/v/5.33.5) | [BO-09](#bo-09) [BO-19](#bo-19) [BO-32](#bo-32) | [9,436,445](https://www.npmjs.com/package/xstate) | Unspecified | 0 | 2,322,626 | MIT · [source](https://github.com/statelyai/xstate) | Pointer |
| [yeoman-generator 10.6.0](https://www.npmjs.com/package/yeoman-generator/v/10.6.0) | [BO-54](#bo-54) | [1,104,580](https://www.npmjs.com/package/yeoman-generator) | Yes `^22.18.0 \|\| >=24.11.0` | 16 | 203,828 | BSD-2-Clause · [source](https://github.com/yeoman/generator) | Pointer |
| [zod 4.6.7](https://www.npmjs.com/package/zod/v/4.6.7) | [BO-21](#bo-21) | [528,175,157](https://www.npmjs.com/package/zod) | Unspecified | 0 | 6,148,944 | MIT · [source](https://github.com/colinhacks/zod) | Pointer |

## PyPI

The date belongs to the first listed file for the release. Python requirements come from project metadata. No comparable download series was collected.

| Package and registry version | Component | File upload | Python | Terms and source |
| --- | --- | --- | --- | --- |
| [ax-platform 1.3.1](https://pypi.org/project/ax-platform/1.3.1/) | [BO-62](#bo-62) | 2026-06-09 | `>=3.11` | MIT · [source](https://github.com/facebook/Ax) |
| [fastmcp 4.2.10](https://pypi.org/project/fastmcp/4.2.10/) | [BO-67](#bo-67) | 2026-12-15 | `>=3.11` | Apache-2.0 · [source](https://github.com/PrefectHQ/fastmcp) |
| [inspect-ai 0.3.298](https://pypi.org/project/inspect-ai/0.3.298/) | [BO-05](#bo-05) | 2026-12-16 | `>=3.11` | MIT License · [source](https://github.com/UKGovernmentBEIS/inspect_ai) |
| [litellm 1.114.2](https://pypi.org/project/litellm/1.114.2/) | [BO-22](#bo-22) [BO-25](#bo-25) | 2026-12-19 | `<3.16,>=3.10` | MIT · [source](https://github.com/BerriAI/litellm) |
| [optuna 5.1.0](https://pypi.org/project/optuna/5.1.0/) | [BO-62](#bo-62) | 2026-11-16 | `>=3.10` | Review at source · [source](https://github.com/optuna/optuna) |
| [scipy 1.18.1](https://pypi.org/project/scipy/1.18.1/) | [BO-61](#bo-61) | 2026-08-21 | `>=3.12` | Review at source · [source](https://github.com/scipy/scipy) |
| [statsmodels 0.15.0](https://pypi.org/project/statsmodels/0.15.0/) | [BO-61](#bo-61) | 2026-08-27 | `>=3.10` | BSD-3-Clause · [source](https://github.com/statsmodels/statsmodels) |

## Cargo

The release date and declared Rust minimum refer to the linked version. Recent counts are the rolling crate-wide `recent_downloads` at capture. The live counter changes. Keep these separate from the npm week.

| Package and registry version | Component | Published | Rust minimum | Recent downloads | Terms and source |
| --- | --- | --- | --- | ---: | --- |
| [hyperfine 2.0.0](https://crates.io/crates/hyperfine/2.0.0) | [BO-05](#bo-05) | 2026-10-07 | 1.97.0 | [117,001](https://crates.io/crates/hyperfine) | MIT OR Apache-2.0 · [source](https://github.com/sharkdp/hyperfine) |
| [jsonschema 0.66.1](https://crates.io/crates/jsonschema/0.66.1) | [BO-04](#bo-04) | 2026-12-14 | 1.85.0 | [61,876,312](https://crates.io/crates/jsonschema) | MIT · [source](https://github.com/Stranger6667/jsonschema) |
| [polars 0.55.2](https://crates.io/crates/polars/0.55.2) | [BO-33](#bo-33) | 2026-08-06 | Unspecified | [4,332,307](https://crates.io/crates/polars) | MIT · [source](https://github.com/pola-rs/polars) |
| [rmcp 3.16.0](https://crates.io/crates/rmcp/3.16.0) | [BO-53](#bo-53) | 2026-12-17 | 1.88 | [40,058,634](https://crates.io/crates/rmcp) | Apache-2.0 · [source](https://github.com/modelcontextprotocol/rust-sdk) |
| [sysinfo 0.40.5](https://crates.io/crates/sysinfo/0.40.5) | [BO-28](#bo-28) | 2026-11-30 | 1.95 | [73,542,684](https://crates.io/crates/sysinfo) | MIT · [source](https://github.com/GuillaumeGomez/sysinfo) |

## Renew the evidence

The following API paths reproduce the metadata lookup. The [saved observations](registry.json) preserve the figures at capture.

- npm · `https://registry.npmjs.org/{encoded-package}/{version}`. Encode the slash in a scoped name as `%2F`. For the recorded download window use `https://api.npmjs.org/downloads/point/2026-12-12:2026-12-18/{package}`.
- PyPI · `https://pypi.org/pypi/{package}/{version}/json`.
- Cargo · `https://crates.io/api/v1/crates/{crate}/{version}`. Read the rolling count from `https://crates.io/api/v1/crates/{crate}`.

1. To refresh candidates, read the npm `latest` manifest, PyPI project JSON or crates.io `max_stable_version`. Match identities and versions. Record deprecations, yanks, terms and source changes in the snapshot. Source links normalize repository shorthands, issue and release URLs to HTTPS. A truncated license becomes “Review at source”.
2. Query npm downloads for the same complete seven days and verify the returned name and date bounds. Use an existing node-semver installation to evaluate `semver.satisfies(node, requires)` for valid declared ranges. This capture used semver 7.8.5. Leave missing engines unknown. The offline check validates the saved fields without recalculating version compatibility.
3. Update scope totals in [registry.mts](registry.mts) when selections change. From the root, run `node docs/research/2026-12-17-reuse-options/registry.mts --write` to regenerate this page and `node docs/research/2026-12-17-reuse-options/registry.mts` to check it offline with Node 24.
4. For an override, record the affected caller, alternative, version, reason, owner decision and revisit condition in the [component review](README.md#review-one-component). Preserve contrary evidence. A new release alone does not change the selected approach.

## Components

The component name opens its reuse analysis. Package links open the reviewed releases. 145 associations include shared candidates. The 14 unsampled components still have a review.

### BO-01

**[Agent Runner](guide/01-13.md#bo-01)** · [@anthropic-ai/claude-agent-sdk 0.3.353](https://www.npmjs.com/package/@anthropic-ai/claude-agent-sdk/v/0.3.353) **(review terms)** · [@openai/agents 0.24.0](https://www.npmjs.com/package/@openai/agents/v/0.24.0) · [@openai/codex 0.179.0](https://www.npmjs.com/package/@openai/codex/v/0.179.0) · [@openai/codex-sdk 0.179.0](https://www.npmjs.com/package/@openai/codex-sdk/v/0.179.0) · [ai 7.1.15](https://www.npmjs.com/package/ai/v/7.1.15)

### BO-02

**[GitHub Access](guide/01-13.md#bo-02)** · [@octokit/plugin-retry 8.1.1](https://www.npmjs.com/package/@octokit/plugin-retry/v/8.1.1) · [@octokit/plugin-throttling 11.0.5](https://www.npmjs.com/package/@octokit/plugin-throttling/v/11.0.5) · [@octokit/request 10.0.19](https://www.npmjs.com/package/@octokit/request/v/10.0.19) · [cacache 21.0.2](https://www.npmjs.com/package/cacache/v/21.0.2) · [cacheable-request 14.0.0](https://www.npmjs.com/package/cacheable-request/v/14.0.0) · [http-cache-semantics 4.3.0](https://www.npmjs.com/package/http-cache-semantics/v/4.3.0) · [undici 8.14.1](https://www.npmjs.com/package/undici/v/8.14.1)

### BO-03

**[Work Claims](guide/01-13.md#bo-03)** · No registry sample.

### BO-04

**[Shared Contracts](guide/01-13.md#bo-04)** · [ajv 8.20.0](https://www.npmjs.com/package/ajv/v/8.20.0) · [jsonschema 0.66.1](https://crates.io/crates/jsonschema/0.66.1)

### BO-05

**[Experiments](guide/01-13.md#bo-05)** · [promptfoo 0.128.0](https://www.npmjs.com/package/promptfoo/v/0.128.0) · [inspect-ai 0.3.298](https://pypi.org/project/inspect-ai/0.3.298/) · [hyperfine 2.0.0](https://crates.io/crates/hyperfine/2.0.0)

### BO-06

**[Main Branch Health](guide/01-13.md#bo-06)** · [@octokit/rest 22.0.1](https://www.npmjs.com/package/@octokit/rest/v/22.0.1)

### BO-07

**[Issue Tracker](guide/01-13.md#bo-07)** · [@linear/sdk 104.3.0](https://www.npmjs.com/package/@linear/sdk/v/104.3.0) · [octokit 5.0.7](https://www.npmjs.com/package/octokit/v/5.0.7)

### BO-08

**[Request Intake](guide/01-13.md#bo-08)** · [minisearch 7.2.0](https://www.npmjs.com/package/minisearch/v/7.2.0)

### BO-09

**[Ticket Handling](guide/01-13.md#bo-09)** · [@temporalio/workflow 1.28.0](https://www.npmjs.com/package/@temporalio/workflow/v/1.28.0) · [xstate 5.33.5](https://www.npmjs.com/package/xstate/v/5.33.5)

### BO-10

**[PR Evidence Check](guide/01-13.md#bo-10)** · No registry sample.

### BO-11

**[Merge Queue](guide/01-13.md#bo-11)** · No registry sample.

### BO-12

**[Code Health](guide/01-13.md#bo-12)** · [dependency-cruiser 18.9.1](https://www.npmjs.com/package/dependency-cruiser/v/18.9.1) · [eslint 10.17.0](https://www.npmjs.com/package/eslint/v/10.17.0) · [jscpd 5.4.4](https://www.npmjs.com/package/jscpd/v/5.4.4)

### BO-13

**[Agent Sandbox](guide/01-13.md#bo-13)** · No registry sample.

### BO-14

**[Review Policy](guide/14-26.md#bo-14)** · [@open-policy-agent/opa-wasm 1.10.0](https://www.npmjs.com/package/@open-policy-agent/opa-wasm/v/1.10.0)

### BO-15

**[Request](guide/14-26.md#bo-15)** · No registry sample.

### BO-16

**[Message Bus](guide/14-26.md#bo-16)** · [@nats-io/jetstream 3.5.0](https://www.npmjs.com/package/@nats-io/jetstream/v/3.5.0) · [@nats-io/transport-node 3.5.0](https://www.npmjs.com/package/@nats-io/transport-node/v/3.5.0)

### BO-17

**[Repository Events](guide/14-26.md#bo-17)** · [@octokit/webhooks 14.4.0](https://www.npmjs.com/package/@octokit/webhooks/v/14.4.0) · [@octokit/webhooks-methods 6.0.0](https://www.npmjs.com/package/@octokit/webhooks-methods/v/6.0.0)

### BO-18

**[Triggers](guide/14-26.md#bo-18)** · [croner 11.2.0](https://www.npmjs.com/package/croner/v/11.2.0)

### BO-19

**[Workflow Engine](guide/14-26.md#bo-19)** · [@dbos-inc/dbos-sdk 5.9.0](https://www.npmjs.com/package/@dbos-inc/dbos-sdk/v/5.9.0) · [@langchain/langgraph 1.8.1](https://www.npmjs.com/package/@langchain/langgraph/v/1.8.1) · [@temporalio/workflow 1.28.0](https://www.npmjs.com/package/@temporalio/workflow/v/1.28.0) · [xstate 5.33.5](https://www.npmjs.com/package/xstate/v/5.33.5)

### BO-20

**[Capability Routing](guide/14-26.md#bo-20)** · [@agentclientprotocol/sdk 2.15.0](https://www.npmjs.com/package/@agentclientprotocol/sdk/v/2.15.0) · [@modelcontextprotocol/client 2.6.0](https://www.npmjs.com/package/@modelcontextprotocol/client/v/2.6.0) · [@modelcontextprotocol/server 2.6.0](https://www.npmjs.com/package/@modelcontextprotocol/server/v/2.6.0)

### BO-21

**[Configuration](guide/14-26.md#bo-21)** · [@standard-schema/spec 1.1.0](https://www.npmjs.com/package/@standard-schema/spec/v/1.1.0) · [ajv 8.20.0](https://www.npmjs.com/package/ajv/v/8.20.0) · [zod 4.6.7](https://www.npmjs.com/package/zod/v/4.6.7)

### BO-22

**[Usage Ledger](guide/14-26.md#bo-22)** · [ai 7.1.15](https://www.npmjs.com/package/ai/v/7.1.15) · [litellm 1.114.2](https://pypi.org/project/litellm/1.114.2/)

### BO-23

**[Quota Monitor](guide/14-26.md#bo-23)** · [@openai/codex 0.179.0](https://www.npmjs.com/package/@openai/codex/v/0.179.0)

### BO-24

**[Provider Selection](guide/14-26.md#bo-24)** · [@openai/codex 0.179.0](https://www.npmjs.com/package/@openai/codex/v/0.179.0) · [ai 7.1.15](https://www.npmjs.com/package/ai/v/7.1.15)

### BO-25

**[Spend Limits](guide/14-26.md#bo-25)** · [litellm 1.114.2](https://pypi.org/project/litellm/1.114.2/)

### BO-26

**[Workspace Manager](guide/14-26.md#bo-26)** · No registry sample.

### BO-27

**[Workspace Prewarming](guide/27-39.md#bo-27)** · [pnpm 12.30.1](https://www.npmjs.com/package/pnpm/v/12.30.1) **(preinstall, postinstall)** · [turbo 2.11.17](https://www.npmjs.com/package/turbo/v/2.11.17)

### BO-28

**[Host Capacity](guide/27-39.md#bo-28)** · [sysinfo 0.40.5](https://crates.io/crates/sysinfo/0.40.5)

### BO-29

**[Build Queue](guide/27-39.md#bo-29)** · No registry sample.

### BO-30

**[Scheduler](guide/27-39.md#bo-30)** · [p-queue 10.0.0](https://www.npmjs.com/package/p-queue/v/10.0.0)

### BO-31

**[Run Telemetry](guide/27-39.md#bo-31)** · [@opentelemetry/api 1.10.0](https://www.npmjs.com/package/@opentelemetry/api/v/1.10.0) · [@opentelemetry/sdk-node 0.303.0](https://www.npmjs.com/package/@opentelemetry/sdk-node/v/0.303.0)

### BO-32

**[Run Snapshots](guide/27-39.md#bo-32)** · [@reduxjs/toolkit 2.16.0](https://www.npmjs.com/package/@reduxjs/toolkit/v/2.16.0) · [rxjs 7.8.2](https://www.npmjs.com/package/rxjs/v/7.8.2) · [xstate 5.33.5](https://www.npmjs.com/package/xstate/v/5.33.5)

### BO-33

**[Analytics](guide/27-39.md#bo-33)** · [@duckdb/node-api 2.0.1-r.1](https://www.npmjs.com/package/@duckdb/node-api/v/2.0.1-r.1) · [arquero 8.0.3](https://www.npmjs.com/package/arquero/v/8.0.3) · [polars 0.55.2](https://crates.io/crates/polars/0.55.2)

### BO-34

**[CI Diagnosis](guide/27-39.md#bo-34)** · No registry sample.

### BO-35

**[Incident Alerts](guide/27-39.md#bo-35)** · No registry sample.

### BO-36

**[Attention Inbox](guide/27-39.md#bo-36)** · [@knocklabs/react 0.15.1](https://www.npmjs.com/package/@knocklabs/react/v/0.15.1) · [@novu/react 3.22.0](https://www.npmjs.com/package/@novu/react/v/3.22.0)

### BO-37

**[Project Runtime](guide/27-39.md#bo-37)** · No registry sample.

### BO-38

**[Machine Gateway](guide/27-39.md#bo-38)** · [ssh2 2.0.0](https://www.npmjs.com/package/ssh2/v/2.0.0) **(review terms, install)**

### BO-39

**[Fleet View](guide/27-39.md#bo-39)** · [@napi-rs/cli 3.12.0](https://www.npmjs.com/package/@napi-rs/cli/v/3.12.0) · [@tanstack/vue-query 5.108.9](https://www.npmjs.com/package/@tanstack/vue-query/v/5.108.9)

### BO-40

**[Build Order](guide/40-52.md#bo-40)** · [@dagrejs/graphlib 4.1.0](https://www.npmjs.com/package/@dagrejs/graphlib/v/4.1.0) · [dependency-graph 1.0.0](https://www.npmjs.com/package/dependency-graph/v/1.0.0) · [graphology-dag 0.4.1](https://www.npmjs.com/package/graphology-dag/v/0.4.1)

### BO-41

**[Skill Manager](guide/40-52.md#bo-41)** · [openskills 1.5.0](https://www.npmjs.com/package/openskills/v/1.5.0) · [skills 1.11.0](https://www.npmjs.com/package/skills/v/1.11.0)

### BO-42

**[Skill Directory](guide/40-52.md#bo-42)** · [fuse.js 7.5.0](https://www.npmjs.com/package/fuse.js/v/7.5.0) · [minisearch 7.2.0](https://www.npmjs.com/package/minisearch/v/7.2.0)

### BO-43

**[Release Automation](guide/40-52.md#bo-43)** · [@changesets/cli 3.2.0](https://www.npmjs.com/package/@changesets/cli/v/3.2.0) · [npm 12.2.3](https://www.npmjs.com/package/npm/v/12.2.3) · [release-please 17.13.1](https://www.npmjs.com/package/release-please/v/17.13.1)

### BO-44

**[Aiur SDK](guide/40-52.md#bo-44)** · [ky 2.3.0](https://www.npmjs.com/package/ky/v/2.3.0) · [openapi-fetch 0.17.0](https://www.npmjs.com/package/openapi-fetch/v/0.17.0) · [orval 8.54.0](https://www.npmjs.com/package/orval/v/8.54.0)

### BO-45

**[CLI](guide/40-52.md#bo-45)** · [citty 0.2.2](https://www.npmjs.com/package/citty/v/0.2.2) · [commander 15.1.0](https://www.npmjs.com/package/commander/v/15.1.0)

### BO-46

**[Web API Host](guide/40-52.md#bo-46)** · [@fastify/sse 0.7.0](https://www.npmjs.com/package/@fastify/sse/v/0.7.0) · [h3 2.1.2](https://www.npmjs.com/package/h3/v/2.1.2) · [hono 5.0.3](https://www.npmjs.com/package/hono/v/5.0.3)

### BO-47

**[UI Kit](guide/40-52.md#bo-47)** · [@radix-ui/react-dialog 1.3.6](https://www.npmjs.com/package/@radix-ui/react-dialog/v/1.3.6) · [focus-trap 8.2.6](https://www.npmjs.com/package/focus-trap/v/8.2.6)

### BO-48

**[Dashboard](guide/40-52.md#bo-48)** · [@hotwired/stimulus 3.2.2](https://www.npmjs.com/package/@hotwired/stimulus/v/3.2.2) · [lit 3.3.3](https://www.npmjs.com/package/lit/v/3.3.3) · [single-spa 6.0.3](https://www.npmjs.com/package/single-spa/v/6.0.3)

### BO-49

**[Shared Chat](guide/40-52.md#bo-49)** · [matrix-js-sdk 45.4.0](https://www.npmjs.com/package/matrix-js-sdk/v/45.4.0)

### BO-50

**[Message Delivery](guide/40-52.md#bo-50)** · [@nats-io/jetstream 3.5.0](https://www.npmjs.com/package/@nats-io/jetstream/v/3.5.0) · [amqplib 2.4.4](https://www.npmjs.com/package/amqplib/v/2.4.4) · [bullmq 6.9.0](https://www.npmjs.com/package/bullmq/v/6.9.0)

### BO-51

**[Agent Transcripts](guide/40-52.md#bo-51)** · [@anthropic-ai/claude-agent-sdk 0.3.353](https://www.npmjs.com/package/@anthropic-ai/claude-agent-sdk/v/0.3.353) **(review terms)** · [@openai/codex 0.179.0](https://www.npmjs.com/package/@openai/codex/v/0.179.0)

### BO-52

**[TUI](guide/40-52.md#bo-52)** · No registry sample.

### BO-53

**[MCP Server](guide/53-65.md#bo-53)** · [@modelcontextprotocol/node 2.1.3](https://www.npmjs.com/package/@modelcontextprotocol/node/v/2.1.3) · [@modelcontextprotocol/server 2.6.0](https://www.npmjs.com/package/@modelcontextprotocol/server/v/2.6.0) · [rmcp 3.16.0](https://crates.io/crates/rmcp/3.16.0)

### BO-54

**[Project Setup](guide/53-65.md#bo-54)** · [@clack/prompts 1.9.0](https://www.npmjs.com/package/@clack/prompts/v/1.9.0) · [npm 12.2.3](https://www.npmjs.com/package/npm/v/12.2.3) · [yeoman-generator 10.6.0](https://www.npmjs.com/package/yeoman-generator/v/10.6.0)

### BO-55

**[Research Spike](guide/53-65.md#bo-55)** · [@fission-ai/openspec 2.4.1](https://www.npmjs.com/package/@fission-ai/openspec/v/2.4.1)

### BO-56

**[Documentation Site](guide/53-65.md#bo-56)** · [@astrojs/starlight 0.43.3](https://www.npmjs.com/package/@astrojs/starlight/v/0.43.3) · [vitepress 1.6.4](https://www.npmjs.com/package/vitepress/v/1.6.4)

### BO-57

**[Release Manager](guide/53-65.md#bo-57)** · No registry sample.

### BO-58

**[Build Activity Board](guide/53-65.md#bo-58)** · [@tanstack/virtual-core 3.22.2](https://www.npmjs.com/package/@tanstack/virtual-core/v/3.22.2) · [@xyflow/react 13.1.0](https://www.npmjs.com/package/@xyflow/react/v/13.1.0) · [cytoscape 3.35.1](https://www.npmjs.com/package/cytoscape/v/3.35.1)

### BO-59

**[Ticket Details](guide/53-65.md#bo-59)** · [@radix-ui/react-dialog 1.3.6](https://www.npmjs.com/package/@radix-ui/react-dialog/v/1.3.6) · [@zag-js/dialog 1.49.5](https://www.npmjs.com/package/@zag-js/dialog/v/1.49.5) · [focus-trap 8.2.6](https://www.npmjs.com/package/focus-trap/v/8.2.6)

### BO-60

**[Conversation Widget](guide/53-65.md#bo-60)** · [@ai-sdk/react 4.0.211](https://www.npmjs.com/package/@ai-sdk/react/v/4.0.211) · [@assistant-ui/react 0.15.43](https://www.npmjs.com/package/@assistant-ui/react/v/0.15.43)

### BO-61

**[Experiment Statistics](guide/53-65.md#bo-61)** · [scipy 1.18.1](https://pypi.org/project/scipy/1.18.1/) **(review terms)** · [statsmodels 0.15.0](https://pypi.org/project/statsmodels/0.15.0/)

### BO-62

**[Configuration Optimizer](guide/53-65.md#bo-62)** · [@openfeature/server-sdk 1.23.0](https://www.npmjs.com/package/@openfeature/server-sdk/v/1.23.0) · [ax-platform 1.3.1](https://pypi.org/project/ax-platform/1.3.1/) · [optuna 5.1.0](https://pypi.org/project/optuna/5.1.0/) **(review terms)**

### BO-63

**[Artifact Bridge](guide/53-65.md#bo-63)** · [@aws-sdk/client-s3 3.1194.0](https://www.npmjs.com/package/@aws-sdk/client-s3/v/3.1194.0) · [googleapis 191.0.0](https://www.npmjs.com/package/googleapis/v/191.0.0)

### BO-64

**[Host Actions](guide/53-65.md#bo-64)** · [@kubernetes/client-node 2.0.3](https://www.npmjs.com/package/@kubernetes/client-node/v/2.0.3)

### BO-65

**[Session Launcher](guide/53-65.md#bo-65)** · No registry sample.

### BO-66

**[Notification Rules](guide/66-78.md#bo-66)** · [@knocklabs/node 1.44.0](https://www.npmjs.com/package/@knocklabs/node/v/1.44.0)

### BO-67

**[MCP Builder](guide/66-78.md#bo-67)** · [@modelcontextprotocol/inspector 2.20.0](https://www.npmjs.com/package/@modelcontextprotocol/inspector/v/2.20.0) **(review terms, postinstall)** · [@modelcontextprotocol/server 2.6.0](https://www.npmjs.com/package/@modelcontextprotocol/server/v/2.6.0) · [fastmcp 4.2.10](https://pypi.org/project/fastmcp/4.2.10/)

### BO-68

**[Device Pairing](guide/66-78.md#bo-68)** · [openid-client 6.9.1](https://www.npmjs.com/package/openid-client/v/6.9.1)

### BO-69

**[Push Relay](guide/66-78.md#bo-69)** · [expo-server-sdk 8.0.0](https://www.npmjs.com/package/expo-server-sdk/v/8.0.0) · [firebase-admin 14.7.0](https://www.npmjs.com/package/firebase-admin/v/14.7.0) · [web-push 4.0.0](https://www.npmjs.com/package/web-push/v/4.0.0)

### BO-70

**[Phone App](guide/66-78.md#bo-70)** · [@capacitor/app 9.0.2](https://www.npmjs.com/package/@capacitor/app/v/9.0.2) · [expo-linking 58.0.17](https://www.npmjs.com/package/expo-linking/v/58.0.17)

### BO-71

**[Watch App](guide/66-78.md#bo-71)** · No registry sample.

### BO-72

**[Speech Transcription](guide/66-78.md#bo-72)** · [@deepgram/sdk 5.24.0](https://www.npmjs.com/package/@deepgram/sdk/v/5.24.0)

### BO-73

**[Speech Synthesis](guide/66-78.md#bo-73)** · [howler 2.2.4](https://www.npmjs.com/package/howler/v/2.2.4)

### BO-74

**[ElevenLabs Adapter](guide/66-78.md#bo-74)** · [@ai-sdk/elevenlabs 3.0.101](https://www.npmjs.com/package/@ai-sdk/elevenlabs/v/3.0.101) · [@elevenlabs/elevenlabs-js 2.85.0](https://www.npmjs.com/package/@elevenlabs/elevenlabs-js/v/2.85.0)

### BO-75

**[Voice Conversation](guide/66-78.md#bo-75)** · [@livekit/agents 1.12.1](https://www.npmjs.com/package/@livekit/agents/v/1.12.1) · [@openai/agents 0.24.0](https://www.npmjs.com/package/@openai/agents/v/0.24.0) · [@ricky0123/vad-web 0.0.31](https://www.npmjs.com/package/@ricky0123/vad-web/v/0.0.31) **(missing repository)**

### BO-76

**[Stream Deck](guide/66-78.md#bo-76)** · [@companion-module/base 2.2.2](https://www.npmjs.com/package/@companion-module/base/v/2.2.2) **(excludes Node 24.22.3)** · [@elgato-stream-deck/node 7.9.0](https://www.npmjs.com/package/@elgato-stream-deck/node/v/7.9.0) · [@elgato/streamdeck 3.0.8](https://www.npmjs.com/package/@elgato/streamdeck/v/3.0.8)

### BO-77

**[Component Tests](guide/66-78.md#bo-77)** · [@arethetypeswrong/cli 0.18.6](https://www.npmjs.com/package/@arethetypeswrong/cli/v/0.18.6) · [@playwright/test 1.66.1](https://www.npmjs.com/package/@playwright/test/v/1.66.1) · [publint 0.3.25](https://www.npmjs.com/package/publint/v/0.3.25)

### BO-78

**[Executor](guide/66-78.md#bo-78)** · [@anthropic-ai/claude-agent-sdk 0.3.353](https://www.npmjs.com/package/@anthropic-ai/claude-agent-sdk/v/0.3.353) **(review terms)** · [@openai/agents 0.24.0](https://www.npmjs.com/package/@openai/agents/v/0.24.0) · [@openai/codex-sdk 0.179.0](https://www.npmjs.com/package/@openai/codex-sdk/v/0.179.0)
