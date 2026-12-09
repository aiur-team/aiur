defmodule Aiur.Protocol.NodeJSON do
  @moduledoc "A bounded one-request JSON exchange with a bundled Node module."

  @max_output_bytes 8_000_000
  @max_wait_ms 5_000

  @spec call(String.t(), map()) :: {:ok, map()} | {:error, atom()}
  def call(script, request) when is_map(request) do
    case System.find_executable("node") do
      nil -> {:error, :unavailable}
      node -> run(node, Path.join(:code.priv_dir(:aiur), script), Jason.encode!(request))
    end
  end

  defp run(node, script, input) do
    port = Port.open({:spawn_executable, node}, [:binary, :exit_status, :use_stdio, :hide, args: [script], env: [{~c"NODE_OPTIONS", false}]])

    try do
      Port.command(port, [input, "\n"])
      collect(port, System.monotonic_time(:millisecond) + @max_wait_ms, [], 0)
    after
      if Port.info(port), do: Port.close(port)
    end
  rescue
    _error in [ArgumentError, ErlangError] -> {:error, :unavailable}
  end

  defp collect(port, deadline, chunks, size) do
    receive do
      {^port, {:data, data}} when size + byte_size(data) <= @max_output_bytes ->
        collect(port, deadline, [data | chunks], size + byte_size(data))

      {^port, {:exit_status, 0}} ->
        chunks |> Enum.reverse() |> IO.iodata_to_binary() |> decode()

      {^port, _failure} ->
        {:error, :unavailable}
    after
      max(deadline - System.monotonic_time(:millisecond), 0) -> {:error, :unavailable}
    end
  end

  defp decode(output) do
    case Jason.decode(output) do
      {:ok, result} when is_map(result) -> {:ok, result}
      _invalid -> {:error, :unavailable}
    end
  end
end
