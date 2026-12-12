defmodule Aiur.Commands.HostGrants do
  @moduledoc "Mints scoped host grants using the Commands signer."

  alias Aiur.Commands.Scope

  @spec mint(String.t(), [String.t()], keyword()) :: {:ok, %{token: String.t(), scope: Scope.t()}} | {:error, :invalid_scope}
  defdelegate mint(subject, tickets, options), to: Scope
end
