# Package evidence for Aiur V1

**2026-12-20** · 123 packages across 64 components. [Find a component](#components) · [npm](#npm) · [PyPI](#pypi) · [Cargo](#cargo) · [Renew the evidence](#renew-the-evidence)

Compare an adapter with the [direct approach](REPORT.md) for the same caller. A registry listing carries no approval to install, copy, ship or start a trial. No candidate was installed or run for this registry survey.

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

The direct count covers keys in `dependencies`. The size comes from `dist.unpackedSize` for the package alone. For [Artifact Bridge](#bo-63), [googleapis 191.0.0](https://registry.npmjs.org/googleapis/191.0.0) declares 2 direct dependencies but occupies 246,139,002 bytes unpacked before dependencies. Measure the resolved tree, optional binaries, startup time and installed size separately.

**Measured examples** · In the [Linux x64 installation study](probes/GRAPHS.md#local-installation-cost), [OpenAI Agents](#bo-01) 0.24.0 plus Zod occupied 75,872,568 bytes across 27 packages. Its manifest alone reports 23,685 unpacked bytes for the top-level package. [LangGraph](#bo-19) 1.8.1 with core, the Postgres saver and pg occupied 55,564,618 bytes across 38 packages, excluding the database.

The optional [Build Order](#bo-40) comparison paired graphology-dag with Graphology. The study measured 3,336,070 bytes for the pair and its dependencies. The direct walk remains the default. Use the [historical versions](probes/graph-versions.json) for reproduction. A newer registry entry does not extend a previous result to that version.

| Package and registry version | Component | Weekly downloads | Node 24.22.3 | Direct | Bytes | Terms and source | Attestation and hooks |
| --- | --- | ---: | --- | ---: | ---: | --- | --- |
| [@agentclientprotocol/sdk 2.15.0](https://registry.npmjs.org/@agentclientprotocol%2Fsdk/2.15.0) | [BO-20](#bo-20) | [9,524,623](https://api.npmjs.org/downloads/point/2026-12-12:2026-12-18/@agentclientprotocol/sdk) | Unspecified | 0 | 5,550,982 | Apache-2.0 · [source](https://github.com/agentclientprotocol/typescript-sdk) | Pointer |
| [@ai-sdk/elevenlabs 3.0.101](https://registry.npmjs.org/@ai-sdk%2Felevenlabs/3.0.101) | [BO-74](#bo-74) | [454,518](https://api.npmjs.org/downloads/point/2026-12-12:2026-12-18/@ai-sdk/elevenlabs) | Yes `>=22` | 2 | 472,179 | Apache-2.0 · [source](https://github.com/vercel/ai) | Pointer |
| [@ai-sdk/react 4.0.211](https://registry.npmjs.org/@ai-sdk%2Freact/4.0.211) | [BO-60](#bo-60) | [14,969,276](https://api.npmjs.org/downloads/point/2026-12-12:2026-12-18/@ai-sdk/react) | Yes `>=22` | 6 | 356,233 | Apache-2.0 · [source](https://github.com/vercel/ai) | Pointer |
| [@anthropic-ai/claude-agent-sdk 0.3.353](https://registry.npmjs.org/@anthropic-ai%2Fclaude-agent-sdk/0.3.353) | [BO-01](#bo-01) [BO-51](#bo-51) [BO-78](#bo-78) | [22,859,725](https://api.npmjs.org/downloads/point/2026-12-12:2026-12-18/@anthropic-ai/claude-agent-sdk) | Yes `>=18.14.0` | 0 | 5,557,650 | SEE LICENSE IN README.md · [source](https://github.com/anthropics/claude-agent-sdk-typescript) | No pointer |
| [@arethetypeswrong/cli 0.18.6](https://registry.npmjs.org/@arethetypeswrong%2Fcli/0.18.6) | [BO-77](#bo-77) | [1,869,604](https://api.npmjs.org/downloads/point/2026-12-12:2026-12-18/@arethetypeswrong/cli) | Yes `>=20` | 7 | 66,483 | MIT · [source](https://github.com/arethetypeswrong/arethetypeswrong.github.io) | Pointer |
| [@assistant-ui/react 0.15.43](https://registry.npmjs.org/@assistant-ui%2Freact/0.15.43) | [BO-60](#bo-60) | [3,945,275](https://api.npmjs.org/downloads/point/2026-12-12:2026-12-18/@assistant-ui/react) | Unspecified | 10 | 3,012,038 | MIT · [source](https://github.com/assistant-ui/assistant-ui) | Pointer |
| [@astrojs/starlight 0.43.3](https://registry.npmjs.org/@astrojs%2Fstarlight/0.43.3) | [BO-56](#bo-56) | [2,939,015](https://api.npmjs.org/downloads/point/2026-12-12:2026-12-18/@astrojs/starlight) | Unspecified | 26 | 1,176,164 | MIT · [source](https://github.com/withastro/starlight) | Pointer |
| [@aws-sdk/client-s3 3.1194.0](https://registry.npmjs.org/@aws-sdk%2Fclient-s3/3.1194.0) | [BO-63](#bo-63) | [85,720,107](https://api.npmjs.org/downloads/point/2026-12-12:2026-12-18/@aws-sdk/client-s3) | Yes `>=20.0.0` | 11 | 3,038,369 | Apache-2.0 · [source](https://github.com/aws/aws-sdk-js-v3) | No pointer |
| [@capacitor/app 9.0.2](https://registry.npmjs.org/@capacitor%2Fapp/9.0.2) | [BO-70](#bo-70) | [5,918,479](https://api.npmjs.org/downloads/point/2026-12-12:2026-12-18/@capacitor/app) | Unspecified | 0 | 104,502 | MIT · [source](https://github.com/ionic-team/capacitor-plugins) | Pointer |
| [@changesets/cli 3.2.0](https://registry.npmjs.org/@changesets%2Fcli/3.2.0) | [BO-43](#bo-43) | [9,525,677](https://api.npmjs.org/downloads/point/2026-12-12:2026-12-18/@changesets/cli) | Yes `^22.11 \|\| ^24 \|\| >=26` | 21 | 91,112 | MIT · [source](https://github.com/changesets/changesets) | Pointer |
| [@clack/prompts 1.9.0](https://registry.npmjs.org/@clack%2Fprompts/1.9.0) | [BO-54](#bo-54) | [52,793,317](https://api.npmjs.org/downloads/point/2026-12-12:2026-12-18/@clack/prompts) | Yes `>= 20.12.0` | 4 | 94,642 | MIT · [source](https://github.com/bombshell-dev/clack) | Pointer |
| [@companion-module/base 2.2.2](https://registry.npmjs.org/@companion-module%2Fbase/2.2.2) | [BO-76](#bo-76) | [30,503](https://api.npmjs.org/downloads/point/2026-12-12:2026-12-18/@companion-module/base) | **No** `^22.20 \|\| ^26.5` | 2 | 371,114 | MIT · [source](https://github.com/bitfocus/companion-module-base) | Pointer |
| [@dagrejs/graphlib 4.1.0](https://registry.npmjs.org/@dagrejs%2Fgraphlib/4.1.0) | [BO-40](#bo-40) | [11,246,298](https://api.npmjs.org/downloads/point/2026-12-12:2026-12-18/@dagrejs/graphlib) | Unspecified | 0 | 496,465 | MIT · [source](https://github.com/dagrejs/graphlib) | No pointer |
| [@dbos-inc/dbos-sdk 5.9.0](https://registry.npmjs.org/@dbos-inc%2Fdbos-sdk/5.9.0) | [BO-19](#bo-19) | [917,454](https://api.npmjs.org/downloads/point/2026-12-12:2026-12-18/@dbos-inc/dbos-sdk) | Yes `>=20` | 5 | 2,350,117 | MIT · [source](https://github.com/dbos-inc/dbos-transact-ts) | Pointer |
| [@deepgram/sdk 5.24.0](https://registry.npmjs.org/@deepgram%2Fsdk/5.24.0) | [BO-72](#bo-72) | [1,397,875](https://api.npmjs.org/downloads/point/2026-12-12:2026-12-18/@deepgram/sdk) | Yes `>=18.0.0` | 1 | 2,994,233 | MIT · [source](https://github.com/deepgram/deepgram-js-sdk) | Pointer |
| [@duckdb/node-api 2.0.1-r.1](https://registry.npmjs.org/@duckdb%2Fnode-api/2.0.1-r.1) | [BO-33](#bo-33) | [5,129,793](https://api.npmjs.org/downloads/point/2026-12-12:2026-12-18/@duckdb/node-api) | Unspecified | 1 | 689,507 | MIT · [source](https://github.com/duckdb/duckdb-node-neo) | Pointer |
| [@elevenlabs/elevenlabs-js 2.85.0](https://registry.npmjs.org/@elevenlabs%2Felevenlabs-js/2.85.0) | [BO-74](#bo-74) | [1,819,419](https://api.npmjs.org/downloads/point/2026-12-12:2026-12-18/@elevenlabs/elevenlabs-js) | Yes `>=18.0.0` | 1 | 37,005,568 | MIT · [source](https://github.com/elevenlabs/elevenlabs-js) | Pointer |
| [@elgato-stream-deck/node 7.9.0](https://registry.npmjs.org/@elgato-stream-deck%2Fnode/7.9.0) | [BO-76](#bo-76) | [4,010](https://api.npmjs.org/downloads/point/2026-12-12:2026-12-18/@elgato-stream-deck/node) | Yes `>=18.18` | 6 | 43,116 | MIT · [source](https://github.com/Julusian/node-elgato-stream-deck) | Pointer |
| [@elgato/streamdeck 3.0.8](https://registry.npmjs.org/@elgato%2Fstreamdeck/3.0.8) | [BO-76](#bo-76) | [32,376](https://api.npmjs.org/downloads/point/2026-12-12:2026-12-18/@elgato/streamdeck) | Yes `>=20.5.1` | 3 | 23,695,630 | MIT · [source](https://github.com/elgatosf/streamdeck) | Pointer |
| [@fastify/sse 0.7.0](https://registry.npmjs.org/@fastify%2Fsse/0.7.0) | [BO-46](#bo-46) | [494,423](https://api.npmjs.org/downloads/point/2026-12-12:2026-12-18/@fastify/sse) | Yes `>=20.20.2` | 2 | 168,830 | MIT · [source](https://github.com/fastify/sse) | Pointer |
| [@fission-ai/openspec 2.4.1](https://registry.npmjs.org/@fission-ai%2Fopenspec/2.4.1) | [BO-55](#bo-55) | [2,086,790](https://api.npmjs.org/downloads/point/2026-12-12:2026-12-18/@fission-ai/openspec) | Yes `>=22.20.0` | 13 | 2,753,043 | MIT · [source](https://github.com/Fission-AI/OpenSpec) | Pointer |
| [@hotwired/stimulus 3.2.2](https://registry.npmjs.org/@hotwired%2Fstimulus/3.2.2) | [BO-48](#bo-48) | [1,359,312](https://api.npmjs.org/downloads/point/2026-12-12:2026-12-18/@hotwired/stimulus) | Unspecified | 0 | 268,466 | MIT · [source](https://github.com/hotwired/stimulus) | No pointer |
| [@knocklabs/node 1.44.0](https://registry.npmjs.org/@knocklabs%2Fnode/1.44.0) | [BO-66](#bo-66) | [992,632](https://api.npmjs.org/downloads/point/2026-12-12:2026-12-18/@knocklabs/node) | Unspecified | 1 | 1,993,259 | Apache-2.0 · [source](https://github.com/knocklabs/knock-node) | Pointer |
| [@knocklabs/react 0.15.1](https://registry.npmjs.org/@knocklabs%2Freact/0.15.1) | [BO-36](#bo-36) | [466,269](https://api.npmjs.org/downloads/point/2026-12-12:2026-12-18/@knocklabs/react) | Unspecified | 17 | 1,060,224 | MIT · [source](https://github.com/knocklabs/javascript) | Pointer |
| [@kubernetes/client-node 2.0.3](https://registry.npmjs.org/@kubernetes%2Fclient-node/2.0.3) | [BO-64](#bo-64) | [5,459,444](https://api.npmjs.org/downloads/point/2026-12-12:2026-12-18/@kubernetes/client-node) | Unspecified | 15 | 55,546,910 | Apache-2.0 · [source](https://github.com/kubernetes-client/javascript) | Pointer |
| [@langchain/langgraph 1.8.1](https://registry.npmjs.org/@langchain%2Flanggraph/1.8.1) | [BO-19](#bo-19) | [5,906,216](https://api.npmjs.org/downloads/point/2026-12-12:2026-12-18/@langchain/langgraph) | Yes `>=18` | 4 | 4,738,301 | MIT · [source](https://github.com/langchain-ai/langgraphjs) | Pointer |
| [@linear/sdk 104.3.0](https://registry.npmjs.org/@linear%2Fsdk/104.3.0) | [BO-07](#bo-07) | [5,039,878](https://api.npmjs.org/downloads/point/2026-12-12:2026-12-18/@linear/sdk) | Yes `^20.19.0 \|\| >=22.12.0` | 1 | 8,882,267 | MIT · [source](https://github.com/linear/linear) | Pointer |
| [@livekit/agents 1.12.1](https://registry.npmjs.org/@livekit%2Fagents/1.12.1) | [BO-75](#bo-75) | [1,557,937](https://api.npmjs.org/downloads/point/2026-12-12:2026-12-18/@livekit/agents) | Yes `>=22` | 38 | 44,611,029 | Apache-2.0 · [source](https://github.com/livekit/agents-js) | Pointer |
| [@modelcontextprotocol/client 2.6.0](https://registry.npmjs.org/@modelcontextprotocol%2Fclient/2.6.0) | [BO-20](#bo-20) | [26,386,819](https://api.npmjs.org/downloads/point/2026-12-12:2026-12-18/@modelcontextprotocol/client) | Yes `>=20` | 8 | 8,154,717 | Apache-2.0 · [source](https://github.com/modelcontextprotocol/typescript-sdk) | Pointer |
| [@modelcontextprotocol/inspector 2.20.0](https://registry.npmjs.org/@modelcontextprotocol%2Finspector/2.20.0) | [BO-67](#bo-67) | [764,888](https://api.npmjs.org/downloads/point/2026-12-12:2026-12-18/@modelcontextprotocol/inspector) | Yes `^22.23.4 \|\| ^24.22.1 \|\| >=26.12.1` | 22 | 7,333,636 | SEE LICENSE IN LICENSE · [source](https://github.com/modelcontextprotocol/inspector) | Pointer · **postinstall** |
| [@modelcontextprotocol/node 2.1.3](https://registry.npmjs.org/@modelcontextprotocol%2Fnode/2.1.3) | [BO-53](#bo-53) | [10,504,692](https://api.npmjs.org/downloads/point/2026-12-12:2026-12-18/@modelcontextprotocol/node) | Yes `>=20` | 2 | 160,780 | Apache-2.0 · [source](https://github.com/modelcontextprotocol/typescript-sdk) | Pointer |
| [@modelcontextprotocol/server 2.6.0](https://registry.npmjs.org/@modelcontextprotocol%2Fserver/2.6.0) | [BO-20](#bo-20) [BO-53](#bo-53) [BO-67](#bo-67) | [42,945,953](https://api.npmjs.org/downloads/point/2026-12-12:2026-12-18/@modelcontextprotocol/server) | Yes `>=20` | 3 | 8,593,835 | Apache-2.0 · [source](https://github.com/modelcontextprotocol/typescript-sdk) | Pointer |
| [@napi-rs/cli 3.12.0](https://registry.npmjs.org/@napi-rs%2Fcli/3.12.0) | [BO-39](#bo-39) | [1,801,609](https://api.npmjs.org/downloads/point/2026-12-12:2026-12-18/@napi-rs/cli) | Yes `^20.17.0 \|\| ^22.13.0 \|\| >= 23.5.0` | 12 | 11,517,008 | MIT · [source](https://github.com/napi-rs/napi-rs) | Pointer |
| [@nats-io/jetstream 3.5.0](https://registry.npmjs.org/@nats-io%2Fjetstream/3.5.0) | [BO-16](#bo-16) [BO-50](#bo-50) | [1,280,592](https://api.npmjs.org/downloads/point/2026-12-12:2026-12-18/@nats-io/jetstream) | Yes `>= 22` | 1 | 907,193 | Apache-2.0 · [source](https://github.com/nats-io/nats.js) | Pointer |
| [@nats-io/transport-node 3.5.0](https://registry.npmjs.org/@nats-io%2Ftransport-node/3.5.0) | [BO-16](#bo-16) | [1,409,548](https://api.npmjs.org/downloads/point/2026-12-12:2026-12-18/@nats-io/transport-node) | Yes `>= 22` | 3 | 97,179 | Apache-2.0 · [source](https://github.com/nats-io/nats.js) | Pointer |
| [@novu/react 3.22.0](https://registry.npmjs.org/@novu%2Freact/3.22.0) | [BO-36](#bo-36) | [214,031](https://api.npmjs.org/downloads/point/2026-12-12:2026-12-18/@novu/react) | Unspecified | 1 | 1,132,385 | ISC · [source](https://github.com/novuhq/novu) | Pointer |
| [@octokit/plugin-retry 8.1.1](https://registry.npmjs.org/@octokit%2Fplugin-retry/8.1.1) | [BO-02](#bo-02) | [12,027,119](https://api.npmjs.org/downloads/point/2026-12-12:2026-12-18/@octokit/plugin-retry) | Yes `>= 20` | 3 | 17,549 | MIT · [source](https://github.com/octokit/plugin-retry.js) | Pointer |
| [@octokit/plugin-throttling 11.0.5](https://registry.npmjs.org/@octokit%2Fplugin-throttling/11.0.5) | [BO-02](#bo-02) | [9,880,672](https://api.npmjs.org/downloads/point/2026-12-12:2026-12-18/@octokit/plugin-throttling) | Yes `>= 20` | 2 | 44,782 | MIT · [source](https://github.com/octokit/plugin-throttling.js) | Pointer |
| [@octokit/request 10.0.19](https://registry.npmjs.org/@octokit%2Frequest/10.0.19) | [BO-02](#bo-02) | [59,626,236](https://api.npmjs.org/downloads/point/2026-12-12:2026-12-18/@octokit/request) | Yes `>= 20` | 6 | 47,374 | MIT · [source](https://github.com/octokit/request.js) | Pointer |
| [@octokit/rest 22.0.1](https://registry.npmjs.org/@octokit%2Frest/22.0.1) | [BO-06](#bo-06) | [30,158,015](https://api.npmjs.org/downloads/point/2026-12-12:2026-12-18/@octokit/rest) | Yes `>= 20` | 4 | 8,276 | MIT · [source](https://github.com/octokit/rest.js) | Pointer |
| [@octokit/webhooks 14.4.0](https://registry.npmjs.org/@octokit%2Fwebhooks/14.4.0) | [BO-17](#bo-17) | [6,600,769](https://api.npmjs.org/downloads/point/2026-12-12:2026-12-18/@octokit/webhooks) | Yes `>= 20` | 3 | 193,128 | MIT · [source](https://github.com/octokit/webhooks.js) | Pointer |
| [@octokit/webhooks-methods 6.0.0](https://registry.npmjs.org/@octokit%2Fwebhooks-methods/6.0.0) | [BO-17](#bo-17) | [6,659,116](https://api.npmjs.org/downloads/point/2026-12-12:2026-12-18/@octokit/webhooks-methods) | Yes `>= 20` | 0 | 23,731 | MIT · [source](https://github.com/octokit/webhooks-methods.js) | Pointer |
| [@open-policy-agent/opa-wasm 1.10.0](https://registry.npmjs.org/@open-policy-agent%2Fopa-wasm/1.10.0) | [BO-14](#bo-14) | [142,126](https://api.npmjs.org/downloads/point/2026-12-12:2026-12-18/@open-policy-agent/opa-wasm) | Unspecified | 2 | 972,961 | Apache-2.0 · [source](https://github.com/open-policy-agent/npm-opa-wasm) | No pointer |
| [@openai/agents 0.24.0](https://registry.npmjs.org/@openai%2Fagents/0.24.0) | [BO-01](#bo-01) [BO-75](#bo-75) [BO-78](#bo-78) | [2,155,207](https://api.npmjs.org/downloads/point/2026-12-12:2026-12-18/@openai/agents) | Unspecified | 4 | 23,685 | MIT · [source](https://github.com/openai/openai-agents-js) | Pointer |
| [@openai/codex 0.179.0](https://registry.npmjs.org/@openai%2Fcodex/0.179.0) | [BO-01](#bo-01) [BO-23](#bo-23) [BO-24](#bo-24) [BO-51](#bo-51) | [32,741,907](https://api.npmjs.org/downloads/point/2026-12-12:2026-12-18/@openai/codex) | Yes `>=16` | 0 | 13,706 | Apache-2.0 · [source](https://github.com/openai/codex) | Pointer |
| [@openai/codex-sdk 0.179.0](https://registry.npmjs.org/@openai%2Fcodex-sdk/0.179.0) | [BO-01](#bo-01) [BO-78](#bo-78) | [2,316,745](https://api.npmjs.org/downloads/point/2026-12-12:2026-12-18/@openai/codex-sdk) | Yes `>=18` | 1 | 80,453 | Apache-2.0 · [source](https://github.com/openai/codex) | Pointer |
| [@openfeature/server-sdk 1.23.0](https://registry.npmjs.org/@openfeature%2Fserver-sdk/1.23.0) | [BO-62](#bo-62) | [5,915,971](https://api.npmjs.org/downloads/point/2026-12-12:2026-12-18/@openfeature/server-sdk) | Yes `>=20` | 0 | 306,446 | Apache-2.0 · [source](https://github.com/open-feature/js-sdk) | Pointer |
| [@opentelemetry/api 1.10.0](https://registry.npmjs.org/@opentelemetry%2Fapi/1.10.0) | [BO-31](#bo-31) | [179,036,417](https://api.npmjs.org/downloads/point/2026-12-12:2026-12-18/@opentelemetry/api) | Yes `>=8.0.0` | 0 | 622,898 | Apache-2.0 · [source](https://github.com/open-telemetry/opentelemetry-js) | Pointer |
| [@opentelemetry/sdk-node 0.303.0](https://registry.npmjs.org/@opentelemetry%2Fsdk-node/0.303.0) | [BO-31](#bo-31) | [31,688,976](https://api.npmjs.org/downloads/point/2026-12-12:2026-12-18/@opentelemetry/sdk-node) | Yes `>=22.15.0` | 24 | 577,733 | Apache-2.0 · [source](https://github.com/open-telemetry/opentelemetry-js) | Pointer |
| [@playwright/test 1.66.1](https://registry.npmjs.org/@playwright%2Ftest/1.66.1) | [BO-77](#bo-77) | [134,898,780](https://api.npmjs.org/downloads/point/2026-12-12:2026-12-18/@playwright/test) | Yes `>=20` | 1 | 28,546 | Apache-2.0 · [source](https://github.com/microsoft/playwright) | Pointer |
| [@radix-ui/react-dialog 1.3.6](https://registry.npmjs.org/@radix-ui%2Freact-dialog/1.3.6) | [BO-47](#bo-47) [BO-59](#bo-59) | [106,420,279](https://api.npmjs.org/downloads/point/2026-12-12:2026-12-18/@radix-ui/react-dialog) | Unspecified | 14 | 157,320 | MIT · [source](https://github.com/radix-ui/primitives) | Pointer |
| [@reduxjs/toolkit 2.16.0](https://registry.npmjs.org/@reduxjs%2Ftoolkit/2.16.0) | [BO-32](#bo-32) | [56,053,769](https://api.npmjs.org/downloads/point/2026-12-12:2026-12-18/@reduxjs/toolkit) | Unspecified | 6 | 7,320,679 | MIT · [source](https://github.com/reduxjs/redux-toolkit) | Pointer |
| [@ricky0123/vad-web 0.0.31](https://registry.npmjs.org/@ricky0123%2Fvad-web/0.0.31) | [BO-75](#bo-75) | [874,195](https://api.npmjs.org/downloads/point/2026-12-12:2026-12-18/@ricky0123/vad-web) | Unspecified | 1 | 6,755,237 | ISC · **missing repo** | No pointer |
| [@standard-schema/spec 1.1.0](https://registry.npmjs.org/@standard-schema%2Fspec/1.1.0) | [BO-21](#bo-21) | [206,449,774](https://api.npmjs.org/downloads/point/2026-12-12:2026-12-18/@standard-schema/spec) | Unspecified | 0 | 22,634 | MIT · [source](https://github.com/standard-schema/standard-schema) | Pointer |
| [@tanstack/virtual-core 3.22.2](https://registry.npmjs.org/@tanstack%2Fvirtual-core/3.22.2) | [BO-58](#bo-58) | [63,058,615](https://api.npmjs.org/downloads/point/2026-12-12:2026-12-18/@tanstack/virtual-core) | Unspecified | 0 | 874,041 | MIT · [source](https://github.com/TanStack/virtual) | Pointer |
| [@tanstack/vue-query 5.108.9](https://registry.npmjs.org/@tanstack%2Fvue-query/5.108.9) | [BO-39](#bo-39) | [1,493,560](https://api.npmjs.org/downloads/point/2026-12-12:2026-12-18/@tanstack/vue-query) | Unspecified | 4 | 1,724,955 | MIT · [source](https://github.com/TanStack/query) | Pointer |
| [@temporalio/workflow 1.28.0](https://registry.npmjs.org/@temporalio%2Fworkflow/1.28.0) | [BO-09](#bo-09) [BO-19](#bo-19) | [7,148,417](https://api.npmjs.org/downloads/point/2026-12-12:2026-12-18/@temporalio/workflow) | Yes `>= 20.3.0` | 3 | 890,465 | MIT · [source](https://github.com/temporalio/sdk-typescript) | Pointer |
| [@xyflow/react 13.1.0](https://registry.npmjs.org/@xyflow%2Freact/13.1.0) | [BO-58](#bo-58) | [26,066,761](https://api.npmjs.org/downloads/point/2026-12-12:2026-12-18/@xyflow/react) | Yes `>=20` | 4 | 1,340,551 | MIT · [source](https://github.com/xyflow/xyflow) | Pointer |
| [@zag-js/dialog 1.49.5](https://registry.npmjs.org/@zag-js%2Fdialog/1.49.5) | [BO-59](#bo-59) | [2,104,005](https://api.npmjs.org/downloads/point/2026-12-12:2026-12-18/@zag-js/dialog) | Unspecified | 9 | 50,385 | MIT · [source](https://github.com/chakra-ui/zag/tree/main/packages/dialog) | No pointer |
| [ai 7.1.15](https://registry.npmjs.org/ai/7.1.15) | [BO-01](#bo-01) [BO-22](#bo-22) [BO-24](#bo-24) | [51,706,937](https://api.npmjs.org/downloads/point/2026-12-12:2026-12-18/ai) | Yes `>=22` | 3 | 8,912,255 | Apache-2.0 · [source](https://github.com/vercel/ai) | Pointer |
| [ajv 8.20.0](https://registry.npmjs.org/ajv/8.20.0) | [BO-04](#bo-04) [BO-21](#bo-21) | [579,838,277](https://api.npmjs.org/downloads/point/2026-12-12:2026-12-18/ajv) | Unspecified | 4 | 1,033,496 | MIT · [source](https://github.com/ajv-validator/ajv) | No pointer |
| [amqplib 2.4.4](https://registry.npmjs.org/amqplib/2.4.4) | [BO-50](#bo-50) | [4,757,768](https://api.npmjs.org/downloads/point/2026-12-12:2026-12-18/amqplib) | Yes `>=18` | 0 | 384,444 | MIT · [source](https://github.com/amqp-node/amqplib) | Pointer |
| [arquero 8.0.3](https://registry.npmjs.org/arquero/8.0.3) | [BO-33](#bo-33) | [101,318](https://api.npmjs.org/downloads/point/2026-12-12:2026-12-18/arquero) | Unspecified | 2 | 2,727,604 | BSD-3-Clause · [source](https://github.com/uwdata/arquero) | No pointer |
| [bullmq 6.9.0](https://registry.npmjs.org/bullmq/6.9.0) | [BO-50](#bo-50) | [14,895,157](https://api.npmjs.org/downloads/point/2026-12-12:2026-12-18/bullmq) | Yes `>=14.18.0` | 5 | 3,642,012 | MIT · [source](https://github.com/taskforcesh/bullmq) | Pointer |
| [cacache 21.0.2](https://registry.npmjs.org/cacache/21.0.2) | [BO-02](#bo-02) | [45,280,538](https://api.npmjs.org/downloads/point/2026-12-12:2026-12-18/cacache) | Yes `^22.22.2 \|\| ^24.15.0 \|\| >=26.0.0` | 10 | 64,916 | ISC · [source](https://github.com/npm/cacache) | Pointer |
| [cacheable-request 14.0.0](https://registry.npmjs.org/cacheable-request/14.0.0) | [BO-02](#bo-02) | [50,884,964](https://api.npmjs.org/downloads/point/2026-12-12:2026-12-18/cacheable-request) | Yes `>=20` | 7 | 82,434 | MIT · [source](https://github.com/jaredwray/cacheable) | Pointer |
| [citty 0.2.2](https://registry.npmjs.org/citty/0.2.2) | [BO-45](#bo-45) | [50,617,001](https://api.npmjs.org/downloads/point/2026-12-12:2026-12-18/citty) | Unspecified | 0 | 34,558 | MIT · [source](https://github.com/unjs/citty) | No pointer |
| [commander 15.1.0](https://registry.npmjs.org/commander/15.1.0) | [BO-45](#bo-45) | [882,136,746](https://api.npmjs.org/downloads/point/2026-12-12:2026-12-18/commander) | Yes `>=22.12.0` | 0 | 207,052 | MIT · [source](https://github.com/tj/commander.js) | No pointer |
| [croner 11.2.0](https://registry.npmjs.org/croner/11.2.0) | [BO-18](#bo-18) | [17,887,440](https://api.npmjs.org/downloads/point/2026-12-12:2026-12-18/croner) | Yes `>=18.0` | 0 | 241,748 | MIT · [source](https://github.com/Hexagon/croner) | Pointer |
| [cytoscape 3.35.1](https://registry.npmjs.org/cytoscape/3.35.1) | [BO-58](#bo-58) | [31,656,132](https://api.npmjs.org/downloads/point/2026-12-12:2026-12-18/cytoscape) | Yes `>=0.10` | 0 | 5,835,687 | MIT · [source](https://github.com/cytoscape/cytoscape.js) | Pointer |
| [dependency-cruiser 18.9.1](https://registry.npmjs.org/dependency-cruiser/18.9.1) | [BO-12](#bo-12) | [11,631,165](https://api.npmjs.org/downloads/point/2026-12-12:2026-12-18/dependency-cruiser) | Yes `^22\|\|^24\|\|>=26` | 18 | 1,068,851 | MIT · [source](https://github.com/sverweij/dependency-cruiser) | Pointer |
| [dependency-graph 1.0.0](https://registry.npmjs.org/dependency-graph/1.0.0) | [BO-40](#bo-40) | [24,367,989](https://api.npmjs.org/downloads/point/2026-12-12:2026-12-18/dependency-graph) | Yes `>=4` | 0 | 40,715 | MIT · [source](https://github.com/jriecken/dependency-graph) | No pointer |
| [eslint 10.17.0](https://registry.npmjs.org/eslint/10.17.0) | [BO-12](#bo-12) | [227,841,237](https://api.npmjs.org/downloads/point/2026-12-12:2026-12-18/eslint) | Yes `^20.19.0 \|\| ^22.13.0 \|\| >=24` | 30 | 2,990,121 | MIT · [source](https://github.com/eslint/eslint) | No pointer |
| [expo-linking 58.0.17](https://registry.npmjs.org/expo-linking/58.0.17) | [BO-70](#bo-70) | [14,989,569](https://api.npmjs.org/downloads/point/2026-12-12:2026-12-18/expo-linking) | Unspecified | 2 | 143,920 | MIT · [source](https://github.com/expo/expo) | Pointer |
| [expo-server-sdk 8.0.0](https://registry.npmjs.org/expo-server-sdk/8.0.0) | [BO-69](#bo-69) | [2,243,483](https://api.npmjs.org/downloads/point/2026-12-12:2026-12-18/expo-server-sdk) | Yes `>=22.12.0` | 2 | 28,746 | MIT · [source](https://github.com/expo/expo-server-sdk-node) | Pointer |
| [firebase-admin 14.7.0](https://registry.npmjs.org/firebase-admin/14.7.0) | [BO-69](#bo-69) | [16,888,806](https://api.npmjs.org/downloads/point/2026-12-12:2026-12-18/firebase-admin) | Yes `>=22` | 7 | 1,437,699 | Apache-2.0 · [source](https://github.com/firebase/firebase-admin-node) | No pointer |
| [focus-trap 8.2.6](https://registry.npmjs.org/focus-trap/8.2.6) | [BO-47](#bo-47) [BO-59](#bo-59) | [11,190,651](https://api.npmjs.org/downloads/point/2026-12-12:2026-12-18/focus-trap) | Unspecified | 1 | 920,234 | MIT · [source](https://github.com/focus-trap/focus-trap) | Pointer |
| [fuse.js 7.5.0](https://registry.npmjs.org/fuse.js/7.5.0) | [BO-42](#bo-42) | [21,577,666](https://api.npmjs.org/downloads/point/2026-12-12:2026-12-18/fuse.js) | Yes `>=10` | 0 | 417,199 | Apache-2.0 · [source](https://github.com/krisk/Fuse) | No pointer |
| [googleapis 191.0.0](https://registry.npmjs.org/googleapis/191.0.0) | [BO-63](#bo-63) | [14,349,812](https://api.npmjs.org/downloads/point/2026-12-12:2026-12-18/googleapis) | Yes `>=22.0.0` | 2 | 246,139,002 | Apache-2.0 · [source](https://github.com/googleapis/google-api-nodejs-client) | No pointer |
| [graphology-dag 0.4.1](https://registry.npmjs.org/graphology-dag/0.4.1) | [BO-40](#bo-40) | [290,155](https://api.npmjs.org/downloads/point/2026-12-12:2026-12-18/graphology-dag) | Unspecified | 2 | 15,733 | MIT · [source](https://github.com/graphology/graphology) | No pointer |
| [h3 2.1.2](https://registry.npmjs.org/h3/2.1.2) | [BO-46](#bo-46) | [46,318,961](https://api.npmjs.org/downloads/point/2026-12-12:2026-12-18/h3) | Yes `>=20.19.0` | 2 | 504,533 | MIT · [source](https://github.com/h3js/h3) | No pointer |
| [hono 5.0.3](https://registry.npmjs.org/hono/5.0.3) | [BO-46](#bo-46) | [128,186,083](https://api.npmjs.org/downloads/point/2026-12-12:2026-12-18/hono) | Yes `>=22.12.0` | 0 | 716,602 | MIT · [source](https://github.com/honojs/hono) | Pointer |
| [howler 2.2.4](https://registry.npmjs.org/howler/2.2.4) | [BO-73](#bo-73) | [1,646,706](https://api.npmjs.org/downloads/point/2026-12-12:2026-12-18/howler) | Unspecified | 0 | 318,465 | MIT · [source](https://github.com/goldfire/howler.js) | No pointer |
| [http-cache-semantics 4.3.0](https://registry.npmjs.org/http-cache-semantics/4.3.0) | [BO-02](#bo-02) | [75,283,793](https://api.npmjs.org/downloads/point/2026-12-12:2026-12-18/http-cache-semantics) | Unspecified | 0 | 50,444 | BSD-2-Clause · [source](https://github.com/kornelski/http-cache-semantics) | No pointer |
| [jscpd 5.4.4](https://registry.npmjs.org/jscpd/5.4.4) | [BO-12](#bo-12) | [8,029,861](https://api.npmjs.org/downloads/point/2026-12-12:2026-12-18/jscpd) | Yes `>=18` | 0 | 28,858 | MIT · [source](https://github.com/kucherenko/jscpd) | Pointer |
| [ky 2.3.0](https://registry.npmjs.org/ky/2.3.0) | [BO-44](#bo-44) | [10,913,046](https://api.npmjs.org/downloads/point/2026-12-12:2026-12-18/ky) | Yes `>=22` | 0 | 605,752 | MIT · [source](https://github.com/sindresorhus/ky) | No pointer |
| [lit 3.3.3](https://registry.npmjs.org/lit/3.3.3) | [BO-48](#bo-48) | [11,950,614](https://api.npmjs.org/downloads/point/2026-12-12:2026-12-18/lit) | Unspecified | 3 | 106,390 | BSD-3-Clause · [source](https://github.com/lit/lit) | Pointer |
| [matrix-js-sdk 45.4.0](https://registry.npmjs.org/matrix-js-sdk/45.4.0) | [BO-49](#bo-49) | [487,382](https://api.npmjs.org/downloads/point/2026-12-12:2026-12-18/matrix-js-sdk) | Yes `>=22.0.0` | 12 | 11,907,578 | Apache-2.0 · [source](https://github.com/matrix-org/matrix-js-sdk) | Pointer |
| [minisearch 7.2.0](https://registry.npmjs.org/minisearch/7.2.0) | [BO-08](#bo-08) [BO-42](#bo-42) | [7,813,456](https://api.npmjs.org/downloads/point/2026-12-12:2026-12-18/minisearch) | Unspecified | 0 | 826,513 | MIT · [source](https://github.com/lucaong/minisearch) | No pointer |
| [npm 12.2.3](https://registry.npmjs.org/npm/12.2.3) | [BO-43](#bo-43) [BO-54](#bo-54) | [25,100,216](https://api.npmjs.org/downloads/point/2026-12-12:2026-12-18/npm) | Yes `^22.22.2 \|\| ^24.15.0 \|\| >=26.0.0` | 68 | 12,467,986 | Artistic-2.0 · [source](https://github.com/npm/cli) | No pointer |
| [octokit 5.0.7](https://registry.npmjs.org/octokit/5.0.7) | [BO-07](#bo-07) | [4,214,975](https://api.npmjs.org/downloads/point/2026-12-12:2026-12-18/octokit) | Yes `>= 20` | 11 | 51,905 | MIT · [source](https://github.com/octokit/octokit.js) | Pointer |
| [openapi-fetch 0.17.0](https://registry.npmjs.org/openapi-fetch/0.17.0) | [BO-44](#bo-44) | [20,115,738](https://api.npmjs.org/downloads/point/2026-12-12:2026-12-18/openapi-fetch) | Unspecified | 1 | 228,795 | MIT · [source](https://github.com/openapi-ts/openapi-typescript) | Pointer |
| [openid-client 6.9.1](https://registry.npmjs.org/openid-client/6.9.1) | [BO-68](#bo-68) | [29,054,260](https://api.npmjs.org/downloads/point/2026-12-12:2026-12-18/openid-client) | Unspecified | 2 | 230,522 | MIT · [source](https://github.com/panva/openid-client) | Pointer |
| [openskills 1.5.0](https://registry.npmjs.org/openskills/1.5.0) | [BO-41](#bo-41) | [3,257](https://api.npmjs.org/downloads/point/2026-12-12:2026-12-18/openskills) | Yes `>=20.6.0` | 4 | 51,007 | Apache-2.0 · [source](https://github.com/numman-ali/openskills) | No pointer |
| [orval 8.54.0](https://registry.npmjs.org/orval/8.54.0) | [BO-44](#bo-44) | [5,547,926](https://api.npmjs.org/downloads/point/2026-12-12:2026-12-18/orval) | Yes `>=22.19.0` | 26 | 938,446 | MIT · [source](https://github.com/orval-labs/orval) | No pointer |
| [p-queue 10.0.0](https://registry.npmjs.org/p-queue/10.0.0) | [BO-30](#bo-30) | [64,233,860](https://api.npmjs.org/downloads/point/2026-12-12:2026-12-18/p-queue) | Yes `>=22` | 0 | 103,398 | MIT · [source](https://github.com/sindresorhus/p-queue) | No pointer |
| [pnpm 12.30.1](https://registry.npmjs.org/pnpm/12.30.1) | [BO-27](#bo-27) | [393,454,259](https://api.npmjs.org/downloads/point/2026-12-12:2026-12-18/pnpm) | Yes `>=18` | 0 | 5,067,988 | MIT · [source](https://github.com/pnpm/pnpm) | Pointer · **preinstall** · **postinstall** |
| [promptfoo 0.128.0](https://registry.npmjs.org/promptfoo/0.128.0) | [BO-05](#bo-05) | [1,150,341](https://api.npmjs.org/downloads/point/2026-12-12:2026-12-18/promptfoo) | Yes `^22.22.2 \|\| ^24.15.0 \|\| >=26` | 73 | 36,522,845 | MIT · [source](https://github.com/promptfoo/promptfoo) | Pointer |
| [publint 0.3.25](https://registry.npmjs.org/publint/0.3.25) | [BO-77](#bo-77) | [3,244,374](https://api.npmjs.org/downloads/point/2026-12-12:2026-12-18/publint) | Yes `>=18` | 4 | 117,447 | MIT · [source](https://github.com/publint/publint) | Pointer |
| [release-please 17.13.1](https://registry.npmjs.org/release-please/17.13.1) | [BO-43](#bo-43) | [648,037](https://api.npmjs.org/downloads/point/2026-12-12:2026-12-18/release-please) | Yes `>=22.0.0` | 31 | 938,818 | Apache-2.0 · [source](https://github.com/googleapis/release-please) | No pointer |
| [rxjs 7.8.2](https://registry.npmjs.org/rxjs/7.8.2) | [BO-32](#bo-32) | [157,338,875](https://api.npmjs.org/downloads/point/2026-12-12:2026-12-18/rxjs) | Unspecified | 1 | 4,497,673 | Apache-2.0 · [source](https://github.com/reactivex/rxjs) | No pointer |
| [single-spa 6.0.3](https://registry.npmjs.org/single-spa/6.0.3) | [BO-48](#bo-48) | [576,363](https://api.npmjs.org/downloads/point/2026-12-12:2026-12-18/single-spa) | Unspecified | 0 | 2,115,778 | MIT · [source](https://github.com/single-spa/single-spa) | No pointer |
| [skills 1.11.0](https://registry.npmjs.org/skills/1.11.0) | [BO-41](#bo-41) | [4,392,078](https://api.npmjs.org/downloads/point/2026-12-12:2026-12-18/skills) | Yes `>=22.20.0` | 3 | 1,029,970 | MIT · [source](https://github.com/vercel-labs/skills) | Pointer |
| [ssh2 2.0.0](https://registry.npmjs.org/ssh2/2.0.0) | [BO-38](#bo-38) | [24,797,718](https://api.npmjs.org/downloads/point/2026-12-12:2026-12-18/ssh2) | Yes `>=16.0.0` | 2 | 1,095,453 | **Missing terms** · [source](https://github.com/mscdex/ssh2) | No pointer · **install** |
| [turbo 2.11.17](https://registry.npmjs.org/turbo/2.11.17) | [BO-27](#bo-27) | [52,107,666](https://api.npmjs.org/downloads/point/2026-12-12:2026-12-18/turbo) | Unspecified | 0 | 808,823 | MIT · [source](https://github.com/vercel/turborepo) | Pointer |
| [undici 8.14.1](https://registry.npmjs.org/undici/8.14.1) | [BO-02](#bo-02) | [396,048,822](https://api.npmjs.org/downloads/point/2026-12-12:2026-12-18/undici) | Yes `>=22.19.0` | 0 | 2,234,319 | MIT · [source](https://github.com/nodejs/undici) | Pointer |
| [vitepress 1.6.4](https://registry.npmjs.org/vitepress/1.6.4) | [BO-56](#bo-56) | [2,007,359](https://api.npmjs.org/downloads/point/2026-12-12:2026-12-18/vitepress) | Unspecified | 18 | 2,754,396 | MIT · [source](https://github.com/vuejs/vitepress) | No pointer |
| [web-push 4.0.0](https://registry.npmjs.org/web-push/4.0.0) | [BO-69](#bo-69) | [14,415,553](https://api.npmjs.org/downloads/point/2026-12-12:2026-12-18/web-push) | Yes `>= 16` | 4 | 48,465 | MPL-2.0 · [source](https://github.com/web-push-libs/web-push) | No pointer |
| [xstate 5.33.5](https://registry.npmjs.org/xstate/5.33.5) | [BO-09](#bo-09) [BO-19](#bo-19) [BO-32](#bo-32) | [9,436,445](https://api.npmjs.org/downloads/point/2026-12-12:2026-12-18/xstate) | Unspecified | 0 | 2,322,626 | MIT · [source](https://github.com/statelyai/xstate) | Pointer |
| [yeoman-generator 10.6.0](https://registry.npmjs.org/yeoman-generator/10.6.0) | [BO-54](#bo-54) | [1,104,580](https://api.npmjs.org/downloads/point/2026-12-12:2026-12-18/yeoman-generator) | Yes `^22.18.0 \|\| >=24.11.0` | 16 | 203,828 | BSD-2-Clause · [source](https://github.com/yeoman/generator) | Pointer |
| [zod 4.6.7](https://registry.npmjs.org/zod/4.6.7) | [BO-21](#bo-21) | [528,175,157](https://api.npmjs.org/downloads/point/2026-12-12:2026-12-18/zod) | Unspecified | 0 | 6,148,944 | MIT · [source](https://github.com/colinhacks/zod) | Pointer |

## PyPI

The date belongs to the first listed file for the release. Python requirements come from project metadata. No comparable download series was collected.

| Package and registry version | Component | File upload | Python | Terms and source |
| --- | --- | --- | --- | --- |
| [ax-platform 1.3.1](https://pypi.org/pypi/ax-platform/1.3.1/json) | [BO-62](#bo-62) | 2026-06-09 | `>=3.11` | MIT · [source](https://github.com/facebook/Ax) |
| [fastmcp 4.2.10](https://pypi.org/pypi/fastmcp/4.2.10/json) | [BO-67](#bo-67) | 2026-12-15 | `>=3.11` | Apache-2.0 · [source](https://github.com/PrefectHQ/fastmcp) |
| [inspect-ai 0.3.298](https://pypi.org/pypi/inspect-ai/0.3.298/json) | [BO-05](#bo-05) | 2026-12-16 | `>=3.11` | MIT License · [source](https://github.com/UKGovernmentBEIS/inspect_ai) |
| [litellm 1.114.2](https://pypi.org/pypi/litellm/1.114.2/json) | [BO-22](#bo-22) [BO-25](#bo-25) | 2026-12-19 | `<3.16,>=3.10` | MIT · [source](https://github.com/BerriAI/litellm) |
| [optuna 5.1.0](https://pypi.org/pypi/optuna/5.1.0/json) | [BO-62](#bo-62) | 2026-11-16 | `>=3.10` | Review at source · [source](https://github.com/optuna/optuna) |
| [scipy 1.18.1](https://pypi.org/pypi/scipy/1.18.1/json) | [BO-61](#bo-61) | 2026-08-21 | `>=3.12` | Review at source · [source](https://github.com/scipy/scipy) |
| [statsmodels 0.15.0](https://pypi.org/pypi/statsmodels/0.15.0/json) | [BO-61](#bo-61) | 2026-08-27 | `>=3.10` | BSD-3-Clause · [source](https://github.com/statsmodels/statsmodels) |

## Cargo

The release date and declared Rust minimum refer to the linked version. Recent counts are the rolling crate-wide `recent_downloads` at capture. The live counter changes. Keep these separate from the npm week.

| Package and registry version | Component | Published | Rust minimum | Recent downloads | Terms and source |
| --- | --- | --- | --- | ---: | --- |
| [hyperfine 2.0.0](https://crates.io/api/v1/crates/hyperfine/2.0.0) | [BO-05](#bo-05) | 2026-10-07 | 1.97.0 | [117,001](https://crates.io/api/v1/crates/hyperfine) | MIT OR Apache-2.0 · [source](https://github.com/sharkdp/hyperfine) |
| [jsonschema 0.66.1](https://crates.io/api/v1/crates/jsonschema/0.66.1) | [BO-04](#bo-04) | 2026-12-14 | 1.85.0 | [61,876,312](https://crates.io/api/v1/crates/jsonschema) | MIT · [source](https://github.com/Stranger6667/jsonschema) |
| [polars 0.55.2](https://crates.io/api/v1/crates/polars/0.55.2) | [BO-33](#bo-33) | 2026-08-06 | Unspecified | [4,332,307](https://crates.io/api/v1/crates/polars) | MIT · [source](https://github.com/pola-rs/polars) |
| [rmcp 3.16.0](https://crates.io/api/v1/crates/rmcp/3.16.0) | [BO-53](#bo-53) | 2026-12-17 | 1.88 | [40,058,634](https://crates.io/api/v1/crates/rmcp) | Apache-2.0 · [source](https://github.com/modelcontextprotocol/rust-sdk) |
| [sysinfo 0.40.5](https://crates.io/api/v1/crates/sysinfo/0.40.5) | [BO-28](#bo-28) | 2026-11-30 | 1.95 | [73,542,684](https://crates.io/api/v1/crates/sysinfo) | MIT · [source](https://github.com/GuillaumeGomez/sysinfo) |

## Renew the evidence

1. Recheck the registry version links. To refresh candidates, read the npm `latest` manifest, PyPI project JSON or crates.io `max_stable_version`. Match identities and versions. Record deprecations, yanks, terms and source changes in [registry.json](registry.json). Source links normalize repository shorthands, issue and release URLs to HTTPS. A truncated license becomes “Review at source”.
2. Refresh each npm download link for the same complete seven days and verify the returned name and date bounds. Use an existing node-semver installation to evaluate `semver.satisfies(node, requires)` for valid declared ranges. This capture used semver 7.8.5. Leave missing engines unknown. The offline check validates the saved fields without recalculating version compatibility.
3. Update scope totals in [registry.mts](registry.mts) when selections change. From the root, run `node docs/research/2026-12-17-reuse-options/registry.mts --write` to regenerate this page and `node docs/research/2026-12-17-reuse-options/registry.mts` to check it offline with Node 24.
4. For an override, record the affected caller, alternative, version, reason, owner decision and revisit condition in the [component review](README.md#review-one-component). Preserve contrary evidence. A new release alone does not change the selected approach.

## Components

The component name opens its reuse analysis. Package links open the exact registry records. 145 associations include shared candidates. The 14 unsampled components still have a review.

### BO-01

**[Agent Runner](guide/01-13.md#bo-01)** · [@anthropic-ai/claude-agent-sdk 0.3.353](https://registry.npmjs.org/@anthropic-ai%2Fclaude-agent-sdk/0.3.353) **(review terms)** · [@openai/agents 0.24.0](https://registry.npmjs.org/@openai%2Fagents/0.24.0) · [@openai/codex 0.179.0](https://registry.npmjs.org/@openai%2Fcodex/0.179.0) · [@openai/codex-sdk 0.179.0](https://registry.npmjs.org/@openai%2Fcodex-sdk/0.179.0) · [ai 7.1.15](https://registry.npmjs.org/ai/7.1.15)

### BO-02

**[GitHub Access](guide/01-13.md#bo-02)** · [@octokit/plugin-retry 8.1.1](https://registry.npmjs.org/@octokit%2Fplugin-retry/8.1.1) · [@octokit/plugin-throttling 11.0.5](https://registry.npmjs.org/@octokit%2Fplugin-throttling/11.0.5) · [@octokit/request 10.0.19](https://registry.npmjs.org/@octokit%2Frequest/10.0.19) · [cacache 21.0.2](https://registry.npmjs.org/cacache/21.0.2) · [cacheable-request 14.0.0](https://registry.npmjs.org/cacheable-request/14.0.0) · [http-cache-semantics 4.3.0](https://registry.npmjs.org/http-cache-semantics/4.3.0) · [undici 8.14.1](https://registry.npmjs.org/undici/8.14.1)

### BO-03

**[Work Claims](guide/01-13.md#bo-03)** · No registry sample.

### BO-04

**[Shared Contracts](guide/01-13.md#bo-04)** · [ajv 8.20.0](https://registry.npmjs.org/ajv/8.20.0) · [jsonschema 0.66.1](https://crates.io/api/v1/crates/jsonschema/0.66.1)

### BO-05

**[Experiments](guide/01-13.md#bo-05)** · [promptfoo 0.128.0](https://registry.npmjs.org/promptfoo/0.128.0) · [inspect-ai 0.3.298](https://pypi.org/pypi/inspect-ai/0.3.298/json) · [hyperfine 2.0.0](https://crates.io/api/v1/crates/hyperfine/2.0.0)

### BO-06

**[Main Branch Health](guide/01-13.md#bo-06)** · [@octokit/rest 22.0.1](https://registry.npmjs.org/@octokit%2Frest/22.0.1)

### BO-07

**[Issue Tracker](guide/01-13.md#bo-07)** · [@linear/sdk 104.3.0](https://registry.npmjs.org/@linear%2Fsdk/104.3.0) · [octokit 5.0.7](https://registry.npmjs.org/octokit/5.0.7)

### BO-08

**[Request Intake](guide/01-13.md#bo-08)** · [minisearch 7.2.0](https://registry.npmjs.org/minisearch/7.2.0)

### BO-09

**[Ticket Handling](guide/01-13.md#bo-09)** · [@temporalio/workflow 1.28.0](https://registry.npmjs.org/@temporalio%2Fworkflow/1.28.0) · [xstate 5.33.5](https://registry.npmjs.org/xstate/5.33.5)

### BO-10

**[PR Evidence Check](guide/01-13.md#bo-10)** · No registry sample.

### BO-11

**[Merge Queue](guide/01-13.md#bo-11)** · No registry sample.

### BO-12

**[Code Health](guide/01-13.md#bo-12)** · [dependency-cruiser 18.9.1](https://registry.npmjs.org/dependency-cruiser/18.9.1) · [eslint 10.17.0](https://registry.npmjs.org/eslint/10.17.0) · [jscpd 5.4.4](https://registry.npmjs.org/jscpd/5.4.4)

### BO-13

**[Agent Sandbox](guide/01-13.md#bo-13)** · No registry sample.

### BO-14

**[Review Policy](guide/14-26.md#bo-14)** · [@open-policy-agent/opa-wasm 1.10.0](https://registry.npmjs.org/@open-policy-agent%2Fopa-wasm/1.10.0)

### BO-15

**[Request](guide/14-26.md#bo-15)** · No registry sample.

### BO-16

**[Message Bus](guide/14-26.md#bo-16)** · [@nats-io/jetstream 3.5.0](https://registry.npmjs.org/@nats-io%2Fjetstream/3.5.0) · [@nats-io/transport-node 3.5.0](https://registry.npmjs.org/@nats-io%2Ftransport-node/3.5.0)

### BO-17

**[Repository Events](guide/14-26.md#bo-17)** · [@octokit/webhooks 14.4.0](https://registry.npmjs.org/@octokit%2Fwebhooks/14.4.0) · [@octokit/webhooks-methods 6.0.0](https://registry.npmjs.org/@octokit%2Fwebhooks-methods/6.0.0)

### BO-18

**[Triggers](guide/14-26.md#bo-18)** · [croner 11.2.0](https://registry.npmjs.org/croner/11.2.0)

### BO-19

**[Workflow Engine](guide/14-26.md#bo-19)** · [@dbos-inc/dbos-sdk 5.9.0](https://registry.npmjs.org/@dbos-inc%2Fdbos-sdk/5.9.0) · [@langchain/langgraph 1.8.1](https://registry.npmjs.org/@langchain%2Flanggraph/1.8.1) · [@temporalio/workflow 1.28.0](https://registry.npmjs.org/@temporalio%2Fworkflow/1.28.0) · [xstate 5.33.5](https://registry.npmjs.org/xstate/5.33.5)

### BO-20

**[Capability Routing](guide/14-26.md#bo-20)** · [@agentclientprotocol/sdk 2.15.0](https://registry.npmjs.org/@agentclientprotocol%2Fsdk/2.15.0) · [@modelcontextprotocol/client 2.6.0](https://registry.npmjs.org/@modelcontextprotocol%2Fclient/2.6.0) · [@modelcontextprotocol/server 2.6.0](https://registry.npmjs.org/@modelcontextprotocol%2Fserver/2.6.0)

### BO-21

**[Configuration](guide/14-26.md#bo-21)** · [@standard-schema/spec 1.1.0](https://registry.npmjs.org/@standard-schema%2Fspec/1.1.0) · [ajv 8.20.0](https://registry.npmjs.org/ajv/8.20.0) · [zod 4.6.7](https://registry.npmjs.org/zod/4.6.7)

### BO-22

**[Usage Ledger](guide/14-26.md#bo-22)** · [ai 7.1.15](https://registry.npmjs.org/ai/7.1.15) · [litellm 1.114.2](https://pypi.org/pypi/litellm/1.114.2/json)

### BO-23

**[Quota Monitor](guide/14-26.md#bo-23)** · [@openai/codex 0.179.0](https://registry.npmjs.org/@openai%2Fcodex/0.179.0)

### BO-24

**[Provider Selection](guide/14-26.md#bo-24)** · [@openai/codex 0.179.0](https://registry.npmjs.org/@openai%2Fcodex/0.179.0) · [ai 7.1.15](https://registry.npmjs.org/ai/7.1.15)

### BO-25

**[Spend Limits](guide/14-26.md#bo-25)** · [litellm 1.114.2](https://pypi.org/pypi/litellm/1.114.2/json)

### BO-26

**[Workspace Manager](guide/14-26.md#bo-26)** · No registry sample.

### BO-27

**[Workspace Prewarming](guide/27-39.md#bo-27)** · [pnpm 12.30.1](https://registry.npmjs.org/pnpm/12.30.1) **(preinstall, postinstall)** · [turbo 2.11.17](https://registry.npmjs.org/turbo/2.11.17)

### BO-28

**[Host Capacity](guide/27-39.md#bo-28)** · [sysinfo 0.40.5](https://crates.io/api/v1/crates/sysinfo/0.40.5)

### BO-29

**[Build Queue](guide/27-39.md#bo-29)** · No registry sample.

### BO-30

**[Scheduler](guide/27-39.md#bo-30)** · [p-queue 10.0.0](https://registry.npmjs.org/p-queue/10.0.0)

### BO-31

**[Run Telemetry](guide/27-39.md#bo-31)** · [@opentelemetry/api 1.10.0](https://registry.npmjs.org/@opentelemetry%2Fapi/1.10.0) · [@opentelemetry/sdk-node 0.303.0](https://registry.npmjs.org/@opentelemetry%2Fsdk-node/0.303.0)

### BO-32

**[Run Snapshots](guide/27-39.md#bo-32)** · [@reduxjs/toolkit 2.16.0](https://registry.npmjs.org/@reduxjs%2Ftoolkit/2.16.0) · [rxjs 7.8.2](https://registry.npmjs.org/rxjs/7.8.2) · [xstate 5.33.5](https://registry.npmjs.org/xstate/5.33.5)

### BO-33

**[Analytics](guide/27-39.md#bo-33)** · [@duckdb/node-api 2.0.1-r.1](https://registry.npmjs.org/@duckdb%2Fnode-api/2.0.1-r.1) · [arquero 8.0.3](https://registry.npmjs.org/arquero/8.0.3) · [polars 0.55.2](https://crates.io/api/v1/crates/polars/0.55.2)

### BO-34

**[CI Diagnosis](guide/27-39.md#bo-34)** · No registry sample.

### BO-35

**[Incident Alerts](guide/27-39.md#bo-35)** · No registry sample.

### BO-36

**[Attention Inbox](guide/27-39.md#bo-36)** · [@knocklabs/react 0.15.1](https://registry.npmjs.org/@knocklabs%2Freact/0.15.1) · [@novu/react 3.22.0](https://registry.npmjs.org/@novu%2Freact/3.22.0)

### BO-37

**[Project Runtime](guide/27-39.md#bo-37)** · No registry sample.

### BO-38

**[Machine Gateway](guide/27-39.md#bo-38)** · [ssh2 2.0.0](https://registry.npmjs.org/ssh2/2.0.0) **(review terms, install)**

### BO-39

**[Fleet View](guide/27-39.md#bo-39)** · [@napi-rs/cli 3.12.0](https://registry.npmjs.org/@napi-rs%2Fcli/3.12.0) · [@tanstack/vue-query 5.108.9](https://registry.npmjs.org/@tanstack%2Fvue-query/5.108.9)

### BO-40

**[Build Order](guide/40-52.md#bo-40)** · [@dagrejs/graphlib 4.1.0](https://registry.npmjs.org/@dagrejs%2Fgraphlib/4.1.0) · [dependency-graph 1.0.0](https://registry.npmjs.org/dependency-graph/1.0.0) · [graphology-dag 0.4.1](https://registry.npmjs.org/graphology-dag/0.4.1)

### BO-41

**[Skill Manager](guide/40-52.md#bo-41)** · [openskills 1.5.0](https://registry.npmjs.org/openskills/1.5.0) · [skills 1.11.0](https://registry.npmjs.org/skills/1.11.0)

### BO-42

**[Skill Directory](guide/40-52.md#bo-42)** · [fuse.js 7.5.0](https://registry.npmjs.org/fuse.js/7.5.0) · [minisearch 7.2.0](https://registry.npmjs.org/minisearch/7.2.0)

### BO-43

**[Release Automation](guide/40-52.md#bo-43)** · [@changesets/cli 3.2.0](https://registry.npmjs.org/@changesets%2Fcli/3.2.0) · [npm 12.2.3](https://registry.npmjs.org/npm/12.2.3) · [release-please 17.13.1](https://registry.npmjs.org/release-please/17.13.1)

### BO-44

**[Aiur SDK](guide/40-52.md#bo-44)** · [ky 2.3.0](https://registry.npmjs.org/ky/2.3.0) · [openapi-fetch 0.17.0](https://registry.npmjs.org/openapi-fetch/0.17.0) · [orval 8.54.0](https://registry.npmjs.org/orval/8.54.0)

### BO-45

**[CLI](guide/40-52.md#bo-45)** · [citty 0.2.2](https://registry.npmjs.org/citty/0.2.2) · [commander 15.1.0](https://registry.npmjs.org/commander/15.1.0)

### BO-46

**[Web API Host](guide/40-52.md#bo-46)** · [@fastify/sse 0.7.0](https://registry.npmjs.org/@fastify%2Fsse/0.7.0) · [h3 2.1.2](https://registry.npmjs.org/h3/2.1.2) · [hono 5.0.3](https://registry.npmjs.org/hono/5.0.3)

### BO-47

**[UI Kit](guide/40-52.md#bo-47)** · [@radix-ui/react-dialog 1.3.6](https://registry.npmjs.org/@radix-ui%2Freact-dialog/1.3.6) · [focus-trap 8.2.6](https://registry.npmjs.org/focus-trap/8.2.6)

### BO-48

**[Dashboard](guide/40-52.md#bo-48)** · [@hotwired/stimulus 3.2.2](https://registry.npmjs.org/@hotwired%2Fstimulus/3.2.2) · [lit 3.3.3](https://registry.npmjs.org/lit/3.3.3) · [single-spa 6.0.3](https://registry.npmjs.org/single-spa/6.0.3)

### BO-49

**[Shared Chat](guide/40-52.md#bo-49)** · [matrix-js-sdk 45.4.0](https://registry.npmjs.org/matrix-js-sdk/45.4.0)

### BO-50

**[Message Delivery](guide/40-52.md#bo-50)** · [@nats-io/jetstream 3.5.0](https://registry.npmjs.org/@nats-io%2Fjetstream/3.5.0) · [amqplib 2.4.4](https://registry.npmjs.org/amqplib/2.4.4) · [bullmq 6.9.0](https://registry.npmjs.org/bullmq/6.9.0)

### BO-51

**[Agent Transcripts](guide/40-52.md#bo-51)** · [@anthropic-ai/claude-agent-sdk 0.3.353](https://registry.npmjs.org/@anthropic-ai%2Fclaude-agent-sdk/0.3.353) **(review terms)** · [@openai/codex 0.179.0](https://registry.npmjs.org/@openai%2Fcodex/0.179.0)

### BO-52

**[TUI](guide/40-52.md#bo-52)** · No registry sample.

### BO-53

**[MCP Server](guide/53-65.md#bo-53)** · [@modelcontextprotocol/node 2.1.3](https://registry.npmjs.org/@modelcontextprotocol%2Fnode/2.1.3) · [@modelcontextprotocol/server 2.6.0](https://registry.npmjs.org/@modelcontextprotocol%2Fserver/2.6.0) · [rmcp 3.16.0](https://crates.io/api/v1/crates/rmcp/3.16.0)

### BO-54

**[Project Setup](guide/53-65.md#bo-54)** · [@clack/prompts 1.9.0](https://registry.npmjs.org/@clack%2Fprompts/1.9.0) · [npm 12.2.3](https://registry.npmjs.org/npm/12.2.3) · [yeoman-generator 10.6.0](https://registry.npmjs.org/yeoman-generator/10.6.0)

### BO-55

**[Research Spike](guide/53-65.md#bo-55)** · [@fission-ai/openspec 2.4.1](https://registry.npmjs.org/@fission-ai%2Fopenspec/2.4.1)

### BO-56

**[Documentation Site](guide/53-65.md#bo-56)** · [@astrojs/starlight 0.43.3](https://registry.npmjs.org/@astrojs%2Fstarlight/0.43.3) · [vitepress 1.6.4](https://registry.npmjs.org/vitepress/1.6.4)

### BO-57

**[Release Manager](guide/53-65.md#bo-57)** · No registry sample.

### BO-58

**[Build Activity Board](guide/53-65.md#bo-58)** · [@tanstack/virtual-core 3.22.2](https://registry.npmjs.org/@tanstack%2Fvirtual-core/3.22.2) · [@xyflow/react 13.1.0](https://registry.npmjs.org/@xyflow%2Freact/13.1.0) · [cytoscape 3.35.1](https://registry.npmjs.org/cytoscape/3.35.1)

### BO-59

**[Ticket Details](guide/53-65.md#bo-59)** · [@radix-ui/react-dialog 1.3.6](https://registry.npmjs.org/@radix-ui%2Freact-dialog/1.3.6) · [@zag-js/dialog 1.49.5](https://registry.npmjs.org/@zag-js%2Fdialog/1.49.5) · [focus-trap 8.2.6](https://registry.npmjs.org/focus-trap/8.2.6)

### BO-60

**[Conversation Widget](guide/53-65.md#bo-60)** · [@ai-sdk/react 4.0.211](https://registry.npmjs.org/@ai-sdk%2Freact/4.0.211) · [@assistant-ui/react 0.15.43](https://registry.npmjs.org/@assistant-ui%2Freact/0.15.43)

### BO-61

**[Experiment Statistics](guide/53-65.md#bo-61)** · [scipy 1.18.1](https://pypi.org/pypi/scipy/1.18.1/json) **(review terms)** · [statsmodels 0.15.0](https://pypi.org/pypi/statsmodels/0.15.0/json)

### BO-62

**[Configuration Optimizer](guide/53-65.md#bo-62)** · [@openfeature/server-sdk 1.23.0](https://registry.npmjs.org/@openfeature%2Fserver-sdk/1.23.0) · [ax-platform 1.3.1](https://pypi.org/pypi/ax-platform/1.3.1/json) · [optuna 5.1.0](https://pypi.org/pypi/optuna/5.1.0/json) **(review terms)**

### BO-63

**[Artifact Bridge](guide/53-65.md#bo-63)** · [@aws-sdk/client-s3 3.1194.0](https://registry.npmjs.org/@aws-sdk%2Fclient-s3/3.1194.0) · [googleapis 191.0.0](https://registry.npmjs.org/googleapis/191.0.0)

### BO-64

**[Host Actions](guide/53-65.md#bo-64)** · [@kubernetes/client-node 2.0.3](https://registry.npmjs.org/@kubernetes%2Fclient-node/2.0.3)

### BO-65

**[Session Launcher](guide/53-65.md#bo-65)** · No registry sample.

### BO-66

**[Notification Rules](guide/66-78.md#bo-66)** · [@knocklabs/node 1.44.0](https://registry.npmjs.org/@knocklabs%2Fnode/1.44.0)

### BO-67

**[MCP Builder](guide/66-78.md#bo-67)** · [@modelcontextprotocol/inspector 2.20.0](https://registry.npmjs.org/@modelcontextprotocol%2Finspector/2.20.0) **(review terms, postinstall)** · [@modelcontextprotocol/server 2.6.0](https://registry.npmjs.org/@modelcontextprotocol%2Fserver/2.6.0) · [fastmcp 4.2.10](https://pypi.org/pypi/fastmcp/4.2.10/json)

### BO-68

**[Device Pairing](guide/66-78.md#bo-68)** · [openid-client 6.9.1](https://registry.npmjs.org/openid-client/6.9.1)

### BO-69

**[Push Relay](guide/66-78.md#bo-69)** · [expo-server-sdk 8.0.0](https://registry.npmjs.org/expo-server-sdk/8.0.0) · [firebase-admin 14.7.0](https://registry.npmjs.org/firebase-admin/14.7.0) · [web-push 4.0.0](https://registry.npmjs.org/web-push/4.0.0)

### BO-70

**[Phone App](guide/66-78.md#bo-70)** · [@capacitor/app 9.0.2](https://registry.npmjs.org/@capacitor%2Fapp/9.0.2) · [expo-linking 58.0.17](https://registry.npmjs.org/expo-linking/58.0.17)

### BO-71

**[Watch App](guide/66-78.md#bo-71)** · No registry sample.

### BO-72

**[Speech Transcription](guide/66-78.md#bo-72)** · [@deepgram/sdk 5.24.0](https://registry.npmjs.org/@deepgram%2Fsdk/5.24.0)

### BO-73

**[Speech Synthesis](guide/66-78.md#bo-73)** · [howler 2.2.4](https://registry.npmjs.org/howler/2.2.4)

### BO-74

**[ElevenLabs Adapter](guide/66-78.md#bo-74)** · [@ai-sdk/elevenlabs 3.0.101](https://registry.npmjs.org/@ai-sdk%2Felevenlabs/3.0.101) · [@elevenlabs/elevenlabs-js 2.85.0](https://registry.npmjs.org/@elevenlabs%2Felevenlabs-js/2.85.0)

### BO-75

**[Voice Conversation](guide/66-78.md#bo-75)** · [@livekit/agents 1.12.1](https://registry.npmjs.org/@livekit%2Fagents/1.12.1) · [@openai/agents 0.24.0](https://registry.npmjs.org/@openai%2Fagents/0.24.0) · [@ricky0123/vad-web 0.0.31](https://registry.npmjs.org/@ricky0123%2Fvad-web/0.0.31) **(missing repository)**

### BO-76

**[Stream Deck](guide/66-78.md#bo-76)** · [@companion-module/base 2.2.2](https://registry.npmjs.org/@companion-module%2Fbase/2.2.2) **(excludes Node 24.22.3)** · [@elgato-stream-deck/node 7.9.0](https://registry.npmjs.org/@elgato-stream-deck%2Fnode/7.9.0) · [@elgato/streamdeck 3.0.8](https://registry.npmjs.org/@elgato%2Fstreamdeck/3.0.8)

### BO-77

**[Component Tests](guide/66-78.md#bo-77)** · [@arethetypeswrong/cli 0.18.6](https://registry.npmjs.org/@arethetypeswrong%2Fcli/0.18.6) · [@playwright/test 1.66.1](https://registry.npmjs.org/@playwright%2Ftest/1.66.1) · [publint 0.3.25](https://registry.npmjs.org/publint/0.3.25)

### BO-78

**[Executor](guide/66-78.md#bo-78)** · [@anthropic-ai/claude-agent-sdk 0.3.353](https://registry.npmjs.org/@anthropic-ai%2Fclaude-agent-sdk/0.3.353) **(review terms)** · [@openai/agents 0.24.0](https://registry.npmjs.org/@openai%2Fagents/0.24.0) · [@openai/codex-sdk 0.179.0](https://registry.npmjs.org/@openai%2Fcodex-sdk/0.179.0)
