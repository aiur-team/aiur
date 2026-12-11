# voice_elevenlabs

The ElevenLabs voice provider behind `Aiur.Voice`: `Aiur.ElevenLabs`, its
realtime transcriber, speech, quota observer and `aiur init` section.

It is a source package, not a Mix path dependency: it implements host
behaviours (`Aiur.Voice.Provider`) and reads `Aiur.Config`, so a separate
project would depend on its own host. `src/mix.exs` adds `lib/` to
`elixirc_paths` and `test/` to `test_paths` by default, so every release
includes it. The reusable Scribe session it delegates to lives in
`packages/elixir/voice_transcribe`.

Build core without it:

```sh
cd src
AIUR_VOICE_ELEVENLABS=0 MIX_ENV=test mix compile --warnings-as-errors
```

Core never names `Aiur.ElevenLabs` (`test/aiur/voice_boundary_test.exs`). The
default provider is set in `src/config/config.exs`; when the package is absent
it cannot load, so `Aiur.Voice` reports `:not_installed`. The
`voice-core-only` workflow proves that path in CI. The `elevenlabs:` config
schema stays in core, so a leftover section still parses.
