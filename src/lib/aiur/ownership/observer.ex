defmodule Aiur.Ownership.Observer do
  @moduledoc "Reads durable ticket ownership for per-ticket observers."

  alias Aiur.Instance.LeaseStore.TicketKey
  alias Aiur.Ownership
  alias Aiur.Ownership.View

  # Repository-wide events and commands can use skip?/3 without a ticket.
  @spec foreign?(term()) :: boolean()
  def foreign?(nil), do: false

  def foreign?(ticket) do
    with {:ok, key} <- observer_key(ticket) do
      case View.lookup(key) do
        {:owner, owner} -> not local_owner?(owner)
        status when status in [:unowned, :released] -> false
        :unknown -> true
      end
    else
      {:error, :invalid_ticket_key} -> true
    end
  rescue
    ArgumentError -> true
  end

  defp observer_key(%{pr_head_ref: ref} = ticket) when is_binary(ref) do
    with {:ok, key} <- TicketKey.ticket_key(ticket) do
      [repo, _number] = String.split(key, "#", parts: 2)
      {:ok, repo <> "#" <> Ownership.ticket_key(ticket)}
    end
  end

  defp observer_key(ticket), do: TicketKey.ticket_key(ticket)

  defp local_owner?(%{gateway_id: gateway_id, daemon_key: daemon_key}) do
    match?({:ok, %{machine_id: ^gateway_id}}, Aiur.Identity.machine()) and
      Aiur.Identity.instance_key() == {:ok, daemon_key}
  end
end
