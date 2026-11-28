defmodule Aiur.GitHub.MergedPullRequest do
  @moduledoc """
  Answers "does this ticket have a merged PR" for the paths that would otherwise
  loop on "no open PR" (#8255): the ticket's branch first, then merged PRs whose
  body links the ticket with a closing keyword or `Part of #N`.
  """

  alias Aiur.GitHub.{Access, PullRequests}

  @doc "The merged PR for ticket `identifier`, matched by `branch` and then by a linking PR body, or `nil`."
  @spec find(String.t() | nil, String.t() | nil, keyword()) :: map() | nil
  def find(identifier, branch, opts \\ []) do
    by_branch(branch, opts) || linked(identifier, opts)
  end

  @doc "Whether a PR body links ticket `number` with a closing keyword or `Part of #N`."
  @spec links?(map(), pos_integer()) :: boolean()
  def links?(%{"number" => pr, "body" => body}, number) when is_integer(pr) and is_binary(body),
    do: Regex.match?(~r/\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?|part\s+of)\s*:?\s+##{number}\b/i, body)

  def links?(_pull, _number), do: false

  defp by_branch(branch, opts) when is_binary(branch) and branch != "" do
    fetcher = Keyword.get(opts, :merged_pr_fetcher, &PullRequests.fetch_merged_pull_request_for_branch/1)

    case fetcher.(branch) do
      {:ok, %{"number" => number} = pr} when is_integer(number) -> pr
      _none_or_error -> nil
    end
  end

  defp by_branch(_branch, _opts), do: nil

  defp linked(identifier, opts) do
    with {number, ""} when number > 0 <- Integer.parse(to_string(identifier)),
         {:ok, pulls} when is_list(pulls) <- Keyword.get(opts, :merged_pr_searcher, &search_merged/1).(number) do
      Enum.find(pulls, &links?(&1, number))
    else
      _not_a_github_number_or_error -> nil
    end
  end

  # One search per stall or no-op episode; the body filter drops PRs that only mention the number.
  defp search_merged(number) do
    with {:ok, {owner, repo}} <- Access.parse_repo(),
         {:ok, token} <- Access.require_token([]) do
      query = URI.encode_query(%{"q" => "repo:#{owner}/#{repo} is:pr is:merged in:body #{number}", "per_page" => 30})
      request = %{method: :get, url: "#{Access.base_url()}/search/issues?#{query}", token: token, caller: "merged_pr_search"}

      case Access.default_request_fun(request) do
        {:ok, %{status: 200, body: %{"items" => items}}} when is_list(items) -> {:ok, items}
        {:ok, response} -> {:error, Access.github_status_error(response)}
        {:error, _reason} = error -> error
      end
    end
  end
end
