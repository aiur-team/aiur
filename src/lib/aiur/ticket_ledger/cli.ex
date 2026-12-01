defmodule Aiur.TicketLedger.CLI do
  @moduledoc false

  alias Aiur.OpenTicketSource
  alias Aiur.OpenTicketSource.Snapshot
  alias Aiur.TicketLedger

  @spec run(keyword()) :: :ok
  def run(_opts \\ []) do
    case OpenTicketSource.snapshot() do
      %Snapshot{status: :available} = snapshot ->
        {:ok, rows} = TicketLedger.stalled(snapshot)
        observed = DateTime.diff(DateTime.utc_now(), snapshot.observed_at, :second)
        IO.puts("TICKET LEDGER #{length(rows)} stalled · snapshot #{max(observed, 0)}s old")
        Enum.each(rows, &print_row/1)

      %Snapshot{status: status} ->
        IO.puts("TICKET LEDGER unavailable (snapshot #{status})")
    end

    :ok
  end

  defp print_row(%{ticket: ticket, reason: reason, age_ms: age_ms, limit_ms: limit_ms} = row) do
    age = div(age_ms, 60_000)
    limit = div(limit_ms, 60_000)
    remedy = if reason == :orphaned_prefix, do: " · relabel #{ticket.identifier} from #{row.orphaned_label} to #{row.suggested_label}", else: ""
    IO.puts("##{ticket.identifier} #{reason} · #{age}m old (limit #{limit}m) · #{ticket.url}#{remedy}")
  end
end
