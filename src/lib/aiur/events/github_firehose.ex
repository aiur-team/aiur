defmodule Aiur.Events.GithubFirehose do
  @moduledoc """
  Polls GitHub `/repos/{owner}/{repo}/events` and translates each
  relevant event into an `Aiur.Events.publish/3` call.

  The orchestrator calls `poll/2` inside `:run_poll_cycle` with the
  cached ETag; this module returns the updated ETag for the next call.
  GitHub honors `If-None-Match`, so steady-state polling is cheap
  (304 No Content + rate-limit-free).

  ## What we publish

  The firehose is intentionally narrow. Ticket branch pushes come from
  `Aiur.Events.LsRemoteTicker`, and comments come from
  `Aiur.Events.GithubCommentsPoller`.

  | GitHub event type | Published topic                                   |
  |-------------------|---------------------------------------------------|
  | `PushEvent` (default branch)            | `system.<branch>.branch.push` |
  | `PullRequestEvent action=opened`        | `ticket.<id>.pr.opened`   |
  | `PullRequestEvent action=closed merged` | `ticket.<id>.pr.merged`   |
  | `PullRequestEvent action=closed merged=false` | `ticket.<id>.pr.closed_unmerged` |
  | `PullRequestEvent action=reopened`      | `ticket.<id>.pr.reopened` |

  Other event types are dropped silently. v1 keeps the surface narrow;
  add new types here as the brainstorm/use-cases call for them.

  ## What we DON'T do here

  - **Contamination filter** — Publisher handles it (`issue_number` opt
    is passed; tracked_fn drops the rest).
  - **CODEOWNERS filter** — applied at the sanitization layer
    downstream of Publisher (U15-U17, separate units).
  """

  require Logger

  alias Aiur.{Boot, RecentMerge, RecentMergeStore, RunTelemetry}
  alias Aiur.Events
  alias Aiur.Events.GithubFirehose.PullRequest
  alias Aiur.Events.{GithubKeys, Sanitizer}
  alias Aiur.GitHub.Client
  alias Aiur.GitHub.PullRequests
  alias Aiur.Signal
  alias Aiur.StartTrigger.ProgressStore
  alias Aiur.TicketBranch

  @repo_events_per_page 30

  # Upper guard for the backfill page walk, not a steady-state cap. GitHub's
  # repository-events endpoint serves at most 300 events (10 pages at the
  # 30-per-page we fetch), so this is the size of the entire stream GitHub
  # will ever return for the window. A normally-polling daemon never reaches
  # it: the backfill pages until the previous tick's watermark is found or a
  # page comes back not full, and the watermark is the newest event observed
  # one tick ago, so it is always a handful of pages deep. Reaching the bound
  # with the watermark still missing means the watermark was evicted from
  # GitHub's 300-event window — events beyond it are genuinely lost — which is
  # reported as a partial window (`partial_window?: true`) so the metric and
  # the sustained-truncation alert can surface it instead of dropping silently
  # (#2354).
  @events_window_pages 10

  @doc false
  @spec repo_events_per_page() :: pos_integer()
  def repo_events_per_page, do: @repo_events_per_page

  @doc false
  @spec events_window_pages() :: pos_integer()
  def events_window_pages, do: @events_window_pages

  @doc """
  Polls one tick. Returns `{:ok, %{etag: ...}}` regardless of whether
  events fired — the etag is captured for the next call. On API failure
  (transport, 5xx, rate limit) returns `{:error, reason}`; the caller
  should preserve the previous etag. A local recent-merge persistence failure
  returns its reason plus the successful response cursor so the caller can
  bound retries without refetching the same published event forever.

  Successful polls report the window they read: `pages_fetched` is how many
  event pages this tick required, and `partial_window?` is true only when the
  backfill hit `@events_window_pages` without finding the previous tick's
  watermark — the one case where events were truncated and are lost. In steady
  state the watermark is always reached first, so `partial_window?: false` is
  the normal answer even on a stream active enough that a fixed 5-page cap
  used to truncate it every tick (#2354).

  Options:
    * `:etag` — previously-captured ETag for `If-None-Match`
    * `:last_event_id` — newest GitHub event id observed on the previous poll
    * `:request_fun` — passed through to `Client.fetch_repo_events/1`
      (test injection)
    * `:repo` — `"owner/repo"` string used for `dedup_key`
    * `:telemetry_writer` — overrides the telemetry writer for pre-boot PR
      lifecycle anchors (test injection)
  """
  @spec poll(keyword()) :: {:ok, map()} | {:error, term()}
  def poll(opts \\ []) do
    last_event_id = Keyword.get(opts, :last_event_id)

    client_opts =
      [etag: Keyword.get(opts, :etag), page: 1, per_page: @repo_events_per_page]
      |> maybe_put(:token, Keyword.get(opts, :token))
      |> maybe_put(:request_fun, Keyword.get(opts, :request_fun))

    case Client.fetch_repo_events(client_opts) do
      {:ok, {:not_modified, etag, poll_interval}} ->
        # A 304 is one actual HTTP read (the If-None-Match revalidation GitHub
        # does not bill), so the per-tick window metric must count it as page 1
        # of an empty, complete window — not 0 pages, which would under-report
        # the poller's cheapest and most common tick (#2354).
        {:ok,
         %{
           etag: etag,
           last_event_id: last_event_id,
           count: 0,
           poll_interval: poll_interval,
           pages_fetched: 1,
           partial_window?: false,
           recent_merge_persistence: :not_attempted
         }}

      {:ok, {:events, events, etag, poll_interval}} ->
        process_event_response(events, etag, poll_interval, last_event_id, opts)

      {:error, reason} ->
        Logger.warning("GithubFirehose poll failed: #{inspect(reason)}")
        {:error, reason}
    end
  end

  defp process_event_response(events, etag, poll_interval, last_event_id, opts) do
    with {:ok, %{pages: pages, partial?: partial?}} <-
           fetch_backfill_pages(events, last_event_id, opts) do
      pending_events = pages |> events_since_watermark(last_event_id)
      processed = process_events(pending_events, opts, last_event_id)
      pages_fetched = length(pages)

      result = %{
        etag: etag,
        last_event_id: newest_event_id(events) || last_event_id,
        count: processed.count,
        poll_interval: poll_interval,
        pages_fetched: pages_fetched,
        partial_window?: partial?
      }

      finish_event_response(processed, result, partial?, pages_fetched, opts)
    end
  end

  defp finish_event_response(
         %{persistence_errors: []} = processed,
         result,
         partial?,
         pages_fetched,
         opts
       ) do
    mark_reconciliation(partial?, pages_fetched, opts)
    status = if processed.persistence_attempted?, do: :ok, else: :not_attempted
    {:ok, Map.put(result, :recent_merge_persistence, status)}
  end

  defp finish_event_response(
         %{persistence_errors: [reason | _]},
         result,
         _partial?,
         _pages_fetched,
         _opts
       ) do
    {:error, {:recent_merge_persistence, reason, result}}
  end

  defp fetch_backfill_pages(first_page, last_event_id, opts) do
    if saturated_page?(first_page) and watermark_missing?(first_page, last_event_id) do
      fetch_backfill_pages([first_page], 2, last_event_id, opts)
    else
      {:ok, %{pages: [first_page], partial?: false}}
    end
  end

  defp fetch_backfill_pages(pages, page, last_event_id, opts) when page <= @events_window_pages do
    client_opts =
      [page: page, per_page: @repo_events_per_page]
      |> maybe_put(:request_fun, Keyword.get(opts, :request_fun))

    case Client.fetch_repo_events(client_opts) do
      {:ok, {:events, events, _etag, _poll_interval}} ->
        pages = [events | pages]

        if saturated_page?(events) and watermark_missing?(events, last_event_id) do
          fetch_backfill_pages(pages, page + 1, last_event_id, opts)
        else
          {:ok, %{pages: Enum.reverse(pages), partial?: false}}
        end

      {:ok, {:not_modified, _etag, _poll_interval}} ->
        {:ok, %{pages: Enum.reverse(pages), partial?: false}}

      {:error, reason} ->
        Logger.warning("GithubFirehose backfill page=#{page} failed: #{inspect(reason)}")
        {:error, reason}
    end
  end

  defp fetch_backfill_pages(pages, _page, _last_event_id, _opts) do
    {:ok, %{pages: Enum.reverse(pages), partial?: true}}
  end

  defp saturated_page?(events), do: length(events) >= @repo_events_per_page

  defp event_id_present?(events, event_id) when is_binary(event_id) do
    Enum.any?(events, &(Map.get(&1, "id") == event_id))
  end

  defp event_id_present?(_events, _event_id), do: false

  defp watermark_missing?(_events, nil), do: true
  defp watermark_missing?(events, event_id), do: not event_id_present?(events, event_id)

  defp events_since_watermark(pages, nil), do: Enum.flat_map(pages, & &1)

  defp events_since_watermark(pages, last_event_id) do
    pages
    |> Enum.flat_map(& &1)
    |> Enum.take_while(&(Map.get(&1, "id") != last_event_id))
  end

  defp newest_event_id([%{"id" => id} | _]) when is_binary(id), do: id
  defp newest_event_id(_events), do: nil

  defp process_events(events, opts, fallback_event_id) do
    events
    |> Enum.reverse()
    |> Enum.reduce_while(
      %{count: 0, persistence_errors: [], persistence_attempted?: false, last_processed_id: fallback_event_id},
      fn original_event, acc ->
        event = enrich_merged_event(original_event, opts)
        persistence_result = persist_recent_merge(event, opts)
        publish_result = publish_one(event, opts)
        event_id = Map.get(original_event, "id")

        next = %{
          count: acc.count + if(match?({:ok, _, _}, publish_result), do: 1, else: 0),
          persistence_errors: maybe_add_persistence_error(acc.persistence_errors, persistence_result),
          persistence_attempted?: acc.persistence_attempted? or persistence_attempted?(persistence_result),
          last_processed_id: event_id || acc.last_processed_id
        }

        {:cont, next}
      end
    )
  end

  defp enrich_merged_event(%{"type" => "PullRequestEvent", "payload" => %{"pull_request" => %{"number" => number} = pr} = payload} = event, opts)
       when is_integer(number) do
    if merged_pull_request_event?(Map.get(payload, "action"), Map.get(pr, "merged")) and
         not Map.has_key?(pr, "commit_messages") do
      fetch_opts = Keyword.take(opts, [:request_fun, :token]) |> Keyword.put(:head_sha, get_in(pr, ["head", "sha"]))

      case PullRequests.fetch_pull_request_commits(number, fetch_opts) do
        {:ok, messages} ->
          put_in(event, ["payload", "pull_request", "commit_messages"], messages)

        {:error, :pull_request_commit_list_too_large} ->
          Logger.warning("GithubFirehose commit list too large pr=#{number}; using available merge identity")

          event
          |> put_in(["payload", "pull_request", "commit_messages_unavailable"], true)
          |> put_in(["payload", "pull_request", "commit_messages_permanent"], true)

        {:error, reason} ->
          Logger.warning("GithubFirehose commit messages unavailable pr=#{number}: #{inspect(reason)}")
          put_in(event, ["payload", "pull_request", "commit_messages_unavailable"], true)
      end
    else
      event
    end
  end

  defp enrich_merged_event(event, _opts), do: event

  defp persist_recent_merge(event, opts) do
    if commit_evidence_unavailable_without_body_closing?(event) and is_nil(TicketBranch.ticket_id(get_in(event, ["payload", "pull_request", "head", "ref"]))) do
      Logger.warning("GithubFirehose merge attribution unavailable; preserving event without ticket identity")
      :unclassified
    else
      event
      |> RecentMerge.from_github_event(recent_merge_options(event, opts))
      |> persist_recent_merge_result(event, opts)
    end
  end

  defp commit_evidence_unavailable_without_body_closing?(event) do
    pr = get_in(event, ["payload", "pull_request"])

    is_map(pr) and Map.get(pr, "commit_messages_unavailable") == true and
      RecentMerge.closing_issue_identifiers_in_body(Map.get(pr, "body"), get_in(event, ["repo", "name"])) == []
  end

  defp recent_merge_options(event, opts) do
    [
      live?: not GithubKeys.pre_boot_event?(event, opts),
      run_id: Keyword.get(opts, :run_id, Boot.run_id()),
      now: Keyword.get(opts, :now, DateTime.utc_now()),
      repo: Keyword.get(opts, :repo)
    ]
  end

  defp persist_recent_merge_result(:not_merge, _event, _opts), do: :not_merge

  defp persist_recent_merge_result({:ok, merge}, event, opts) do
    if merge.ticket_id && get_in(event, ["payload", "pull_request", "head", "repo", "full_name"]) == merge.repository,
      do: ProgressStore.record(merge.ticket_id, %{pr_number: merge.number, stage: :pr_merged, merged_at: DateTime.to_iso8601(merge.merged_at), source: :merge, repo: merge.repository})

    call_recent_merge_store(merge, opts)
  end

  defp persist_recent_merge_result({:error, reason}, _event, _opts) do
    Logger.warning("GithubFirehose recent merge skipped: #{inspect(reason)}")
    {:malformed, reason}
  end

  defp call_recent_merge_store(merge, opts) do
    case Keyword.get(opts, :recent_merge_fun) do
      fun when is_function(fun, 1) -> fun.(merge)
      _ -> RecentMergeStore.upsert(merge)
    end
  rescue
    error -> {:error, {:store_exception, Exception.message(error)}}
  catch
    :exit, reason -> {:error, {:store_exit, reason}}
  end

  defp maybe_add_persistence_error(errors, {:error, reason}), do: errors ++ [reason]
  defp maybe_add_persistence_error(errors, _result), do: errors

  defp persistence_attempted?({:ok, _result}), do: true
  defp persistence_attempted?({:error, _reason}), do: true
  defp persistence_attempted?(_result), do: false

  defp mark_reconciliation(partial?, pages_fetched, opts) do
    case Keyword.get(opts, :recent_merge_reconciliation_fun) do
      fun when is_function(fun, 2) -> fun.(partial?, pages_fetched)
      _ -> RecentMergeStore.mark_reconciliation(partial?, pages_fetched)
    end
  rescue
    error ->
      Logger.warning("GithubFirehose reconciliation status failed: #{Exception.message(error)}")
  catch
    :exit, reason ->
      Logger.warning("GithubFirehose reconciliation status exited: #{inspect(reason)}")
  end

  defp maybe_put(opts, _key, nil), do: opts
  defp maybe_put(opts, key, value), do: Keyword.put(opts, key, value)

  defp publish_one(event, opts) do
    # The GitHub Events API surfaces the same historical events for
    # ~24h. On Executor restart the dedup ETS table is empty, so
    # every PR-opened / push that happened before this boot would
    # fire as a fresh event and confuse blockee subscribers (e.g.
    # 101 reacts to a #100 push that already happened last run).
    # Drop anything older than the Executor’s boot wall-clock minus
    # a small jitter window. Real-time events created after boot
    # always pass through. Tests inject `boot_time:` directly.
    if GithubKeys.pre_boot_event?(event, opts) do
      record_pre_boot_lifecycle_anchor(event, opts)
      :pre_boot_drop
    else
      do_publish_one(event, opts)
    end
  end

  # Startup reconciliation deliberately does not replay external events through
  # Exchange: an old PR open must not wake agents again after an Executor
  # restart. PR lifecycle facts are different, though. The dashboard's durable
  # telemetry is the only source for its completion KPIs, and omitting a merge
  # seen during that reconciliation makes a completed ticket indistinguishable
  # from one that never opened a PR. Record just the body-free lifecycle anchor
  # directly, leaving the Exchange replay boundary unchanged.
  defp record_pre_boot_lifecycle_anchor(event, opts) do
    with {topic, payload, _publish_opts} <- translate(event, opts),
         true <- String.starts_with?(topic, "ticket."),
         %{event: lifecycle_event, timestamp: timestamp} <- lifecycle_anchor(topic, payload) do
      telemetry_opts =
        [timestamp: timestamp]
        |> maybe_put(:writer, Keyword.get(opts, :telemetry_writer))

      _ = RunTelemetry.record(:lifecycle, lifecycle_event, telemetry_opts)
    else
      _other -> :ok
    end
  rescue
    _error -> :ok
  catch
    _kind, _reason -> :ok
  end

  defp lifecycle_anchor(topic, payload) do
    # This is historical reconciliation evidence, not activity from the
    # daemon boot performing the poll. Mark it so current-session analytics
    # cannot count an older merge as work completed in this run.
    event = Map.merge(payload, %{topic: topic, source: :github_reconciliation})

    case Signal.external_anchor(event) do
      {:ok, attributes, timestamp} -> %{event: attributes, timestamp: timestamp}
      :skip -> nil
    end
  end

  defp do_publish_one(event, opts) do
    case translate(event, opts) do
      nil ->
        :ignored

      {topic, payload, publish_opts} ->
        sanitized = Sanitizer.github_payload(payload, Keyword.get(publish_opts, :actor))
        Events.publish(topic, sanitized, publish_opts)
    end
  rescue
    error ->
      Logger.warning("GithubFirehose publish failed: #{Exception.message(error)}")
      :ignored
  end

  # ---------------------------------------------------------------------------
  # GitHub event → topic translation
  # ---------------------------------------------------------------------------

  defp translate(%{"type" => "PushEvent"} = event, opts) do
    ref = get_in(event, ["payload", "ref"])
    sha = get_in(event, ["payload", "head"])
    actor = get_in(event, ["actor", "login"])
    repo_name = get_in(event, ["repo", "name"]) || Keyword.get(opts, :repo)

    case GithubKeys.ref_to_topic(ref) do
      {:system, topic} ->
        payload = %{
          ref: ref,
          sha: sha,
          actor: actor,
          commits: get_in(event, ["payload", "commits"]) || [],
          repo: repo_name
        }

        {topic, payload, actor: actor}

      _ ->
        nil
    end
  end

  defp translate(%{"type" => "PullRequestEvent"} = event, opts),
    do: PullRequest.translate(event, opts)

  defp translate(_event, _opts), do: nil

  defp merged_pull_request_event?("merged", _merged), do: true
  defp merged_pull_request_event?("closed", true), do: true
  defp merged_pull_request_event?(_action, _merged), do: false
end
