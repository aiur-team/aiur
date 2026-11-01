defmodule AiurWeb.OperatorControlCenter.ConversationDrawer do
  @moduledoc """
  Accessible conversation drawer for the Units Chat destination.

  Renders a normalized `Presenter` view as a modal side drawer (wide screens) or
  full-width dialog (narrow screens). The component performs no I/O and holds no
  message/pause/capacity mutation handler: it is a pure projection of one pinned
  DASH-026 generation. Focus trap, Escape/close, focus return, scroll
  containment, auto-follow, and the jump-to-latest control are managed by the
  `ConversationDrawer` client hook. Its voice controller keeps dictation in the
  ordinary message textarea until the operator submits it, and runs explicit
  push-to-talk turns in conversation mode.
  """

  use Phoenix.Component

  import AiurWeb.Components.VoiceInput, only: [voice_input: 1]

  alias AiurWeb.Components.ConversePanel
  alias Aiur.OpaqueIdentifier
  alias AiurWeb.OperatorControlCenter.AgentUsageSnapshot

  attr(:listener, :any, default: :unavailable)
  attr(:listener_feedback, :map, default: %{})
  attr(:receipts, :list, default: [])
  attr(:now, :any, default: nil)

  attr(:id, :string, required: true)
  attr(:view, :map, default: nil)
  attr(:full_conversation_href, :string, default: nil)
  attr(:close_event, :any, default: nil)
  attr(:fallback_focus_id, :string, default: nil)
  attr(:origin_id, :string, default: nil)
  attr(:composer, :map, default: nil)
  attr(:writable, :boolean, default: false)
  attr(:show_executor_voice, :boolean, default: true)
  attr(:drafts, :map, default: %{})
  attr(:errors, :map, default: %{})
  attr(:usage_snapshot, :map, default: nil)
  attr(:usage_error, :atom, default: nil)
  attr(:context_occupancy, :map, default: nil)
  attr(:voice_conversation_panel, :map, default: nil)
  attr(:voice_conversation_error, :map, default: nil)
  attr(:voice_capabilities, :map, default: %{})

  @spec conversation_drawer(map()) :: Phoenix.LiveView.Rendered.t()
  def conversation_drawer(%{view: nil} = assigns), do: ~H""

  def conversation_drawer(assigns) do
    close_event = if valid_close_event?(assigns.close_event), do: assigns.close_event

    assigns =
      assigns
      |> assign(:close_event, close_event)
      |> assign(:fallback_focus_id, safe_opaque(assigns.fallback_focus_id))
      |> assign(:origin_id, safe_opaque(assigns.origin_id))
      |> assign(:heading_id, "#{assigns.id}-title")
      |> assign(:composer_writable, composer_writable?(assigns.composer) and assigns.writable)
      |> assign(:composer_key, composer_key(assigns.composer))

    ~H"""
    <div class="modal-backdrop conversation-drawer-backdrop">
      <section
        id={@id}
        class="modal-panel conversation-drawer-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby={@heading_id}
        phx-hook="ConversationDrawer"
        data-close-event={@close_event}
        data-focus-fallback-id={@fallback_focus_id}
        data-origin-id={@origin_id}
      >
        <header class="modal-header conversation-drawer-header">
          <div>
            <p class="section-eyebrow">Conversation</p>
            <p class="conversation-drawer-identity mono">{@view.heading.identity_label}</p>
            <h2 id={@heading_id} tabindex="-1" data-dialog-heading data-conversation-focus="heading">
              {@view.heading.title}
            </h2>
          </div>
          <div class="modal-actions">
            <.link :if={@full_conversation_href} navigate={@full_conversation_href} class="aiur-button aiur-button--tool aiur-button--dashboard-tool tool-btn">Full conversation</.link>
            <button
              :if={@close_event}
              type="button"
              class="aiur-button aiur-button--tool aiur-button--dashboard-tool tool-btn conversation-drawer-close"
              phx-click={@close_event}
              data-conversation-focus="close"
            >Close</button>
          </div>
          <AiurWeb.OperatorControlCenter.ListenerMode.listener_mode listener={@listener} writable={@composer_writable} feedback={@listener_feedback} now={@now} />
        </header>

        <div class="conversation-drawer-summary">
          <ConversePanel.converse_panel panel={@voice_conversation_panel} />
          <p class="conversation-drawer-notice">
            {if(@composer_writable,
              do: "Live conversation mirror. Messages you send here are delivered to this agent.",
              else: @view.participation_notice
            )}
          </p>
          <ul class="conversation-drawer-states" aria-label="Conversation state">
            <li><span class="conversation-state-chip" data-state={@view.state}>{@view.state_label}</span></li>
            <li><span class="conversation-state-chip is-meta">Health: {@view.health_label}</span></li>
            <li><span class="conversation-state-chip is-meta">Freshness: {@view.freshness_label}</span></li>
          </ul>
          <p class="conversation-drawer-detail" role="status" aria-live="polite">{@view.state_detail}</p>
        </div>

        <dl class="conversation-drawer-metadata">
          <div :for={item <- @view.metadata}>
            <dt>{item.label}</dt>
            <dd>{item.value}</dd>
          </div>
        </dl>

        <AgentUsageSnapshot.agent_usage_snapshot
          snapshot={@usage_snapshot}
          context_occupancy={@context_occupancy}
          error={@usage_error}
        />

        <div class="conversation-drawer-body">
          <p :if={@view.truncation_note} class="conversation-drawer-truncation" role="status">
            {@view.truncation_note}
          </p>
          <div
            id={"#{@id}-scroll"}
            class="conversation-drawer-scroll chat-log-panel"
            data-conversation-scroll
            data-live={to_string(@view.live?)}
            tabindex="0"
            role="log"
            aria-label="Conversation messages"
            aria-live={if(@view.live?, do: "polite", else: "off")}
          >
            <p :if={@view.empty?} class="empty-state compact conversation-drawer-empty">
              {empty_message(@view.state)}
            </p>
            <ol :if={not @view.empty?} class="conversation-drawer-messages">
              <li
                :for={message <- @view.messages}
                id={"#{@id}-message-#{message.id}"}
                class={"conversation-message conversation-message-#{message.role}"}
                data-message-complete={to_string(message.complete?)}
              >
                <article>
                  <header class="conversation-message-header">
                    <span class="conversation-message-role">{message.role_label}</span>
                    <span :if={message.title != message.role_label} class="conversation-message-title">
                      {message.title}
                    </span>
                    <.timestamp value={message.occurred_at} class="conversation-message-time mono" />
                  </header>
                  <p class="conversation-message-body">{message.body}</p>
                </article>
              </li>
            </ol>
            <section :if={@view.log} class="conversation-drawer-log" aria-label="Agent log">
              <h3 class="conversation-drawer-log-heading">Agent log</h3>
              <ol class="conversation-drawer-log-entries">
                <li
                  :for={entry <- @view.log}
                  id={"#{@id}-log-#{entry.id}"}
                  class={"conversation-message conversation-log-entry conversation-log-#{entry.role}"}
                >
                  <article>
                    <header class="conversation-message-header">
                      <span class="conversation-message-role">{entry.role_label}</span>
                      <span :if={entry.title != entry.role_label} class="conversation-message-title">
                        {entry.title}
                      </span>
                      <span class="conversation-message-time mono">{entry.timestamp}</span>
                    </header>
                    <p class="conversation-message-body">{entry.body}</p>
                  </article>
                </li>
              </ol>
            </section>
          </div>
          <button type="button" class="aiur-button aiur-button--dashboard btn conversation-drawer-jump" data-conversation-jump hidden>
            Jump to latest
          </button>
        </div>

        <footer class="conversation-drawer-footer">
          <AiurWeb.OperatorControlCenter.ExecutorVoice.executor_voice :if={@show_executor_voice} id={"#{@id}-executor-voice"} writable={@writable} />
          <AiurWeb.OperatorControlCenter.ListenerMode.receipt :for={receipt <- @receipts} receipt={receipt} />
          <dl class="conversation-drawer-provenance">
            <div><dt>Last observation</dt><dd><.timestamp value={@view.observed_at} /></dd></div>
            <div><dt>Messages</dt><dd class="mono num">{@view.message_count}</dd></div>
          </dl>
          <form
            :if={@composer_writable}
            class="agent-chat-composer"
            phx-change="composer-change"
            phx-submit="send-operator-message"
            data-voice-composer
          >
            <p :if={error = @errors[@composer_key]} class="agent-chat-error">{error}</p>
            <textarea
              class="agent-chat-textarea"
              name="message"
              rows="2"
              placeholder="Message agent…"
              aria-label="Message agent"
              enterkeyhint="send"
              data-voice-input
            >{@drafts[@composer_key] || ""}</textarea>
            <.voice_input conversation_error={@voice_conversation_error} delivery={AiurWeb.Components.VoiceDelivery.receipt(@receipts, @composer_key, @errors)} id={"#{@id}-voice"} capabilities={@voice_capabilities} surface="agent_composer" target={%{kind: "worker", ticket: to_string(Map.get(@composer || %{}, :issue_identifier, @composer_key))}} />
            <div class="agent-chat-actions">
              <button class="aiur-button aiur-button--dashboard aiur-button--danger btn danger" type="button" phx-click="pause-agent">Pause</button>
              <button class="aiur-button aiur-button--dashboard btn" type="submit" data-voice-send>Send</button>
            </div>
          </form>
          <p :if={!@writable} class="agent-chat-readonly">Read-only dashboard — use the TUI to message or pause this agent.</p>
          <p :if={@writable and !@composer_writable} class="agent-chat-readonly">
            Agent actions are unavailable because this display identifier is not a unique writable target.
          </p>
        </footer>
      </section>
    </div>
    """
  end

  defp composer_writable?(%{writable_target?: true}), do: true
  defp composer_writable?(_composer), do: false

  defp composer_key(%{target_key: key}) when is_binary(key), do: key
  defp composer_key(_composer), do: "unavailable"

  attr(:value, :any, default: nil)
  attr(:class, :string, default: nil)

  defp timestamp(assigns) do
    ~H"""
    <time :if={is_struct(@value, DateTime)} class={@class} datetime={DateTime.to_iso8601(@value)}>
      {DateTime.to_iso8601(@value)}
    </time>
    <span :if={!is_struct(@value, DateTime)} class={@class}>Time unknown</span>
    """
  end

  defp empty_message(:known_empty), do: "No conversation has been recorded for this worker yet."
  defp empty_message(:unavailable), do: "No conversation is available right now."
  defp empty_message(:restart_unknown), do: "This conversation was not kept across the restart."
  defp empty_message(_state), do: "No messages are available to display."

  defp valid_close_event?(value) when is_binary(value),
    do: Regex.match?(~r/^[a-z][a-z0-9-]{0,63}$/, value)

  defp valid_close_event?(_value), do: false

  defp safe_opaque(value), do: OpaqueIdentifier.normalize(value)
end
