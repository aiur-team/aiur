defmodule Aiur.Orchestrator.OperatorHoldSweep do
  @moduledoc false

  use GenServer
  require Logger

  alias Aiur.{Issue, Project, TestTicketScope, Tracker}
  alias Aiur.GitHub.{Config, OpenIssueSnapshot, OperatorHolds}
  alias Aiur.Instance.LeaderFence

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
    with Aiur.GitHub.Tracker <- Tracker.adapter(),
         true <- LeaderFence.allowed?(),
         {:ok, {owner, repo}} <- Config.configured_repo(),
         {:ok, rows, _observed_at} <- OpenIssueSnapshot.fetch_issue_rows(owner, repo, @max_snapshot_age_ms) do
      prefix = Config.label_prefix()
      batch = batch(rows, prefix, cursor)
      Enum.each(batch, &reconcile(&1, prefix))
      List.last(batch, %{id: nil}).id
    else
      _unavailable -> cursor
    end
  end

  defp batch(rows, prefix, cursor) do
    eligible =
      rows
      |> Enum.filter(&(OperatorHolds.labels(&1.labels, prefix) != [] and TestTicketScope.allowed_identifier?(&1.id)))
      |> Enum.sort_by(& &1.id)

    {processed, pending} = Enum.split_while(eligible, &(cursor != nil and &1.id <= cursor))
    Enum.take(pending ++ processed, @batch_size)
  end

  defp reconcile(row, prefix) do
    case OperatorHolds.reconcile(struct(Issue, row), prefix) do
      :ok -> :ok
      {:error, reason} -> Logger.warning("Operator hold sweep deferred issue=#{row.id} reason=#{inspect(reason)}")
    end
  end
end
