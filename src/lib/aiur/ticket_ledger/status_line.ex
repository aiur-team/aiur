defmodule Aiur.TicketLedger.StatusLine do
  @moduledoc false

  alias Aiur.OpenTicketSource
  alias Aiur.OpenTicketSource.Snapshot
  alias Aiur.TicketLedger

  @spec print() :: :ok
  def print do
    case OpenTicketSource.snapshot() do
      %Snapshot{status: :available} = snapshot ->
        {:ok, stalled} = TicketLedger.stalled(snapshot)
        IO.puts("TICKET LEDGER #{length(stalled)} stalled")

      %Snapshot{status: status} ->
        IO.puts("TICKET LEDGER unavailable (#{status})")
    end

    :ok
  end
end
