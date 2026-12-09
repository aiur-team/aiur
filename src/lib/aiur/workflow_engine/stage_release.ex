defmodule Aiur.WorkflowEngine.StageRelease do
  @moduledoc """
  Tickets whose workflow instance has a ready or running work stage.

  The workflow engine owns the table and rewrites it from its instance list. Dispatch reads it
  without I/O: such a ticket may dispatch while a `blocked_by` parent is open, because the stage's
  own `needs` are already met. A ticket whose only current stages are gates is not listed.
  """

  alias Aiur.Project.Table

  @table :aiur_workflow_stage_release
  @work_statuses ["ready", "running"]
  # Three refresh intervals: a wedged engine that stops publishing stops releasing.
  @max_age_ms 6_000

  @spec create_table() :: :ets.table()
  def create_table, do: Table.new(@table, [:set, :protected, read_concurrency: true])

  @doc "The current work stages of the ticket's instance, or nil when absent or older than #{@max_age_ms} ms."
  @spec lookup(String.t() | nil, integer()) :: %{workflow: String.t(), stages: [map()]} | nil
  def lookup(ticket_id, now_ms \\ System.monotonic_time(:millisecond))

  def lookup(ticket_id, now_ms) when is_binary(ticket_id) do
    case :ets.lookup(Table.ref(@table), ticket_id) do
      [{^ticket_id, release, published_ms}] when now_ms - published_ms <= @max_age_ms -> release
      _ -> nil
    end
  rescue
    ArgumentError -> nil
  end

  def lookup(_ticket_id, _now_ms), do: nil

  @doc "Replaces the table from an `instances` result; an error clears it so dispatch fails closed."
  @spec publish({:ok, [map()]} | {:error, term()}) :: :ok
  def publish({:ok, instances}) when is_list(instances) do
    now = System.monotonic_time(:millisecond)

    rows =
      for %{"ticket" => %{"id" => id}, "workflow" => workflow, "current" => current} when is_binary(id) and workflow != "expedite" <- instances,
          stages = Enum.filter(List.wrap(current), &(&1["status"] in @work_statuses)),
          stages != [],
          do: {id, %{workflow: workflow, stages: stages}, now}

    table = Table.ref(@table)
    :ets.insert(table, rows)
    keep = MapSet.new(rows, &elem(&1, 0))
    for {id, _, _} <- :ets.tab2list(table), not MapSet.member?(keep, id), do: :ets.delete(table, id)
    :ok
  rescue
    ArgumentError -> :ok
  end

  def publish(_error) do
    :ets.delete_all_objects(Table.ref(@table))
    :ok
  rescue
    ArgumentError -> :ok
  end
end
