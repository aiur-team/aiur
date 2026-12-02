defmodule Aiur.LandingWatch.PolicyLandingSafetyTest do
  use ExUnit.Case, async: true

  @head String.duplicate("a", 40)
  @base String.duplicate("b", 40)
  @next_head String.duplicate("c", 40)
  @reviewer %{"id" => 15, "login" => "review-bot", "type" => "User"}
  @docs_file %{"filename" => "docs/guide.md", "status" => "modified"}
  @code_file %{"filename" => "src/lib/change.ex", "status" => "modified"}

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

  test "a green docs-only PR gets an automatic review and enters the merge queue", ctx do
    with_exemptions(ctx, fn ctx ->
      opts = options(ctx, "ci-wait", [], files: [@docs_file], queue: true)
      assert :ok = Aiur.LandingWatch.process(observation(), opts)
      assert_automatic_approval(@head)
      assert_enqueued(@head)
    end)
  end

  test "a docs-plus-code PR needs human review even when CI is green", ctx do
    with_exemptions(ctx, fn ctx ->
      opts = options(ctx, "ci-wait", [], files: [@docs_file, @code_file], queue: true)
      assert :ok = Aiur.LandingWatch.process(observation(), opts)
      assert_received {:api, "get", "repos/owner/repo/compare/" <> _, nil}
      refute_received {:reviewer_api, "post", _, _}
      refute_received {:api, "post", "graphql", %{variables: %{input: _}}}
    end)
  end

  test "a push drops the automatic approval and requires a new one at the new head", ctx do
    with_exemptions(ctx, fn ctx ->
      opts = options(ctx, "ci-wait", [], files: [@docs_file], queue: true)
      assert :ok = Aiur.LandingWatch.process(observation(), opts)
      approval = assert_automatic_approval(@head)
      assert_enqueued(@head)

      opts = options(ctx, "ci-wait", [approval], head: @next_head, files: [@docs_file], queue: true)
      assert :ok = Aiur.LandingWatch.process(observation(@next_head), opts)
      assert_automatic_approval(@next_head)
      assert_enqueued(@next_head)
    end)
  end

  test "pending or skipped required checks and blocking Commands prevent automatic approval", ctx do
    with_exemptions(ctx, fn ctx ->
      for gates <- [[check_status: "IN_PROGRESS", check_conclusion: nil], [check_conclusion: "SKIPPED"], [blocking: ["decision"]]] do
        opts = options(ctx, "ci-wait", [], [files: [@docs_file], queue: true] ++ gates)
        assert :ok = Aiur.LandingWatch.process(observation(), opts)
        refute_received {:reviewer_api, "post", _, _}
        refute_received {:api, "post", "graphql", %{variables: %{input: _}}}
      end
    end)
  end

  defp with_exemptions(ctx, fun) do
    settings = update_in(ctx.settings, [:merge_policy, :review_policy], &Map.merge(&1, %{"exempt_classes" => ["docs"], "reviewer" => @reviewer["login"]}))
    Aiur.ReviewPolicyRuntime.with_policy_session(settings.merge_policy, fn -> fun.(%{ctx | settings: settings}) end)
  end

  defp assert_automatic_approval(head) do
    assert_received {:reviewer_api, "post", "repos/owner/repo/pulls/1/reviews", %{event: "APPROVE", commit_id: ^head, body: body}}
    assert body == "Aiur automatic review: docs at #{head}"
    automatic_review(head, body)
  end

  defp assert_enqueued(head) do
    assert_received {:api, "post", "graphql", %{variables: %{input: %{pullRequestId: "PR_test", expectedHeadOid: ^head}}}}
  end

  defp automatic_review(head, body) do
    review("APPROVED", @reviewer["id"], @reviewer["login"])
    |> Map.merge(%{"body" => body, "commit_id" => head})
  end

  defp settings(mode) do
    %{
      merge_policy: %{review_policy: %{"mode" => mode, "basis" => "engineering"}, premerge_checks: [], ci: "wait", attribution_scan: false, full_ci_labels: ["main-fix"], full_ci_paths: []},
      tracker: %{base_branch: "main", github: %{repo: "owner/repo", bot_account: "worker", identity_mode: "separate_account", github_app: %{account: "daemon[bot]"}, human_mergers: ["operator"]}}
    }
  end

  defp review(state, id, login),
    do: %{"id" => id, "user" => %{"id" => id, "login" => login, "type" => "User"}, "state" => state, "commit_id" => @head, "submitted_at" => DateTime.to_iso8601(DateTime.utc_now())}

  defp observation(sha \\ @head) do
    head = %{"sha" => sha, "repo" => %{"full_name" => "owner/repo"}, "ref" => "aiur/42-review"}
    %{number: 1, head: sha, base: "main", state: "OPEN", draft?: false, auto_merge_request: nil, merge_queue_entry: nil, rest: %{"head" => head}}
  end

  defp options(ctx, state, reviews, overrides) do
    review_key = make_ref()

    [
      policy_settings: fn -> {:ok, ctx.settings} end,
      policy_api: policy_api(reviews, overrides, review_key),
      policy_reviewer_api: &reviewer_api(&1, &2, &3, review_key),
      ticket_state_fun: fn "42", _opts -> {:ok, state} end,
      blocking_commands_fun: fn ["42"] -> {:ok, Keyword.get(overrides, :blocking, [])} end,
      journal_path: Path.join(ctx.root, "landing.json"),
      token: "test-token"
    ]
  end

  defp reviewer_api("get", "user", nil, _key), do: {:ok, @reviewer}

  defp reviewer_api("post", "repos/owner/repo/pulls/1/reviews" = path, %{commit_id: head, body: body} = request, key) do
    send(self(), {:reviewer_api, "post", path, request})
    review = automatic_review(head, body)
    Process.put(key, review)
    {:ok, review}
  end

  defp policy_api(reviews, opts, review_key) do
    head = Keyword.get(opts, :head, @head)
    files = Keyword.get(opts, :files, [@code_file])
    compare = "repos/owner/repo/compare/#{@base}...#{head}"

    fn method, path, body ->
      send(self(), {:api, method, path, body})

      case {method, path} do
        {"get", "repos/owner/repo/pulls/1/reviews?per_page=100&page=1"} ->
          {:ok, List.wrap(Process.get(review_key)) ++ reviews}

        {"get", "repos/owner/repo/pulls/1"} ->
          pull_request_response(head, length(files))

        {"get", "repos/owner/repo/pulls/1/files?per_page=100&page=1"} ->
          {:ok, files}

        {"get", ^compare} ->
          {:ok, %{"files" => files}}

        {"get", "repos/owner/repo/rules/branches/main"} ->
          {:ok, branch_rules(Keyword.get(opts, :queue, false))}

        {"post", "graphql"} ->
          graphql_response(head, opts, body)

        _ ->
          repository_response(method, path)
      end
    end
  end

  defp pull_request_response(sha, count) do
    head = observation(sha).rest["head"]

    {:ok,
     %{
       "node_id" => "PR_test",
       "head" => head,
       "base" => %{"ref" => "main", "sha" => @base},
       "state" => "open",
       "draft" => false,
       "title" => "Change",
       "body" => "",
       "labels" => [],
       "changed_files" => count,
       "mergeable" => true,
       "user" => %{"id" => 99}
     }}
  end

  defp graphql_response(head, _opts, %{variables: %{input: %{expectedHeadOid: head}}}) do
    {:ok, %{"data" => %{"enqueuePullRequest" => %{"mergeQueueEntry" => %{"id" => "entry", "pullRequest" => %{"id" => "PR_test", "headRefOid" => head}}}}}}
  end

  defp graphql_response(head, opts, _body) do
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
             "commits" => %{"nodes" => [%{"commit" => %{"oid" => head, "statusCheckRollup" => %{"contexts" => %{"nodes" => [check], "pageInfo" => %{"hasNextPage" => false}}}}}]}
           }
         }
       }
     }}
  end

  defp branch_rules(queue?) do
    required = %{"type" => "required_status_checks", "ruleset_id" => 1, "parameters" => %{"required_status_checks" => [%{"context" => "lint"}]}}
    reviews = %{"type" => "pull_request", "parameters" => %{"required_approving_review_count" => 1, "dismiss_stale_reviews_on_push" => true}}
    if queue?, do: [required, reviews, %{"type" => "merge_queue"}], else: [required]
  end

  defp repository_response("get", "repos/owner/repo/branches/main/protection"), do: {:error, "GitHub 404: Not Found"}
  defp repository_response("get", "repos/owner/repo"), do: {:ok, %{"permissions" => %{"admin" => false}}}
  defp repository_response("get", "repos/owner/repo/rulesets/1"), do: {:ok, %{"bypass_actors" => []}}
  defp repository_response("get", "repos/owner/repo/git/ref/heads/main"), do: {:ok, %{"object" => %{"sha" => @base}}}
  defp repository_response(method, path), do: {:error, {:unexpected_policy_api_call, method, path}}
end
