defmodule Aiur.LandingWatch.PolicyLandingSafetyTest do
  use ExUnit.Case, async: true

  alias Aiur.LandingWatch.WorkerHandoff

  @head String.duplicate("a", 40)

  setup do
    root = Path.join(System.tmp_dir!(), "policy-landing-#{System.unique_integer([:positive])}")
    File.mkdir_p!(root)
    on_exit(fn -> Aiur.TestCleanup.rm_rf!(root) end)

    {:ok, root: root, settings: settings("required")}
  end

  test "required policy blocks landing when a required check is pending or red", ctx do
    review = review("APPROVED", 12, "operator")

    Aiur.ReviewPolicyRuntime.with_policy_session(ctx.settings.merge_policy, fn ->
      for {status, conclusion} <- [{"IN_PROGRESS", nil}, {"COMPLETED", "FAILURE"}] do
        opts = options(ctx, "ci-wait", [review], check_status: status, check_conclusion: conclusion)
        assert :ok = Aiur.LandingWatch.process(observation(), opts)
        refute_received {:api, "put", "repos/owner/repo/pulls/1/merge", _}
        refute_received {:api, "post", "graphql", %{variables: %{input: _}}}
      end
    end)
  end

  test "review policy never lands a ticket already in human-review", ctx do
    ctx = %{ctx | settings: settings("off")}

    Aiur.ReviewPolicyRuntime.with_policy_session(ctx.settings.merge_policy, fn ->
      worker_review =
        review("COMMENTED", 99, "worker")
        |> Map.put("body", "Aiur self-review at #{@head}: checked the diff and review findings")

      opts = options(ctx, "human-review", [worker_review])
      handoff = Map.put(observation().rest, "number", 1)
      proof = Keyword.put(opts, :override_handoff_head_reader, fn "/worker", nil -> {:ok, %{head_sha: @head, upstream_sha: @head}} end)
      assert :ok = WorkerHandoff.record("42", handoff, "/worker", nil, proof)
      assert :ok = Aiur.LandingWatch.process(observation(), opts)
      refute_received {:api, "put", "repos/owner/repo/pulls/1/merge", _}
      refute_received {:api, "post", "graphql", %{variables: %{input: _}}}
    end)
  end

  defp settings(mode) do
    %{
      merge_policy: %{review_policy: %{"mode" => mode, "basis" => "engineering"}, premerge_checks: [], ci: "wait", attribution_scan: false, full_ci_labels: ["main-fix"], full_ci_paths: []},
      tracker: %{base_branch: "main", github: %{repo: "owner/repo", bot_account: "worker", identity_mode: "separate_account", github_app: %{account: "daemon[bot]"}, human_mergers: ["operator"]}}
    }
  end

  defp review(state, id, login),
    do: %{"id" => id, "user" => %{"id" => id, "login" => login, "type" => "User"}, "state" => state, "commit_id" => @head, "submitted_at" => DateTime.to_iso8601(DateTime.utc_now())}

  defp observation do
    head = %{"sha" => @head, "repo" => %{"full_name" => "owner/repo"}, "ref" => "aiur/42-review"}
    %{number: 1, head: @head, base: "main", state: "OPEN", draft?: false, auto_merge_request: nil, merge_queue_entry: nil, rest: %{"head" => head}}
  end

  defp options(ctx, state, reviews, overrides \\ []) do
    [
      policy_settings: fn -> {:ok, ctx.settings} end,
      policy_api: policy_api(reviews, overrides),
      ticket_state_fun: fn "42", _opts -> {:ok, state} end,
      blocking_commands_fun: fn ["42"] -> {:ok, []} end,
      journal_path: Path.join(ctx.root, "landing.json"),
      token: "test-token"
    ]
  end

  defp policy_api(reviews, opts) do
    fn method, path, body ->
      send(self(), {:api, method, path, body})

      case {method, path} do
        {"get", "repos/owner/repo/pulls/1/reviews?per_page=100&page=1"} ->
          {:ok, reviews}

        {"get", "repos/owner/repo/pulls/1"} ->
          pull_request_response()

        {"post", "graphql"} ->
          graphql_response(opts)

        _ ->
          repository_response(method, path)
      end
    end
  end

  defp pull_request_response do
    head = observation().rest["head"]

    {:ok,
     %{
       "node_id" => "PR_test",
       "head" => head,
       "base" => %{"ref" => "main", "sha" => String.duplicate("b", 40)},
       "state" => "open",
       "draft" => false,
       "title" => "Change",
       "body" => "",
       "labels" => [],
       "changed_files" => 1,
       "mergeable" => true,
       "user" => %{"id" => 99}
     }}
  end

  defp graphql_response(opts) do
    status = Keyword.get(opts, :check_status, "COMPLETED")
    conclusion = Keyword.get(opts, :check_conclusion, "SUCCESS")
    check = %{"__typename" => "CheckRun", "name" => "lint", "status" => status}
    check = if conclusion, do: Map.put(check, "conclusion", conclusion), else: check

    {:ok,
     %{
       "data" => %{
         "repository" => %{
           "pullRequest" => %{
             "closingIssuesReferences" => %{"nodes" => [], "pageInfo" => %{"hasNextPage" => false}},
             "commits" => %{"nodes" => [%{"commit" => %{"oid" => @head, "statusCheckRollup" => %{"contexts" => %{"nodes" => [check], "pageInfo" => %{"hasNextPage" => false}}}}}]}
           }
         }
       }
     }}
  end

  defp repository_response("get", "repos/owner/repo/rules/branches/main"),
    do: {:ok, [%{"type" => "required_status_checks", "ruleset_id" => 1, "parameters" => %{"required_status_checks" => [%{"context" => "lint"}]}}]}

  defp repository_response("get", "repos/owner/repo/branches/main/protection"), do: {:error, "GitHub 404: Not Found"}
  defp repository_response("get", "repos/owner/repo"), do: {:ok, %{"permissions" => %{"admin" => false}}}
  defp repository_response("get", "repos/owner/repo/rulesets/1"), do: {:ok, %{"bypass_actors" => []}}
  defp repository_response("get", "repos/owner/repo/pulls/1/files?per_page=100&page=1"), do: {:ok, [%{"filename" => "lib/change.ex"}]}
  defp repository_response("get", "repos/owner/repo/git/ref/heads/main"), do: {:ok, %{"object" => %{"sha" => String.duplicate("b", 40)}}}
  defp repository_response(method, path), do: {:error, {:unexpected_policy_api_call, method, path}}
end
