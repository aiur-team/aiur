defmodule Aiur.ElevenLabs.Init do
  @moduledoc """
  ElevenLabs voice opt-in flow for `aiur init`.

  This module owns the voice-input prompt and the `elevenlabs:` YAML block that
  backs Stream Deck voice input. The key is a secret, so the prompt steers the
  operator to a `$ELEVENLABS_API_KEY` env reference rather than an inline value.
  """

  @env_reference "$ELEVENLABS_API_KEY"

  # ISO-639-3, the code family the ElevenLabs speech-to-text API expects.
  @language_code "eng"

  @doc false
  # io and deps follow Aiur.Init.Runtime; typed loosely so the package names no host module.
  @spec prompt_eleven_labs(map(), map(), Path.t() | atom()) :: %{
          enabled: boolean(),
          api_key: String.t() | nil
        }
  def prompt_eleven_labs(io, _deps, _location) do
    if io.confirm.("Enable Stream Deck voice input with ElevenLabs speech-to-text?", false) do
      io.puts.([
        "Keep the default ",
        IO.ANSI.format([:faint, @env_reference]),
        " and set the key in ~/.aiur/.env (machine-wide) or ./.env (this repo; overrides ~/.aiur/.env) — aiur resolves the reference and never writes the secret into the config."
      ])

      %{enabled: true, api_key: io.input.("ElevenLabs API key", @env_reference, nil)}
    else
      %{enabled: false, api_key: nil}
    end
  end

  @doc """
  The `elevenlabs:` YAML block for an accepted or declined answer.

  The single renderer for both `aiur init` paths — the fresh-setup template fill
  (`{{ELEVENLABS_SECTION}}`) and the resume backfill append — so the same answer
  always produces the same valid configuration. A decline is explicit so a
  later resume remembers it and ambient credentials cannot override it.
  """
  @spec eleven_labs_section_yaml(map()) :: iodata()
  def eleven_labs_section_yaml(%{enabled: true} = answer) do
    [
      "# === Voice input and playback (added by `aiur init`; ElevenLabs) ===\n",
      "# Stream Deck and dashboard microphones use speech-to-text. Set voice_id to enable spoken agent replies in the dashboard.\n",
      "# api_key is a SECRET: keep it as the literal `#{@env_reference}` reference and set the value in `~/.aiur/.env` or `./.env` (repo file wins).\n",
      "# aiur scrubs every `*_API_KEY` variable from agent environments and never logs the key.\n",
      "elevenlabs:\n",
      "  enabled: true\n",
      "  api_key: #{api_key_value(answer)}\n",
      "  language_code: #{@language_code}  # ISO-639-3 transcription language (\"eng\" = English)\n",
      "  voice_id: null  # Stock or owned ElevenLabs voice; also grant the key Text to Speech permission\n"
    ]
  end

  def eleven_labs_section_yaml(_answer) do
    [
      "# === Voice input and playback (declined in `aiur init`; ElevenLabs) ===\n",
      "elevenlabs:\n",
      "  enabled: false\n"
    ]
  end

  defp api_key_value(%{api_key: key}) when is_binary(key) do
    case String.trim(key) do
      "" -> @env_reference
      trimmed -> trimmed
    end
  end

  defp api_key_value(_answer), do: @env_reference

  @doc false
  @spec env_reference() :: String.t()
  def env_reference, do: @env_reference

  @doc "The `aiur init` contribution registered through `Aiur.Voice`."
  @spec contribution() :: map()
  def contribution do
    %{
      id: :elevenlabs,
      prompt: &prompt_eleven_labs/3,
      yaml: &eleven_labs_section_yaml/1,
      resume: &resume_line/1,
      backfill: fn ->
        %{
          key: "elevenlabs",
          label: "ElevenLabs voice input",
          prompt: &prompt_eleven_labs/3,
          opted_in?: fn answer -> answer.enabled end,
          to_yaml: &eleven_labs_section_yaml/1,
          first_run: fn _io, _deps, _target, _tracker, _answer -> :ok end
        }
      end
    }
  end

  @doc false
  @spec resume_line(map()) :: String.t() | nil
  def resume_line(config) do
    case config["elevenlabs"] do
      nil -> nil
      %{"enabled" => false} -> "elevenlabs_voice_input: declined"
      # ElevenLabs predates its enabled key, so a present legacy section stays enabled.
      section -> "elevenlabs_voice_input: enabled (#{key_state(section)})"
    end
  end

  # The credential is secret, so report only whether one is configured.
  defp key_state(%{"api_key" => key}) when is_binary(key) and key != "", do: "api_key set"
  defp key_state(_section), do: "api_key not set"
end
