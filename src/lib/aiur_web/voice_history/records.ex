defmodule AiurWeb.VoiceHistory.Records do
  @moduledoc "Rows and transcript records for `AiurWeb.VoiceHistoryLive`, built from aiur-style table, chat, chip and empty components."
  use Phoenix.Component

  @end_reasons %{
    "user_end" => "you ended",
    "idle_timeout" => "idle",
    "max_duration" => "time cap",
    "target_gone" => "target gone",
    "daemon_restart" => "ended by a daemon restart"
  }

  attr(:conversations, :list, required: true)

  @spec list(map()) :: Phoenix.LiveView.Rendered.t()
  def list(assigns) do
    ~H"""
    <div class="aiur-table-wrap">
      <table class="aiur-table" id="voice-history-list">
        <thead><tr><th>Started (UTC)</th><th>Target</th><th>Duration</th><th>Ended</th><th class="aiur-table__num">Turns</th><th>Drafts</th></tr></thead>
        <tbody>
          <tr :for={item <- @conversations} id={"voice-history-#{item.conversation_id}"}>
            <td><.link navigate={"/voice/history/#{item.conversation_id}"}>{local_time(item.started_at)}</.link></td>
            <td>{target_id(item.target) || "unknown"}</td>
            <td>{duration(item)}</td>
            <td><.end_chip conversation={item} /></td>
            <td class="aiur-table__num">{item.turn_count}</td>
            <td>{drafts(item.draft_counts)}</td>
          </tr>
        </tbody>
      </table>
    </div>
    """
  end

  attr(:conversation, :map, required: true)

  @spec meta(map()) :: Phoenix.LiveView.Rendered.t()
  def meta(assigns) do
    ~H"""
    <span class="voice-history__meta">
      {@conversation.conversation_id} · {target_id(@conversation.target) || "unknown target"} · {local_time(@conversation.started_at)} · {duration(@conversation)}
      <.end_chip conversation={@conversation} />
    </span>
    """
  end

  attr(:conversation, :map, required: true)

  @spec end_chip(map()) :: Phoenix.LiveView.Rendered.t()
  def end_chip(%{conversation: %{ended_at: nil}} = assigns), do: ~H|<span class="aiur-chip aiur-chip--accent">active</span>|

  def end_chip(assigns) do
    assigns = assign(assigns, :label, end_reason(assigns.conversation.end_reason))

    ~H"""
    <span class={["aiur-chip", @conversation.end_reason not in ["user_end", nil] && "aiur-chip--attention"]}>{@label}</span>
    """
  end

  @spec loading(map()) :: Phoenix.LiveView.Rendered.t()
  def loading(assigns) do
    ~H"""
    <div class="voice-history__loading" aria-busy="true">
      <p class="voice-history__note" role="status">Loading past sessions…</p>
      <div class="voice-history__skeleton"></div>
      <div class="voice-history__skeleton"></div>
      <div class="voice-history__skeleton"></div>
    </div>
    """
  end

  attr(:reason, :any, required: true)

  @spec unavailable(map()) :: Phoenix.LiveView.Rendered.t()
  def unavailable(assigns) do
    ~H"""
    <div class="aiur-empty" role="alert">
      <p class="aiur-empty__title">Voice history unavailable</p>
      <p class="aiur-empty__body">{reason(@reason)}</p>
    </div>
    """
  end

  attr(:id, :string, required: true)
  attr(:record, :map, required: true)
  attr(:draft_statuses, :map, default: %{})

  @spec record(map()) :: Phoenix.LiveView.Rendered.t()
  def record(%{record: %{"type" => "user_turn"}} = assigns), do: turn(assign(assigns, role: "operator", author: "You"))
  def record(%{record: %{"type" => "assistant_turn"}} = assigns), do: turn(assign(assigns, role: "agent", author: "Assistant"))

  def record(%{record: %{"type" => "draft"} = record} = assigns) do
    final = Map.get(assigns.draft_statuses, record["draft_id"], record["status"])
    assigns = assign(assigns, final: final, recorded: record["status"], target: target_id(record["target"]) || "unknown target")

    ~H"""
    <li id={@id} class="aiur-chat__message" data-role="agent" data-type="draft">
      <span>
        <span class="aiur-chat__author">Draft to {@target}</span>
        <span class={["aiur-chip", draft_tone(@final)]} data-draft-outcome={@final}>{@final}</span>
        <span :if={@recorded != @final} class="aiur-chat__time">recorded as {@recorded}</span>
      </span>
      <p class="aiur-chat__text">{@record["text"]}</p>
    </li>
    """
  end

  def record(%{record: %{"type" => "context"}} = assigns) do
    ~H"""
    <li id={@id} class="aiur-chat__message" data-role="system" data-type="context">
      <details class="voice-history__context">
        <summary>Context · {@record["source"] || "unknown source"} · {time(@record["at"])}</summary>
        <p class="aiur-chat__text">{@record["text"]}</p>
      </details>
    </li>
    """
  end

  def record(%{record: %{"type" => type}} = assigns) when type in ~w(session_started session_ended tool_call tool_result delivery) do
    assigns = assign(assigns, :line, system_line(assigns.record))

    ~H"""
    <li id={@id} class="aiur-chat__message" data-role="system" data-type={@record["type"]}>
      <p class="aiur-chat__text">{@line}</p>
    </li>
    """
  end

  def record(assigns) do
    ~H"""
    <li id={@id} class="aiur-chat__message" data-role="system" data-type="raw">
      <pre class="voice-history__raw">{Jason.encode!(@record)}</pre>
    </li>
    """
  end

  defp turn(assigns) do
    ~H"""
    <li id={@id} class="aiur-chat__message" data-role={@role} data-type={@record["type"]}>
      <span><span class="aiur-chat__author">{@author}</span> <span class="aiur-chat__time">{time(@record["at"])}</span></span>
      <p class="aiur-chat__text">{@record["text"]}</p>
    </li>
    """
  end

  defp system_line(%{"type" => "session_started"} = r), do: "Session started · #{time(r["at"])}"
  defp system_line(%{"type" => "session_ended"} = r), do: "Session ended · #{end_reason(r["reason"])} · #{time(r["at"])}"
  defp system_line(%{"type" => "tool_call"} = r), do: "Tool #{r["name"]} → #{Jason.encode!(r["params"])}"
  defp system_line(%{"type" => "tool_result"} = r), do: "Tool #{r["name"]} → #{r["summary"]}"
  defp system_line(%{"type" => "delivery"} = r), do: "Delivery of draft #{r["draft_id"]} · #{r["status"]}"

  @doc "The target id of a transcript target (a map with `id`, or a plain string)."
  @spec target_id(term()) :: String.t() | nil
  def target_id(%{"id" => id}), do: id
  def target_id(%{id: id}), do: id
  def target_id(target) when is_binary(target), do: target
  def target_id(_target), do: nil

  defp draft_tone(status) when status in ~w(sent delivered confirmed), do: "aiur-chip--good"
  defp draft_tone(status) when status in ~w(stale failed), do: "aiur-chip--blocking"
  defp draft_tone("proposed"), do: "aiur-chip--accent"
  defp draft_tone(_status), do: nil

  defp end_reason(nil), do: "unknown"
  defp end_reason(reason), do: Map.get(@end_reasons, reason, String.replace(to_string(reason), "_", " "))

  defp drafts(counts) when map_size(counts) == 0, do: "none"
  defp drafts(counts), do: counts |> Enum.sort() |> Enum.map_join(" · ", fn {status, n} -> "#{n} #{status}" end)

  defp duration(%{ended_at: nil}), do: "live"
  defp duration(%{duration_s: s}) when is_integer(s), do: "#{div(s, 60)}m #{String.pad_leading(to_string(rem(s, 60)), 2, "0")}s"
  defp duration(_conversation), do: "unknown"

  defp time(at) when is_binary(at) and byte_size(at) >= 19, do: binary_part(at, 11, 8)
  defp time(_at), do: "unknown time"

  defp local_time(at) do
    with true <- is_binary(at), {:ok, dt, _} <- DateTime.from_iso8601(at) do
      dt |> DateTime.truncate(:second) |> DateTime.to_naive() |> NaiveDateTime.to_string() |> binary_part(0, 16)
    else
      _ -> "unknown time"
    end
  end

  defp reason(reason) when is_binary(reason), do: reason
  defp reason(reason) when is_atom(reason), do: Atom.to_string(reason)
  defp reason(reason), do: inspect(reason)
end
