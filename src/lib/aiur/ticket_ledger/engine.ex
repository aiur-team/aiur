defmodule Aiur.TicketLedger.Engine do
  @moduledoc false

  @reasons %{
    "blocker" => :blocker,
    "error" => :error,
    "human_review" => :human_review,
    "ci_wait" => :ci_wait,
    "rework" => :rework,
    "todo_idle" => :todo_idle,
    "in_progress_idle" => :in_progress_idle,
    "merging" => :merging,
    "orphaned_prefix" => :orphaned_prefix,
    "unknown" => :unknown
  }

  @type request :: %{
          tickets: [map()],
          now: DateTime.t(),
          limits: map(),
          owned_prefixes: [String.t()]
        }

  @spec classify(request()) :: {:ok, [map()]} | {:error, term()}
  def classify(%{tickets: tickets, now: now, limits: limits, owned_prefixes: prefixes}) do
    with node when is_binary(node) <- System.find_executable("node"),
         {:ok, input_path} <- write_input(tickets, now, limits, prefixes),
         {:ok, output} <- run(node, input_path) do
      {:ok, decode_rows(output)}
    else
      nil -> {:error, :node_unavailable}
      {:error, _} = error -> error
      other -> {:error, {:ticket_ledger_engine_failed, other}}
    end
  rescue
    error -> {:error, {:ticket_ledger_engine_error, Exception.message(error)}}
  end

  defp write_input(tickets, now, limits, prefixes) do
    directory =
      Path.join(
        System.tmp_dir!(),
        "aiur-ticket-ledger-#{System.unique_integer([:positive, :monotonic])}"
      )

    :ok = File.mkdir(directory)
    :ok = File.chmod(directory, 0o700)
    path = Path.join(directory, "request.json")

    input = %{
      tickets: tickets,
      now_ms: DateTime.to_unix(now, :millisecond),
      limits: limits,
      owned_prefixes: prefixes
    }

    case File.write(path, Jason.encode!(input), [:binary, :exclusive]) do
      :ok ->
        {:ok, path}

      {:error, reason} ->
        File.rmdir(directory)
        {:error, {:ticket_ledger_input_write_failed, reason}}
    end
  end

  defp run(node, input_path) do
    script = Application.app_dir(:aiur, "priv/ticket-ledger/run.mjs")

    try do
      {output, status} = System.cmd(node, [script, input_path], stderr_to_stdout: true)

      if status == 0,
        do: {:ok, output},
        else: {:error, {:ticket_ledger_engine_exit, status, output}}
    after
      File.rm(input_path)
      File.rmdir(Path.dirname(input_path))
    end
  end

  defp decode_rows(output) do
    output
    |> Jason.decode!()
    |> Enum.map(fn row ->
      row = atomize(row)
      %{row | reason: Map.fetch!(@reasons, row.reason), ticket: atomize(row.ticket)}
    end)
  end

  defp atomize(map),
    do: Map.new(map, fn {key, value} -> {String.to_existing_atom(key), value} end)
end
