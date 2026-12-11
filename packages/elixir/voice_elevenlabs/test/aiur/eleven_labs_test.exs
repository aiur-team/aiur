defmodule Aiur.ElevenLabsTest do
  use ExUnit.Case, async: false

  alias Aiur.GitHub.BudgetBroker
  alias Aiur.Voice

  setup do
    previous = Application.fetch_env(:aiur, :voice_provider)

    on_exit(fn ->
      case previous do
        {:ok, value} -> Application.put_env(:aiur, :voice_provider, value)
        :error -> Application.delete_env(:aiur, :voice_provider)
      end
    end)

    {:ok, configured: previous}
  end

  test "config selects this package as the default provider", %{configured: configured} do
    assert configured == {:ok, Aiur.ElevenLabs}
    assert Voice.provider() == Aiur.ElevenLabs
  end

  test "the provider owns the quota child at the voice boot position" do
    Application.put_env(:aiur, :voice_provider, Aiur.ElevenLabs)
    assert Voice.child_specs() == [Aiur.ElevenLabs.Quota]

    children = Aiur.Application.child_specs(interactive_cli?: false, headless?: true, dashboard?: false, tailscale_funnel?: false)
    index = Enum.find_index(children, &(&1 == BudgetBroker.child_spec([])))
    assert Enum.at(children, index + 1) == Aiur.ElevenLabs.Quota
  end

  test "the provider contributes the ElevenLabs init section through the voice port" do
    Application.put_env(:aiur, :voice_provider, Aiur.ElevenLabs)
    contribution = Voice.init_contribution()

    assert contribution.id == :elevenlabs
    assert contribution.backfill.().key == "elevenlabs"
    assert contribution.resume.(%{}) == nil
    assert contribution.resume.(%{"elevenlabs" => %{"enabled" => false}}) == "elevenlabs_voice_input: declined"
    assert contribution.resume.(%{"elevenlabs" => %{"api_key" => "secret"}}) == "elevenlabs_voice_input: enabled (api_key set)"
    assert contribution.resume.(%{"elevenlabs" => %{}}) == "elevenlabs_voice_input: enabled (api_key not set)"
  end
end
