defmodule Aiur.VoiceBoundaryTest do
  # MP-R5-C3-T01 (#3456): the ElevenLabs provider is an optional source package
  # (packages/elixir/voice_elevenlabs). Core reaches it only through Aiur.Voice.
  use ExUnit.Case, async: false

  @src Path.expand("../..", __DIR__)
  @core_only System.get_env("AIUR_VOICE_ELEVENLABS") == "0"

  test "core source never names the ElevenLabs provider package" do
    offenders =
      for path <- Path.wildcard(Path.join(@src, "lib/**/*.ex")),
          File.read!(path) =~ ~r/\bAiur\.(Init\.)?ElevenLabs\b/,
          do: Path.relative_to(path, @src)

    assert offenders == []
  end

  describe "a build without the provider package" do
    @describetag skip: not @core_only && "runs only in the core-only build (AIUR_VOICE_ELEVENLABS=0)"

    test "the shipped default provider is absent, so voice reports not installed" do
      refute Code.ensure_loaded?(Aiur.ElevenLabs)
      assert Application.fetch_env!(:aiur, :voice_provider) == Aiur.ElevenLabs
      assert Aiur.Voice.provider() == nil
      assert Aiur.Voice.availability() == %{available: false, reason: :not_installed}
      assert Aiur.Voice.child_specs() == []
      assert Aiur.Voice.init_contribution() == nil
      assert {:error, :not_installed} = Aiur.Voice.start_transcription(owner: self())
    end
  end
end
