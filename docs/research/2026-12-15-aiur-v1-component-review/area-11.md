# Voice & devices

[Review instructions](README.md) · [Common checks](DESIGN.md#common-checks) · [Registry map](REGISTRY.md)

These are draft boundaries. Evidence describes the cited revision. The checks are proposals for future verification.

- [BO-68 · Device Pairing](area-11.md#bo-68)
- [BO-69 · Push Relay](area-11.md#bo-69)
- [BO-70 · Phone App](area-11.md#bo-70)
- [BO-71 · Watch App](area-11.md#bo-71)
- [BO-72 · Speech Transcription](area-11.md#bo-72)
- [BO-73 · Speech Synthesis](area-11.md#bo-73)
- [BO-74 · ElevenLabs Adapter](area-11.md#bo-74)
- [BO-75 · Voice Conversation](area-11.md#bo-75)
- [BO-76 · Stream Deck](area-11.md#bo-76)

## BO-68

**Device Pairing** · `device-pairing` · `/aiur-devices pair` · Wave 4 · Impact rank 69

Connect a new device to a machine and discover its available Aiur instances.

**Integration prerequisites**  [BO-38](area-09.md#bo-38)
**Direct dependents**  [BO-69](area-11.md#bo-69), [BO-70](area-11.md#bo-70)

Let a device discover the intended project and reconnect to the right gateway after a network change.

Start a pairing request from a device and confirm the intended machine. Return the instances the device can see and which connection it established. The device can use those details to reconnect without asking for the machine’s address each time.

**Earlier evidence**  The pairing ID is planned. Instance record parsing is experimental.

**Example**  Pair a phone with the first machine and select the Open Game Maker instance.

**Skill guidance**  Bind the device to the intended endpoint and verify the resulting scope.

C10 Gateways view · Gateways · Registry [pairing-discovery](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/pairing-discovery.json), [machine-gateway](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/machine-gateway.json)

[Source](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/components/pairing-discovery.json)

**Judgment and code** · 5/5 · Code

- **Agent**  Guide the operator through choosing a device and confirming the intended machine without asking the agent to handle pairing secrets.
- **Code**  Bind confirmation to one machine and device, expire the request, consume it once and honor revocation on reconnect.
- **Proposed change**  Carry the planned one-use approval into every interface and let the gateway determine which projects the device may access.
- **Native alternative**  Reuse platform pairing when it binds the intended device and gateway and can revoke access without affecting the other devices.
- **MCP**  Pairing authorizes a new device. Keep proof and confirmation with the device owner.
- **Risk**  A disconnected device may act on an outdated request.

**[Audit finding](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/docs/research/aiur-mobile-and-platform/bucket-3-mobile-watch/MP-N2/tickets/MP-N2-C5-T01.md#L22-L29)**  The mobile pairing plan proposes a signed, short-lived QR code for one machine and a single use.

**Review checks**

- Verify intended device, transcript or action. Include reconnection, recognition errors and time to correction.
- Pair two devices concurrently with one request and verify only one succeeds. Revoke it and require fresh approval.

[Back to build order](README.md#build-order)

---

## BO-69

**Push Relay** · `push-relay` · `/aiur-devices push` · Wave 5 · Impact rank 70

Forward encrypted notifications to the Apple devices a person has registered.

**Integration prerequisites**  [BO-68](area-11.md#bo-68), [BO-66](area-02.md#bo-66)
**Direct dependents**  [BO-77](area-14.md#bo-77)

Deliver approved device alerts once and stop routing updates to devices removed from the project.

A project supplies a notification that it has already encrypted for the intended device. The relay routes it through Apple’s push service and reports whether that service accepted it. The receiving app handles display and any acknowledgment from the person.

**Earlier evidence**  A separate relay is experimental. The in-app ID covers only a capability check.

**Example**  Route a pending decision to a paired phone without exposing its text to the relay.

**Skill guidance**  Forward an authorized notification and return a transport receipt.

C11 Surfaces · Mobile, watch, push relay · Registry [relay-service](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/relay-service.json), [push-relay](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/push-relay.json)

[Source](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/website/docs-app/guide/push-relay.md)

**Judgment and code** · 5/5 · Code

- **Agent**  Use the skill to check a delivery receipt and explain whether the relay, provider or recipient has acknowledged it.
- **Code**  Forward encrypted payloads to the registered target, deduplicate submissions and record relay acceptance separately from the provider response.
- **Proposed change**  Report the last verified delivery stage. Keep human acknowledgment and approval with the receiving app and decision owner.
- **Native alternative**  Use provider delivery directly where it reaches the correct registered devices and preserves privacy, removal and duplicate suppression.
- **MCP**  Notification Rules selects recipients. The transport delivers an approved event without opening a generic push tool.
- **Risk**  A disconnected device may act on an outdated request.

**[Audit finding](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/packages/aiur-push-relay/lib/aiur_push_relay/send.ex#L13-L42)**  The relay returns HTTP 202 when the delivery task starts and records the provider result separately.

**Review checks**

- Verify intended device, transcript or action. Include reconnection, recognition errors and time to correction.
- Return relay acceptance before a provider failure, replay the request and confirm no second send or false delivery claim.

[Back to build order](README.md#build-order)

---

## BO-70

**Phone App** · `phone-app` · `/aiur-devices phone` · Wave 5 · Impact rank 71

Check on a project and respond to pending requests from a phone.

**Integration prerequisites**  [BO-68](area-11.md#bo-68)
**Direct dependents**  [BO-71](area-11.md#bo-71)

**Suggested sequence**  Follow [BO-69](area-11.md#bo-69), [BO-15](area-02.md#bo-15), [BO-32](area-09.md#bo-32) when practical.

Handle the most common remote check and decision from a phone without requiring an open desktop dashboard. Use fixtures to test a single operation first.

Connect a phone to a selected project and choose which updates matter. The app brings together progress, blockers and open decisions, with enough history to understand each request. A reply goes back to the original project and shows whether it was received. Show only available operations for this project. A project with a single read-only status needs no decision service.

**Earlier evidence**  The repository describes a local Expo scaffold for iOS and Android.

**Example**  Review a proposed fix on the train and ask the agent to revise it.

**Skill guidance**  Select a paired gateway and confirm the project before sending a command.

C11 Surfaces · Mobile, watch, push relay · Registry [mobile-app](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/mobile-app.json)

[Source](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/website/docs-app/guide/mobile.md)

**Judgment and code** · 5/5 · Code

- **Agent**  Use the skill to open the selected project and explain the available actions, their targets and any pending confirmation.
- **Code**  Render enabled components with native controls and preserve project, revision and request identity through disconnects and retries.
- **Proposed change**  Build a thin mobile host. Reuse component operations and receipts so a read-only installation needs no decision service.
- **Native alternative**  Use native mobile controls if they carry the project, original decision revision and outcome through a reconnect. Keep a unified app for uncovered projects.
- **MCP**  The app is another consumer of selected operations. A phone screen has no separate server behavior.
- **Risk**  A disconnected device may act on an outdated request.

**[Audit finding](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/packages/aiur-mobile/src/App.tsx#L1-L13)**  The reviewed React Native app renders a centered Aiur label. Its project and decision flows remain proposed.

**Review checks**

- Verify intended device, transcript or action. Include reconnection, recognition errors and time to correction.
- Load one status view, add a decision and lose the reply. Reconnect and show the existing receipt without resubmitting.
- Check a host with one component, a mixed selection and the full enabled set. Disable or break one integration. Keep unrelated operations available, preserve existing names and reject ambiguous or incompatible calls. Compare startup and time to verified completion with direct use.

[Back to build order](README.md#build-order)

---

## BO-71

**Watch App** · `watch-app` · `/aiur-devices watch` · Wave 6 · Impact rank 72

Glance at a project update or answer a short request from your wrist.

**Integration prerequisites**  [BO-70](area-11.md#bo-70)
**Direct dependents**  [BO-77](area-14.md#bo-77)

Answer a short decision on a watch and show the same revision on the paired phone.

Choose a project and the alerts worth sending to a watch. Each update shows a short summary and any simple choices that fit on the screen. A request that needs a longer explanation can open on the phone with its context intact. A connected project can provide one status or a catalog of actions. Offer only actions the watch can safely complete. Forward the rest with context.

**Earlier evidence**  Planned registry entry with no source paths.

**Example**  See that a milestone is complete and acknowledge the update between meetings.

**Skill guidance**  Show a short actionable status and hand off complex decisions to the phone.

C11 Surfaces · Mobile, watch, push relay · Registry [watch-apps](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/watch-apps.json)

[Source](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/components/watch-apps.json)

**Judgment and code** · 5/5 · Code

- **Agent**  Use the skill to explain a compact status and route a longer review to the paired phone.
- **Code**  Show data age and unknown values, restrict quick actions to supported choices and preserve revision and identity during handoff.
- **Proposed change**  Let each operation declare when a glance or short answer is sufficient. Keep complex review on a capable client.
- **Native alternative**  Use native actionable notifications for simple choices. Keep an app only where richer context or an intact handoff is needed.
- **MCP**  Use the same alerts and decision records as the phone. Keep limited-display handoff in the client.
- **Risk**  A disconnected device may act on an outdated request.

**[Audit finding](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/docs/research/aiur-mobile-and-platform/bucket-3-mobile-watch/MP-N7/tickets/MP-N7-C2-T02.md#L55-L62)**  The watch design calls for visible snapshot age and distinct displays for unknown executor state and unavailable agent counts.

**Review checks**

- Verify intended device, transcript or action. Include reconnection, recognition errors and time to correction.
- Disconnect the phone while the watch shows a pending decision. Preserve its age and prevent a stale answer.
- Check a host with one component, a mixed selection and the full enabled set. Disable or break one integration. Keep unrelated operations available, preserve existing names and reject ambiguous or incompatible calls. Compare startup and time to verified completion with direct use.

[Back to build order](README.md#build-order)

---

## BO-72

**Speech Transcription** · `speech-transcription` · `/aiur-voice transcribe` · Wave 1 · Impact rank 73

Turn microphone audio into live text and a final transcript.

**Integration prerequisites**  —
**Direct dependents**  [BO-74](area-11.md#bo-74), [BO-75](area-11.md#bo-75)

Return a final transcript from a live stream without requiring the conversation UI or a particular voice provider.

Feed audio from a recording or a live microphone into a selected transcription provider. A client can show tentative words as they arrive and commit the final text when speech ends. The caller chooses whether to edit, save or send the result.

**Earlier evidence**  A transcription package exists alongside the in-app speech layer.

**Example**  Capture a voice note in a ticket draft and correct a project name before filing.

**Skill guidance**  Transcribe a known recording and inspect timestamps and uncertain words.

C11 Surfaces · Voice · Registry [voice-transcribe-core](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/voice-transcribe-core.json), [voice-stt](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/voice-stt.json)

[Source](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/website/docs-app/apis/elevenlabs.md)

**Judgment and code** · 5/5 · Code

- **Agent**  Use the skill to request transcription and show the user the committed text before any editing or submission.
- **Code**  Keep provisional words separate, apply provider-specific commit rules and return each settled phrase once to the caller.
- **Proposed change**  Keep recognition behind the provider contract. Leave interpretation and sending to the caller so dictation cannot trigger actions.
- **Native alternative**  Use built-in transcription when its accuracy, latency and privacy meet the task. Keep adapters for missing languages and offline use.
- **MCP**  Prefer native transcription where available. A separately approved audio service can fill a format or language gap.
- **Risk**  A client may duplicate policy or show unconfirmed success.

**[Audit finding](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/packages/elixir/voice_transcribe/lib/voice_transcribe/scribe.ex#L67-L71)**  The Scribe implementation treats final_transcript as revisable and accepts committed_transcript as settled to avoid duplicate phrases.

**Review checks**

- Verify intended device, transcript or action. Include reconnection, recognition errors and time to correction.
- Feed a provisional phrase, a correction and a commit. Verify only the corrected phrase persists and no action runs.

[Back to build order](README.md#build-order)

---

## BO-73

**Speech Synthesis** · `speech-synthesis` · `/aiur-voice speak` · Wave 1 · Impact rank 74

Turn written text into playable audio with a chosen voice.

**Integration prerequisites**  —
**Direct dependents**  [BO-74](area-11.md#bo-74), [BO-75](area-11.md#bo-75)

Return playable audio from text and a voice selection. Let other tools reuse the output without opening chat.

Supply text, a voice and the settings supported by the selected provider. The caller receives audio it can stream or save, with a way to stop playback or handle a failed request. A simple reader can use synthesis on its own.

**Earlier evidence**  Synthesis shares the app’s voice integration with transcription.

**Example**  Read the daily digest aloud while the operator is away from the keyboard.

**Skill guidance**  Produce audio for the chosen voice and test cancellation.

C11 Surfaces · Voice · Registry [voice-stt](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/voice-stt.json), [voice-elevenlabs](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/voice-elevenlabs.json)

[Source](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/website/docs-app/apis/elevenlabs.md)

**Judgment and code** · 5/5 · Code

- **Agent**  Use the skill to list supported voices and request playback of the supplied text with the selected settings.
- **Code**  Pass through the approved text, enforce stream limits and cancellation, and report completion or a specific failure.
- **Proposed change**  Keep rewriting outside synthesis. Test the playback contract and limits while allowing the provider’s audio to vary.
- **Native alternative**  Prefer host speech when voice, timing and interruption control meet the request. Load other providers only for unmet needs.
- **MCP**  Use a supported voice provider directly. Avoid relaying audio or spending credits through an extra service.
- **Risk**  A client may duplicate policy or show unconfirmed success.

**[Audit finding](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/packages/elixir/voice_elevenlabs/lib/aiur/eleven_labs/tts.ex#L72-L96)**  The speech adapter stops streaming at byte or time limits and distinguishes a limited reply from normal completion.

**Review checks**

- Verify intended device, transcript or action. Include reconnection, recognition errors and time to correction.
- Cancel playback halfway through a sentence. Verify no later audio reaches the listener and cancellation is reported accurately.

[Back to build order](README.md#build-order)

---

## BO-74

**ElevenLabs Adapter** · `elevenlabs-adapter` · `/aiur-voice elevenlabs` · Wave 2 · Impact rank 75

Use ElevenLabs for speech, transcription and usage reporting through a common interface.

**Integration prerequisites**  [BO-72](area-11.md#bo-72), [BO-73](area-11.md#bo-73)
**Direct dependents**  [BO-77](area-14.md#bo-77)

Cover both directions through one provider integration and expose usage without embedding provider code in every client.

Connect an ElevenLabs account and choose a supported voice or transcription model. The adapter translates requests, audio, errors and available usage data into the formats shared by Aiur’s speech tools. Applications can keep the same controls when they switch providers.

**Earlier evidence**  The registry lists a provider package separate from the voice core.

**Example**  Try an ElevenLabs voice in a narration preview without changing the audio player.

**Skill guidance**  Inspect the provider’s supported operations before submitting audio or text.

C11 Surfaces · Voice · Registry [voice-elevenlabs](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/voice-elevenlabs.json)

[Source](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/website/docs-app/apis/elevenlabs.md)

**Judgment and code** · 5/5 · Code

- **Agent**  Use the skill to check available voices, transcription models and usage readings for the selected account.
- **Code**  Translate provider requests, events, failures and available usage into the shared interfaces while preserving the active session’s provider.
- **Proposed change**  Keep the adapter narrow. Let Provider Selection choose accounts and Usage Ledger own accounting across providers.
- **Native alternative**  Drop translation code when the upstream SDK accepts the same inputs and returns equivalent results, usage and cancellation behavior.
- **MCP**  Keep billing and provider-specific details behind the speech operation or an existing approved connector.
- **Risk**  A client may duplicate policy or show unconfirmed success.

**[Audit finding](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/packages/elixir/voice_elevenlabs/lib/aiur/eleven_labs.ex#L9-L20)**  The ElevenLabs provider supplies separate transcriber and synthesizer modules and delegates quota readings to a dedicated module.

**Review checks**

- Verify intended device, transcript or action. Include reconnection, recognition errors and time to correction.
- Remove provider configuration and verify an unavailable status, no usage request and continued operation of another speech provider.

[Back to build order](README.md#build-order)

---

## BO-75

**Voice Conversation** · `voice-conversation` · `/aiur-voice talk` · Wave 2 · Impact rank 76

Run a spoken conversation that listens, replies aloud and handles interruptions.

**Integration prerequisites**  [BO-72](area-11.md#bo-72), [BO-73](area-11.md#bo-73)
**Direct dependents**  [BO-77](area-14.md#bo-77)

Coordinate turn taking and interruptions. Stop old playback when the user starts speaking again.

Connect microphone input, a way to generate replies and a speech provider. This component coordinates listening and playback across turns, including what happens when the speaker interrupts. The host receives the transcript and turn events for its own conversation view. For Aiur tasks, select from enabled operations. A spoken request and a typed request go to the same owner. Require a handoff when the user must inspect evidence.

**Earlier evidence**  The core has a package. The app adds live conversations and evaluation features.

**Example**  Interrupt a spoken status update to ask which ticket is blocking the release.

**Skill guidance**  Check turn-taking and interruption with the selected input and output providers.

C11 Surfaces · Voice · Registry [voice-conversation-core](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/voice-conversation-core.json), [voice-conversation](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/voice-conversation.json)

[Source](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/website/docs-app/guide/executor-voice.md)

**Judgment and code** · 3/5 · Shared

- **Agent**  Let the conversational agent interpret ambiguous speech, ask for clarification and draft the intended instruction in the user’s words.
- **Code**  Track turns, stop interrupted playback and require a confirmed draft before submitting a change through the owning operation.
- **Proposed change**  Separate conversational judgment from playback and approval. Reuse the same operation and decision receipt as typed requests.
- **Native alternative**  Use a native voice session if interruptions, target confirmation and transcript continuity work. Keep orchestration for mixed providers.
- **MCP**  A voice interface consumes existing operations. Keep intentionally isolated side queries free of tools.
- **Risk**  A client may duplicate policy or show unconfirmed success.

**[Audit finding](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/packages/elixir/voice_converse/lib/voice_converse.ex#L97-L112)**  The conversation API distinguishes confirming a visible instruction draft for delivery from discarding it without delivery.

**Review checks**

- Verify intended device, transcript or action. Include reconnection, recognition errors and time to correction.
- Interrupt a spoken instruction, correct the target and confirm once. Only the corrected draft may reach the operation owner.
- Check a host with one component, a mixed selection and the full enabled set. Disable or break one integration. Keep unrelated operations available, preserve existing names and reject ambiguous or incompatible calls. Compare startup and time to verified completion with direct use.

[Back to build order](README.md#build-order)

---

## BO-76

**Stream Deck** · `stream-deck` · `/aiur-devices deck` · Wave 2 · Impact rank 77

Put live project status and controls on physical Stream Deck keys.

**Integration prerequisites**  [BO-04](area-14.md#bo-04)
**Direct dependents**  [BO-77](area-14.md#bo-77)

**Suggested sequence**  Follow [BO-32](area-09.md#bo-32), [BO-15](area-02.md#bo-15) when practical.

Put a few frequent status checks and actions on physical keys. Confirm the same revision and receipt as other clients.

Choose an Aiur instance and assign an action or status display to each key. The integration updates the key faces as project state changes and sends button presses to the selected instance. A disconnected target should be visibly unavailable. Generate the list of bindable actions from selected component declarations. Do not assume a queue or worker is installed.

**Earlier evidence**  A sidecar displays frames rendered by the server. Both sides are needed today.

**Example**  Use one key to show the waiting queue and another to pause new starts.

**Skill guidance**  Bind a button to an installed operation and show the returned status.

C11 Surfaces · Stream Deck · Registry [streamdeck-server](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/streamdeck-server.json), [streamdeck-sidecar](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/streamdeck-sidecar.json)

[Source](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/website/docs-app/guide/stream-deck.md)

**Judgment and code** · 5/5 · Code

- **Agent**  Use the skill to list bindable operations and preview the project, action and expected result for a key.
- **Code**  Resolve the binding against the selected target, check current permission and show confirmed, pending or unavailable status on the key.
- **Proposed change**  Move authorization to the operation owner so physical controls work independently of dashboard settings and installed fleet features.
- **Native alternative**  Reuse existing device actions for simple controls. Keep custom keys only for missing project context, availability or confirmation feedback.
- **MCP**  Physical controls select operations. The device integration is a caller.
- **Risk**  A disconnected device may act on an outdated request.

**[Audit finding](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/src/lib/aiur_web/streamdeck_channel.ex#L85-L94)**  The Stream Deck priority handler checks both the focused agent and the dashboard’s writable setting before forwarding a change.

**Review checks**

- Verify intended device, transcript or action. Include reconnection, recognition errors and time to correction.
- Bind a key to one project, disconnect it and select another. Pressing the old key must affect neither project.
- Check a host with one component, a mixed selection and the full enabled set. Disable or break one integration. Keep unrelated operations available, preserve existing names and reject ambiguous or incompatible calls. Compare startup and time to verified completion with direct use.

[Back to build order](README.md#build-order)
