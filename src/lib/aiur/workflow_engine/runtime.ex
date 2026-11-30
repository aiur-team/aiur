defmodule Aiur.WorkflowEngine.Runtime do
  @moduledoc false

  @spec run(map()) :: {:ok, map()} | {:error, term()}
  def run(request) do
    with executable when is_binary(executable) <- executable(),
         priv when is_list(priv) <- :code.priv_dir(:aiur) do
      script = Path.join(List.to_string(priv), "workflow_engine/stdio.mts")
      port = Port.open({:spawn_executable, executable}, [:binary, :exit_status, args: ["--no-warnings", script]])

      try do
        true = Port.command(port, [Jason.encode!(request), "\n"])
        receive_result(port, [], System.monotonic_time(:millisecond) + 5_000)
      after
        if Port.info(port), do: Port.close(port)
      end
    else
      _ -> {:error, :node_runtime_unavailable}
    end
  rescue
    error in [ArgumentError, ErlangError] -> {:error, {:workflow_runtime, Exception.message(error)}}
  end

  defp executable do
    System.get_env("AIUR_JS_RUNTIME") || System.find_executable("node")
  end

  defp receive_result(port, chunks, deadline) do
    timeout = max(deadline - System.monotonic_time(:millisecond), 0)

    receive do
      {^port, {:data, chunk}} ->
        receive_result(port, [chunk | chunks], deadline)

      {^port, {:exit_status, 0}} ->
        decode(chunks)

      {^port, {:exit_status, status}} ->
        {:error, {:workflow_runtime_exit, status}}
    after
      timeout -> {:error, :workflow_runtime_timeout}
    end
  end

  defp decode(chunks) do
    case chunks |> Enum.reverse() |> IO.iodata_to_binary() |> Jason.decode() do
      {:ok, %{"ok" => value}} -> {:ok, value}
      {:ok, %{"error" => message}} -> {:error, {:invalid_workflow, message}}
      _ -> {:error, :invalid_runtime_reply}
    end
  end
end
