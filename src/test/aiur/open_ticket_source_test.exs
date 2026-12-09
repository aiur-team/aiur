defmodule Aiur.OpenTicketSourceTest do
  use Aiur.TestSupport

  alias Aiur.ExecutorSweep.SnapshotCache
  alias Aiur.GitHub.{RequestOrigin, ResourceStore}
  alias Aiur.OpenTicketSource
  alias Aiur.OpenTicketSource.Snapshot

  @owner "owner"
  @repo "repo"

  setup do
    ensure_resource_store!()
    ensure_pubsub!()
    :ok
  end

  describe "refresh_sync/1" do
    test "lists every open issue, newest first, whatever labels it carries" do
      request_fun =
        one_page([
          gh_issue(10, "Labelled", ["agent:todo", "complexity:3"]),
          gh_issue(31, "Unlabelled backlog ticket", [])
        ])

      snapshot = OpenTicketSource.refresh_sync(start_source(request_fun: request_fun))

      assert %Snapshot{status: :available, generation: 2} = snapshot
      assert Enum.map(snapshot.tickets, & &1.identifier) == ["31", "10"]
      assert Enum.find(snapshot.tickets, &(&1.identifier == "10")).labels == ["agent:todo", "complexity:3"]
    end

    test "the listing keeps the full issue body for shared dashboard reads" do
      number = 98_591
      body = String.duplicate("body ", 300)
      issue = gh_issue(number, "Unlabelled", [], body) |> Map.put("node_id", "NODE-#{number}")
      key = ResourceStore.key(:issue, @owner, @repo, number)
      on_exit(fn -> ResourceStore.forget(key) end)

      assert %Snapshot{tickets: [%{body_excerpt: excerpt}]} =
               OpenTicketSource.refresh_sync(start_source(request_fun: one_page([issue])))

      assert String.length(excerpt) < String.length(body)
      assert {:ok, %{data: %{"body" => ^body}}} = ResourceStore.fetch(key)

      richer = Map.put(issue, "reactions", %{"total_count" => 3})
      :ok = ResourceStore.put_resource(key, richer, source: :webhook, version: richer["updated_at"])
      assert %Snapshot{status: :available} = OpenTicketSource.refresh_sync(start_source(request_fun: one_page([issue])))
      assert {:ok, %{source: :open_ticket_listing, data: ^richer}} = ResourceStore.fetch(key)
    end

    test "a hydrated blocker keeps the open-ticket snapshot available for the sweep" do
      write_workflow_file!(Aiur.Workflow.workflow_file_path(), tracker_kind: "github", tracker_repo: "#{@owner}/#{@repo}")
      now = DateTime.utc_now()
      dependent = gh_issue(8587, "Waiting", ["aiur:todo"]) |> Map.put("updated_at", DateTime.to_iso8601(DateTime.add(now, -2, :day)))

      blocker = gh_issue(8586, "Blocker", [])
      edge_key = ResourceStore.key(:issue_blocked_by, @owner, @repo, 8587)
      blocker_key = ResourceStore.key(:issue, @owner, @repo, 8586)
      assert :ok = ResourceStore.put_resource(edge_key, [blocker], source: :fetch)
      assert :ok = ResourceStore.put_resource(blocker_key, blocker, source: :fetch)

      on_exit(fn ->
        ResourceStore.drop_data(edge_key)
        ResourceStore.drop_data(blocker_key)
      end)

      server = start_source(request_fun: one_page([dependent]), now_fun: fn -> now end)
      snapshot = OpenTicketSource.refresh_sync(server)
      assert %Snapshot{status: :available, tickets: [%{identifier: "8587", blocked_by: ["8586"], blockers_known?: true}]} = snapshot
      assert SnapshotCache.open_tickets(fn -> snapshot end) == [{8587, ["aiur:todo"]}]
    end

    # GitHub serves pull requests from the issues endpoint, so a PR would
    # otherwise appear in the Tickets panel as a ticket nobody can dispatch.
    test "excludes pull requests served by the issues endpoint" do
      pull_request = 20 |> gh_issue("A pull request", []) |> Map.put("pull_request", %{"url" => "https://example.test/pull/20"})
      request_fun = one_page([gh_issue(10, "A ticket", []), pull_request])

      snapshot = OpenTicketSource.refresh_sync(start_source(request_fun: request_fun))

      assert Enum.map(snapshot.tickets, & &1.identifier) == ["10"]
    end

    test "requests the open listing without a label filter" do
      test_pid = self()

      request_fun = fn %{method: :get, url: url} ->
        send(test_pid, {:requested, url})
        {:ok, %{status: 200, body: [], headers: []}}
      end

      OpenTicketSource.refresh_sync(start_source(request_fun: request_fun))

      assert_received {:requested, url}
      assert url =~ "state=open"
      refute url =~ "labels="
    end

    test "keeps the last-known-good listing and reports stale on a later failure" do
      request_fun = flip(one_page([gh_issue(10, "A ticket", [])]), failing())
      server = start_source(request_fun: request_fun)

      assert OpenTicketSource.refresh_sync(server).status == :available

      stale = OpenTicketSource.refresh_sync(server)

      assert stale.status == :stale
      assert Enum.map(stale.tickets, & &1.identifier) == ["10"]
    end

    test "a first failure is unavailable rather than an empty healthy listing" do
      snapshot = OpenTicketSource.refresh_sync(start_source(request_fun: failing()))

      assert snapshot.status == :unavailable
      assert snapshot.tickets == []
    end

    # A Linear or in-memory tracker has no such listing at all; calling that an
    # outage would tell the operator to retry something that cannot succeed.
    test "a non-GitHub tracker is reported unsupported without any request" do
      request_fun = fn _request -> flunk("must not call GitHub for a non-GitHub tracker") end

      snapshot = OpenTicketSource.refresh_sync(start_source(request_fun: request_fun, github_fun: fn -> false end))

      assert snapshot.status == :unsupported
      assert snapshot.tickets == []
    end

    test "follows pagination and marks a listing cut short by the page budget" do
      request_fun = paging(20)

      snapshot = OpenTicketSource.refresh_sync(start_source(request_fun: request_fun))

      assert snapshot.status == :available
      assert snapshot.truncated?
      # Ten pages of one ticket each, newest first.
      assert length(snapshot.tickets) == 10
    end

    test "a listing that ends inside the page budget is not marked truncated" do
      snapshot = OpenTicketSource.refresh_sync(start_source(request_fun: paging(2)))

      assert length(snapshot.tickets) == 2
      refute snapshot.truncated?
    end

    # The listing already carries every body, so the panel search reads
    # descriptions without a second request per ticket. Only the head is kept:
    # this snapshot is broadcast to every subscribed LiveView.
    test "retains a bounded excerpt of each issue body for the panel search" do
      body = String.duplicate("storm ", 400)
      request_fun = one_page([gh_issue(10, "Retry the dispatch", [], body), gh_issue(11, "No body", [], nil)])

      snapshot = OpenTicketSource.refresh_sync(start_source(request_fun: request_fun))

      excerpt = Enum.find(snapshot.tickets, &(&1.identifier == "10")).body_excerpt
      assert String.starts_with?(excerpt, "storm storm")
      assert String.length(excerpt) <= 1_000
      assert String.length(excerpt) < String.length(body)

      # A sub-binary would keep the whole body alive behind the excerpt, so the
      # bound would be a claim rather than a fact.
      assert :binary.referenced_byte_size(excerpt) == byte_size(excerpt)
      assert Enum.find(snapshot.tickets, &(&1.identifier == "11")).body_excerpt == nil
    end

    test "bounds the response so an oversized listing is never decoded in full" do
      test_pid = self()

      request_fun = fn request ->
        send(test_pid, {:bounded, Map.get(request, :max_response_bytes)})
        {:ok, %{status: 200, body: [], headers: []}}
      end

      OpenTicketSource.refresh_sync(start_source(request_fun: request_fun))

      assert_received {:bounded, bytes} when is_integer(bytes) and bytes > 0
    end
  end

  test "snapshot/1 answers unavailable instead of exiting when the poller is gone" do
    assert %Snapshot{status: :unavailable} = OpenTicketSource.snapshot(:no_such_open_ticket_source)
  end

  test "propagates a LiveView request origin into an asynchronous refresh" do
    test_pid = self()

    request_fun = fn request ->
      send(test_pid, {:view_originated, RequestOrigin.view_originated?(), request})
      {:ok, %{status: 200, body: [], headers: []}}
    end

    server = start_source(request_fun: request_fun)

    RequestOrigin.carry(true, fn ->
      assert :ok = OpenTicketSource.refresh(server)
    end)

    assert_receive {:view_originated, true, %{method: :get}}, 2_000
  end

  test "keeps a background request origin out of an asynchronous refresh" do
    test_pid = self()

    request_fun = fn request ->
      send(test_pid, {:view_originated, RequestOrigin.view_originated?(), request})
      {:ok, %{status: 200, body: [], headers: []}}
    end

    server = start_source(request_fun: request_fun)

    assert :ok = OpenTicketSource.refresh(server)
    assert_receive {:view_originated, false, %{method: :get}}, 2_000
  end

  test "keeps the periodic poll outside the LiveView request origin" do
    test_pid = self()

    request_fun = fn request ->
      send(test_pid, {:view_originated, RequestOrigin.view_originated?(), request})
      {:ok, %{status: 200, body: [], headers: []}}
    end

    server = start_source(request_fun: request_fun)

    RequestOrigin.carry(true, fn -> send(server, :poll) end)

    assert_receive {:view_originated, false, %{method: :get}}, 2_000
  end

  describe "ticket_labels/2" do
    test "returns nil for a closed ticket absent from the open snapshot" do
      server = start_source(request_fun: one_page([gh_issue(10, "Open", ["nuc:todo"])]))
      assert OpenTicketSource.refresh_sync(server).status == :available

      assert ["nuc:todo"] = OpenTicketSource.ticket_labels(10, server)
      assert is_nil(OpenTicketSource.ticket_labels(11, server))
    end

    test "returns nil when the label snapshot is unavailable" do
      assert is_nil(OpenTicketSource.ticket_labels(12, :missing_open_ticket_source))
    end
  end

  defp start_source(opts) do
    defaults = [
      name: nil,
      poll_on_start: false,
      repo_fun: fn -> {:ok, {@owner, @repo}} end,
      token_fun: fn -> {:ok, "token"} end,
      now_fun: fn -> ~U[2026-07-15 12:00:00Z] end,
      label_prefix: "aiur",
      github_fun: fn -> true end
    ]

    {:ok, pid} = OpenTicketSource.start_link(Keyword.merge(defaults, opts))
    pid
  end

  # Serves `pages` pages of one issue each, linking to the next until exhausted.
  defp paging(pages) do
    {:ok, agent} = Agent.start_link(fn -> 0 end)

    fn %{method: :get} ->
      page = Agent.get_and_update(agent, &{&1, &1 + 1})
      headers = if page + 1 < pages, do: [{"link", ~s(<https://api.github.test/next?page=#{page + 2}>; rel="next")}], else: []
      {:ok, %{status: 200, body: [gh_issue(100 + page, "Page #{page}", [])], headers: headers}}
    end
  end

  defp one_page(issues) do
    fn %{method: :get} -> {:ok, %{status: 200, body: issues, headers: []}} end
  end

  defp failing do
    fn %{method: :get} -> {:ok, %{status: 502, body: "bad gateway", headers: []}} end
  end

  # Returns the first response on the first call, then the second thereafter.
  defp flip(first, rest) do
    {:ok, agent} = Agent.start_link(fn -> 0 end)

    fn request ->
      count = Agent.get_and_update(agent, &{&1, &1 + 1})
      if count == 0, do: first.(request), else: rest.(request)
    end
  end

  defp gh_issue(number, title, labels, body \\ nil) do
    %{
      "number" => number,
      "title" => title,
      "body" => body,
      "html_url" => "https://github.com/#{@owner}/#{@repo}/issues/#{number}",
      "state" => "open",
      "created_at" => "2026-07-14T12:00:00Z",
      "updated_at" => "2026-07-15T09:00:00Z",
      "labels" => Enum.map(labels, &%{"name" => &1})
    }
  end

  # -- event-sourcing helpers -------------------------------------------------

  defp ensure_resource_store! do
    if Process.whereis(ResourceStore) == nil do
      Supervisor.restart_child(Aiur.Supervisor, ResourceStore)
    end

    :ok
  end

  defp ensure_pubsub! do
    Aiur.TestSupport.ensure_runtime_children_running()
  end
end
