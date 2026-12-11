defmodule AiurWeb.Conversation.Components do
  @moduledoc "Conversation chronology entries, session dividers and state presentation."
  use Phoenix.Component
  alias AiurWeb.Conversation.{EntryContent, Presenter}

  attr(:entry, :map, required: true)
  attr(:sessions, :list, default: [])
  attr(:can_reveal, :boolean, default: false)
  @spec entry(map()) :: Phoenix.LiveView.Rendered.t()
  def entry(assigns) do
    ~H"""
    <div data-pos={@entry.pos} class="conversation-entry">
      <.session_divider :for={session <- @sessions} :if={session.first_pos == @entry.pos} session={session} />
      <article aria-label={"Entry #{@entry.pos}"}>
        <small>#{@entry.pos} · {@entry.role} · {@entry.kind}</small>
        <span :if={Map.get(@entry, :redacted, false)} class="conversation-masked">masked</span>
        <button :if={Map.get(@entry, :redacted, false) && @can_reveal} phx-click="reveal_entry" phx-value-pos={@entry.pos}>Show raw</button>
        <EntryContent.content entry={@entry} />
        <.truncation_marker :if={@entry.body_truncated} text={@entry.body} />
        <.truncation_marker :if={@entry.output_truncated} text={@entry.output} />
      </article>
    </div>
    """
  end

  attr(:entry, :map, required: true)
  attr(:sessions, :list, default: [])
  attr(:can_reveal, :boolean, default: false)
  attr(:time_zone, :string, default: "Etc/UTC")
  @doc "One Executor chat-pane entry: messages as aiur-chat bubbles, tool work as a quiet activity row."
  @spec chat_entry(map()) :: Phoenix.LiveView.Rendered.t()
  def chat_entry(assigns) do
    assigns = assign(assigns, :role, chat_role(assigns.entry))

    ~H"""
    <p :for={session <- @sessions} :if={session.first_pos == @entry.pos} class="aiur-chat__message" data-role="system">
      <span class="aiur-chat__text">Session {session.session_seq} · {EntryContent.session_reason(session.start_reason)}</span>
    </p>
    <article data-pos={@entry.pos} aria-label={"Entry #{@entry.pos}"}
      class={if @role == "activity", do: "executor-chat__activity", else: "aiur-chat__message"} data-role={@role} data-kind={@entry.kind}>
      <span :if={@role in ["agent", "operator"]}>
        <span class="aiur-chat__author">{if @role == "agent", do: "Executor", else: "You"}</span>
        <.chat_time at={Map.get(@entry, :occurred_at) || @entry.observed_at} time_zone={@time_zone} />
      </span>
      <span :if={Map.get(@entry, :redacted, false)} class="conversation-masked">masked</span>
      <button :if={Map.get(@entry, :redacted, false) && @can_reveal} phx-click="reveal_entry" phx-value-pos={@entry.pos}>Show raw</button>
      <p :if={@role == "operator"} class="aiur-chat__text">{@entry.body}</p>
      <EntryContent.content :if={@role != "operator"} entry={@entry} />
      <.truncation_marker :if={@entry.body_truncated} text={@entry.body} />
      <.truncation_marker :if={@entry.output_truncated} text={@entry.output} />
    </article>
    """
  end

  defp chat_role(%{kind: "message", role: "agent"}), do: "agent"
  defp chat_role(%{kind: "operator_message"}), do: "operator"
  defp chat_role(%{kind: kind}) when kind in ["system", "gap"], do: "system"
  defp chat_role(_entry), do: "activity"

  defp chat_time(assigns) do
    at = Presenter.age(assigns.at, DateTime.utc_now()).observed_at

    local =
      case at && DateTime.shift_zone(at, assigns.time_zone) do
        {:ok, local} -> local
        _ -> at
      end

    assigns = assign(assigns, at: at, local: local)

    ~H"""
    <time :if={@at} class="aiur-chat__time" datetime={DateTime.to_iso8601(@at)}>{Calendar.strftime(@local, "%H:%M")}</time>
    <span :if={!@at} class="aiur-chat__time">time unknown</span>
    """
  end

  attr(:entry, :map, required: true)
  @spec gap(map()) :: Phoenix.LiveView.Rendered.t()
  def gap(assigns), do: EntryContent.gap(assigns)

  attr(:session, :map, required: true)
  @spec session_divider(map()) :: Phoenix.LiveView.Rendered.t()
  def session_divider(assigns) do
    ~H"""
    <p class="conversation-divider">
      Session {@session.session_seq} · {EntryContent.session_reason(@session.start_reason)}
      · <time datetime={@session.started_at}>{@session.started_at || "Time unknown"}</time>
    </p>
    """
  end

  attr(:text, :any, default: nil)
  @spec truncation_marker(map()) :: Phoenix.LiveView.Rendered.t()
  def truncation_marker(assigns) do
    assigns = assign(assigns, :bytes, EntryContent.omitted_bytes(assigns.text))

    ~H"""
    <p class="conversation-truncation" role="note">Middle of this output not stored ({@bytes} bytes)</p>
    """
  end

  attr(:title, :string, default: "Conversation")
  attr(:state_label, :string, default: nil)
  attr(:show_freshness, :boolean, default: true)
  attr(:state, :atom, required: true)
  attr(:age, :map, required: true)
  attr(:last_entry, :any, default: nil)
  attr(:reason, :any, default: nil)
  @spec status(map()) :: Phoenix.LiveView.Rendered.t()
  def status(assigns) do
    ~H"""
    <header aria-live="polite" data-state={@state}>
      <h1>{@title}</h1>
      <p :if={@state == :not_found}>No messages yet</p>
      <p>{@state_label || Presenter.label(@state)} <span :if={@reason}>· {@reason}</span></p>
      <p :if={@show_freshness and @state not in [:loading, :not_found]} data-freshness={@age.freshness}>
        Observed <time :if={@age.observed_at} datetime={DateTime.to_iso8601(@age.observed_at)}>{DateTime.to_iso8601(@age.observed_at)}</time>
        · {@age.text} · {@age.freshness}
      </p>
      <p :if={@last_entry}>Last entry: {Presenter.age(@last_entry.observed_at, DateTime.utc_now()).text}</p>
      <button :if={@state in [:unavailable, :degraded]} phx-click="retry">Retry</button>
    </header>
    """
  end
end
