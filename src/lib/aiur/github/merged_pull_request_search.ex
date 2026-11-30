defmodule Aiur.GitHub.MergedPullRequestSearch do
  @moduledoc false

  alias Aiur.GitHub.Access

  @spec search_merged_pull_requests_for_ticket(pos_integer(), keyword()) :: {:ok, [map()]} | {:error, term()}
  def search_merged_pull_requests_for_ticket(number, opts \\ []), do: search(number, "is:merged", opts)

  @spec search_terminal_pull_requests_for_ticket(pos_integer(), keyword()) :: {:ok, [map()]} | {:error, term()}
  def search_terminal_pull_requests_for_ticket(number, opts), do: search(number, "is:closed", opts)

  defp search(number, state_filter, opts) when is_integer(number) and number > 0 do
    with {:ok, {owner, repo}} <- Access.parse_repo(),
         {:ok, token} <- Access.require_token(opts) do
      request_fun = Keyword.get(opts, :request_fun, &Access.default_request_fun/1)
      query = URI.encode_query(%{"q" => "repo:#{owner}/#{repo} is:pr #{state_filter} in:body #{number}", "per_page" => 30})
      request = %{method: :get, url: "#{Access.base_url()}/search/issues?#{query}", token: token, caller: "merged_pr_search"}

      case request_fun.(request) do
        {:ok, %{status: 200, body: %{"items" => items}}} when is_list(items) -> {:ok, items}
        {:ok, response} -> {:error, Access.github_status_error(response)}
        {:error, reason} -> {:error, Access.classify_error({:error, reason})}
      end
    end
  end

  defp search(_number, _state_filter, _opts), do: {:error, :invalid_ticket_number}
end
