[Study index](README.md) · Round 3 · 9 briefs · Research draft, 15 December 2026

# Which actions belong on a device?

**BO-70 Phone App leads this study.** A decision changes after the first notification is delivered. Which clients can answer safely from a stale snapshot?

**Return one shared result.** One example of read, confirm and revoke across hosts. Defer an interface if it adds no verified advantage over opening the existing review.

**Compare** · [Agent Orchestrator](alternatives.md#ao) · [OpenInspect](alternatives.md#inspect)

The first method is primary. Other methods are checks. Peers share a question. Only the integration plan sets build prerequisites. The observations below describe the cited snapshots. The checks are proposed, and availability and performance remain unverified.

| Brief | Component | Lead method |
| --- | --- | --- |
| [BO-68](#bo-68) | Device Pairing | Define fresh scope |
| [BO-69](#bo-69) | Push Relay | Trace existing behavior |
| [BO-70](#bo-70) | Phone App | Define fresh scope |
| [BO-71](#bo-71) | Watch App | Define fresh scope |
| [BO-72](#bo-72) | Speech Transcription | Trace existing behavior |
| [BO-73](#bo-73) | Speech Synthesis | Trace existing behavior |
| [BO-74](#bo-74) | ElevenLabs Adapter | Settle interfaces |
| [BO-75](#bo-75) | Voice Conversation | Define fresh scope |
| [BO-76](#bo-76) | Stream Deck | Trace existing behavior |

## BO-68

**Device Pairing** · Define fresh scope · Settle interfaces

Which identity does a user pair with, and how can they revoke one device without disturbing another? Define the offline state before selecting transport.

**Starting evidence** · [Research or plan](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/docs/research/aiur-mobile-and-platform/bucket-3-mobile-watch/MP-N2/tickets/MP-N2-C5-T01.md#L22-L29) · The mobile pairing plan proposes a signed, short-lived QR code for one machine and a single use.

**Failure to test** · Pair two devices concurrently with one request and verify only one succeeds. Revoke it and require fresh approval.

**Direct alternative** · Reuse platform pairing when it binds the intended device and gateway and can revoke access without affecting the other devices.

**Peers** · [BO-38](round-2-fleet.md#bo-38), [BO-69](round-3-edge.md#bo-69), [BO-70](round-3-edge.md#bo-70)

**Compare** · [OpenInspect](alternatives.md#inspect)

## BO-69

**Push Relay** · Trace existing behavior · Settle interfaces

Replay an accepted push followed by a provider rejection. Can the source distinguish acceptance from delivery and retract the right alert?

**Starting evidence** · [Code or test](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/packages/aiur-push-relay/lib/aiur_push_relay/send.ex#L13-L42) · The relay returns HTTP 202 when the delivery task starts and records the provider result separately.

**Failure to test** · Return relay acceptance before a provider failure, replay the request and confirm no second send or false delivery claim.

**Direct alternative** · Use provider delivery directly where it reaches the correct registered devices and preserves privacy, removal and duplicate suppression.

**Peers** · [BO-66](round-2-deliver.md#bo-66), [BO-68](round-3-edge.md#bo-68), [BO-70](round-3-edge.md#bo-70)

**Compare** · [Agent Orchestrator](alternatives.md#ao)

## BO-70

**Phone App** · Define fresh scope · Measure against native

Can a mobile web review already settle the top decision? Prototype the missing interaction before committing to a native app.

**Starting evidence** · [Code or test](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/packages/aiur-mobile/src/App.tsx#L1-L13) · The reviewed React Native app renders a centered Aiur label. Its project and decision flows remain proposed.

**Failure to test** · Load one status view, add a decision and lose the reply. Reconnect and show the existing receipt without resubmitting.

**Direct alternative** · Use native mobile controls if they carry the project, original decision revision and outcome through a reconnect. Keep a unified app for uncovered projects.

**Peers** · [BO-15](round-3-embed.md#bo-15), [BO-32](round-1-learn.md#bo-32), [BO-68](round-3-edge.md#bo-68), [BO-69](round-3-edge.md#bo-69)

**Compare** · [Agent Orchestrator](alternatives.md#ao) · [OpenInspect](alternatives.md#inspect)

## BO-71

**Watch App** · Define fresh scope · Measure against native

Choose one useful wrist action. Compare a glance with opening the phone and remove actions that require visual context or fresh evidence.

**Starting evidence** · [Research or plan](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/docs/research/aiur-mobile-and-platform/bucket-3-mobile-watch/MP-N7/tickets/MP-N7-C2-T02.md#L55-L62) · The watch design calls for visible snapshot age and distinct displays for unknown executor state and unavailable agent counts.

**Failure to test** · Disconnect the phone while the watch shows a pending decision. Preserve its age and prevent a stale answer.

**Direct alternative** · Use native actionable notifications for simple choices. Keep an app only where richer context or an intact handoff is needed.

**Peers** · [BO-70](round-3-edge.md#bo-70), [BO-15](round-3-embed.md#bo-15), [BO-32](round-1-learn.md#bo-32)

**Compare** · [Agent Orchestrator](alternatives.md#ao)

## BO-72

**Speech Transcription** · Trace existing behavior · Measure against native

Replay a revised transcript, interruption and final segment. Which provider event permits downstream action on settled text?

**Starting evidence** · [Code or test](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/packages/elixir/voice_transcribe/lib/voice_transcribe/scribe.ex#L67-L71) · The Scribe implementation treats final_transcript as revisable and accepts committed_transcript as settled to avoid duplicate phrases.

**Failure to test** · Feed a provisional phrase, a correction and a commit. Verify only the corrected phrase persists and no action runs.

**Direct alternative** · Use built-in transcription when its accuracy, latency and privacy meet the task. Keep adapters for missing languages and offline use.

**Peers** · [BO-74](round-3-edge.md#bo-74), [BO-75](round-3-edge.md#bo-75), [BO-60](round-3-embed.md#bo-60)

**Compare** · [OpenHands](alternatives.md#hands)

## BO-73

**Speech Synthesis** · Trace existing behavior · Measure against native

Measure time to first sound and stop latency against native speech. Does cancellation terminate both playback and metering?

**Starting evidence** · [Code or test](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/packages/elixir/voice_elevenlabs/lib/aiur/eleven_labs/tts.ex#L72-L96) · The speech adapter stops streaming at byte or time limits and distinguishes a limited reply from normal completion.

**Failure to test** · Cancel playback halfway through a sentence. Verify no later audio reaches the listener and cancellation is reported accurately.

**Direct alternative** · Prefer host speech when voice, timing and interruption control meet the request. Load other providers only for unmet needs.

**Peers** · [BO-74](round-3-edge.md#bo-74), [BO-75](round-3-edge.md#bo-75), [BO-22](round-2-fleet.md#bo-22)

**Compare** · [OpenHands](alternatives.md#hands)

## BO-74

**ElevenLabs Adapter** · Settle interfaces · Trace existing behavior

Map one vendor’s speech, cancellation and usage into two optional interfaces. Can another provider fit without changing callers?

**Starting evidence** · [Code or test](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/packages/elixir/voice_elevenlabs/lib/aiur/eleven_labs.ex#L9-L20) · The ElevenLabs provider supplies separate transcriber and synthesizer modules and delegates quota readings to a dedicated module.

**Failure to test** · Remove provider configuration and verify an unavailable status, no usage request and continued operation of another speech provider.

**Direct alternative** · Drop translation code when the upstream SDK accepts the same inputs and returns equivalent results, usage and cancellation behavior.

**Peers** · [BO-22](round-2-fleet.md#bo-22), [BO-72](round-3-edge.md#bo-72), [BO-73](round-3-edge.md#bo-73)

**Compare** · [OpenHands](alternatives.md#hands)

## BO-75

**Voice Conversation** · Define fresh scope · Measure against native

Interrupt a spoken draft before confirmation. Can the turn be revised without issuing an unintended instruction or replaying stale audio?

**Starting evidence** · [Code or test](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/packages/elixir/voice_converse/lib/voice_converse.ex#L97-L112) · The conversation API distinguishes confirming a visible instruction draft for delivery from discarding it without delivery.

**Failure to test** · Interrupt a spoken instruction, correct the target and confirm once. Only the corrected draft may reach the operation owner.

**Direct alternative** · Use a native voice session if interruptions, target confirmation and transcript continuity work. Keep orchestration for mixed providers.

**Peers** · [BO-15](round-3-embed.md#bo-15), [BO-60](round-3-embed.md#bo-60), [BO-72](round-3-edge.md#bo-72), [BO-73](round-3-edge.md#bo-73)

**Compare** · [OpenInspect](alternatives.md#inspect)

**Prior skills** · [status-report](https://github.com/its-everdred/skills/blob/d79730a0b7015c0bcd617c5889cb782e1d161e13/status-report/SKILL.md) · [standup](https://github.com/its-everdred/skills/blob/d79730a0b7015c0bcd617c5889cb782e1d161e13/standup/SKILL.md)

## BO-76

**Stream Deck** · Trace existing behavior · Measure against native

Try one physical control while changing the focused project. Can it show the intended target and refuse stale actions faster than a shortcut?

**Starting evidence** · [Code or test](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/src/lib/aiur_web/streamdeck_channel.ex#L85-L94) · The Stream Deck priority handler checks both the focused agent and the dashboard’s writable setting before forwarding a change.

**Failure to test** · Bind a key to one project, disconnect it and select another. Pressing the old key must affect neither project.

**Direct alternative** · Reuse existing device actions for simple controls. Keep custom keys only for missing project context, availability or confirmation feedback.

**Peers** · [BO-04](round-1-surface.md#bo-04), [BO-15](round-3-embed.md#bo-15), [BO-32](round-1-learn.md#bo-32)

**Compare** · [Agent Orchestrator](alternatives.md#ao)
