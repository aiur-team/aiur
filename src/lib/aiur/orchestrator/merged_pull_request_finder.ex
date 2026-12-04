defmodule Aiur.Orchestrator.MergedPullRequestFinder do
  @moduledoc """
  Answers "does this ticket have a merged PR" for the paths that would otherwise
  loop on "no open PR" (#8255): the ticket's branch first, then merged PRs whose
  body links the ticket with a closing keyword or `Part of #N`.
  """

  alias Aiur.GitHub.Client, as: GitHubClient
  alias Aiur.GitHub.Config
  alias Aiur.{RecentMerge, RecentMergeStore, TicketBranch}
  alias Aiur.RecentMerge.ClosingReferences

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

  @doc "Finds a merged or closed-unmerged PR for a ticket that has no visible open PR."
  @spec find_terminal(String.t() | nil, String.t() | nil, keyword()) :: {:ok, map() | nil | :open} | {:error, term()}
  def find_terminal(identifier, branch, opts) do
    opts =
      opts
      |> Keyword.put(:terminal_pr_lookup, true)
      |> Keyword.put_new(:merged_pr_fetcher, &GitHubClient.fetch_merged_pull_request_for_branch(&1, Keyword.put(opts, :include_closed_unmerged, true)))
      |> Keyword.put_new(:merged_pr_searcher, &GitHubClient.search_terminal_pull_requests_for_ticket(&1, opts))

    case open_for_ticket(identifier, branch, opts) do
      {:ok, false} -> find(identifier, branch, opts)
      {:ok, true} -> {:ok, :open}
      {:error, _reason} = error -> error
    end
  end

  @doc "Reads the latest terminal PR across the ticket branch and linked PRs when no replacement is open."
  @spec latest_terminal(String.t(), String.t() | nil, keyword()) :: {:ok, map() | nil | :open} | {:error, term()}
  def latest_terminal(identifier, branch, opts) do
    opts = Keyword.put(opts, :include_closed_unmerged, true)
    search = Keyword.get(opts, :merged_pr_searcher, &GitHubClient.search_terminal_pull_requests_for_ticket(&1, opts))

    with {:ok, false} <- open_for_ticket(identifier, branch, opts),
         {number, ""} when number > 0 <- Integer.parse(identifier),
         {:ok, branch_pr} <- terminal_by_branch(branch, opts),
         {:ok, linked_prs} <- search.(number) do
      latest =
        [branch_pr | Enum.filter(linked_prs, &terminal_link?(&1, number))]
        |> Enum.filter(&match?(%{"number" => n} when is_integer(n), &1))
        |> Enum.max_by(& &1["number"], fn -> nil end)

      {:ok, latest}
    else
      {:ok, true} -> {:ok, :open}
      {:error, _reason} = error -> error
      _invalid_identifier -> {:ok, nil}
    end
  end

  defp terminal_by_branch(branch, opts) when is_binary(branch) and branch != "" do
    fetch = Keyword.get(opts, :merged_pr_fetcher, &GitHubClient.fetch_merged_pull_request_for_branch(&1, opts))
    fetch.(branch)
  end

  defp terminal_by_branch(_branch, _opts), do: {:ok, nil}

  @doc "Checks whether a ticket currently has an open PR by branch or explicit link."
  @spec open_for_ticket(String.t() | nil, String.t() | nil, keyword()) :: {:ok, boolean()} | {:error, term()}
  def open_for_ticket(identifier, branch, opts) do
    with {number, ""} when number > 0 <- Integer.parse(to_string(identifier)),
         {:ok, pulls} <- Keyword.get(opts, :terminal_open_pr_fetcher, &GitHubClient.fetch_open_pull_request_listing_stored/1).(opts) do
      {:ok, Enum.any?(pulls, &open_for_ticket?(&1, number, branch))}
    else
      {:error, _reason} = error -> error
      _invalid_identifier -> {:ok, false}
    end
  end

  defp open_for_ticket?(pull, number, branch) do
    head = get_in(pull, ["head", "ref"])
    (is_binary(head) and (head == branch or TicketBranch.ticket_branch?(head, number))) or terminal_link?(pull, number)
  end

  @doc "Whether a PR body explicitly links ticket `number`."
  @spec links?(map(), pos_integer()) :: boolean()
  def links?(%{"number" => pr, "body" => body}, number) when is_integer(pr) and is_binary(body),
    do:
      Integer.to_string(number) in RecentMerge.closing_issue_identifiers_in_body(body) or
        Regex.match?(~r/\bpart\s+of\s+#\s*#{number}\b/i, body)

  def links?(_pull, _number), do: false

  @doc "Whether a merged PR is an explicit partial round for this ticket."
  @spec reference_only?(String.t(), map()) :: boolean()
  def reference_only?(identifier, pr) do
    body = pr["body"]
    repo = Config.repo()

    identifier in ClosingReferences.ref_keyword_identifiers(body, repo) and
      identifier not in RecentMerge.closing_issue_identifiers_in_body(body, repo)
  end

  defp terminal_link?(%{"body" => body} = pull, number) when is_binary(body) do
    links?(pull, number) or Integer.to_string(number) in ClosingReferences.ref_keyword_identifiers(body)
  end

  defp terminal_link?(pull, number), do: links?(pull, number)

  defp linked_to_ticket?(pull, number, opts) do
    if opts[:terminal_pr_lookup], do: terminal_link?(pull, number), else: links?(pull, number)
  end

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
          linked_to_ticket?(%{"number" => pr_number, "body" => merge.summary}, number, opts)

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
      {:ok, Enum.find(pulls, &linked_to_ticket?(&1, number, opts))}
    else
      {:error, reason} -> {:error, reason}
      _not_a_github_number -> {:ok, nil}
    end
  end
end
