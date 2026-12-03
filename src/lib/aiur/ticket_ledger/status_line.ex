defmodule Aiur.TicketLedger.StatusLine do
  @moduledoc false

  alias Aiur.OpenTicketSource
  alias Aiur.OpenTicketSource.Snapshot
  alias Aiur.TicketLedger

  @spec print() :: :ok
  def print do
    case OpenTicketSource.snapshot() do
      %Snapshot{status: :available} = snapshot ->
        print_available(snapshot)

      %Snapshot{status: status} ->
        IO.puts("TICKET LEDGER unavailable (#{status})")
    end

    :ok
  end

  defp print_available(snapshot) do
    case TicketLedger.stalled(snapshot) do
      {:ok, stalled} ->
        completeness = if snapshot.truncated?, do: " (partial)", else: ""
        IO.puts("TICKET LEDGER #{length(stalled)} stalled#{completeness}")

      {:error, _reason} ->
        IO.puts("TICKET LEDGER unavailable (policy engine)")
    end
  end
end
