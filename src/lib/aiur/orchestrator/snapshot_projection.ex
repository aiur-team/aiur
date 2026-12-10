defmodule Aiur.Orchestrator.SnapshotProjection do
  @moduledoc false

  alias Aiur.Orchestrator.{State, StatusReport, TrackerTasks}
  alias Aiur.Project.Context

  @timeout_ms 5_000

  @spec reply_async(GenServer.from(), State.t(), (State.t() -> {:reply, term(), State.t()})) :: {:noreply, State.t()}
  def reply_async(from, state, query) do
    project = Context.current()
    input = StatusReport.stamp_snapshot(state)

    next =
      TrackerTasks.start(
        state,
        {:status_projection, make_ref()},
        fn ->
          run(project, fn ->
            {:reply, result, _state} = query.(input)
            {:ok, result}
          end)
        end,
        fn current, result ->
          GenServer.reply(from, projection_reply(result))
          current
        end
      )

    {:noreply, next}
  end

  @spec run(Aiur.Project.t() | nil, (-> result)) :: result when result: var
  def run(project, project_snapshot) do
    timeout_ms = Application.get_env(:aiur, :snapshot_projection_timeout_ms, @timeout_ms)
    {:ok, timer} = :timer.exit_after(timeout_ms, self(), :snapshot_timeout)

    try do
      Context.with_project(project, project_snapshot)
    after
      :timer.cancel(timer)
    end
  end

  defp projection_reply({:ok, result}), do: result
  defp projection_reply({:error, {:tracker_task_exit, :snapshot_timeout}}), do: :timeout
  defp projection_reply({:error, :tracker_task_timeout}), do: :timeout
  defp projection_reply({:error, _reason}), do: :unavailable
end
