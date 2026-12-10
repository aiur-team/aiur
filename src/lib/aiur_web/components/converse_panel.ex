defmodule AiurWeb.Components.ConversePanel do
  @moduledoc "Dashboard conversation shell. Opening never requests microphone access."
  use Phoenix.Component
  alias AiurWeb.Components.ConversePanelCopy

  attr(:panel, :map, default: nil)

  @spec converse_panel(map()) :: Phoenix.LiveView.Rendered.t()
  def converse_panel(assigns) do
    assigns = assign(assigns, :copy, ConversePanelCopy.client())

    ~H"""
    <section :if={@panel} id={@panel.id} class="converse-panel section-card" phx-hook="ConversePanel"
      role="region" aria-labelledby={"#{@panel.id}-heading"} data-converse-target={Jason.encode!(Map.reject(@panel.target, fn {_key, value} -> is_nil(value) end))}
      data-converse-copy={Jason.encode!(@copy)}>
      <header>
        <h2 id={"#{@panel.id}-heading"}>Converse · {target_label(@panel.target)}</h2>
        <button type="button" class="aiur-button aiur-button--dashboard aiur-button--ghost" phx-click="close-voice-conversation" data-converse-close>Close Converse</button>
      </header>
      <p class="converse-lede">Discuss this target with the voice assistant. Instructions require a separate confirmation.</p>
      <div id={"#{@panel.id}-client"} phx-update="ignore">
        <p class="converse-status" data-converse-status data-state="idle" role="status" aria-live="polite">Press Start to begin. Your microphone is off.</p>
        <p class="converse-meta" data-converse-consult-age hidden></p>
        <p class="converse-notice" data-converse-notice role="status"></p>
        <p class="converse-meta" data-converse-info hidden></p>
        <p class="converse-gaps" data-converse-gaps role="note" hidden></p>
        <div class="converse-controls">
          <button type="button" class="aiur-button aiur-button--dashboard" data-converse-start>Start</button>
          <button type="button" class="aiur-button aiur-button--dashboard aiur-button--ghost" data-converse-end disabled>End</button>
          <button type="button" class="aiur-button aiur-button--dashboard" data-converse-retry hidden>Retry</button>
          <button type="button" class="aiur-button aiur-button--dashboard aiur-button--ghost" data-converse-resume hidden>Resume microphone</button>
          <button :if={@panel.target.kind == :worker} type="button" class="aiur-button aiur-button--dashboard aiur-button--ghost" data-converse-refresh disabled>Refresh briefing</button>
        </div>
        <h3 id={"#{@panel.id}-transcript"}>Conversation transcript</h3>
        <ol class="aiur-chat" data-converse-turns aria-label="Conversation transcript" aria-live="polite" aria-relevant="additions text"></ol>
        <p class="converse-partial" data-converse-partial></p>
        <a href={"##{@panel.id}-transcript"} data-converse-transcript-link hidden>Review transcript</a>
      </div>
    </section>
    """
  end

  defp target_label(%{kind: :worker, ticket: ticket}), do: "Ticket #{ticket}"
  defp target_label(%{kind: :executor}), do: "Project · Executor"
end
