defmodule AiurWeb.Build.WorkflowStages do
  @moduledoc """
  The Build view's workflow stage markers and stage filter (#8852).

  The LiveView polls the workflow engine's instance list, the same read as
  `GET /api/v1/workflows/instances`, and pushes one `build-workflows` event per read.
  Tickets are keyed by their identifier, the Build node id. An engine that cannot be read
  reports `unavailable`, never an empty list; a current stage whose status the engine
  did not name is `unknown`, never a stage.
  """

  import Phoenix.LiveView, only: [connected?: 1, push_event: 3, start_async: 3]

  alias Aiur.WorkflowEngine

  @poll_ms 10_000
  @statuses ~w(ready running waiting)

  @spec init(Phoenix.LiveView.Socket.t()) :: Phoenix.LiveView.Socket.t()
  def init(socket), do: if(connected?(socket), do: poll(socket), else: socket)

  @spec poll(Phoenix.LiveView.Socket.t()) :: Phoenix.LiveView.Socket.t()
  def poll(socket), do: start_async(socket, :workflow_stages, &WorkflowEngine.instances/0)

  @spec result(Phoenix.LiveView.Socket.t(), {:ok, term()} | {:exit, term()}) :: Phoenix.LiveView.Socket.t()
  def result(socket, result) do
    Process.send_after(self(), :workflow_stages, @poll_ms)
    reply = with {:ok, reply} <- result, do: reply
    push_event(socket, "build-workflows", normalize(reply))
  end

  @doc "Turns an `instances` result into `%{state, tickets}`; tickets map identifier to current stages."
  @spec normalize(term()) :: %{state: String.t(), tickets: map()}
  def normalize({:ok, instances}) when is_list(instances) do
    tickets =
      for %{"ticket" => %{"identifier" => id}, "current" => current} = instance <- instances,
          is_binary(id) and is_list(current) and current != [],
          into: %{},
          do: {id, Enum.map(current, &stage(&1, instance["workflow"]))}

    %{state: "ok", tickets: tickets}
  end

  def normalize(_error), do: %{state: "unavailable", tickets: %{}}

  defp stage(%{"stage" => stage, "status" => status} = entry, workflow) when is_binary(stage) and status in @statuses do
    %{
      stage: stage,
      status: status,
      workflow: if(is_binary(workflow), do: workflow),
      round: if(is_integer(entry["round"]), do: entry["round"]),
      returned_from: if(is_binary(entry["returned_from"]), do: entry["returned_from"])
    }
  end

  defp stage(_entry, _workflow), do: %{stage: nil, status: "unknown"}
end
