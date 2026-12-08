defmodule Aiur.TicketLedger.StatusLabelSync do
  @moduledoc """
  Gives every open issue its Beads `status:*` label (#8626).

  Lifecycle writes keep the label current (`Aiur.GitHub.Tracker`). This pass
  covers what no lifecycle write touches: open issues from before the label
  existed and issues filed or relabelled outside Aiur. On each available
  open-ticket listing it re-reads only the tickets whose listed labels disagree
  with their derived status, one at a time and paced, so a stale listing costs a
  read rather than a wrong write.
  """

  require Logger

  alias Aiur.GitHub.Config, as: GitHubConfig
  alias Aiur.GitHub.StatusLabels
  alias Aiur.OpenTicketSource.Snapshot
  alias Aiur.Orchestrator.TicketTransition
  alias Aiur.TestRunState

  @interval_ms 10_000

  @doc false
  @spec primary_child((-> :ok | {:error, term()}), (-> Snapshot.t())) :: Supervisor.child_spec()
  def primary_child(subscribe, snapshot) do
    Supervisor.child_spec({Task, fn -> watch(subscribe, snapshot) end}, id: __MODULE__, restart: :temporary)
  end

  defp watch(subscribe, snapshot) do
    if Application.get_env(:aiur, :open_ticket_poll?, true) and not TestRunState.active?() and subscribe.() == :ok do
      loop(snapshot, GitHubConfig.label_prefix())
    end
  end

  defp loop(snapshot, prefix) do
    run(snapshot.(), prefix)
    await_available()
    Process.sleep(@interval_ms)
    drain()
    loop(snapshot, prefix)
  end

  # Each pass reads the latest snapshot, so updates that arrive during a pass or
  # the pause after it collapse into one pass; stale and unavailable updates are dropped.
  defp await_available do
    receive do
      {:open_tickets_updated, %{status: :available}} -> :ok
      {:open_tickets_updated, _update} -> await_available()
    end
  end

  defp drain do
    receive do
      {:open_tickets_updated, _update} -> drain()
    after
      0 -> :ok
    end
  end

  @doc "Syncs each listed ticket whose status label disagrees with its workflow labels."
  @spec run(Snapshot.t(), String.t(), keyword()) :: :ok
  def run(snapshot, prefix, opts \\ [])

  def run(%Snapshot{status: :available, tickets: tickets}, prefix, opts) do
    sync = Keyword.get(opts, :sync, &sync/2)
    sleep = Keyword.get(opts, :sleep, &Process.sleep/1)

    tickets
    |> Enum.filter(&(StatusLabels.plan("open", &1.labels, prefix) != {[], []}))
    |> Enum.with_index()
    |> Enum.each(fn {ticket, index} ->
      if index > 0, do: sleep.(@interval_ms)
      sync.(ticket.identifier, prefix)
    end)
  end

  def run(_snapshot, _prefix, _opts), do: :ok

  defp sync(identifier, prefix) do
    TicketTransition.with_writer(:status_label_sync, fn -> StatusLabels.sync(identifier, prefix) end)
  end
end
