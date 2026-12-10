defmodule Aiur.WorkflowEngine.CLI do
  @moduledoc false

  alias Aiur.WorkflowEngine

  @spec run(keyword()) :: non_neg_integer()
  def run(opts) do
    case request(opts) do
      {:ok, value} ->
        IO.puts(Jason.encode!(value, pretty: true))
        0

      {:error, reason} ->
        Keyword.fetch!(opts, :error_fun).("workflows: #{inspect(reason)}")
        1
    end
  end

  defp request(opts) do
    case opts[:verb] do
      :list -> WorkflowEngine.list_types()
      :instances -> WorkflowEngine.instances()
      :start -> WorkflowEngine.start(opts[:type], opts[:ticket], start_origin(opts), Aiur.Project.via(WorkflowEngine))
      :show -> WorkflowEngine.show(opts[:ticket])
      _ -> {:error, :invalid_workflow_command}
    end
  end

  defp start_origin(opts) do
    skip = if opts[:skip], do: %{"skip" => opts[:skip] |> String.split(",", trim: true) |> Enum.map(&String.trim/1)}, else: %{}
    if opts[:review], do: Map.put(skip, "review", opts[:review]), else: skip
  end
end
