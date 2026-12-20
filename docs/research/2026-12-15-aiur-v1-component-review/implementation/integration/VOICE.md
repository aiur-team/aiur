# Voice Adapters

**V1 design · 20 December 2026.** A person dictates a draft, plays a preview or talks over a spoken reply. Each operation needs a different capability. A working conversation does not establish that the same account can narrate a file or read a subscription.

Use [`/aiur-voice adapters`](SKILLS.md#aiur-voice-adapters) to identify the required operation, eligible provider and smallest usable route. The old `/aiur-voice elevenlabs` lookup points only to the ElevenLabs example. These are proposed skills. Neither starts a session.

## What V0 implemented

The [original design][design] named ElevenLabs first and anticipated other providers. [The October OpenAI prototype plan][prototype] requested the same tools and handoff. At the [V0 checkpoint][archive], the Executor [picker][selector] offered ElevenLabs Agents and OpenAI Realtime. Its [channel][channel] checked [provider and model selection][selection] before starting a session. The [comparison worksheet][comparison] contains no measured winner. The dashboard's [cost estimate][cost] allocated an evaluation budget by elapsed time. It was never a bill.

| Operation | Reusable evidence | Limit of that evidence |
| --- | --- | --- |
| Dictation | [Scribe][scribe] treats `final_transcript` as provisional and `committed_transcript` as settled. | A settled phrase is still editable. It cannot submit itself. |
| Playback and quota | The [optional ElevenLabs source][package] has separate [stream tests][audio] and [subscription tests][quota]. | The combined integration compiles with Aiur. A change in shared balance cannot identify one caller's cost. |
| Two-way voice | [ElevenLabs Agents][agents] and [OpenAI Realtime][realtime] implement the same [session interface][port]. The latter can truncate unheard playback using a reported offset. | A host still decides which tools and effects are allowed. Realtime input transcripts do not prove a standalone dictation or synthesis route. |
| GPT-Live | V0 included a [separate OpenAI Live adapter][live] with [protocol tests][live-tests]. Its client handles interruption. | The two-choice Executor selector did not expose it. The [registry][registry] also lists names with no loadable adapter. Test actual availability before offering any option. |

This is a source audit. The V0 provider tests use doubles. No current provider availability, delivered V1 package, real audio quality, latency or price is established.

## Where the boundary goes

1. **Try the host first.** If built-in dictation returns an editable draft with the required privacy and corrections, use it. For authorized speech, compare the existing transport with the [optional ElevenLabs SDK](../../../2026-12-17-reuse-options/guide/66-78.md#bo-74). Keep the direct route if a wrapper retries an uncertain submission.
2. **Bind only the requested capability.** The host supplies an authorized route, account reference, operation, model and any required voice. Verify consent before sending content. Keep credentials server-side. Missing configuration, unsupported capability or denied access produces zero provider calls. No automatic substitution, polling or extra billable retry. A fresh authorized selection affects future sessions only.
3. **Keep separate owners.** [Transcription](../components/BO-72.md) settles words. [Synthesis](../components/BO-73.md) owns utterance playback. [Conversation](../components/BO-75.md) owns the active turn, interruption and corrected draft. Native speech-to-speech can go directly through a supplied conversation port. It needs no second recognition or synthesis pass. A provider tool event cannot issue a [Command](../components/BO-15.md).

## Check the four existing assignments

Keep [BO-74](../components/BO-74.md#interfaces), its original `elevenlabs-adapter` path and `bindElevenLabs` export. Use the recorded frame shapes below as offline fixtures in the existing tests. The proposed `bindVoiceProvider` describes a host boundary for comparison. A live OpenAI connector or another public export would need separate scope and an actual caller.

| Unit | Smallest disproof |
| --- | --- |
| [#9330 · Bind](../components/BO-74.md#v1-74-a) | Give a fake OpenAI Realtime port only `converse`. Confirm one eligible binding. Asking it to synthesize or transcribe separately returns `unsupported` without opening a socket. |
| [#9331 · Translate](../components/BO-74.md#v1-74-b) | Replay the [Scribe error case][scribe-tests]. Separately replay [Realtime audio and speech start][realtime]. Retire the interrupted turn. The fixture reports 137 ms heard. Only a port supporting manual truncation gets that offset. Discard late audio. Local silence alone leaves remote cancellation unknown. |
| [#9332 · Observe](../components/BO-74.md#v1-74-c) | Keep character counts, minutes and token receipts distinct. The conversation fixture supplies no subscription reader. A missing meter leaves allowance unknown and creates no charge. |
| [#9333 · Switch](../components/BO-74.md#v1-74-d) | Lose the reply on A after the first audio bytes. Select B, then revoke A. Count one submission on A and zero on B. A later authorized turn on B must receive no bytes from A. Remove both adapters and retain native playback. |

If a host already supplies the required behavior, keep its implementation behind the existing boundary. Reopen the choice only when a concrete case fails. Compare time to a correct draft or audible response, time to silence after interruption, duplicate sends and actual billed usage where observable. No live study is authorized here.

[archive]: https://github.com/aiur-team/aiur/tree/be8676b3be01919d599e82492bc8e64ec71921fc
[design]: https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/docs/voice-mode/spec.md#L276-L295
[prototype]: https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/docs/plans/2026-10-28-openai-voice-prototype.md#L7-L16
[selector]: https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur_web/components/operator_control_center/executor_voice.ex#L14-L22
[channel]: https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur_web/executor_voice_channel.ex#L13-L26
[selection]: https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/voice_conversation/selection.ex#L17-L29
[comparison]: https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/docs/research/aiur-mobile-and-platform/bucket-2-platform/MP-E6/proto-comparison.md#L1-L17
[cost]: https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/voice_conversation/comparison.ex#L35-L50
[scribe]: https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/packages/elixir/voice_transcribe/lib/voice_transcribe/scribe.ex#L67-L79
[scribe-tests]: https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/packages/elixir/voice_transcribe/test/voice_transcribe/scribe_test.exs#L197-L253
[package]: https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/packages/elixir/voice_elevenlabs/README.md#L1-L23
[audio]: https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/packages/elixir/voice_elevenlabs/test/aiur/eleven_labs/tts_test.exs#L9-L96
[quota]: https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/packages/elixir/voice_elevenlabs/test/aiur/eleven_labs/quota_test.exs#L11-L98
[agents]: https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/packages/elixir/voice_converse/test/voice_converse/provider/eleven_labs_agents_test.exs#L57-L148
[realtime]: https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/packages/elixir/voice_converse/test/voice_converse/provider/openai_realtime_test.exs#L187-L217
[port]: https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/packages/elixir/voice_converse/lib/voice_converse/provider.ex#L65-L85
[live]: https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/packages/elixir/voice_converse/README.md#L181-L203
[live-tests]: https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/packages/elixir/voice_converse/test/voice_converse/provider/openai_live_test.exs#L14-L104
[registry]: https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/packages/elixir/voice_converse/lib/voice_converse/providers/registry.ex#L10-L76
