defmodule Aiur.Conversation.ThreadEvents do
  @moduledoc "Announces new messages in worker threads and publishes Executor thread messages."

  require Logger

  alias Aiur.Conversation.Ref
  alias Aiur.Events
  alias Aiur.Executor.Thread

  @kinds ~w(message operator_message)

  @doc "One identifier-only publish per appended batch that holds a thread entry. Never raises or exits into the journal."
  @spec appended(Ref.t(), [map()]) :: :ok
  def appended(%Ref{subject: {:worker, %{identifier: id}}}, [_ | _] = entries) when is_binary(id) do
    case Enum.filter(entries, &(&1.kind in @kinds)) do
      [] -> :ok
      thread -> publish(id, %{head_pos: entries |> Enum.map(& &1.pos) |> Enum.max(), kind: List.last(thread).kind})
    end
  end

  def appended(%Ref{subject: :executor}, entries) when is_list(entries) do
    entries
    |> Enum.filter(&(&1.kind in @kinds))
    |> Enum.each(fn entry ->
      case Thread.project_entry(entry) do
        nil -> :ok
        message -> publish("executor.thread.message", %{message: message}, nil)
      end
    end)

    :ok
  end

  def appended(_ref, _entries), do: :ok

  defp publish(id, payload) do
    publish("ticket.#{id}.agent.thread.changed", payload, id)
  end

  defp publish(topic, payload, issue_identifier) do
    opts = if is_binary(issue_identifier), do: [issue_number: issue_identifier], else: []

    case Events.publish(topic, payload, opts) do
      {:error, reason} -> Logger.warning("thread_message_publish topic=#{topic} issue_identifier=#{inspect(issue_identifier)} error=#{inspect(reason)}")
      _published_or_filtered -> :ok
    end

    :ok
  rescue
    error ->
      Logger.warning("thread_message_publish topic=#{topic} issue_identifier=#{inspect(issue_identifier)} error=#{Exception.message(error)}")
      :ok
  catch
    :exit, reason ->
      Logger.warning("thread_message_publish topic=#{topic} issue_identifier=#{inspect(issue_identifier)} exit=#{inspect(reason)}")
      :ok
  end
end
