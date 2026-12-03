defmodule Aiur.TicketDetail.Node do
  @moduledoc "Calls the bundled TypeScript ticket detail module."

  alias Aiur.Protocol.NodeJSON

  @errors Map.new(~w(invalid_grant expired out_of_scope forbidden invalid_request)a, &{Atom.to_string(&1), &1})

  @spec call(map()) :: {:ok, map()} | {:error, atom()}
  def call(request) when is_map(request) do
    case NodeJSON.call("ticket_detail/index.cts", request) do
      {:ok, %{"error" => reason}} -> {:error, Map.get(@errors, reason, :unavailable)}
      result -> result
    end
  end
end
