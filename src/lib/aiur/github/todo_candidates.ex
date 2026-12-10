defmodule Aiur.GitHub.TodoCandidates do
  @moduledoc false

  alias Aiur.GitHub.{Access, CandidateAuthorization, Config}
  alias Aiur.GitHub.Issues.{DispatchAuthorization, Normalize}
  alias Aiur.{Issue, TestTicketScope}

  @page_limit 3
  @max_response_bytes 5_242_880
  @query """
  query AiurDispatchTodoCandidates($owner: String!, $repo: String!, $labels: [String!]!, $cursor: String) {
    repository(owner: $owner, name: $repo) {
      nameWithOwner
      issues(first: 50, after: $cursor, labels: $labels, states: [OPEN], orderBy: {field: UPDATED_AT, direction: DESC}) {
        nodes {
          __typename
          id
          databaseId
          number
          state
          title
          body
          url
          createdAt
          updatedAt
          labels(first: 100) {
            nodes { name description }
            pageInfo { hasNextPage }
          }
          author {
            __typename
            login
            ... on User { databaseId }
          }
          assignees(first: 1) { nodes { login } }
        }
        pageInfo { hasNextPage endCursor }
      }
    }
  }
  """

  @type status :: :complete | :partial | :unavailable
  @type observation :: %{status: status(), recovered: MapSet.t(String.t()), disagree?: boolean()}

  @spec supplement({String.t(), String.t()}, [Issue.t()], map(), keyword()) :: {[Issue.t()], observation()}
  def supplement({owner, repo}, rest_issues, cache, opts \\ []) do
    case Access.require_token(opts) do
      {:ok, token} ->
        prefix = Config.label_prefix()

        ctx = %{
          owner: owner,
          repo: repo,
          prefix: prefix,
          label: "#{prefix}:todo",
          token: token,
          request_fun: Keyword.get(opts, :request_fun, &Access.default_request_fun/1)
        }

        {status, issues} = fetch_pages(ctx, nil, @page_limit, [])
        reconcile(rest_issues, issues, status, cache, ctx)

      {:error, _reason} ->
        {rest_issues, %{status: :unavailable, recovered: MapSet.new(), disagree?: false}}
    end
  end

  defp fetch_pages(_ctx, _cursor, 0, nodes), do: {:partial, nodes}

  defp fetch_pages(ctx, cursor, remaining, accumulated) do
    variables = %{"owner" => ctx.owner, "repo" => ctx.repo, "labels" => [ctx.label], "cursor" => cursor}

    with {:ok, body} <- Access.github_graphql(ctx.request_fun, ctx.token, @query, variables, caller: "dispatch_todo_candidates", max_response_bytes: @max_response_bytes),
         {:ok, nodes, page_info} <- extract_page(body, "#{ctx.owner}/#{ctx.repo}") do
      next_page(ctx, cursor, remaining, Enum.reverse(nodes, accumulated), page_info)
    else
      _error when cursor == nil -> {:unavailable, []}
      _error -> {:partial, accumulated}
    end
  end

  defp extract_page(
         %{"data" => %{"repository" => %{"nameWithOwner" => name, "issues" => %{"nodes" => nodes, "pageInfo" => page_info}}}},
         repository
       )
       when is_binary(name) and is_list(nodes) do
    if String.downcase(name) == String.downcase(repository), do: {:ok, nodes, page_info}, else: :error
  end

  defp extract_page(_body, _repository), do: :error

  defp next_page(_ctx, _cursor, _remaining, nodes, %{"hasNextPage" => false}), do: {:complete, nodes}

  defp next_page(ctx, cursor, remaining, nodes, %{"hasNextPage" => true, "endCursor" => next})
       when is_binary(next) and next != "" and next != cursor,
       do: fetch_pages(ctx, next, remaining - 1, nodes)

  defp next_page(_ctx, _cursor, _remaining, nodes, _page_info), do: {:partial, nodes}

  defp reconcile(rest_issues, nodes, status, cache, ctx) do
    {status, graph_issues} = normalize_nodes(nodes, status, ctx)
    rest_by_id = Map.new(rest_issues, &{&1.id, &1})
    rest_todos = rest_issues |> Enum.filter(&("todo" in (&1.state_labels || []))) |> MapSet.new(& &1.id)
    graph_todos = MapSet.new(graph_issues, & &1.id)

    recovered =
      graph_issues
      |> Enum.filter(&eligible_supplement?(&1, rest_by_id[&1.id]))
      |> CandidateAuthorization.authorize(cache, &DispatchAuthorization.authorize_dispatches(&1, ctx.request_fun, ctx.token, ctx.owner, ctx.repo, ctx.prefix))

    recovered_ids = MapSet.new(recovered, & &1.id)
    merged = Enum.reject(rest_issues, &MapSet.member?(recovered_ids, &1.id)) ++ recovered
    disagree? = not MapSet.subset?(graph_todos, rest_todos) or (status == :complete and not MapSet.subset?(rest_todos, graph_todos))
    {merged, %{status: status, recovered: recovered_ids, disagree?: disagree?}}
  end

  defp normalize_nodes(nodes, status, ctx) do
    {issues, malformed} =
      nodes
      |> Enum.reverse()
      |> Enum.map(&normalize_node(&1, ctx))
      |> Enum.split_with(&match?(%Issue{}, &1))

    status = if malformed == [], do: status, else: :partial
    {status, issues |> Enum.uniq_by(& &1.id) |> TestTicketScope.filter_issues()}
  end

  defp normalize_node(
         %{
           "__typename" => "Issue",
           "id" => node_id,
           "number" => number,
           "state" => "OPEN",
           "title" => title,
           "body" => body,
           "url" => url,
           "updatedAt" => updated_at,
           "labels" => %{"nodes" => labels, "pageInfo" => %{"hasNextPage" => false}}
         } = node,
         ctx
       )
       when is_binary(node_id) and node_id != "" and is_integer(number) and number > 0 and is_binary(title) and is_binary(body) and is_binary(url) and is_binary(updated_at) and is_list(labels) do
    with true <- Enum.all?(labels, &match?(%{"name" => name} when is_binary(name), &1)),
         %DateTime{} <- Normalize.parse_datetime(updated_at),
         %Issue{state_labels: state_labels} = issue <- Normalize.normalize_issue(issue_payload(node, labels), ctx.owner, ctx.repo, ctx.prefix),
         true <- "todo" in state_labels do
      issue
    end
  end

  defp normalize_node(_node, _ctx), do: nil

  defp issue_payload(node, labels) do
    %{
      "number" => node["number"],
      "node_id" => node["id"],
      "database_id" => node["databaseId"],
      "state" => "open",
      "title" => node["title"],
      "body" => node["body"],
      "html_url" => node["url"],
      "created_at" => node["createdAt"],
      "updated_at" => node["updatedAt"],
      "labels" => labels,
      "user" => author_payload(node["author"]),
      "assignee" => node |> get_in(["assignees", "nodes"]) |> List.wrap() |> List.first()
    }
  end

  defp author_payload(%{"login" => login, "__typename" => type} = author), do: %{"login" => login, "type" => type, "id" => author["databaseId"]}
  defp author_payload(_author), do: nil

  defp eligible_supplement?(%Issue{state: "todo"}, nil), do: true

  defp eligible_supplement?(%Issue{state: "todo", updated_at: graph_at}, %Issue{state: rest_state, updated_at: %DateTime{} = rest_at})
       when rest_state != "todo",
       do: DateTime.compare(graph_at, rest_at) == :gt

  defp eligible_supplement?(_graph, _rest), do: false
end
