# Voice package promotion record

MP-R5-C3-T01 (#3456). First checked 2026-11-27 (no-go), rechecked and
implemented 2026-12-10 UTC on main at `c91bfa87a1aabaa1d5649893b0a2045de668fc44`.

**GO for physical extraction, with one time-gated criterion open.** The
ElevenLabs provider now lives in `packages/elixir/voice_elevenlabs/`; core
compiles and tests without it. Criteria 2 to 5 hold. Criterion 1 holds at zero
allowlisted violations today, but its two-release window starts at this merge
and cannot be shown in the same change.

## Mechanism

[MP-R1's promotion test](../MP-R1/migration-plan.md#5-promotion-test-when-a-logical-component-becomes-a-physical-package)
names an in-repo Mix path dependency. The provider cannot take that form: it
implements host behaviours (`Aiur.Voice.Provider`, `Transcriber`,
`Synthesizer`) and reads `Aiur.Config`, so a separate Mix project would depend
on its own host. It is a **source package** instead: `src/mix.exs` adds its
`lib/` to `elixirc_paths` and its `test/` to `test_paths`.

- Default build: included, so every release ships voice (DESIGN-R5: include by
  default, unchanged UX).
- `AIUR_VOICE_ELEVENLABS=0`: excluded. The `voice-core-only` workflow compiles
  core with `--warnings-as-errors` and runs the voice seam, absent-path and
  config tests in that build.

The reusable Scribe session stays in the `voice_transcribe` path dependency
(#7523). `Config.Schema.ElevenLabs` stays in core `config`, so a leftover
`elevenlabs:` section parses in a core-only build.

## Criteria

| Promotion criterion | Evidence | Result |
| --- | --- | --- |
| 1. Zero allowlisted violations in/out for two consecutive releases | New component `voice-elevenlabs` (`components/voice-elevenlabs.json`) has no allowlist file and no violations under `scripts/check-components.py --rules all`. Core reaches it only through `Aiur.Voice`; `test/aiur/voice_boundary_test.exs` fails on any `Aiur.ElevenLabs` name under `src/lib`. The two `voice-stt` exemptions for `Aiur.Init.ElevenLabs` and `Aiur.Init.ResumeSummary` are gone. | Zero today; **two-release window open** (nightly releases; recheck after two post-merge nightlies) |
| 2. Component-declared children | `Aiur.ElevenLabs.child_specs/0` returns `[Quota]`; the composition root assembles it through `Aiur.Voice.child_specs/0`. | Met |
| 3. Own state and tests independent of the host | Provider, quota, speech, realtime and init code plus their tests live in the package. The quota has no durable state. Provider tests run under `mix test --no-start`. | Met |
| 4. Manifest config ownership | `voice-elevenlabs` owns `elevenlabs` and `ELEVENLABS_API_KEY`; the schema embed stays in core. | Met |
| 5. Second consumer or stated independent-release need | The stated need is a build without voice (brief R5); MP-R1 § 5 names voice as the optional-package example. | Met by stated need |

## What moved

| From | To |
| --- | --- |
| `src/lib/aiur/eleven_labs.ex`, `eleven_labs/{quota,realtime,tts}.ex` | `packages/elixir/voice_elevenlabs/lib/aiur/` |
| `src/lib/aiur/init/eleven_labs.ex` (`Aiur.Init.ElevenLabs`) | `Aiur.ElevenLabs.Init`, served through the optional `init_contribution/0` provider callback |
| `src/lib/aiur/eleven_labs/capability_provider.ex` | `Aiur.Voice.CapabilityProvider` in core, so a core-only build still reports `voice.stt` as `not_installed` |
| `src/test/aiur/eleven_labs/*_test.exs` | `packages/elixir/voice_elevenlabs/test/aiur/eleven_labs/` |

`Aiur.Voice.provider/0` no longer names a default; `config/config.exs` sets
`:voice_provider` to `Aiur.ElevenLabs`, which cannot load in a core-only build.

## Recheck

After two nightly releases from main that include this change, rerun
`python3 scripts/check-components.py --report --component voice-elevenlabs`.
Zero rows in both releases closes criterion 1.
