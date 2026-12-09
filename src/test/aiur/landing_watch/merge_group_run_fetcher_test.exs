defmodule Aiur.LandingWatch.MergeGroupRunFetcherTest do
  use ExUnit.Case, async: true
  import ExUnit.CaptureLog

  alias Aiur.ExecutorSweep.CacheAges
  alias Aiur.GitHub.ResourceStore
  alias Aiur.LandingWatch.MergeGroupRunFetcher

  test "a large run page is held with its validator and preserves run evidence" do
    owner = "aiur-team"
    repo = "merge-group-age-#{System.unique_integer([:positive])}"
    run_id = System.unique_integer([:positive])
    at = DateTime.utc_now() |> DateTime.to_iso8601()

    run = %{
      "id" => run_id,
      "event" => "merge_group",
      "status" => "completed",
      "conclusion" => "failure",
      "head_branch" => "gh-readonly-queue/main/pr-10-abc",
      "head_sha" => "abc",
      "html_url" => "https://github.com/aiur-team/aiur/actions/runs/#{run_id}",
      "created_at" => at,
      "run_started_at" => at
    }

    oversized = Map.put(run, "head_repository", %{"description" => String.duplicate("x", 270_000)})
    parent = self()

    request = fn call ->
      case Map.get(call, :etag) do
        nil ->
          send(parent, :full_page)
          {:ok, %{status: 200, body: %{"workflow_runs" => [oversized]}, headers: [{"etag", "run-page"}]}}

        "run-page" ->
          send(parent, :conditional_page)
          {:ok, %{status: 304}}
      end
    end

    assert {:ok, [^run]} = MergeGroupRunFetcher.completed_runs(owner, repo, "main", "test-token", request_fun: request)
    assert_receive :full_page, 1000
    page_key = ResourceStore.key(:landing_merge_group_runs, owner, repo, "main:completed:0")
    assert {:ok, %{data: %{"workflow_runs" => [^run]}, etag: "run-page"}} = ResourceStore.fetch(page_key)

    assert {:ok, [^run]} = MergeGroupRunFetcher.completed_runs(owner, repo, "main", "test-token", request_fun: request)
    assert_receive :conditional_page, 1000
    refute_received :full_page
    assert %{merge_group_runs: %{^run_id => age}} = CacheAges.for_repo(owner, repo)
    assert age < 5 * 60_000
  end

  test "a genuinely oversized run page keeps its age index and is not fetched again during the cooldown" do
    owner = "aiur-team"
    repo = "merge-group-refusal-#{System.unique_integer([:positive])}"
    run_id = System.unique_integer([:positive])
    oversized = %{"id" => run_id, "event" => "merge_group", "head_branch" => String.duplicate("x", 270_000)}

    fetch = fn ->
      MergeGroupRunFetcher.completed_runs(owner, repo, "main", "test-token",
        request_fun: fn _ ->
          send(self(), :requested)
          {:ok, %{status: 200, body: %{"workflow_runs" => [oversized]}, headers: [{"etag", "refused"}]}}
        end
      )
    end

    log = capture_log(fn -> assert {:ok, [^oversized]} = fetch.() end)
    assert log =~ "caller=\"landing_watch_merge_group_runs\""
    assert_receive :requested, 1000

    assert {:error, :resource_refused} = fetch.()
    refute_received :requested

    page_key = ResourceStore.key(:landing_merge_group_runs, owner, repo, "main:completed:0")
    index_key = ResourceStore.key(:landing_merge_group_runs, owner, repo, "main:completed:0:age-index")
    assert :miss = ResourceStore.fetch(page_key)
    assert {:ok, %{data: [%{"id" => ^run_id}]}} = ResourceStore.fetch(index_key)
  end
end
