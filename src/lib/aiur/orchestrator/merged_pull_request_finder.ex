defmodule Aiur.Orchestrator.MergedPullRequestFinder do
  @moduledoc """
  Answers "does this ticket have a merged PR" for the paths that would otherwise
  loop on "no open PR" (#8255): the ticket's branch first, then merged PRs whose
  body links the ticket with a closing keyword or `Part of #N`.
  """

  alias Aiur.GitHub.Client, as: GitHubClient
  alias Aiur.{RecentMerge, RecentMergeStore}

  @doc "The merged PR for ticket `identifier`, matched by `branch` and then by a linking PR body."
  @spec find(String.t() | nil, String.t() | nil, keyword()) :: {:ok, map() | nil} | {:error, term()}
  def find(identifier, branch, opts \\ []) do
    case by_branch(branch, opts) do
      {:ok, %{} = pull} ->
        {:ok, pull}

      _not_found_or_branch_error ->
        case cached_linked(identifier, opts) do
          %{} = pull -> {:ok, pull}
          nil -> linked(identifier, opts)
        end
    end
  end

  @doc "Whether a PR body links ticket `number` with a closing keyword or `Part of #N`."
  @spec links?(map(), pos_integer()) :: boolean()
  def links?(%{"number" => pr, "body" => body}, number) when is_integer(pr) and is_binary(body),
    do:
      Integer.to_string(number) in RecentMerge.closing_issue_identifiers_in_body(body) or
        Regex.match?(~r/\bpart\s+of\s+#\s*#{number}\b/i, body)

  def links?(_pull, _number), do: false

  defp by_branch(branch, opts) when is_binary(branch) and branch != "" do
    fetcher = Keyword.get(opts, :merged_pr_fetcher, &GitHubClient.fetch_merged_pull_request_for_branch/1)

    case fetcher.(branch) do
      {:ok, %{"number" => number} = pr} when is_integer(number) -> {:ok, pr}
      _none_or_error -> nil
    end
  end

  defp by_branch(_branch, _opts), do: nil

  defp cached_linked(identifier, opts) do
    with {number, ""} when number > 0 <- Integer.parse(to_string(identifier)),
         merges when is_list(merges) <- Keyword.get(opts, :recent_merges_fun, &RecentMergeStore.list/0).() do
      Enum.find(merges, fn
        %RecentMerge{number: pr_number} = merge when is_integer(pr_number) ->
          links?(%{"number" => pr_number, "body" => merge.summary}, number)

        _not_a_recent_merge ->
          false
      end)
      |> recent_merge_as_pull_request()
    else
      _not_a_github_number_or_unavailable -> nil
    end
  rescue
    _error -> nil
  catch
    :exit, _reason -> nil
  end

  defp recent_merge_as_pull_request(%RecentMerge{} = merge) do
    %{"number" => merge.number, "body" => merge.summary, "html_url" => merge.url}
  end

  defp recent_merge_as_pull_request(_not_found), do: nil

  defp linked(identifier, opts) do
    searcher = Keyword.get(opts, :merged_pr_searcher, fn number -> GitHubClient.search_merged_pull_requests_for_ticket(number, opts) end)

    with {number, ""} when number > 0 <- Integer.parse(to_string(identifier)),
         {:ok, pulls} when is_list(pulls) <- searcher.(number) do
      {:ok, Enum.find(pulls, &links?(&1, number))}
    else
      {:error, reason} -> {:error, reason}
      _not_a_github_number -> {:ok, nil}
    end
  end
end
