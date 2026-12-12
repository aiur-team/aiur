# VoiceConverse

Host-agnostic voice assistant core. It depends on no host application: everything it needs from
the host arrives through `VoiceConverse.Config` and the behaviours in `VoiceConverse.Ports`.

CI job `voice-converse-standalone` compiles and tests this package alone and fails on any
reference to the host application (`scripts/check-voice-converse-isolation.sh`).

Hosts may set `VoiceConverse.Config.allowed_tools` to a list of tool names for a
restricted session. The default `nil` allows all supported tools; an empty list
disables every tool. The session enforces the list on incoming calls as well as
the advertised tool specifications.

Hosts may set `host_tools` to a module implementing
`VoiceConverse.Ports.HostTools`. Its `specs(target)` callback returns
`{:ok, [%{name: name, description: description, params: json_schema}]}` and
`call(name, target, params)` returns `{:ok, text}` or `{:error, reason}`. Tool
names must not overlap built-in tools; a conflict rejects session start with
`:host_tool_name_conflict`, while malformed specs return `:invalid_host_tools`.
Calls run under a deadline. Their parameters and
results use the configured redactor and normal transcript recording.
`allowed_tools` filters host tools like every other advertised tool.

Assistant text broadcasts redact across provider chunk boundaries. Each text
chunk re-redacts the turn so far and sends only new masked text, withholding a
tail that could still grow into a match (`Bearer ` plus up to seven token
characters, a key prefix such as `sk-`, or a URL's `user:password` before its
`@`). The tail is released on the next text chunk, the final text event, an
interruption, a user turn, or session finish. Added delay is at most one
provider text chunk, and at most 64 graphemes are withheld; a longer URL
credential is released before its `@` arrives. Re-redacting the turn costs CPU
that grows with turn length (quadratic per turn): measured median 8 µs for the
first 20-character chunk, 43 µs at 2,000 characters, 26 µs averaged over the
turn (`StreamText.step/3`, 16-core host, load 3).

## Native executable

The package ships a small Rust executable. Its source is `native/voice_converse_native.rs`, and the
`voice_converse_native` Mix compiler (`lib/mix/tasks/compile.voice_converse_native.ex`) builds it into
`priv/voice-converse-native` whenever the package compiles, including as a path dependency. Building
needs `rustc` on `PATH`, or set `RUSTC`. Each target builds on its own machine; there is no cross
compilation. The compiler rebuilds when the source or the host architecture changes. A failed build stops compilation
with rustc's diagnostics and leaves the previous executable in place.

`mix release` copies `priv`, so a release needs no Rust at runtime. `VoiceConverse.Native.executable/0`
returns the path through `Application.app_dir/2`, and `VoiceConverse.Native.run/1` runs it and returns
`{:ok, stdout}`, `{:error, {status, output}}`, or `{:error, :not_built}`. Today the executable answers
only `ping`.

## Hosted agents

An adapter whose descriptor family is `:hosted_agent` talks through an agent object the host
already owns, so it needs that agent's identifier. Set `VoiceConverse.Config.agent_id` to it;
`VoiceConverse.Providers.ElevenLabsAgents` is the only such adapter today and the value is the
ElevenLabs Agent the conversation runs on.

```elixir
VoiceConverse.Config.new(
  provider: VoiceConverse.Providers.ElevenLabsAgents,
  agent_id: "agent_your_agent_id",
  llm: "your-model",
  cloud_disclosure_accepted: true,
  # ...
)
```

The identifier is an account-visible id, **not** a credential: the API key still reaches the
adapter only through the credentials port, and the id appears nowhere but the provider's
signed-URL request. A missing, blank or whitespace-only identifier is refused with
`{:error, %{field: :agent_id, reason: :missing}}` from `Config.check_session_start/1`, which
`VoiceConverse.availability/1` reports as `{:unavailable, {:not_configured, :agent_id}}`; session
start returns `{:error, :agent_id}` before any provider transport opens or any signed URL is
requested. Adapters that are not hosted agents ignore the setting.

## Recording a session summary

The `record_summary` client tool accepts three required string arrays:
`decisions`, `open_questions`, and `ideas`. It validates and redacts their
contents before broadcasting `{:summary_recorded, summary}` to subscribers.
Hosts treat this classification as untrusted context, not delivery authority.
An invalid call returns an error without replacing an accepted summary.

## Asking the agent

A host whose `AgentChannel.capabilities/1` reports `ask: true` or a fork exposes `ask_agent`
to the provider. Questions sent to the agent wait for a checkpoint; answers arrive
asynchronously. The first question in a
session waits for client confirmation by default; hosts can set
`ask_requires_confirm` to `:first_in_session`, `:always`, or `:never` in
`VoiceConverse.Config`. The channel must subscribe the session to replies and deliver
the reply using the reference returned by `ask/4`. A host may provide a fork for
questions classified as history or reasoning; fresh questions require queued asking.

If the send times out, delivery is uncertain: the question remains open until the
operator clears it, because the agent may still receive it.

## Commands

A host that supplies `VoiceConverse.Ports.CommandSource` gets two Command tools.
`list_open_commands` renders each open question with its id and options.
`answer_command` submits one selection: it requires a Command `id` and the exact
`choice` text, uses a strict schema with no extra properties, and calls
`answer(target, id, choice, idempotency_key)` under the 300 ms `:answer`
deadline. The idempotency key is a SHA-256 hash of the provider tool-call
identity and the Command id, so a provider retry of the same call cannot answer
twice and no provider identifier reaches the host.

Results stay neutral. Success is `Command answered.`; a stale, conflicting or
already-answered Command is `That Command is no longer open.`; an unusable
selection is `That is not one of this Command's options.`; an absent,
unsupported, slow or crashing port is `Command answers unavailable.` Refusals
return `is_error: true` and never carry the host's reason term. Neither tool is
advertised unless `command_source` is set, and `allowed_tools` withholds them
individually: allowing only `list_open_commands` keeps answering off.

## Standalone WebSocket

When the host includes the optional `websock_adapter` and `bandit` dependencies, it can supervise
`VoiceConverse.Transport.WebSock` independently of Phoenix:

```elixir
{VoiceConverse.Transport.WebSock,
 instance: MyVoiceInstance,
 token_issuer: MyApp.VoiceTokenIssuer,
 port: 40_400}
```

It binds `127.0.0.1` by default. The host's `VoiceConverse.Ports.TokenIssuer` verifies a
short-lived token with the `"converse"` scope. Non-browser clients use
`Authorization: Bearer <token>`; browser clients use `?token=<token>` because the WebSocket API
cannot set an Authorization header. Invalid credentials close the socket with code `4401` before
a session is started.

`VoiceConverse.Transport.WebSock.Socket` implements the `WebSock` behaviour directly, so a host
needs no adapter or opcode-normalizing wrapper of its own. `handle_in/2` accepts the callback
shape `WebSock` specifies and Bandit delivers, `{payload, [opcode: :text | :binary]}`, and also
the bare atom shape `{payload, :text | :binary}` for direct callback callers. Text frames are
decoded as v1 JSON; binary frames are rejected with an `invalid_frame` error frame; opcode
metadata naming anything else is ignored. Inbound frames over 400 000 bytes are refused before
they are buffered.

`priv/static/voice_converse_client.js` is a build-free ES module for host pages. Construct a
`VoiceConverseClient` with the socket URL, target and a draft-card container, then call
`bindStart(button)`. Microphone permission is requested only by that button click; captured audio
is echo-cancelled and resampled to 16 kHz PCM. The client and the socket exchange versioned v1
frames defined by `VoiceConverse.Wire` and the JSON Schema in
`packages/aiur-contracts/schemas/voice-converse.v1.schema.json`.

The server sends an additive `usage` frame at completed assistant turns and
again immediately before `ended`. Each snapshot includes the opaque voice
session id, cumulative input/output/total model tokens, input/output PCM
seconds, estimated USD cost, and a `boundary` of `turn_end` or `session_end`.
Measurements a provider does not report remain `null`; audio duration is
derived from PCM sample counts. `@aiur/contracts` exports the generated
`VoiceConverseFrame` union from this same schema.

`priv/static/talk.html` and `talk.css` provide a focused voice and text-only conversation page.
Hosts can serve these files alongside the shared client and replace the `__TOKEN__` and
`__TARGET__` placeholders with their short-lived socket token and target. Serve the shared
Aiur style build's `tokens.css`, `fonts.css`, `fonts/` and `css/` under `/aiur-style/` from the same origin.
In a repository checkout, run `npm run prepare:voice-converse-style` from `packages/elixir` to
stage them in `priv/static/aiur-style/`. The page supports timed
assistant text, interruption reporting, editable draft cards, optional browser speech recognition
and speech synthesis, and hides session status fields the host does not provide. A host configured
for `:browser_stt` sets `?browser_stt=true`; the page shows interim recognition text, sends final
transcriptions as text frames, and uses the recognition `speechstart` event to interrupt playback.
It prefers on-device recognition when the browser exposes `processLocally`; otherwise it tells the
user that the browser vendor may receive audio. This mode uses the browser recognition mic instead
of requesting `getUserMedia` or streaming PCM to the provider.

The package's standalone CI runs the Chromium acceptance suite from `test/browser/`:

```sh
cd packages/elixir
npm ci
npm run prepare:voice-converse-style
npx playwright install chromium
npm run test:voice-converse-browser
```

### OpenAI voice providers

Set `provider: VoiceConverse.Provider.OpenAILive` to use GPT-Live or
`provider: VoiceConverse.Providers.OpenAIRealtime` to use Realtime. For registry
resolution, use `providers.preference: [:openai_live, :openai_realtime]`. The
credentials port probes `:openai` and fetches its secret at connect time.

Live defaults to `gpt-live-1` with `gpt-6-luna` for Responses delegation and uses
Node.js 22.18 or later for protocol handling. A standalone caller can set
`openai_model`, `backend_model` and `silence_ms` on the adapter session spec.
Hosts using `VoiceConverse.Config` set these through `providers.openai` with
`live_model`, `live_backend_model` and `live_silence_ms`. The default silence timeout for completed transcript turns is 700 ms. Live
leaves playback interruption to the client. Live session storage is disabled.
Abuse-monitoring and delegated Responses retention can still apply.

Realtime defaults to `gpt-realtime-2.1` and reports interruption on speech start.
The client supplies its playback offset so the adapter can truncate the unheard
audio in the provider's conversation. Realtime provides no session storage
switch. OpenAI abuse-monitoring retention can apply.

Both accept 16 kHz PCM input, send 24 kHz PCM to OpenAI, and return audio in the
session's requested format. The default voice is `marin`. Both refuse
`store: true` and register the session's tools. Tests use transport doubles.

Read a host's stored conversations without booting it:

```sh
mix voice_converse.transcripts --root /path/to/transcripts --target executor --limit 10
mix voice_converse.transcripts --root /path/to/transcripts vc_aaaaaaaaaaaaaaaaaaaaaa --json
```

The root is explicit; list limits are 1–100 (default 100). JSON preserves index fields
or raw complete transcript records. Text output reports torn tails and skipped records.

## Live context

Sessions subscribe through all configured read/channel ports. `BriefingSource` pushes
`{:briefing, %VoiceConverse.Briefing{}}`; only changed lines reach the provider.
Ports may also send `{:context_update, text, announce: true}` for a refreshed note,
`{:command_resolved, id}`, `:target_gone`, or `:live_context_unavailable` when a
subscription is lost. Consult replies use their existing
AgentChannel messages and are announced at the next pause.

Context text is redacted and synced to the transcript before provider delivery.
Bursts coalesce into at most one context update every five seconds, with each event
retained in the transcript and the latest ten included on reconnect. A resolved
Command conservatively invalidates proposed instruction drafts composed against the
old context; sent instructions are unchanged. Unsupported subscriptions report a gap
and refresh the briefing on tool calls. No host event-bus dependency enters this package.

AgentChannel subscriptions can return `:not_applicable` for targets without an agent
channel. This does not report an availability gap or enable tool-call refreshes.

## Role pre-context

Supply `Config.roles` as a list of `%{id: "worker", title: "Ticket discussion",
prompt: "Discuss the ticket"}` maps. Optional `targets` defaults to both
`["worker", "executor"]`. `Config.roles_dir` adds Markdown files with YAML
front matter (`id`, `title`, `targets`) and a nonempty prompt body; directory
roles override inline ids. `Roles.load(config)` returns `%{roles: [...],
warnings: [...]}`; invalid entries are skipped and duplicate ids warn.
`Roles.list(config)` lists ids, titles and targets; `Roles.get(config, id)`
returns a role with `prompt` and lowercase SHA-256 `hash`, or `{:error, :not_found}`.

`Config.glossary` is a list of host-supplied strings appended with blank lines.
The core ships no host roles or glossary. Sessions select the role matching the
target's `worker`/`executor` kind by default, or accept `role_id:` explicitly.
An unknown selection or incompatible target refuses startup. Hosts supplying no
roles can continue using sessions without a role. The selected prompt is frozen
for reconnects and its id/hash are recorded in `session_started`.

Whole-session deletion is explicit and requires an ended transcript:
`TranscriptStore.delete(root, id, confirm: id, by: "operator")` or
`mix voice_converse.transcripts --root PATH ID --delete --confirm ID`.
A private `.deleted/` directory stores content-free audit markers and temporarily
holds renamed transcripts until the index tombstone is synced. Boot reconciliation
finishes interrupted deletions. Index rebuilds retain these markers; do not remove
them when repairing an index. No automatic transcript deletion is performed.
