defmodule Aiur.GitHub.Client.OpenPullRequestListingTest do
  use Aiur.TestSupport

  import Aiur.GitHub.ClientTestSupport

  alias Aiur.AgentRunner.AgentReviewHandoff
  alias Aiur.GitHub.{Access, Client, CycleFetchCache, ResourceStore}

  setup do
    setup_client()

    keys = [
      ResourceStore.key_for_repo(:branch_pull_request_listing_all, "owner/repo", "open:1"),
      ResourceStore.key_for_repo(:branch_pull_request_listing_all, "owner/repo", "open:2"),
      ResourceStore.key_for_repo(:poll_branch_pull_request, "owner/repo", "35"),
      ResourceStore.key_for_repo(:branch_pull_request, "owner/repo", "35"),
      ResourceStore.key_for_repo(:pull_request, "owner/repo", 49)
    ]

    Enum.each(keys, &ResourceStore.forget/1)

    on_exit(fn ->
      CycleFetchCache.end_cycle()
      Enum.each(keys, &ResourceStore.forget/1)
    end)
  end

  test "different ticket lookups share one repo listing validator and held result" do
    webhook_key = ResourceStore.key_for_repo(:branch_pull_request, "owner/repo", "35")
    webhook_pr = %{"number" => 49, "source_marker" => "webhook"}
    version = DateTime.utc_now() |> DateTime.truncate(:second) |> DateTime.to_iso8601()
    :ok = ResourceStore.put_resource(webhook_key, webhook_pr, source: :webhook, version: version)

    {:ok, counts} = Agent.start_link(fn -> %{full: 0, conditional: 0} end)
    parent = self()
    etag = ~s("repo-open-pulls-v1")

    request_fun = fn %{method: :get, url: url} = request ->
      assert url =~ "/repos/owner/repo/pulls?"

      case Map.get(request, :etag) do
        nil ->
          Agent.update(counts, &Map.update!(&1, :full, fn count -> count + 1 end))
          send(parent, :full_listing)

          {:ok,
           %{
             status: 200,
             headers: [{"etag", etag}],
             body: [
               %{"number" => 49, "head" => %{"ref" => "aiur/35"}, "updated_at" => version},
               %{"number" => 50, "head" => %{"ref" => "aiur/36-readable-slug"}},
               %{"number" => 51, "head" => %{"ref" => "aiur/37"}}
             ]
           }}

        ^etag ->
          Agent.update(counts, &Map.update!(&1, :conditional, fn count -> count + 1 end))
          send(parent, {:conditional, request.etag})
          {:ok, %{status: 304, headers: [{"etag", etag}]}}

        other ->
          flunk("unexpected listing validator #{inspect(other)}")
      end
    end

    assert {:ok, %{"number" => 49}} = Client.fetch_open_pull_request_for_branch(35, request_fun: request_fun)
    assert {:ok, %{"number" => 50}} = Client.fetch_open_pull_request_for_branch(36, request_fun: request_fun)
    assert {:ok, %{"number" => 51}} = Client.fetch_open_pull_request_for_branch(37, request_fun: request_fun)
    assert_receive :full_listing, 1000
    assert_receive {:conditional, ^etag}, 1000
    assert_receive {:conditional, ^etag}, 1000
    assert Agent.get(counts, & &1) == %{full: 1, conditional: 2}

    assert {:ok, [%{"number" => 49}, %{"number" => 50}, %{"number" => 51}], _at} = Access.cached_open_pull_request_listing("owner/repo")

    assert {:ok, %{data: ^webhook_pr, source: :webhook}} = ResourceStore.fetch(webhook_key)
  end

  test "comment discovery reuses complete pages for hits and misses and refreshes stale pages" do
    pr = %{"number" => 49, "head" => %{"ref" => "aiur/35-readable"}}
    parent = self()

    request_fun = fn request ->
      send(parent, {:listing_request, Map.get(request, :etag)})
      {:ok, %{status: 200, body: [pr], headers: [{"etag", "open-list"}]}}
    end

    opts = [poll_open_pull_requests: true, request_fun: request_fun]
    assert {:ok, ^pr} = Client.fetch_open_pull_request_for_branch(35, opts)
    assert_received {:listing_request, nil}
    assert {:ok, nil} = Client.fetch_open_pull_request_for_branch(36, opts)
    assert {:ok, %{"35" => ^pr, "36" => nil}} = Client.fetch_open_pull_requests_for_branches([35, 36], opts)
    refute_received {:listing_request, _}

    key = ResourceStore.key_for_repo(:branch_pull_request_listing_all, "owner/repo", "open:1")
    assert {:ok, entry} = ResourceStore.fetch(key)
    :ets.insert(ResourceStore.Table, {key, %{entry | fetched_at_ms: entry.fetched_at_ms - 30_001}})

    assert {:ok, ^pr} = Client.fetch_open_pull_request_for_branch(35, opts)
    assert_received {:listing_request, "open-list"}
  end

  test "comment discovery falls back on a refused listing and reuses that ticket's fallback" do
    pr = %{"number" => 49, "head" => %{"ref" => "aiur/35-readable"}}
    oversized = Map.put(pr, "body", String.duplicate("x", 270_000))
    parent = self()

    request_fun = fn %{url: url} ->
      params = url |> URI.parse() |> Map.fetch!(:query) |> URI.decode_query()
      send(parent, {:listing_page_size, params["per_page"]})
      body = if params["per_page"] == "30", do: [oversized], else: [pr]
      {:ok, %{status: 200, body: body}}
    end

    opts = [poll_open_pull_requests: true, request_fun: request_fun]
    assert {:ok, ^oversized} = Client.fetch_open_pull_request_for_branch(35, opts)
    assert_received {:listing_page_size, "30"}
    assert {:ok, ^pr} = Client.fetch_open_pull_request_for_branch(35, opts)
    assert_received {:listing_page_size, "100"}
    assert {:ok, ^pr} = Client.fetch_open_pull_request_for_branch(35, opts)
    refute_received {:listing_page_size, _}
  end

  test "strict listing refreshes an old projection before trusting its validator" do
    key = ResourceStore.key_for_repo(:branch_pull_request_listing_all, "owner/repo", "open:1")
    :ok = ResourceStore.put_resource(key, %{"pulls" => [], "next" => nil, "projection" => 2}, etag: "old-projection")
    parent = self()

    request = fn call ->
      send(parent, {:projection_request, call[:etag]})
      pr = %{"number" => 49, "head" => %{"ref" => "aiur/35-readable"}, "labels" => [%{"name" => "agent:watch", "id" => 7}]}
      {:ok, %{status: 200, body: [pr], headers: [{"etag", "new-projection"}]}}
    end

    assert {:ok, %{"labels" => [%{"name" => "agent:watch"}]}} = Client.fetch_open_pull_request_for_branch(35, request_fun: request)
    assert_received {:projection_request, nil}
  end

  test "a revalidated listing row preserves the lint gate and arms auto-merge at the reviewed head" do
    head = String.duplicate("a", 40)
    body = "## Agent review\n\nReviewed head: #{head}\n"

    pr = %{
      "number" => 49,
      "node_id" => "PR_49",
      "head" => %{"ref" => "aiur/35-readable", "sha" => head},
      "base" => %{"ref" => "main", "repo" => %{"full_name" => "aiur-team/aiur"}},
      "body" => body,
      "user" => %{"login" => "worker"}
    }

    request_fun = fn
      %{method: :get, etag: "open-list"} ->
        {:ok, %{status: 304}}

      %{method: :get, url: "https://api.github.com/repos/owner/repo/pulls?per_page=30&state=open"} ->
        {:ok, %{status: 200, body: [pr], headers: [{"etag", "open-list"}]}}
    end

    opts = [request_fun: request_fun]
    assert {:ok, _pr} = Client.fetch_open_pull_request_for_branch(35, opts)
    CycleFetchCache.end_cycle()
    assert {:ok, projected} = Client.fetch_open_pull_request_for_branch(35, opts)

    issue = %Aiur.Issue{identifier: "35"}
    review = %{"commit_id" => head, "state" => "COMMENTED", "body" => "Agent review at #{head}", "user" => %{"login" => "worker"}}

    handoff_opts = [
      agent_review: %{always_human_paths: []},
      open_pr_fetcher: fn "35" -> {:ok, projected} end,
      changed_paths_fetcher: fn 49 -> {:ok, ["lib/a.ex"]} end,
      reviews_fetcher: fn 49 -> {:ok, [review]} end
    ]

    assert {:refused, :missing_passing_pre_pr, _} = AgentReviewHandoff.check(issue, "ci-wait", handoff_opts)

    receipt = """

    --- aiur pre-pr result ---
    Head SHA: #{head}
    Result: PASS
    PASS lint-guards
    --- end aiur pre-pr result ---
    """

    handoff_opts = Keyword.put(handoff_opts, :open_pr_fetcher, fn "35" -> {:ok, %{projected | "body" => body <> receipt}} end)
    assert {:ok, {:arm, _pr} = decision} = AgentReviewHandoff.check(issue, "ci-wait", handoff_opts)

    parent = self()

    arm = fn id, sha, _opts ->
      send(parent, {:armed, id, sha})
      :ok
    end

    assert :ok = AgentReviewHandoff.arm(decision, issue, request_fun: request_fun, arm_auto_merge: arm, alert_fun: fn _, _, _ -> :ok end)
    assert_received {:armed, "PR_49", ^head}
  end

  test "a listing row without a node ID looks it up and arms at the original reviewed head" do
    head = String.duplicate("a", 40)
    current_head = String.duplicate("b", 40)
    pr = %{"number" => 49, "head" => %{"sha" => head}}
    parent = self()

    request_fun = fn
      %{method: :get, url: "https://api.github.com/repos/owner/repo/pulls/49"} ->
        send(parent, :lookup)
        body = %{"number" => 49, "state" => "open", "node_id" => "PR_49", "head" => %{"sha" => current_head}}
        {:ok, %{status: 200, body: body}}

      %{method: :post, body: %{"variables" => variables}} ->
        send(parent, {:mutation, variables})
        {:ok, %{status: 200, body: %{"data" => %{"enablePullRequestAutoMerge" => %{"pullRequest" => %{"number" => 49}}}}}}
    end

    assert :ok = AgentReviewHandoff.arm({:arm, pr}, %Aiur.Issue{identifier: "35"}, request_fun: request_fun, alert_fun: fn _, message, _ -> flunk(message) end)
    assert_received :lookup
    assert_received {:mutation, %{"id" => "PR_49", "head" => ^head}}
  end

  test "a failed node ID lookup raises the unarmed attention without sending a mutation" do
    head = String.duplicate("a", 40)
    pr = %{"number" => 49, "head" => %{"sha" => head}}
    parent = self()

    request_fun = fn %{method: :get, url: "https://api.github.com/repos/owner/repo/pulls/49"} ->
      send(parent, :lookup)
      {:ok, %{status: 404}}
    end

    alert = fn topic, message, _opts -> send(parent, {:alert, topic, message}) end

    assert :ok = AgentReviewHandoff.arm({:arm, pr}, %Aiur.Issue{identifier: "35"}, request_fun: request_fun, alert_fun: alert)
    assert_received :lookup
    assert_received {:alert, "ticket.35.agent.attention.agent_review_unarmed", message}
    assert message =~ "PR #49 at #{head}"
    assert message =~ "PR node id missing"
    refute_received {:alert, _, _}
  end

  # Fourteen open pull requests on its-everdred/open-games listed at 262 KiB,
  # over the store's 256 KiB body cap, so the listing was never held and every
  # lookup paid for a full `200`. The held listing keeps what lookups read.
  test "a listing over the store body cap as GitHub sends it is still held and revalidated" do
    parent = self()
    etag = ~s("repo-open-pulls-large")
    templates = Map.new(1..40, &{"template_#{&1}_url", String.duplicate("https://api.github.com/repos/owner/repo/x", 3)})
    repository = Map.merge(templates, %{"full_name" => "owner/repo", "owner" => Map.put(templates, "login", "owner")})

    listed =
      for number <- 1..20 do
        %{
          "number" => number,
          "html_url" => "https://github.com/owner/repo/pull/#{number}",
          "body" => "Fixes ##{number}",
          "user" => %{"login" => "contributor", "type" => "User"},
          "_links" => %{"self" => %{"href" => "https://api.github.com/repos/owner/repo/pulls/#{number}"}},
          "diff_url" => "https://github.com/owner/repo/pull/#{number}.diff",
          "head" => %{"ref" => "aiur/#{number}", "sha" => "sha#{number}", "repo" => repository},
          "base" => %{"ref" => "main", "repo" => repository}
        }
      end

    assert byte_size(Jason.encode!(listed)) > 256 * 1024

    request_fun = fn request ->
      case Map.get(request, :etag) do
        nil ->
          send(parent, :full_listing)
          {:ok, %{status: 200, headers: [{"etag", etag}], body: listed}}

        ^etag ->
          send(parent, :conditional)
          {:ok, %{status: 304, headers: [{"etag", etag}]}}
      end
    end

    assert {:ok, pr} = Client.fetch_open_pull_request_for_branch(7, request_fun: request_fun)
    assert %{"number" => 7, "html_url" => "https://github.com/owner/repo/pull/7", "body" => "Fixes #7"} = pr
    assert %{"ref" => "aiur/7", "sha" => "sha7", "repo" => %{"full_name" => "owner/repo"}} = pr["head"]
    assert pr["user"] == %{"login" => "contributor"}
    refute Map.has_key?(pr["head"]["repo"], "owner")
    refute Map.has_key?(pr, "_links")
    refute Map.has_key?(pr, "diff_url")
    assert_receive :full_listing, 1000

    CycleFetchCache.end_cycle()

    assert {:ok, %{"number" => 9}} = Client.fetch_open_pull_request_for_branch(9, request_fun: request_fun)
    assert_receive :conditional, 1000
    refute_received :full_listing
  end

  test "pages above the aggregate cap retain distinct validators and later-page edits" do
    parent = self()
    body = String.duplicate("Review evidence. ", 480)
    [first, second] = Enum.chunk_every(for(number <- 1..40, do: %{"number" => number, "head" => %{"ref" => "aiur/#{number}"}, "body" => body}), 30)
    assert byte_size(Jason.encode!(first ++ second)) > 256 * 1024
    assert byte_size(Jason.encode!(first)) < 256 * 1024

    next_url = "https://api.github.com/repos/owner/repo/pulls?per_page=30&state=open&page=2"
    first_headers = [{"etag", "first"}, {"link", ~s(<#{next_url}>; rel="next")}]
    updated = [%{hd(second) | "body" => "Closes #3100"} | tl(second)]

    request_fun = fn %{url: url} = request ->
      page = if url == next_url, do: 2, else: 1
      etag = Map.get(request, :etag)
      send(parent, {:page, page, etag})

      case {page, etag} do
        {1, nil} ->
          {:ok, %{status: 200, body: first, headers: first_headers}}

        {1, "first"} ->
          {:ok, %{status: 304}}

        {2, nil} ->
          {:ok, %{status: 200, body: second, headers: [{"etag", "second"}]}}

        {2, "second"} ->
          {:ok, %{status: 200, body: updated, headers: [{"etag", "second-edited"}]}}
      end
    end

    assert {:ok, %{"number" => 31, "body" => ^body}} = Client.fetch_open_pull_request_for_branch(31, request_fun: request_fun)
    assert_receive {:page, 1, nil}, 1000
    assert_receive {:page, 2, nil}, 1000
    CycleFetchCache.end_cycle()
    assert {:ok, %{"number" => 31, "body" => "Closes #3100"}} = Client.fetch_open_pull_request_for_branch(31, request_fun: request_fun)
    assert_receive {:page, 1, "first"}, 1000
    assert_receive {:page, 2, "second"}, 1000

    expected = first ++ updated
    assert {:ok, ^expected, _at} = Access.cached_open_pull_request_listing("owner/repo")
  end
end
