defmodule Aiur.Orchestrator.OperatorHoldSweep do
  @moduledoc false

  use GenServer
  require Logger

  alias Aiur.Instance.LeaderFence
  alias Aiur.{Issue, Project, TestTicketScope, Tracker}
  alias Aiur.Orchestrator.OperatorHolds

  @interval_ms :timer.minutes(5)
  @max_snapshot_age_ms :timer.minutes(20)
  @batch_size 20

  @spec start_link(keyword()) :: GenServer.on_start()
  def start_link(opts \\ []) do
    GenServer.start_link(__MODULE__, Project.carry(opts), name: Project.via(__MODULE__))
  end

  @impl true
  def init(opts) do
    Project.adopt(opts)
    if Application.get_env(:aiur, :orchestrator_initial_poll?, true), do: schedule()
    {:ok, nil}
  end

  @impl true
  def handle_info(:sweep, cursor) do
    next_cursor = sweep(cursor)
    schedule()
    {:noreply, next_cursor}
  end

  defp schedule, do: Process.send_after(self(), :sweep, @interval_ms)

  defp sweep(cursor) do
    with {:ok, %{prefix: prefix} = reader} <- Tracker.operator_hold_reader(),
         true <- LeaderFence.allowed?(),
         {:ok, rows, _observed_at} <- Tracker.open_issue_labels(@max_snapshot_age_ms) do
      opts = Map.to_list(reader)
      batch = batch(rows, prefix, cursor)
      Enum.each(batch, &reconcile(&1, prefix, opts))
      List.last(batch, %{id: nil}).id
    else
      _unavailable -> cursor
    end
  end

  defp batch(rows, prefix, cursor) do
    issues =
      for {id, %{labels: labels}} <- rows,
          OperatorHolds.labels(labels, prefix) != [],
          TestTicketScope.allowed_identifier?(id),
          do: %Issue{id: id, identifier: id, labels: labels}

    eligible = Enum.sort_by(issues, & &1.id)
    {processed, pending} = Enum.split_while(eligible, &(cursor != nil and &1.id <= cursor))
    Enum.take(pending ++ processed, @batch_size)
  end

  defp reconcile(issue, prefix, opts) do
    case OperatorHolds.reconcile(issue, prefix, opts) do
      :ok -> :ok
      {:error, reason} -> Logger.warning("Operator hold sweep deferred issue=#{issue.id} reason=#{inspect(reason)}")
    end
  end
end
