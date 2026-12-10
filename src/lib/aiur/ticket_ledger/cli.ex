defmodule Aiur.TicketLedger.CLI do
  @moduledoc false

  alias Aiur.OpenTicketSource
  alias Aiur.OpenTicketSource.Snapshot
  alias Aiur.TicketLedger

  @spec run(keyword()) :: :ok
  def run(_opts \\ []) do
    case OpenTicketSource.snapshot() do
      %Snapshot{status: :available} = snapshot ->
        print_available(snapshot)

      %Snapshot{status: status} ->
        IO.puts("TICKET LEDGER unavailable (snapshot #{status})")
    end

    :ok
  end

  defp print_available(snapshot) do
    case TicketLedger.stalled(snapshot) do
      {:ok, rows} -> print_rows(snapshot, rows)
      {:error, reason} -> IO.puts("TICKET LEDGER unavailable (policy engine #{inspect(reason)})")
    end
  end

  defp print_rows(snapshot, rows) do
    observed = DateTime.diff(DateTime.utc_now(), snapshot.observed_at, :second)
    completeness = if snapshot.truncated?, do: " · partial", else: ""
    IO.puts("TICKET LEDGER #{length(rows)} stalled · snapshot #{max(observed, 0)}s old#{completeness}")
    Enum.each(rows, &print_row/1)
  end

  defp print_row(%{ticket: ticket, reason: reason, age_ms: age_ms, limit_ms: limit_ms} = row) do
    age = div(age_ms, 60_000)
    limit = div(limit_ms, 60_000)

    remedy =
      if reason == :orphaned_prefix,
        do: " · relabel #{ticket.identifier} from #{row.orphaned_label} to #{row.suggested_label}",
        else: blocker_note(ticket)

    IO.puts("##{ticket.identifier} #{reason} · #{age}m old (limit #{limit}m) · #{ticket.url}#{remedy}")
  end

  defp blocker_note(%{blockers_known?: false}), do: " · blocker status unavailable"
  defp blocker_note(_ticket), do: ""
end
