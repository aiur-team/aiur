defmodule Aiur.OpenTicketSource.Fetch do
  @moduledoc false

  require Logger

  alias Aiur.GitHub.{Access, Issues}
  alias Aiur.Issue
  alias Aiur.OpenTicketSource.Snapshot

  @max_pages 10
  # Issue bodies are large on a planning-heavy repository, so the bootstrap
  # response is bounded rather than decoded in full.
  @max_response_bytes 4 * 1024 * 1024
  # The Tickets panel search matches descriptions as well as titles, and the
  # listing already carries every body on the wire — GitHub's REST issue list
  # returns `body` inline, so reading descriptions costs no extra request. Only
  # the head of each body is kept: this projection broadcasts to every
  # subscribed LiveView, so a ticket's summary lives in its opening lines and
  # the tail (checklists and logs) makes a search noisier rather than better.
  @body_excerpt_chars 1_000
  @max_stale_todo_dependency_reads 20

  @spec fetch(map()) :: {:ok, [Snapshot.ticket()], boolean()} | {:error, term()} | :unsupported
  def fetch(state) do
    if state.github_fun.() do
      github_fetch(state)
    else
      :unsupported
    end
  end

  defp github_fetch(state) do
    with {:ok, {owner, repo}} <- state.repo_fun.(),
         {:ok, token} <- state.token_fun.() do
      url = "#{Access.base_url()}/repos/#{owner}/#{repo}/issues?state=open&per_page=100"
      fetch_pages(state, url, token, owner, repo, [], @max_pages)
    else
      # A missing repo or token is a configuration fault, and every other failure
      # path here says why in the log; this one must not be the silent exception.
      {:error, reason} ->
        Logger.warning("Open ticket listing unavailable: #{inspect(reason)}")
        {:error, reason}

      other ->
        {:error, other}
    end
  end

  defp fetch_pages(_state, _url, _token, _owner, _repo, acc, 0), do: {:ok, flatten(acc), true}

  defp fetch_pages(state, url, token, owner, repo, acc, pages_left) do
    request = %{method: :get, url: url, token: token, max_response_bytes: @max_response_bytes, caller: :open_ticket_listing}

    case state.request_fun.(request) do
      {:ok, %{status: 200, body: body} = response} when is_list(body) ->
        issues =
          body
          |> Enum.reject(&pull_request?/1)
          |> Enum.map(&cache_issue(&1, owner, repo))
          |> Enum.map(&Issues.normalize_issue(&1, owner, repo, state.label_prefix))
          |> hydrate_stale_todo_blockers(state)

        tickets = Enum.map(issues, fn {issue, known?} -> ticket(issue, known?) end)

        case Access.parse_next_page_url(Map.get(response, :headers, [])) do
          nil ->
            {:ok, flatten([tickets | acc]), false}

          next_url ->
            fetch_pages(state, next_url, token, owner, repo, [tickets | acc], pages_left - 1)
        end

      {:ok, %{status: status}} ->
        Logger.warning("Open ticket listing failed status=#{status}")
        {:error, {:github_status, status}}

      {:error, reason} ->
        Logger.warning("Open ticket listing failed: #{inspect(reason)}")
        {:error, reason}
    end
  end

  defp cache_issue(%{"number" => number, "node_id" => node_id, "updated_at" => version, "body" => _} = issue, owner, repo)
       when is_integer(number) and is_binary(node_id) and node_id != "" and is_binary(version) and version != "" do
    key = Access.key(:issue, owner, repo, number)

    Access.update_resource(
      key,
      fn held, meta -> observed_body(held, meta.version, issue, version) end,
      source: :open_ticket_listing,
      version: version
    )

    issue
  end

  defp cache_issue(issue, _owner, _repo), do: issue

  defp observed_body(held, version, issue, version) when is_map(held) do
    # The list and single-issue endpoints describe the same version but expose
    # different fields. Renew the observation without replacing the richer body.
    if is_binary(held["body"]) or (Map.has_key?(held, "body") and is_nil(issue["body"])),
      do: held,
      else: Map.put(Map.merge(issue, held), "body", issue["body"])
  end

  defp observed_body(_held, held_version, issue, version),
    do: if(Access.regression?(held_version, version), do: :unchanged, else: issue)

  defp flatten(pages), do: pages |> Enum.reverse() |> Enum.concat()

  # GitHub serves pull requests from the issues endpoint; only a `pull_request`
  # key distinguishes them, and the Tickets panel is about tickets.
  @spec pull_request?(term()) :: boolean()
  def pull_request?(gh_issue) when is_map(gh_issue), do: is_map(Map.get(gh_issue, "pull_request"))
  def pull_request?(_gh_issue), do: false

  @spec ticket(Issue.t()) :: Snapshot.ticket()
  def ticket(%Issue{} = issue), do: ticket(issue, false)

  defp ticket(%Issue{} = issue, blockers_known?) do
    %{
      identity: issue.tracker_identity,
      identifier: issue.identifier,
      title: issue.title,
      body_excerpt: body_excerpt(issue.description),
      url: issue.url,
      state: issue.state,
      labels: List.wrap(issue.labels),
      blocked_by: Enum.flat_map(List.wrap(issue.blocked_by), &blocker_identifier/1),
      blockers_known?: blockers_known?,
      assignee: issue.assignee_id,
      created_at: issue.created_at,
      updated_at: issue.updated_at
    }
  end

  defp blocker_identifier(%{identifier: identifier}), do: blocker_identifier(identifier)
  defp blocker_identifier(identifier) when is_binary(identifier) and identifier != "", do: [identifier]
  defp blocker_identifier(identifier) when is_integer(identifier), do: [Integer.to_string(identifier)]
  defp blocker_identifier(_), do: []

  defp hydrate_stale_todo_blockers(issues, state) do
    now = state.now_fun.()

    {selected, untouched} =
      Enum.split_with(issues, fn issue ->
        issue.state == "todo" and
          DateTime.diff(now, issue.updated_at || issue.created_at || now, :millisecond) >
            86_400_000
      end)

    {selected, overflow} =
      selected
      |> Enum.sort_by(&DateTime.to_unix(&1.updated_at || &1.created_at || now, :millisecond))
      |> Enum.split(@max_stale_todo_dependency_reads)

    hydrated = Enum.map(selected, &hydrate_blockers(&1, state))
    hydrated ++ Enum.map(overflow ++ untouched, &{&1, false})
  end

  defp hydrate_blockers(issue, state) do
    case Issues.hydrate_blocked_by(issue, revalidate: :bounded, request_fun: state.request_fun) do
      {:ok, hydrated} -> {hydrated, true}
      {:error, _reason} -> {issue, false}
    end
  rescue
    _unavailable -> {issue, false}
  end

  defp body_excerpt(description) when is_binary(description) do
    case description |> String.slice(0, @body_excerpt_chars) |> String.trim() do
      "" ->
        nil

      # `String.slice/3` and `String.trim/1` both return sub-binaries, which
      # keep the *whole* body alive behind a 1000-character window. Copying is
      # what actually applies the bound this design rests on.
      excerpt ->
        :binary.copy(excerpt)
    end
  end

  defp body_excerpt(_description), do: nil
end
