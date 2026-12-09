defmodule Aiur.WorkflowEngine.WorkerStage do
  @moduledoc "Lets a dispatched worker see and run the workflow stages of its own ticket."

  alias Aiur.WorkflowEngine

  @doc "Runs one operation against the ticket's instance. The ticket comes from the worker, never from the arguments."
  @spec run(String.t(), map(), GenServer.server()) :: {:ok, term()} | {:error, term()}
  def run(ticket, params, server \\ Aiur.Project.via(WorkflowEngine))
  def run(ticket, %{"op" => "show"}, server), do: WorkflowEngine.show(ticket, server)
  def run(ticket, params, server), do: WorkflowEngine.work(ticket, params, server)

  @doc "First-turn guidance naming the ticket's current workflow stages, or an empty string without an instance."
  @spec prompt(String.t(), GenServer.server()) :: String.t()
  def prompt(ticket, server \\ Aiur.Project.via(WorkflowEngine)) do
    case WorkflowEngine.show(ticket, server) do
      {:ok, %{"fast_lane" => _}} -> ""
      {:ok, %{"definition" => %{"id" => id, "stages" => stages}} = instance} -> render(id, stages, instance)
      _ -> ""
    end
  end

  defp render(id, stages, %{"attempts" => attempts, "current" => current}) do
    active = Enum.filter(attempts, &(current[&1["stage"]] == &1["id"] and is_nil(&1["exited_at"])))
    lines = Enum.map(active, &stage_line(&1, Enum.find(stages, fn stage -> stage["id"] == &1["stage"] end)))

    if lines == [] do
      "\nNative workflow `#{id}` has finished on this ticket.\n"
    else
      """

      Native workflow `#{id}` runs this ticket. Its current stages:
      #{Enum.join(lines, "\n")}
      Work only on a current stage. Call `aiur_workflow_stage` with `show` for the feedback and earlier rounds, `claim` a ready attempt, and `complete` it with its output. A waiting gate is a Command; do not start the stages after it.
      """
    end
  end

  defp stage_line(attempt, stage) do
    base = "- `#{attempt["stage"]}` (#{attempt["status"]}, round #{attempt["round"]}, attempt #{attempt["id"]})"
    if is_binary(stage["work"]), do: base <> ": " <> stage["work"], else: base
  end
end
