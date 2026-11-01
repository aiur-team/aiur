defmodule AiurWeb.Components.ConversePanelTest do
  use ExUnit.Case, async: true
  import Phoenix.LiveViewTest
  alias AiurWeb.VoiceConverse.Join
  alias AiurWeb.Components.{ConversePanel, ConversePanelCopy}

  test "closed panels render no microphone controls and open panels bind their target" do
    assert render_component(&ConversePanel.converse_panel/1, panel: nil) == ""
    html = render_component(&ConversePanel.converse_panel/1, panel: %{id: "panel-one", target: %{kind: :worker, ticket: "4143", instance_id: nil}})
    doc = Floki.parse_fragment!(html)
    assert Floki.attribute(doc, "[phx-hook=ConversePanel]", "data-converse-target") == [~s({"kind":"worker","ticket":"4143"})]
    [encoded] = Floki.attribute(doc, "[phx-hook=ConversePanel]", "data-converse-target")

    assert {:ok, %{target: %{ticket: "4143"}}} =
             Join.parse(%{"v" => 1, "mode" => "converse", "surface" => "conversation_panel", "target" => Jason.decode!(encoded), "client_session_id" => "panel-one"})

    assert Floki.find(doc, "button[data-converse-start]") |> Floki.text() == "Start"
    assert Floki.find(doc, "[data-converse-status]") |> Floki.text() =~ "Your microphone is off."
    assert Floki.attribute(doc, "[data-converse-transcript-link]", "href") == ["#panel-one-transcript"]
  end

  test "every core client error has distinct typed copy and the core retry policy" do
    %{reasons: reasons, states: states} = ConversePanelCopy.client()
    assert map_size(reasons) == length(VoiceConverse.ClientErrors.table())

    for row <- VoiceConverse.ClientErrors.table() do
      assert %{copy_key: key, retry: retry, text: text} = Map.fetch!(reasons, row.code)
      assert key == row.copy_key
      assert retry == row.retry
      assert String.length(text) > 20
    end

    assert reasons.cost_cap == %{copy_key: "voice.ended.cost_cap", retry: :none, text: "The daily conversation cap has been reached."}
    assert reasons.provider_quota == %{copy_key: "voice.error.provider_quota", retry: :none, text: "The voice provider quota has been reached."}
    assert reasons.transport_lost.retry == :now
    assert reasons.provider_unavailable.retry == :later
    assert reasons.unknown.text =~ "unknown reason"
    assert states.unknown =~ "state unknown"
    refute states.unknown == states.listening
  end
end
