defmodule Aiur.WorkflowEngine.Effects do
  @moduledoc false

  require Logger

  alias Aiur.WorkflowEngine.Commands

  @spec reconcile(map(), map(), (map(), map() -> {:ok, map()} | {:error, term()})) :: {:ok, map()} | {:error, term()}
  def reconcile(instance, opts, change) do
    pending = Map.values(instance["current"])

    instance["attempts"]
    |> Enum.filter(&(&1["status"] == "waiting" and &1["id"] in pending))
    |> Enum.reduce(instance, fn %{"id" => id}, current ->
      case reconcile_gate(current, id, opts, change) do
        {:ok, updated} ->
          updated

        {:error, reason} ->
          Logger.warning("Workflow gate retry pending attempt=#{id} reason=#{inspect(reason, limit: 6, printable_limit: 160)}")
          current
      end
    end)
    |> then(&{:ok, &1})
  end

  defp reconcile_gate(instance, id, opts, change) do
    attempt = Enum.find(instance["attempts"], &(&1["id"] == id))

    case attempt do
      %{"status" => "waiting", "command_id" => command_id} ->
        case Commands.outcome(command_id, opts.commands) do
          {:ok, answer} -> change.(instance, %{op: "answer", attempt: id, answer: answer})
          :pending -> {:ok, instance}
        end

      %{"status" => "waiting", "stage" => stage} ->
        definition = Enum.find(instance["definition"]["stages"], &(&1["id"] == stage))

        with {:ok, command_id} <- Commands.request(instance["ticket"], attempt, definition["gate"], opts.commands) do
          change.(instance, %{op: "bind", attempt: id, command_id: command_id})
        end

      _ ->
        {:ok, instance}
    end
  end

  @spec publish(map(), map()) :: :ok | {:error, term()}
  def publish(instance, opts) do
    Enum.reduce_while(instance["events"], :ok, fn event, :ok ->
      with :ok <- retire_command(event, instance, opts.commands),
           :ok <- emit(event, instance, opts.publish) do
        {:cont, :ok}
      else
        error -> {:halt, error}
      end
    end)
  end

  defp retire_command(%{"status" => "superseded", "attempt" => id}, instance, store) do
    case Enum.find(instance["attempts"], &(&1["id"] == id)) do
      %{"command_id" => command_id} -> Commands.retire(command_id, store)
      _ -> :ok
    end
  end

  defp retire_command(_event, _instance, _store), do: :ok

  defp emit(event, instance, publisher) do
    ticket = instance["ticket"]["identifier"]
    id = event["attempt"] <> ":" <> event["kind"]
    topic = stage_topic(ticket, event["kind"])

    payload =
      Map.merge(event, %{
        "event_key" => id,
        "instance_id" => instance["ticket"]["id"],
        "project" => Aiur.Tracker.project_identity(),
        "ticket_id" => instance["ticket"]["id"],
        "workflow" => instance["definition"]["id"],
        "revision" => instance["revision"]
      })

    case publisher.(topic, payload, bypass_contamination: true) do
      {:ok, _, _} -> :ok
      result -> {:error, {:workflow_event, result}}
    end
  end

  defp stage_topic(ticket, "entered"), do: "ticket.#{ticket}.workflow.stage.entered"
  defp stage_topic(ticket, "exited"), do: "ticket.#{ticket}.workflow.stage.exited"
end
