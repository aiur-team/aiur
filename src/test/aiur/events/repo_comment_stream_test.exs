defmodule Aiur.Events.RepoCommentStreamTest do
  use Aiur.TestSupport

  import Aiur.GitHub.ClientTestSupport, only: [setup_client: 0]

  alias Aiur.Events.{Exchange, GithubCommentsPoller}
  alias Aiur.GitHub.{Client, Listeners, ResourceStore}
  alias Aiur.GitHub.Listeners.Comments

  setup do
    setup_client()
    root = Aiur.TestSupport.tmp_root!("repo-comment-cursor")
    on_exit(fn -> Aiur.TestCleanup.rm_rf!(root) end)
    now = System.system_time(:second)
    [poll_opts: [repo: "owner/repo", repo_comment_stream: true, repo_comment_state_dir: root, repo_comment_now: now, boot_time: now], now: now]
  end

  test "normal reconciliation reads each repository stream once per minute regardless of ticket count", %{poll_opts: opts, now: now} do
    parent = self()

    request = fn %{url: url} = call ->
      %URI{path: path, query: query} = URI.parse(url)
      assert path in ["/repos/owner/repo/issues/comments", "/repos/owner/repo/pulls/comments"]
      assert %{"sort" => "updated", "direction" => "asc", "per_page" => "100", "since" => _since} = URI.decode_query(query)
      send(parent, {:stream, path, call[:etag]})
      if call[:etag], do: {:ok, %{status: 304}}, else: {:ok, %{status: 200, body: [], headers: [{"etag", "stable"}]}}
    end

    poll = fn targets, at ->
      opts = Keyword.merge(opts, request_fun: request, repo_comment_now: at, open_pull_requests_by_target: Map.new(targets, &{to_string(&1), nil}))
      assert {:ok, %{errors: []}} = GithubCommentsPoller.poll(targets, opts)
    end

    poll.(Enum.to_list(1..25), now)
    assert_received {:stream, "/repos/owner/repo/issues/comments", nil}
    assert_received {:stream, "/repos/owner/repo/pulls/comments", nil}
    poll.(Enum.to_list(1..50), now + 59)
    refute_received {:stream, _, _}
    poll.([], now + 60)
    assert_received {:stream, "/repos/owner/repo/issues/comments", "stable"}
    assert_received {:stream, "/repos/owner/repo/pulls/comments", "stable"}
    refute_received {:stream, _, _}
  end

  test "the persisted cursor resumes after a new boot and an edit to a processed comment wakes again", %{poll_opts: opts, now: now} do
    parent = self()
    :ok = Exchange.subscribe("ticket.57.issue.commented")
    created = timestamp(now - 20)
    original = comment(1057, created, "first comment")

    first_request = fn %{url: url} ->
      if URI.parse(url).path =~ "/issues/comments", do: response([original]), else: response([])
    end

    assert {:ok, %{count: 1, errors: []}} = GithubCommentsPoller.poll([], Keyword.put(opts, :request_fun, first_request))
    assert_receive {:event, %{message: "first comment"}}, 1_000

    edited = %{original | "updated_at" => timestamp(now + 15), "body" => "edited comment"}
    missed = comment(1058, timestamp(now + 30), "comment during downtime")

    restart_request = fn %{url: url} = call ->
      %URI{path: path, query: query} = URI.parse(url)

      if path =~ "/issues/comments" do
        send(parent, {:restart_cutoff, URI.decode_query(query)["since"], call[:etag]})
        response([edited, missed])
      else
        response([])
      end
    end

    restarted = Keyword.merge(opts, request_fun: restart_request, repo_comment_now: now + 600, boot_time: now + 600)
    assert {:ok, %{count: 2, errors: []}} = GithubCommentsPoller.poll([], restarted)
    assert_received {:restart_cutoff, since, nil}
    assert since == timestamp(now - 140)
    assert_receive {:event, %{message: "edited comment"}}, 1_000
    assert_receive {:event, %{message: "comment during downtime"}}, 1_000
  end

  test "ascending streams fetch a second page after a full page and discard its first-page validator" do
    parent = self()
    next = "https://api.github.com/repos/owner/repo/issues/comments?page=2"
    headers = [{"link", ~s(<#{next}>; rel="next")}, {"etag", "page-one"}]
    comments = Enum.map(1..100, &%{"id" => &1})

    request = fn %{url: url} ->
      if url == next do
        send(parent, :second_page)
        response([%{"id" => 101}])
      else
        {:ok, %{status: 200, body: comments, headers: headers}}
      end
    end

    assert {:ok, rows, nil} = Client.fetch_recent_repo_issue_comments_conditional(direction: "asc", request_fun: request)
    assert %{"id" => 101} = List.last(rows)
    assert length(rows) == 101
    assert_received :second_page
  end

  test "the five-page budget checkpoints the newest comment and resumes on the next tick", %{poll_opts: opts, now: now} do
    parent = self()
    :ok = Exchange.subscribe("ticket.57.issue.commented")
    path = "/repos/owner/repo/issues/comments"
    fifth = comment(1505, timestamp(now + 150), "last comment in first sweep")
    sixth = comment(1506, timestamp(now + 180), "first comment in next sweep")

    request = fn %{url: url} ->
      case URI.parse(url) do
        %URI{path: ^path, query: query} ->
          params = URI.decode_query(query)
          page = String.to_integer(Map.get(params, "page", "1"))
          send(parent, {:issue_page, page, params["since"]})

          case page do
            6 ->
              response([sixth])

            page ->
              body = if page == 5, do: List.duplicate(%{}, 99) ++ [fifth], else: List.duplicate(%{}, 100)
              next = "https://api.github.com#{path}?#{URI.encode_query(Map.put(params, "page", page + 1))}"
              {:ok, %{status: 200, body: body, headers: [{"link", ~s(<#{next}>; rel="next")}]}}
          end

        %URI{path: "/repos/owner/repo/pulls/comments"} ->
          response([])
      end
    end

    assert {:ok, %{count: 1, errors: []}} = GithubCommentsPoller.poll([], Keyword.put(opts, :request_fun, request))
    assert_receive {:event, %{message: "last comment in first sweep"}}, 1_000
    for page <- 1..5, do: assert_received({:issue_page, ^page, _since})
    refute_received {:issue_page, 6, _since}

    next_request = fn %{url: url} ->
      case URI.parse(url) do
        %URI{path: ^path, query: query} ->
          assert URI.decode_query(query)["since"] == timestamp(now + 30)
          response([fifth, sixth])

        %URI{path: "/repos/owner/repo/pulls/comments"} ->
          response([])
      end
    end

    opts = Keyword.merge(opts, request_fun: next_request, repo_comment_now: now + 60)
    assert {:ok, %{count: 1, errors: []}} = GithubCommentsPoller.poll([], opts)
    assert_receive {:event, %{message: "first comment in next sweep"}}, 1_000
    refute_received {:event, %{message: "last comment in first sweep"}}
  end

  test "the listener schedules the repository streams independently of a tracker tick", %{poll_opts: opts} do
    listener = start_supervised!({Comments, []})
    parent = self()

    request = fn %{url: url} ->
      send(parent, {:stream_request, URI.parse(url).path})
      response([])
    end

    input = Listeners.comment_input(%{running_targets: [], running_titles: %{}, ownership_key: nil, next_github_delay_ms: 0})
    opts = Keyword.merge(opts, server: listener, recipient: parent, request_fun: request, skip_repo_comment_stream: true)
    Listeners.reconcile_hint(%{kind: :ignored}, input, opts)

    assert_receive {:stream_request, "/repos/owner/repo/issues/comments"}, 1_000
    assert_receive {:stream_request, "/repos/owner/repo/pulls/comments"}, 1_000
    assert_receive {:github_listener_outcome, :comments, %{connectivity: [:success]}}, 1_000
    refute_received {:stream_request, _}
  end

  test "an updated inline comment wakes again after its thread was already processed", %{poll_opts: opts, now: now} do
    id = System.unique_integer([:positive])
    listing_key = ResourceStore.key_for_repo(:branch_pull_request_listing_all, "owner/repo", "open:1")
    thread_key = ResourceStore.key_for_repo(:pr_review_comment_thread, "owner/repo", id)
    on_exit(fn -> Enum.each([listing_key, thread_key], &ResourceStore.forget/1) end)
    ResourceStore.forget(listing_key)
    :ok = ResourceStore.put_resource(thread_key, "thread-8534-#{id}")
    :ok = Exchange.subscribe("ticket.57.pr.review_comment")

    original = comment(id, timestamp(now - 30), "inline comment") |> Map.put("pull_request_url", "https://api.github.com/repos/owner/repo/pulls/90")
    edited = %{original | "updated_at" => timestamp(now + 5), "body" => "edited inline comment"}
    pull = %{"number" => 90, "head" => %{"ref" => "aiur/57"}}

    request = fn comment ->
      fn %{url: url} ->
        case URI.parse(url).path do
          "/repos/owner/repo/issues/comments" -> response([])
          "/repos/owner/repo/pulls/comments" -> response([comment])
          "/repos/owner/repo/pulls" -> response([pull])
        end
      end
    end

    assert {:ok, %{count: 1, errors: []}} = GithubCommentsPoller.poll([], Keyword.put(opts, :request_fun, request.(original)))
    assert_receive {:event, %{message: "inline comment"}}, 1_000
    assert {:ok, %{count: 1, errors: []}} = GithubCommentsPoller.poll([], Keyword.merge(opts, request_fun: request.(edited), repo_comment_now: now + 60))
    assert_receive {:event, %{message: "edited inline comment"}}, 1_000
  end

  defp response(comments), do: {:ok, %{status: 200, body: comments, headers: [{"etag", "stream-etag"}]}}

  defp comment(id, timestamp, body) do
    %{
      "id" => id,
      "issue_url" => "https://api.github.com/repos/owner/repo/issues/57",
      "html_url" => "https://github.com/owner/repo/issues/57#issuecomment-#{id}",
      "created_at" => timestamp,
      "updated_at" => timestamp,
      "body" => body,
      "user" => %{"login" => "its-everdred"}
    }
  end

  defp timestamp(unix), do: unix |> DateTime.from_unix!() |> DateTime.to_iso8601()
end
