defmodule Aiur.Executor.HealthPolicy do
  @moduledoc false
  require Logger

  @spec wake_action(boolean(), atom(), non_neg_integer(), boolean()) :: String.t()
  def wake_action(active?, roster_state, pending, overdue?) do
    case run(Enum.map(["wake", active?, roster_state, pending, overdue?], &to_string/1), "") do
      {:ok, result} -> String.trim(result)
      :unavailable -> "keep"
    end
  end

  @spec unlabelled_tickets([{String.t(), [String.t()]}], String.t()) :: {:ok, [String.t()]} | :unavailable
  def unlabelled_tickets(rows, label_prefix) do
    # The native protocol ends at a blank line. Issue labels are tracker data;
    # strip record separators before sending them across the process boundary.
    input =
      Enum.map(rows, fn {id, labels} ->
        labels = Enum.map(labels, &String.replace(&1, ~r/[\r\n\t]/, " "))
        [id, Enum.map(labels, &["\t", &1]), "\n"]
      end)

    with {:ok, result} <- run(["supply", label_prefix], [input, "\n"]) do
      {:ok, String.split(result, "\n", trim: true)}
    end
  end

  defp run(args, input) do
    path = Path.join(:code.priv_dir(:aiur), "executor-health")
    port = Port.open({:spawn_executable, path}, [:binary, :exit_status, args: args])

    try do
      if input != "", do: true = Port.command(port, input)
      collect(port, [])
    after
      if Port.info(port), do: Port.close(port)
    end
  rescue
    error in [ArgumentError, ErlangError] -> unavailable(Exception.message(error))
  end

  defp collect(port, output) do
    receive do
      {^port, {:data, data}} -> collect(port, [data | output])
      {^port, {:exit_status, 0}} -> {:ok, output |> Enum.reverse() |> IO.iodata_to_binary()}
      {^port, {:exit_status, status}} -> unavailable("exit #{status}")
    after
      1_000 -> unavailable("timed out")
    end
  end

  defp unavailable(reason) do
    Logger.warning("executor_health_policy unavailable: #{reason}")
    :unavailable
  end
end
