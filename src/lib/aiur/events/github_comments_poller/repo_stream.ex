defmodule Aiur.Events.GithubCommentsPoller.RepoStream do
  @moduledoc "Repository comment reconciliation with durable, representation-scoped cursors."

  alias Aiur.Events.{CommentFilter, GithubKeys}
  alias Aiur.Events.GithubCommentsPoller.{Publish, Validators}
  alias Aiur.Events.GithubWebhook.Identity
  alias Aiur.GitHub.{Access, Client, Config}
  alias Aiur.GitHub.Listeners.CommandScan.Scan

  @interval_seconds 60
  @overlap_seconds 120

  @spec poll(String.t(), keyword()) :: {non_neg_integer(), [term()]}
  def poll(repo, opts) when is_binary(repo) do
    case state_dir(opts) do
      {:ok, dir} -> poll_repository(repo, dir, opts)
      {:error, reason} -> {0, [{:cursor, reason}]}
    end
  end

  def poll(_repo, _opts), do: {0, [{:cursor, :missing_repository}]}

  defp poll_repository(repo, dir, opts) do
    repo_key = :crypto.hash(:sha256, String.downcase(repo)) |> Base.encode16(case: :lower)

    Enum.reduce([:issue, :review], {0, []}, fn kind, {count, errors} ->
      path = Path.join(dir, "github-comment-cursor-#{repo_key}-#{kind}.json")

      case poll_stream(kind, repo, path, opts) do
        {:ok, published} -> {count + published, errors}
        {:error, reason} -> {count, [{kind, reason} | errors]}
      end
    end)
  end

  defp state_dir(opts) do
    case Keyword.fetch(opts, :repo_comment_state_dir) do
      {:ok, dir} -> {:ok, dir}
      :error -> Aiur.Project.state_dir()
    end
  end

  defp poll_stream(kind, repo, path, opts) do
    now = Keyword.get(opts, :repo_comment_now, System.system_time(:second))

    with {:ok, cursor} <- load(path),
         true <- due?(cursor, now),
         cursor = Map.put_new(cursor, "watermark", GithubKeys.boot_cutoff_iso8601(opts)),
         {:ok, since} <- overlap_since(cursor["watermark"]),
         :ok <- save(path, Map.put(cursor, "polled_at", now)) do
      etag = if since == cursor["since"], do: cursor["etag"]
      fetch_opts = Keyword.merge(opts, since: since, etag: etag, direction: "asc")
      consume(fetch(kind, fetch_opts), %{kind: kind, repo: repo, path: path, opts: opts, since: since, cursor: cursor, now: now})
    else
      false -> {:ok, 0}
      {:error, _} = error -> error
    end
  end

  defp due?(%{"polled_at" => previous}, now) when is_integer(previous) and previous <= now, do: now - previous >= @interval_seconds
  defp due?(_cursor, _now), do: true

  defp overlap_since(timestamp) do
    with {:ok, time, _offset} <- DateTime.from_iso8601(timestamp) do
      {:ok, time |> DateTime.add(-@overlap_seconds, :second) |> DateTime.to_iso8601()}
    end
  end

  defp fetch(:issue, opts), do: Client.fetch_recent_repo_issue_comments_conditional(opts)
  defp fetch(:review, opts), do: Client.fetch_recent_repo_review_comments_conditional(opts)

  defp consume({:ok, comments, etag}, %{kind: kind, repo: repo, opts: opts} = context) do
    with {:ok, pulls} <- pull_requests(kind, comments, opts),
         {:ok, count} <- publish_all(kind, comments, pulls, repo),
         :ok <- publish_commands(comments, repo, opts),
         :ok <- checkpoint(context, comments, etag) do
      {:ok, count}
    end
  end

  defp consume({:not_modified, _etag}, _context), do: {:ok, 0}
  defp consume({:error, _reason} = error, _context), do: error

  defp checkpoint(context, comments, etag) do
    previous = context.cursor["watermark"]
    newest = comments |> Validators.newest_comment_datetime() |> then(&if(&1, do: DateTime.to_iso8601(&1)))
    watermark = max(previous, newest || previous)
    save(context.path, %{"polled_at" => context.now, "watermark" => watermark, "since" => context.since, "etag" => etag})
  end

  defp pull_requests(kind, comments, opts) do
    if Enum.any?(comments, &pr_comment?(kind, &1)) do
      with {:ok, prs} <- Client.fetch_open_pull_request_listing_stored(opts, {:max_age_ms, 30_000}, "repo_comment_pr_identity"),
           do: {:ok, mark_watched(prs, opts)}
    else
      {:ok, %{}}
    end
  end

  defp mark_watched(prs, opts) do
    known = Keyword.get(opts, :open_pull_requests_by_target, %{})
    watch_label = if Config.pr_watch_enabled?(), do: Config.watch_label()

    Map.new(prs, fn %{"number" => number} = pr ->
      watched = match?(%{"number" => ^number}, Map.get(known, to_string(number))) or watch_label?(pr, watch_label)
      {number, Map.put(pr, "watched", watched)}
    end)
  end

  defp watch_label?(_pr, nil), do: false
  defp watch_label?(pr, label), do: Enum.any?(pr["labels"] || [], &(&1["name"] == label))

  defp publish_all(kind, comments, pulls, repo) do
    Enum.reduce_while(comments, {:ok, 0}, fn comment, {:ok, count} ->
      case publish(kind, comment, pulls, repo) do
        {:ok, _, _} -> {:cont, {:ok, count + 1}}
        result when result in [:filtered, :deduped] -> {:cont, {:ok, count}}
        error -> {:halt, {:error, {:comment_publish, error}}}
      end
    end)
  end

  defp publish(kind, comment, pulls, repo) do
    case comment_number(kind, comment) do
      nil -> :filtered
      number -> route(kind, comment, number, Map.get(pulls, number), repo)
    end
  end

  defp route(:issue, comment, number, pr, repo) do
    if pr_comment?(:issue, comment) do
      publish_pr(:issue, comment, number, pr, repo)
    else
      target = Integer.to_string(number)
      if CommentFilter.agent_workpad?(comment), do: Publish.publish_workpad_progress(target, comment, repo), else: Publish.publish_issue_comment(target, comment, repo)
    end
  end

  defp route(:review, comment, number, pr, repo), do: publish_pr(:review, comment, number, pr, repo)

  defp publish_pr(_kind, _comment, _number, nil, _repo), do: :filtered

  defp publish_pr(kind, comment, number, pr, repo) do
    target = Identity.ticket_from_head_ref(pr) || Identity.ticket_from_pr_body(pr["body"]) || if(pr["watched"], do: Integer.to_string(number))

    case {kind, target} do
      {_, nil} -> :filtered
      {:issue, target} -> if CommentFilter.agent_workpad?(comment), do: :filtered, else: Publish.publish_pr_issue_comment(target, number, comment, repo, %{})
      {:review, target} -> Publish.publish_pr_review_comment(target, number, with_thread_id(comment, repo), repo, %{})
    end
  end

  defp with_thread_id(comment, repo) do
    key = Access.key_for_repo(:pr_review_comment_thread, repo, comment["id"])

    case Access.fetch_resource(key) do
      {:ok, %{data: id}} when is_binary(id) -> Map.put(comment, "review_thread_id", id)
      _ -> comment
    end
  end

  defp pr_comment?(:review, _comment), do: true
  defp pr_comment?(:issue, comment), do: String.contains?(comment["html_url"] || "", "/pull/")

  defp comment_number(:issue, comment), do: url_number(comment["issue_url"])
  defp comment_number(:review, comment), do: url_number(comment["pull_request_url"])

  defp url_number(url) when is_binary(url), do: url |> String.split("/") |> List.last() |> Publish.parse_integer()
  defp url_number(_url), do: nil

  defp publish_commands(comments, repo, opts) do
    if Config.pr_watch_enabled?(), do: Scan.publish_repo_comments(comments, repo, opts)
    :ok
  end

  defp load(path) do
    case File.read(path) do
      {:ok, body} ->
        case Jason.decode(body) do
          {:ok, cursor} when is_map(cursor) -> {:ok, cursor}
          _ -> {:error, :invalid_comment_cursor}
        end

      {:error, :enoent} ->
        {:ok, %{}}

      {:error, _} = error ->
        error
    end
  end

  defp save(path, cursor) do
    temporary = path <> ".#{System.unique_integer([:positive])}.tmp"

    try do
      with :ok <- File.mkdir_p(Path.dirname(path)), :ok <- File.write(temporary, Jason.encode!(cursor), [:sync]) do
        File.rename(temporary, path)
      end
    after
      File.rm(temporary)
    end
  end
end
