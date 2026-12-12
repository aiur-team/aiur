defmodule Aiur.BrowserHarness.ConversePanelLive do
  use Phoenix.LiveView, layout: false
  alias Aiur.BrowserHarness.VoiceFixtureData
  alias AiurWeb.Components.{ConversePanel, VoiceInput}
  alias AiurWeb.OperatorControlCenter.ConversationDrawer
  alias AiurWeb.OperatorControlCenter.ConversationDrawer.Presenter
  alias AiurWeb.VoiceConversationEvents

  @impl true
  def mount(params, _session, socket) do
    Phoenix.Config.put(AiurWeb.Endpoint, :voice_target_payload_fun, fn -> %{fleet: %{running: [%{issue_identifier: "1110"}, %{issue_identifier: "2220"}]}} end)
    report = %{capabilities: %{"voice.conversation" => %{state: :available}}}
    Phoenix.Config.put(AiurWeb.Endpoint, :capabilities_report_fun, fn -> report end)

    {:ok,
     socket
     |> assign(capabilities: report.capabilities, drawer: params["drawer"] == "1", view: Presenter.present(VoiceFixtureData.primary_row(), VoiceFixtureData.conversation_snapshot()))
     |> VoiceConversationEvents.close()}
  end

  @impl true
  def handle_event("open-voice-conversation", params, socket), do: {:noreply, VoiceConversationEvents.open(socket, params)}
  def handle_event("close-voice-conversation", _, socket), do: {:noreply, VoiceConversationEvents.close(socket)}
  def handle_event("composer-change", _, socket), do: {:noreply, socket}
  def handle_event("patch", _, socket), do: {:noreply, assign(socket, :patched, true)}

  def handle_event("switch", _, socket) do
    {:noreply, VoiceConversationEvents.open(socket, %{"surface" => "agent_composer", "target" => ~s({"kind":"worker","ticket":"2220"})})}
  end

  @impl true
  def render(assigns) do
    ~H"""
    <main>
      <form :if={!@drawer} id="converse-fixture-composer" phx-hook="VoiceInput">
        <textarea aria-label="Message" data-voice-input></textarea>
        <VoiceInput.voice_input id="converse-choice" legacy_conversation={false} capabilities={@capabilities} target={%{kind: "worker", ticket: "1110"}} />
      </form>
      <button phx-click="patch">Server patch</button>
      <button phx-click="switch">Switch target</button>
      <ConversePanel.converse_panel :if={!@drawer} panel={@voice_conversation_panel} />
      <ConversationDrawer.conversation_drawer :if={@drawer} id="converse-drawer-fixture" view={@view}
        voice_conversation_panel={@voice_conversation_panel} voice_capabilities={@capabilities}
        composer={%{target_key: "1110", writable_target?: true, messages: []}} writable={true} show_executor_voice={false} />
      <p :if={@voice_conversation_error} role="alert">{@voice_conversation_error.reason}</p>
    </main>
    """
  end
end
