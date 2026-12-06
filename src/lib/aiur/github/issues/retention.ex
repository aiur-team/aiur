defmodule Aiur.GitHub.Issues.Retention do
  @moduledoc false

  alias Aiur.GitHub.Access
  alias Aiur.GitHub.Issues.Request
  alias Aiur.TicketBranch

  @max_response_bytes 16_777_216
  @open_pr_query """
  query RetentionOpenPullRequests($owner: String!, $repo: String!, $cursor: String) {
    repository(owner: $owner, name: $repo) {
      pullRequests(states: OPEN, first: 25, after: $cursor) {
        pageInfo { endCursor hasNextPage }
        nodes {
          headRefName
          body
          closingIssuesReferences(first: 100) {
            pageInfo { hasNextPage }
            nodes { number repository { nameWithOwner } }
          }
        }
      }
    }
  }
  """

  @spec snapshot(String.t(), (String.t() | nil, String.t() -> [String.t()]), keyword()) :: {:ok, MapSet.t(), MapSet.t()} | {:error, term()}
  def snapshot(state, body_refs, opts) when state in ["open", "closed"] do
    with {:ok, ctx} <- context(body_refs, opts),
         {:ok, issues} <- issues(ctx, state),
         {:ok, pull_tickets} <- open_pulls(ctx, nil, MapSet.new()) do
      {:ok, issues, pull_tickets}
    end
  end

  defp context(body_refs, opts) do
    with {:ok, {owner, repo}} <- Access.parse_repo(),
         {:ok, token} <- Access.require_token(opts) do
      request = Keyword.get(opts, :request_fun, &Access.default_request_fun/1)
      {:ok, %{owner: owner, repo: repo, token: token, body_refs: body_refs, request_fun: &request.(Map.put(&1, :freshness, :decision))}}
    end
  end

  defp issues(ctx, state) do
    url = "#{Access.base_url()}/repos/#{ctx.owner}/#{ctx.repo}/issues?state=#{state}&per_page=100"
    issue_pages(url, Map.put(ctx, :caller, "retention_#{state}_issues"), state, MapSet.new())
  end

  defp issue_pages(nil, _ctx, _state, issues), do: {:ok, issues}

  defp issue_pages(url, ctx, state, issues) do
    case Request.conditional_get(ctx, url, nil, @max_response_bytes) do
      {:ok, rows, _etag, response} when is_list(rows) ->
        issues = Enum.reduce(rows, issues, &add_issue(&1, state, &2))
        issue_pages(Access.parse_next_page_url(Map.get(response, :headers, [])), ctx, state, issues)

      {:error, _reason} = error ->
        error

      {:http_error, response} ->
        {:error, Access.github_status_error(response)}

      _ ->
        {:error, :unexpected_retention_issue_listing}
    end
  end

  defp add_issue(%{"number" => number, "state" => state} = row, state, issues) when is_integer(number) do
    if Map.has_key?(row, "pull_request"), do: issues, else: MapSet.put(issues, Integer.to_string(number))
  end

  defp add_issue(_row, _state, issues), do: issues

  defp open_pulls(ctx, cursor, protected) do
    variables = %{owner: ctx.owner, repo: ctx.repo, cursor: cursor}

    with {:ok, response} <- Access.github_graphql(ctx.request_fun, ctx.token, @open_pr_query, variables, caller: :retention_open_pull_requests, max_response_bytes: @max_response_bytes),
         %{"nodes" => nodes, "pageInfo" => page} when is_list(nodes) <- get_in(response, ["data", "repository", "pullRequests"]),
         {:ok, protected} <- protect_pull_tickets(nodes, "#{ctx.owner}/#{ctx.repo}", ctx.body_refs, protected) do
      case page do
        %{"hasNextPage" => false} -> {:ok, protected}
        %{"hasNextPage" => true, "endCursor" => next} when is_binary(next) and next != cursor -> open_pulls(ctx, next, protected)
        _ -> {:error, :invalid_open_pull_request_pagination}
      end
    else
      {:error, _reason} = error -> error
      _ -> {:error, :unexpected_retention_pull_request_listing}
    end
  end

  defp protect_pull_tickets(pulls, repository, body_refs, protected) do
    Enum.reduce_while(pulls, {:ok, protected}, fn pull, {:ok, acc} ->
      case pull do
        %{"closingIssuesReferences" => %{"nodes" => nodes, "pageInfo" => %{"hasNextPage" => false}}} when is_list(nodes) ->
          {:cont, {:ok, add_pull_tickets(pull, nodes, repository, body_refs, acc)}}

        _ ->
          {:halt, {:error, :incomplete_pull_request_issue_links}}
      end
    end)
  end

  defp add_pull_tickets(pull, nodes, repository, body_refs, protected) do
    branch = TicketBranch.ticket_id(pull["headRefName"])
    body_tickets = body_refs.(pull["body"], repository)

    linked_refs =
      for %{"number" => number, "repository" => %{"nameWithOwner" => name}} <- nodes,
          is_integer(number) and is_binary(name) and String.downcase(name) == String.downcase(repository),
          do: Integer.to_string(number)

    Enum.reduce([branch | body_tickets ++ linked_refs], protected, &MapSet.put(&2, &1))
  end
end
