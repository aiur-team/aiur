defmodule Aiur.GitHub.OperatorHolds do
  @moduledoc false

  alias Aiur.GitHub.{Access, AgentMarker, Comments, Config, Issues, TimelineCache}
  alias Aiur.GitHub.DispatchAuthorization.Timeline
  alias Aiur.Tracker.IssueTracker

  @caller "operator_hold_expiry"

  @spec reader() :: IssueTracker.operator_hold_reader()
  def reader do
    %{
      prefix: Config.label_prefix(),
      timeline: &timeline/1,
      current_issue: &refresh/1,
      comments: &read_comments/1,
      author: &author/0,
      bot_account: Config.bot_account()
    }
  end

  defp timeline(issue) do
    with {:ok, {owner, repo}} <- Access.parse_repo(),
         {:ok, token} <- Access.require_token() do
      request = fn req -> Access.default_request_fun(Map.put(req, :caller, @caller)) end

      case Timeline.fetch(request, token, owner, repo, issue, []) do
        {:ok, events, etag, single_page?, size, pages} ->
          TimelineCache.put(owner, repo, issue.id, etag, events, single_page?, size, pages)
          {:ok, events}

        {:reused, events} ->
          {:ok, events}

        {:error, _reason} = error ->
          error
      end
    end
  end

  defp refresh(issue) do
    case Issues.fetch_issue_raw_conditional(issue.id, revalidate: true, caller: @caller) do
      {:ok, %{"state" => "open", "labels" => labels} = raw, _source} when is_list(labels) ->
        current = if Map.has_key?(raw, "pull_request"), do: [], else: Enum.map(labels, &String.downcase(&1["name"] || ""))
        {:ok, %{issue | labels: current}}

      {:ok, _closed, _source} ->
        {:ok, %{issue | labels: []}}

      {:error, _reason} = error ->
        error
    end
  end

  defp author do
    case Config.daemon_account() do
      account when is_binary(account) -> {:ok, account}
      nil -> authenticated_pat_user()
    end
  end

  # PAT-only installations can omit github.bot_account. /user establishes
  # the write identity with the same primary credential used for issue comments.
  defp authenticated_pat_user do
    with {:ok, token} <- Access.require_token() do
      key = {__MODULE__, :pat_user}
      digest = :crypto.hash(:sha256, token)

      case Process.get(key) do
        {^digest, login} -> {:ok, login}
        _uncached -> fetch_pat_user(key, digest, token)
      end
    end
  end

  defp fetch_pat_user(key, digest, token) do
    request = fn req -> Access.default_request_fun(Map.put(req, :github_intent, :label_applier)) end

    case Access.fetch_json_map(request, token, Access.base_url() <> "/user", caller: @caller) do
      {:ok, %{"login" => login}} when is_binary(login) and login != "" ->
        Process.put(key, {digest, login})
        {:ok, login}

      _unavailable ->
        {:error, :operator_hold_notice_author_unavailable}
    end
  end

  defp read_comments(id) do
    request = fn req -> Access.default_request_fun(Map.put(req, :caller, @caller)) end

    with {:ok, comments, _etag} <- Comments.fetch_issue_comments_conditional(id, request_fun: request) do
      {:ok, Enum.map(comments, &strip_author_marker/1)}
    end
  end

  defp strip_author_marker(%{"body" => body} = comment) when is_binary(body) do
    stripped = body |> String.trim_trailing() |> String.replace_suffix("\n\n" <> AgentMarker.marker(), "")
    %{comment | "body" => stripped}
  end

  defp strip_author_marker(comment), do: comment
end
