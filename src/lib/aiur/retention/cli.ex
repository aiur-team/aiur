defmodule Aiur.Retention.CLI do
  @moduledoc false

  @spec run(:report | :apply) :: :ok | {:error, term()}
  def run(:report), do: print(Aiur.Retention.report())
  def run(:apply), do: print(Aiur.Retention.apply())

  defp print({:ok, report}) do
    IO.puts(Jason.encode!(report, pretty: true))
    :ok
  end

  defp print({:error, reason}), do: {:error, inspect(reason)}
end
