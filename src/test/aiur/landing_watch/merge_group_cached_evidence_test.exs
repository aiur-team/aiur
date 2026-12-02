defmodule Aiur.LandingWatch.MergeGroupCachedEvidenceTest do
  use Aiur.TestSupport

  import Aiur.GitHub.ClientTestSupport

  alias Aiur.GitHub.ResourceStore
  alias Aiur.LandingWatch.MergeGroupFailureEvidence

  setup do
    setup_client()
  end

  test "historical main failures reuse completed jobs and logs until the run attempt changes" do
    parent = self()
    id = System.unique_integer([:positive])
    updated = DateTime.utc_now() |> DateTime.to_iso8601()
    {:ok, attempt} = Agent.start_link(fn -> 1 end)

    request = fn %{url: url} = call ->
      cond do
        String.contains?(url, "/actions/runs?") ->
          current = Agent.get(attempt, & &1)
          run = %{"id" => id, "head_sha" => "head", "run_attempt" => current, "updated_at" => updated, "status" => "completed", "conclusion" => "failure"}
          {:ok, %{status: 200, body: %{"workflow_runs" => [run]}}}

        String.contains?(url, "/jobs?") ->
          current = Agent.get(attempt, & &1)
          send(parent, {:jobs_read, url, Map.get(call, :etag)})
          jobs_response(id * 10 + current, updated, Map.get(call, :etag))

        String.ends_with?(url, "/logs") ->
          send(parent, :job_log_read)
          current = Agent.get(attempt, & &1)
          {:ok, %{status: 200, body: "  1) test failure (Aiur.RunTest)\n     test/run_#{current}_test.exs:1"}}
      end
    end

    opts = [request_fun: request]
    assert {:ok, ["src/test/run_1_test.exs"]} = MergeGroupFailureEvidence.recent_main_paths("main", opts)
    assert_received {:jobs_read, first_url, nil}
    assert first_url =~ "/attempts/1/jobs?"
    assert_received :job_log_read

    assert {:ok, ["src/test/run_1_test.exs"]} = MergeGroupFailureEvidence.recent_main_paths("main", opts)
    refute_received {:jobs_read, _, _}
    refute_received :job_log_read

    age_record(:completed_ci_jobs, "#{id}:head:1:#{updated}", 120_001)
    assert {:ok, ["src/test/run_1_test.exs"]} = MergeGroupFailureEvidence.recent_main_paths("main", opts)
    assert_received {:jobs_read, ^first_url, "jobs"}
    refute_received :job_log_read

    Agent.update(attempt, fn _ -> 2 end)
    assert {:ok, ["src/test/run_2_test.exs"]} = MergeGroupFailureEvidence.recent_main_paths("main", opts)
    assert_received {:jobs_read, second_url, nil}
    assert second_url =~ "/attempts/2/jobs?"
    assert_received :job_log_read
  end

  test "flake evidence reads only active issues with comments and reuses their issue-scoped validators" do
    parent = self()
    issue = System.unique_integer([:positive])
    empty_issue = issue + 1
    closed_issue = issue + 2

    candidate = fn ->
      {:ok,
       [
         %{"number" => issue, "state" => "open", "comments" => 1},
         %{"number" => empty_issue, "state" => "open", "comments" => 0},
         %{"number" => closed_issue, "state" => "closed", "comments" => 1}
       ]}
    end

    request = fn %{url: url} = call ->
      assert url =~ "/issues/#{issue}/comments?"
      etag = Map.get(call, :etag)
      send(parent, {:comment_read, etag})

      case etag do
        nil -> {:ok, %{status: 200, body: [%{"body" => "Aiur.FlakeTest :: test retry behavior"}], headers: [{"etag", "comments"}]}}
        "comments" -> {:ok, %{status: 304}}
      end
    end

    opts = [known_failure_patterns_fun: candidate, known_flaky_tests_path: "/dev/null", request_fun: request]
    patterns = ["Aiur.FlakeTest :: test retry behavior", "retry behavior"]

    assert MergeGroupFailureEvidence.known_patterns(opts) == patterns
    assert_received {:comment_read, nil}
    assert MergeGroupFailureEvidence.known_patterns(opts) == patterns
    refute_received {:comment_read, _}

    age_record(:flake_issue_comments, issue, 30_001)
    assert MergeGroupFailureEvidence.known_patterns(opts) == patterns
    assert_received {:comment_read, "comments"}
  end

  defp jobs_response(id, updated, nil) do
    job = %{"id" => id, "completed_at" => updated, "status" => "completed", "conclusion" => "failure"}
    {:ok, %{status: 200, body: %{"jobs" => [job]}, headers: [{"etag", "jobs"}]}}
  end

  defp jobs_response(_id, _updated, "jobs"), do: {:ok, %{status: 304}}

  defp age_record(type, id, age) do
    key = ResourceStore.key_for_repo(type, "owner/repo", id)
    assert {:ok, entry} = ResourceStore.fetch(key)
    true = :ets.insert(ResourceStore.Table, {key, %{entry | fetched_at_ms: entry.fetched_at_ms - age}})
  end
end
