defmodule Aiur.Config.Schema.PriorityAccounts do
  @moduledoc "Validates the `@account` segment of an `agent.priority` entry against `agent.accounts`."

  alias Aiur.Config.RoutingValue

  @doc "An error tuple when `backend@account` names an account missing from `agent.accounts[<backend>]`, else `nil`."
  @spec error(atom(), map(), String.t()) :: {atom(), String.t()} | nil
  def error(field, accounts, route) do
    account = RoutingValue.routing_account(route)
    backend = RoutingValue.routing_backend(route)
    harness = if backend == "claude-repl", do: "claude", else: backend
    listed = Enum.map(accounts[harness] || accounts[existing_atom(harness)] || [], &to_string/1)

    if account && account not in listed do
      {field, "#{inspect(route)} names account #{inspect(account)}, which is not listed in agent.accounts.#{harness} (#{inspect(listed)})"}
    end
  end

  defp existing_atom(name) do
    String.to_existing_atom(name)
  rescue
    ArgumentError -> nil
  end
end
