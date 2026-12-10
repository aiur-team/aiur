defmodule Aiur.Config.Schema.PriorityAccounts do
  @moduledoc "Validates the `@account` segment of an `agent.priority` entry against `agent.accounts`."

  alias Aiur.Config.RoutingValue

  @doc """
  An error tuple when a `backend@account` entry cannot be honoured, else `nil`. The account must be listed in
  `agent.accounts[<backend>]`, the entry carries no model, and `agent.account_selection` is `headroom` or `smart`, the
  policies that read the account.
  """
  @spec error(atom(), {map(), String.t() | nil}, String.t()) :: {atom(), String.t()} | nil
  def error(field, {accounts, selection}, route) do
    account = RoutingValue.routing_account(route)
    backend = RoutingValue.routing_backend(route)
    harness = if backend == "claude-repl", do: "claude", else: backend
    listed = harness_accounts(accounts, harness)

    cond do
      is_nil(account) -> nil
      RoutingValue.routing_model(route) -> {field, "#{inspect(route)} combines a model with an account; write #{backend}@#{account}"}
      selection not in ["headroom", "smart"] -> {field, "#{inspect(route)} needs agent.account_selection: headroom or smart, the policies that read the account"}
      account not in listed -> {field, "#{inspect(route)} names account #{inspect(account)}, which is not listed in agent.accounts.#{harness} (#{inspect(listed)})"}
      true -> nil
    end
  end

  defp harness_accounts(accounts, harness) do
    case accounts[harness] || accounts[existing_atom(harness)] do
      names when is_list(names) -> Enum.map(names, &to_string/1)
      _ -> []
    end
  end

  defp existing_atom(name) do
    String.to_existing_atom(name)
  rescue
    ArgumentError -> nil
  end
end
