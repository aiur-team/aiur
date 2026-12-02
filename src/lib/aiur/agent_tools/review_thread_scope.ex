defmodule Aiur.AgentTools.ReviewThreadScope do
  @moduledoc false

  @doc "Resolve the open pull request number linked to the worker's issue, failing closed when absent."
  @spec pull_request_number(map(), (String.t() -> term())) :: pos_integer() | nil
  def pull_request_number(issue, fetcher \\ &Aiur.CodeHost.fetch_open_pull_request_for_branch/1)

  def pull_request_number(%{identifier: identifier}, fetcher) when is_binary(identifier) and is_function(fetcher, 1) do
    with {:ok, %{} = pull_request} <- fetcher.(identifier),
         number when is_integer(number) and number > 0 <- Map.get(pull_request, :number) || Map.get(pull_request, "number") do
      number
    else
      _ -> nil
    end
  end

  def pull_request_number(_issue, _fetcher), do: nil
end
