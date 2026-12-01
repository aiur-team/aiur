defmodule Aiur.Retention.CLI do
  @moduledoc false

  alias Aiur.ControlCLI.Protocol

  @spec run(:report | :apply) :: :ok | {:error, term()}
  def run(:report), do: print(Aiur.Retention.report())
  def run(:apply), do: print(Aiur.Retention.apply())

  @spec rpc(atom()) :: :ok
  def rpc(action) when action in [:report, :apply] do
    Protocol.guarded("retention #{action}", fn ->
      result = if action == :report, do: Aiur.Retention.report(), else: Aiur.Retention.apply()

      case result do
        {:ok, report} ->
          IO.puts(Jason.encode!(report, pretty: true))
          Protocol.exit_marker(0)

        {:error, reason} ->
          IO.puts("aiur: retention #{action} failed: #{inspect(reason)}")
          Protocol.exit_marker(1)
      end
    end)
  end

  defp print({:ok, report}) do
    IO.puts(Jason.encode!(report, pretty: true))
    :ok
  end

  defp print({:error, reason}), do: {:error, inspect(reason)}
end
