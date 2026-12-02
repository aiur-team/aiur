defmodule Aiur.GitHub.IssueCreationTest do
  use Aiur.TestSupport

  alias Aiur.GitHub.{IssueCreation, OpenIssueSnapshot, ResourceStore}

  setup do
    write_workflow_file!(Workflow.workflow_file_path(), tracker_kind: "github", tracker_repo: "owner/repo")
    :ok
  end

  test "tracker creates the nonce-marked issue and dispatch labels in one POST" do
    attrs = %{title: "Analyze experiment: Example (spec)", body: "<!-- aiur-experiment-analysis request=req-example nonce=abcdef -->", labels: ["agent:todo", "complexity:2", "experiment-analysis"]}
    parent = self()

    request_fun = fn request ->
      send(parent, {:created, request})
      {:ok, %{status: 201, body: %{"number" => 42, "html_url" => "https://github.com/owner/repo/issues/42"}}}
    end

    opts = [token: "fixture-token", request_fun: request_fun, lookup: fn _ -> {:ok, []} end]
    assert {:ok, %{"number" => 42, "url" => "https://github.com/owner/repo/issues/42"}} = Aiur.Tracker.create_issue(attrs, opts)
    assert_received {:created, request}
    assert request.method == :post
    assert request.url == "https://api.github.com/repos/owner/repo/issues"
    assert request.caller == "experiment_analysis_create"
    assert request.body == %{"title" => attrs.title, "body" => attrs.body <> "\n\n## Creation review\n\nno match", "labels" => attrs.labels}
    refute_received {:created, _second}
  end

  test "a private conversation sends only the neutral body to GitHub" do
    attrs = %{title: "Private agent conversation", body: "<!-- opaque marker -->", labels: ["agent:conversation"]}
    parent = self()

    request_fun = fn request ->
      send(parent, {:created, request.body})
      {:ok, %{status: 201, body: %{"number" => 42, "html_url" => "https://github.com/owner/repo/issues/42"}}}
    end

    assert {:ok, %{"number" => 42}} =
             Aiur.Tracker.create_issue(attrs, token: "fixture-token", request_fun: request_fun, reason: "Private held agent conversation", publish_review: false)

    assert_received {:created, %{"title" => "Private agent conversation", "body" => "<!-- opaque marker -->", "labels" => ["agent:conversation"]}}
  end

  test "cached intake uses zero REST reads and one POST per eligible creation" do
    attrs = %{title: "Archive upload retries", body: "Storage evidence", labels: ["needs-triage"]}
    now = DateTime.utc_now()

    OpenIssueSnapshot.reset()
    ResourceStore.reset()

    on_exit(fn ->
      OpenIssueSnapshot.reset()
      ResourceStore.reset()
    end)

    OpenIssueSnapshot.put("owner", "repo", [71], %{}, now, [
      %{id: "fixture-71", identifier: "71", title: attrs.title, description: attrs.body, labels: ["agent:in-progress"]}
    ])

    OpenIssueSnapshot.put("owner", "peer", [], %{}, now, [])
    closed = %{"number" => 72, "title" => attrs.title, "body" => attrs.body, "state" => "closed", "closed_at" => DateTime.to_iso8601(now)}
    old = %{closed | "number" => 73, "closed_at" => now |> DateTime.add(-15, :day) |> DateTime.to_iso8601()}
    pull = closed |> Map.put("number", 74) |> Map.put("pull_request", %{})

    for row <- [closed, old, pull] do
      key = ResourceStore.key_for_repo(:issue, "owner/peer", row["number"])
      ResourceStore.put_resource(key, row, source: :poll)
    end

    parent = self()

    request = fn call ->
      send(parent, {:request, call})

      response = %{
        "number" => 42,
        "html_url" => "https://github.com/owner/repo/issues/42",
        "state" => "open",
        "updated_at" => DateTime.to_iso8601(DateTime.utc_now())
      }

      {:ok, %{status: 201, body: Map.merge(call[:body] || %{}, response)}}
    end

    opts = [token: "fixture-token", request_fun: request, projects: ["owner/peer"], live_rows: [], now: now]

    assert {:error, {:intake_refused, "reason_required", %{matches: [peer, local]}}} = IssueCreation.create(attrs, opts)
    assert %{repository: "owner/peer", number: 72, state: "closed"} = peer
    assert %{repository: "owner/repo", number: 71, state: "open", labels: ["agent:in-progress"], in_work: true} = local
    refute_received {:request, _}

    new_attrs = %{attrs | title: "Improve keyboard navigation", body: ""}
    assert {:ok, %{"number" => 42}} = IssueCreation.create(new_attrs, opts)
    assert_received {:request, %{method: :post, body: %{"body" => body}}}
    assert body =~ "## Creation review\n\nno match"
    refute_received {:request, _}

    assert {:error, {:intake_refused, "reason_required", %{matches: [%{number: 42}]}}} = IssueCreation.create(new_attrs, opts)
    refute_received {:request, _}
  end

  test "accepted writes lacking identity are ambiguous, and failures are returned without retry" do
    attrs = %{title: "Example", body: "Brief", labels: ["agent:todo"]}
    opts = [token: "fixture-token", lookup: fn _ -> {:ok, []} end]
    assert {:error, :outcome_unknown} = IssueCreation.create(attrs, Keyword.put(opts, :request_fun, fn _ -> {:ok, %{status: 201, body: %{}}} end))
    assert {:error, :timeout} = IssueCreation.create(attrs, Keyword.put(opts, :request_fun, fn _ -> {:error, :timeout} end))
    assert {:error, {:github, :http, %{status: 422}}} = IssueCreation.create(attrs, Keyword.put(opts, :request_fun, fn _ -> {:ok, %{status: 422, body: %{}}} end))
    assert {:error, :invalid_issue} = IssueCreation.create(%{}, [])
  end

  test "an automated filer with a matching issue needs a distinct reason" do
    attrs = %{title: "Archive retry stall", body: "Storage evidence", labels: ["needs-triage"]}
    candidate = %{repository: "owner/repo", number: 71}
    request = fn _ -> flunk("automated create must stop when the lookup finds a match") end

    assert {:error, {:intake_refused, "reason_required", %{matches: [^candidate]}}} =
             IssueCreation.create(attrs, token: "fixture-token", lookup: fn _ -> {:ok, [candidate]} end, request_fun: request)
  end
end
