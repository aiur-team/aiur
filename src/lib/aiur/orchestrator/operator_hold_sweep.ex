defmodule Aiur.Orchestrator.OperatorHoldSweep do
  @moduledoc false

  use GenServer
  require Logger

  alias Aiur.Instance.LeaderFence
  alias Aiur.{Issue, Project, TestTicketScope, Tracker}
  alias Aiur.Orchestrator.OperatorHolds
  alias Aiur.TicketLedger.HoldSchedule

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
      opts = reader |> Map.to_list() |> Keyword.put(:now, DateTime.utc_now())
      batch = batch(rows, prefix, cursor, opts)
      Enum.each(batch, &reconcile(&1, prefix, opts))
      List.last(batch, %{id: nil}).id
    else
      _unavailable -> cursor
    end
  end

  @doc false
  @spec batch(Tracker.open_issue_label_map(), String.t(), String.t() | nil, keyword()) :: [Issue.t()]
  def batch(rows, prefix, cursor, opts) do
    now = Keyword.fetch!(opts, :now)

    issues =
      for {id, %{labels: labels} = row} <- rows,
          markers = OperatorHolds.labels(labels, prefix),
          markers != [],
          TestTicketScope.allowed_identifier?(id),
          issue = %Issue{id: id, identifier: id, labels: labels, updated_at: row[:updated_at]},
          HoldSchedule.due?(issue, markers, now, opts),
          do: issue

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
