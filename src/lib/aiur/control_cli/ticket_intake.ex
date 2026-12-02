defmodule Aiur.ControlCLI.TicketIntake do
  @moduledoc "Operator CLI for finding, creating and updating tickets."

  alias Aiur.GitHub.TicketIntake

  import Aiur.ControlCLI.Protocol, only: [exit_marker: 1, guarded: 2]

  @spec rpc(String.t(), String.t()) :: :ok
  def rpc(operation, payload) do
    guarded("ticket #{operation}", fn ->
      {status, output} = run(operation, payload, actor: Aiur.ControlCall.actor())
      IO.puts(Jason.encode!(output))
      exit_marker(status)
    end)
  end

  @spec run(String.t(), String.t(), keyword()) :: {non_neg_integer(), map()}
  def run(operation, payload, opts) do
    case Jason.decode(payload) do
      {:ok, params} when is_map(params) ->
        params
        |> Map.put("operation", operation)
        |> TicketIntake.submit(opts)
        |> result()

      _ ->
        {64, %{error: "expected a JSON ticket proposal"}}
    end
  end

  defp result({:ok, result}), do: {0, result}
  defp result({:error, {:intake_refused, code, review}}), do: {65, Map.put(review, :error, code)}
  defp result({:error, reason}), do: {1, %{error: inspect(reason)}}
end
