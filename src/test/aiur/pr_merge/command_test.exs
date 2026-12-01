defmodule Aiur.PrMerge.CommandTest do
  use ExUnit.Case, async: true
  alias Aiur.LandingWatch.WorkerHandoff
  alias Aiur.PrMerge
  @head String.duplicate("a", 40)
  @base String.duplicate("b", 40)

  setup do
    root = Path.join(System.tmp_dir!(), "merge-test-#{System.unique_integer([:positive])}")
    File.mkdir_p!(root)
    on_exit(fn -> Aiur.TestCleanup.rm_rf!(root) end)

    settings = %{
      workspace: %{root: Path.join(root, "agents")},
      merge_policy: %{ci: "wait", local_tests: "partial", main_watch: %{enabled: false}, attribution_scan: false, full_ci_labels: ["main-fix"], full_ci_paths: []},
      tracker: %{base_branch: "main", github: %{repo: "owner/repo", bot_account: "worker", identity_mode: "separate_account", github_app: %{account: "daemon[bot]"}, human_mergers: ["operator"]}}
    }

    opts = %{number: 1, reviewed_sha: @head, approve_body: nil, dry_run: false, inherited: []}
    {:ok, root: root, settings: settings, opts: opts}
  end

  defp deps(ctx, changes \\ []) do
    pid = self()

    [
      settings: fn -> {:ok, ctx.settings} end,
      cwd: ctx.root,
      agent_bin: nil,
      token: fn -> {:ok, "test-token"} end,
      api: fn method, path, body ->
        send(pid, {:api, method, path, body})
        response(method, path, body)
      end,
      merge_result: fn pr, _settings, _opts ->
        send(pid, {:premerge, pr.head})
        :ok
      end,
      notify: fn _record -> {:error, :down} end,
      log_root: Path.join(ctx.root, "logs"),
      puts: fn line -> send(pid, {:output, line}) end
    ]
    |> Keyword.merge(changes)
  end

  defp response("get", "user", _), do: {:ok, %{"login" => "operator", "type" => "User", "id" => 12}}

  defp response("get", "repos/owner/repo/pulls/1", _),
    do:
      {:ok,
       %{
         "node_id" => "PR_test",
         "user" => %{"id" => 99},
         "head" => %{"sha" => @head},
         "base" => %{"ref" => "main"},
         "state" => "open",
         "draft" => false,
         "title" => "Change",
         "body" => "",
         "labels" => [],
         "changed_files" => 1,
         "mergeable" => true
       }}

  defp response("post", "graphql", _) do
    {:ok,
     %{
       "data" => %{
         "repository" => %{
           "pullRequest" => %{
             "reviewDecision" => "APPROVED",
             "closingIssuesReferences" => %{"nodes" => [], "pageInfo" => %{"hasNextPage" => false}},
             "commits" => %{
               "nodes" => [
                 %{
                   "commit" => %{
                     "oid" => @head,
                     "statusCheckRollup" => %{
                       "contexts" => %{"nodes" => [%{"__typename" => "CheckRun", "name" => "lint", "status" => "COMPLETED", "conclusion" => "SUCCESS"}], "pageInfo" => %{"hasNextPage" => false}}
                     }
                   }
                 }
               ]
             }
           }
         }
       }
     }}
  end

  defp response("get", "repos/owner/repo/pulls/1/reviews?per_page=100&page=1", _),
    do: {:ok, [%{"id" => 1, "user" => %{"id" => 7}, "state" => "APPROVED", "commit_id" => @head, "submitted_at" => "2026-10-11T01:00:00Z"}]}

  defp response("get", "repos/owner/repo/rules/branches/main", _),
    do: {:ok, [%{"type" => "required_status_checks", "ruleset_id" => 1, "parameters" => %{"required_status_checks" => [%{"context" => "lint"}]}}]}

  defp response("get", "repos/owner/repo/branches/main/protection", _), do: {:error, "GitHub 404: Not Found"}
  defp response("get", "repos/owner/repo", _), do: {:ok, %{"permissions" => %{"admin" => false}}}
  defp response("get", "repos/owner/repo/rulesets/1", _), do: {:ok, %{"bypass_actors" => []}}
  defp response("get", "repos/owner/repo/pulls/1/files?per_page=100&page=1", _), do: {:ok, [%{"filename" => "lib/change.ex"}]}
  defp response("get", "repos/owner/repo/git/ref/heads/main", _), do: {:ok, %{"object" => %{"sha" => @base}}}
  defp response("post", "repos/owner/repo/pulls/1/reviews", body), do: {:ok, %{"state" => "APPROVED", "commit_id" => body.commit_id}}
  defp response("put", "repos/owner/repo/pulls/1/merge", _), do: {:ok, %{"merged" => true, "sha" => "merged-sha"}}

  defp next_write do
    receive do
      {:api, method, path, body} when method in ["post", "put"] and path != "graphql" -> {method, path, body}
    after
      0 -> flunk("no GitHub write observed after synchronous command completed")
    end
  end

  defp outputs(acc \\ []) do
    receive do
      {:output, line} -> outputs([line | acc])
    after
      0 -> Enum.reverse(acc)
    end
  end

  test "approves at the head before squash merge and records success with daemon down", ctx do
    assert PrMerge.run(%{ctx.opts | approve_body: "Reviewed"}, deps(ctx)) == 0
    assert {"post", "repos/owner/repo/pulls/1/reviews", %{commit_id: @head, event: "APPROVE"}} = next_write()
    assert {"put", "repos/owner/repo/pulls/1/merge", %{sha: @head, merge_method: "squash", commit_title: "Change (#1)", commit_message: ""}} = next_write()
    [record] = ctx.root |> Path.join("logs/merges.ndjson") |> Aiur.Jsonl.stream() |> Enum.to_list()
    assert record["sha"] == @head
    assert record["merged_sha"] == "merged-sha"
    assert record["actor"] == "operator"
    assert record["pending_count"] == 0
    assert_received {:output, "WARNING merged, but daemon event delivery failed"}
  end

  test "required policy rejects even an allowlisted worker review and single-account attestation", ctx do
    ctx = review_context(ctx, "required")
    github = %{ctx.settings.tracker.github | identity_mode: "single_account", human_mergers: ["operator", "worker"]}
    ctx = put_in(ctx.settings.tracker.github, github)
    reviews = [policy_review("APPROVED", 7, "worker")]
    assert PrMerge.run(ctx.opts, deps(ctx, api: policy_api(reviews), command_status: fn "42" -> :clear end)) == 2
    assert "REFUSE human approval at current head required" in outputs()
    refute_received {:api, "put", _, _}
  end

  test "landing watcher only admits a required PR with standing human approval on the observed head", ctx do
    ctx = review_context(ctx, "required")

    Aiur.ReviewPolicyRuntime.with_policy_session(ctx.settings.merge_policy, fn ->
      observation = policy_observation()
      stale = Map.put(policy_review("APPROVED", 12, "operator"), "commit_id", @base)
      reviews = [policy_review("APPROVED", 7, "worker"), stale]
      assert :ok = Aiur.LandingWatch.process(observation, watch_options(ctx, reviews))
      refute_received {:api, "put", _, _}

      assert :ok = Aiur.LandingWatch.process(observation, watch_options(ctx, [policy_review("APPROVED", 12, "operator")]))
      assert {"put", "repos/owner/repo/pulls/1/merge", %{sha: @head}} = next_write()
    end)
  end

  test "off policy lands with a current author attestation and green checks, with no operator present", ctx do
    ctx = review_context(ctx, "off")

    Aiur.ReviewPolicyRuntime.with_policy_session(ctx.settings.merge_policy, fn ->
      observation = policy_observation()
      review = policy_review("COMMENTED", 99, "worker")
      review = Map.put(review, "body", "Aiur self-review at #{@head}: checked the diff and review findings")
      held = Keyword.put(watch_options(ctx, [review]), :blocking_commands_fun, fn ["42"] -> {:ok, ["creative-review"]} end)
      handoff = Map.put(observation.rest, "number", 1)
      proof = Keyword.put(held, :override_handoff_head_reader, fn "/worker", nil -> {:ok, %{head_sha: @head, upstream_sha: @head}} end)
      assert {:error, :worker_review_handoff_head_unverified} = WorkerHandoff.record("43", handoff, "/worker", nil, proof)
      assert :ok = Aiur.LandingWatch.process(observation, watch_options(ctx, [review]))
      refute_received {:api, "put", _, _}

      assert :ok = WorkerHandoff.record("42", handoff, "/worker", nil, proof)
      stale = Map.put(review, "commit_id", @base)
      assert :ok = Aiur.LandingWatch.process(observation, watch_options(ctx, [stale]))
      refute_received {:api, "put", _, _}

      wrong_signer = put_in(review["user"]["id"], 12)
      assert :ok = Aiur.LandingWatch.process(observation, watch_options(ctx, [wrong_signer]))
      refute_received {:api, "put", _, _}

      outsider = put_in(review["user"]["login"], "contributor")
      assert :ok = Aiur.LandingWatch.process(observation, watch_options(ctx, [outsider]))
      refute_received {:api, "put", _, _}

      assert :ok = Aiur.LandingWatch.process(observation, held)
      refute_received {:api, "put", _, _}

      assert :ok = Aiur.LandingWatch.process(observation, watch_options(ctx, [review]))
      assert {"put", "repos/owner/repo/pulls/1/merge", %{sha: @head}} = next_write()
    end)
  end

  test "required policy blocks landing when a required check is pending or red", ctx do
    ctx = review_context(ctx, "required")
    review = policy_review("APPROVED", 12, "operator")

    Aiur.ReviewPolicyRuntime.with_policy_session(ctx.settings.merge_policy, fn ->
      for status <- ["IN_PROGRESS", "COMPLETED"] do
        api = policy_api([review], check_status: status)
        assert :ok = Aiur.LandingWatch.process(policy_observation(), watch_options(ctx, [review]) |> Keyword.put(:policy_api, api))
        refute_received {:api, "put", "repos/owner/repo/pulls/1/merge", _}
        refute_received {:api, "post", "graphql", %{variables: %{input: _}}}
      end
    end)
  end

  test "review policy never lands a ticket already in human-review", ctx do
    ctx = review_context(ctx, "off")

    Aiur.ReviewPolicyRuntime.with_policy_session(ctx.settings.merge_policy, fn ->
      worker_review =
        policy_review("COMMENTED", 99, "worker")
        |> Map.put("body", "Aiur self-review at #{@head}: checked the diff and review findings")

      opts =
        watch_options(ctx, [worker_review])
        |> Keyword.put(:ticket_state_fun, fn "42", _opts -> {:ok, "human-review"} end)

      handoff = Map.put(policy_observation().rest, "number", 1)
      proof = Keyword.put(opts, :override_handoff_head_reader, fn "/worker", nil -> {:ok, %{head_sha: @head, upstream_sha: @head}} end)
      assert :ok = WorkerHandoff.record("42", handoff, "/worker", nil, proof)
      assert :ok = Aiur.LandingWatch.process(policy_observation(), opts)
      refute_received {:api, "put", "repos/owner/repo/pulls/1/merge", _}
      refute_received {:api, "post", "graphql", %{variables: %{input: _}}}
    end)
  end

  test "managed auto-merge is withdrawn if exact-head human approval is missing", ctx do
    ctx = review_context(ctx, "required")

    Aiur.ReviewPolicyRuntime.with_policy_session(ctx.settings.merge_policy, fn ->
      observation = %{policy_observation() | auto_merge_request: %{"enabledAt" => DateTime.utc_now()}}

      opts =
        Keyword.put(watch_options(ctx, []), :policy_withdraw_fun, fn 1, _opts ->
          send(self(), :withdrawn)
          {:ok, [:auto_merge_disabled]}
        end)

      assert :ok = Aiur.LandingWatch.process(observation, opts)
      assert_received :withdrawn
      refute_received {:api, "put", _, _}

      foreign = Keyword.put(opts, :ticket_state_fun, fn "42", _ -> {:ok, "foreign"} end)
      assert :ok = Aiur.LandingWatch.process(observation, foreign)
      refute_received :withdrawn

      unavailable = Keyword.put(opts, :policy_settings, fn -> {:error, :invalid_workflow} end)
      assert {:error, {:review_policy_unavailable, :invalid_workflow}} = Aiur.LandingWatch.process(observation, unavailable)
    end)
  end

  test "required policy gates native queue admission at the same head", ctx do
    ctx = review_context(ctx, "required")

    Aiur.ReviewPolicyRuntime.with_policy_session(ctx.settings.merge_policy, fn ->
      observation = policy_observation()
      opts = watch_options(ctx, [])
      assert :ok = Aiur.LandingWatch.process(observation, Keyword.put(opts, :policy_api, policy_api([], queue?: true)))
      refute_received {:api, "post", "graphql", %{variables: %{input: _}}}

      approved = policy_review("APPROVED", 12, "operator")
      assert :ok = Aiur.LandingWatch.process(observation, Keyword.put(opts, :policy_api, policy_api([approved], queue?: true, review_rule?: false)))
      refute_received {:api, "post", "graphql", %{variables: %{input: _}}}

      assert :ok = Aiur.LandingWatch.process(observation, Keyword.put(opts, :policy_api, policy_api([approved], queue?: true)))
      assert_received {:api, "post", "graphql", %{variables: %{input: %{expectedHeadOid: @head, pullRequestId: "PR_test"}}}}
      refute_received {:api, "put", _, _}
    end)
  end

  defp review_context(ctx, mode) do
    update_in(ctx.settings.merge_policy, &Map.merge(&1, %{review_policy: %{"mode" => mode, "basis" => "engineering"}, premerge_checks: []}))
  end

  defp policy_review(state, actor, login) do
    %{"id" => actor, "user" => %{"id" => actor, "login" => login, "type" => "User"}, "state" => state, "commit_id" => @head, "submitted_at" => DateTime.to_iso8601(DateTime.utc_now())}
  end

  defp policy_observation do
    head = %{"sha" => @head, "repo" => %{"full_name" => "owner/repo"}, "ref" => "aiur/42-review"}
    %{number: 1, head: @head, base: "main", state: "OPEN", draft?: false, auto_merge_request: nil, merge_queue_entry: nil, rest: %{"head" => head}}
  end

  defp watch_options(ctx, reviews) do
    [
      policy_settings: fn -> {:ok, ctx.settings} end,
      policy_api: policy_api(reviews),
      ticket_state_fun: fn "42", _opts -> {:ok, "ci-wait"} end,
      blocking_commands_fun: fn ["42"] -> {:ok, []} end,
      journal_path: Path.join(ctx.root, "landing.json"),
      token: "test-token"
    ]
  end

  defp policy_api(reviews, opts \\ []) do
    fn method, path, body ->
      send(self(), {:api, method, path, body})

      case {method, path} do
        {"post", "graphql"} when is_map_key(body.variables, :input) ->
          {:ok, %{"data" => %{"enqueuePullRequest" => %{"mergeQueueEntry" => %{"id" => "QE_test", "pullRequest" => %{"id" => "PR_test", "headRefOid" => @head}}}}}}

        {"get", "repos/owner/repo/rules/branches/main"} ->
          policy_rules(method, path, body, opts)

        {"get", "repos/owner/repo/pulls/1/reviews?per_page=100&page=1"} ->
          {:ok, reviews}

        {"post", "graphql"} ->
          {:ok, result} = response(method, path, body)

          case Keyword.get(opts, :check_status) do
            nil ->
              {:ok, result}

            status ->
              {:ok,
               put_in(result, ["data", "repository", "pullRequest", "commits", "nodes", Access.at(0), "commit", "statusCheckRollup", "contexts", "nodes", Access.at(0), "status"], status)
               |> maybe_failed_conclusion(status)}
          end

        {"get", "repos/owner/repo/pulls/1"} ->
          {:ok, pr} = response(method, path, body)
          {:ok, Map.put(pr, "head", policy_observation().rest["head"])}

        _ ->
          response(method, path, body)
      end
    end
  end

  defp maybe_failed_conclusion(result, "COMPLETED"),
    do: put_in(result, ["data", "repository", "pullRequest", "commits", "nodes", Access.at(0), "commit", "statusCheckRollup", "contexts", "nodes", Access.at(0), "conclusion"], "FAILURE")

  defp maybe_failed_conclusion(result, _status), do: result

  defp policy_rules(method, path, body, opts) do
    {:ok, rules} = response(method, path, body)
    review_rule = %{"type" => "pull_request", "parameters" => %{"required_approving_review_count" => 1, "dismiss_stale_reviews_on_push" => true}}
    queue_rules = [%{"type" => "merge_queue"}] ++ if(Keyword.get(opts, :review_rule?, true), do: [review_rule], else: [])
    {:ok, if(opts[:queue?], do: queue_rules ++ rules, else: rules)}
  end

  test "single-account comment preserves a supplied body and records review fields", ctx do
    settings = put_in(ctx.settings, [:tracker, :github, :identity_mode], "single_account")
    ctx = %{ctx | settings: settings}

    api = fn method, path, body ->
      send(self(), {:api, method, path, body})

      case {method, path} do
        {"get", "repos/owner/repo/pulls/1/reviews?per_page=100&page=1"} -> {:ok, []}
        {"post", "repos/owner/repo/pulls/1/reviews"} -> {:ok, %{"state" => "COMMENTED", "commit_id" => body.commit_id}}
        _ -> response(method, path, body)
      end
    end

    assert PrMerge.run(%{ctx.opts | approve_body: "Reviewed"}, deps(ctx, api: api)) == 0
    assert {"post", "repos/owner/repo/pulls/1/reviews", %{body: "Reviewed", commit_id: @head, event: "COMMENT"}} = next_write()
    record = ctx.root |> Path.join("logs/merges.ndjson") |> Aiur.Jsonl.stream() |> Enum.to_list() |> hd()
    assert record["reviewed_by"] == "operator"
    assert record["attestation"] == "single_account_self_review"
    assert record["reviewed_sha"] == @head
  end

  test "single-account operator can merge their own PR without a GitHub approval", ctx do
    github = %{ctx.settings.tracker.github | bot_account: "operator", identity_mode: "single_account"}
    settings = put_in(ctx.settings, [:tracker, :github], github)
    ctx = %{ctx | settings: settings}

    api = fn method, path, body ->
      send(self(), {:api, method, path, body})

      case {method, path} do
        {"get", "repos/owner/repo/pulls/1"} ->
          {:ok, pr} = response(method, path, body)
          {:ok, put_in(pr["user"]["id"], 12)}

        {"get", "repos/owner/repo/pulls/1/reviews?per_page=100&page=1"} ->
          {:ok, []}

        {"post", "repos/owner/repo/pulls/1/reviews"} ->
          {:ok, %{"state" => "COMMENTED", "commit_id" => body.commit_id}}

        _ ->
          response(method, path, body)
      end
    end

    assert PrMerge.run(ctx.opts, deps(ctx, api: api)) == 0
    assert {"post", "repos/owner/repo/pulls/1/reviews", %{body: "Single-account self-review attestation: reviewed " <> @head <> ".", commit_id: @head, event: "COMMENT"}} = next_write()
    assert {"put", "repos/owner/repo/pulls/1/merge", %{sha: @head}} = next_write()
    [record] = ctx.root |> Path.join("logs/merges.ndjson") |> Aiur.Jsonl.stream() |> Enum.to_list()
    assert record["reviewed_by"] == "operator"
    assert record["attestation"] == "single_account_self_review"
    assert record["reviewed_sha"] == @head
  end

  test "dry run runs premerge and fresh facts with no approval, merge or ledger", ctx do
    assert PrMerge.run(%{ctx.opts | dry_run: true, approve_body: "Reviewed"}, deps(ctx)) == 0
    assert_received {:premerge, @head}
    refute_received {:api, "put", _, _}
    refute_received {:api, "post", "repos/owner/repo/pulls/1/reviews", _}
    refute File.exists?(Path.join(ctx.root, "logs/merges.ndjson"))
  end

  test "agent refusal happens before credentials or network", ctx do
    token = fn -> flunk("must not read operator keyring") end
    api = fn _, _, _ -> flunk("must not access network") end
    assert PrMerge.run(ctx.opts, deps(ctx, agent_bin: "agent", token: token, api: api)) == 2
  end

  test "GitHub merge refusal remains a tool error with its message", ctx do
    api = fn method, path, body -> if method == "put", do: {:error, "GitHub 405: bypass missing"}, else: response(method, path, body) end
    assert PrMerge.run(ctx.opts, deps(ctx, api: api)) == 1
    assert Enum.any?(outputs(), &(&1 =~ "aiur pr merge: deliver failed: GitHub 405: bypass missing" and &1 =~ "merge outcome may be unknown"))
  end

  test "a failed check arriving during premerge prevents the write", ctx do
    key = make_ref()

    api = fn method, path, body ->
      result = response(method, path, body)

      if path == "graphql" and Process.get(key) do
        {:ok, map} = result
        {:ok, put_in(map, ["data", "repository", "pullRequest", "commits", "nodes", Access.at(0), "commit", "statusCheckRollup", "contexts", "nodes", Access.at(0), "conclusion"], "FAILURE")}
      else
        result
      end
    end

    premerge = fn _, _, _ ->
      Process.put(key, true)
      :ok
    end

    assert PrMerge.run(ctx.opts, deps(ctx, api: api, merge_result: premerge)) == 2
    assert_received {:output, "REFUSE CI failed: lint"}
    refute File.exists?(Path.join(ctx.root, "logs/merges.ndjson"))
  end

  test "a reported red integration branch is informational", ctx do
    settings = put_in(ctx.settings, [:merge_policy, :main_watch, :enabled], true)
    ctx = %{ctx | settings: settings}
    state = fn -> %{"status" => "red", "red_since" => "yesterday", "fixer_identifier" => "42"} end
    assert PrMerge.run(%{ctx.opts | dry_run: true}, deps(ctx, watcher_state: state)) == 0
    assert_received {:output, "NOTE integration branch is red since yesterday (fixer 42)"}
  end

  test "truncated check observations fail closed", ctx do
    api = fn method, path, body ->
      result = response(method, path, body)

      if path == "graphql" do
        {:ok, map} = result
        {:ok, put_in(map, ["data", "repository", "pullRequest", "commits", "nodes", Access.at(0), "commit", "statusCheckRollup", "contexts", "pageInfo", "hasNextPage"], true)}
      else
        result
      end
    end

    assert PrMerge.run(ctx.opts, deps(ctx, api: api)) == 1
    refute_received {:premerge, _}
  end

  test "raised failures identify every merge phase and return status 1", ctx do
    phases = [:settings, :identity_guard, :token, :viewer, :observe, :facts, :merge_result, :approve, :deliver, :record]

    Enum.each(phases, fn phase ->
      reason = "injected failure at #{phase}"
      step = fn current, callback -> if current == phase, do: raise(reason), else: callback.() end
      assert PrMerge.run(%{ctx.opts | approve_body: "Reviewed"}, deps(ctx, step: step)) == 1
      phase_outputs = outputs()
      assert Enum.any?(phase_outputs, &(&1 =~ "aiur pr merge: #{phase} failed: #{reason}"))
      outcome = if phase in [:deliver, :record], do: "merge outcome may be unknown", else: "nothing was merged"
      assert Enum.any?(phase_outputs, &String.contains?(&1, outcome))
    end)
  end

  test "raised exception is logged with stacktrace and token-shaped text is redacted", ctx do
    token = "ghp_123456789012345678901234567890123456"
    step = fn current, callback -> if current == :merge_result, do: raise("failed with #{token}"), else: callback.() end

    log =
      ExUnit.CaptureLog.capture_log(fn ->
        assert PrMerge.run(ctx.opts, deps(ctx, step: step)) == 1
      end)

    assert log =~ "aiur pr merge: merge_result failed"
    assert log =~ "command_test.exs"
    assert log =~ "[REDACTED]"
    refute log =~ token
    assert Enum.all?(outputs(), &(not String.contains?(&1, token)))
    [failure] = ctx.root |> Path.join("logs/merges.ndjson") |> Aiur.Jsonl.stream() |> Enum.to_list()
    assert failure["failed_step"] == "merge_result"
    assert failure["outcome"] == "not_merged"
    refute failure["error"] =~ token
  end

  test "a record failure after delivery keeps the unknown outcome warning", ctx do
    step = fn current, callback -> if current == :record, do: raise("ledger failed"), else: callback.() end

    assert PrMerge.run(ctx.opts, deps(ctx, step: step)) == 1
    phase_outputs = outputs()
    assert Enum.any?(phase_outputs, &(&1 =~ "aiur pr merge: record failed: ledger failed" and &1 =~ "merge outcome may be unknown"))
    [failure] = ctx.root |> Path.join("logs/merges.ndjson") |> Aiur.Jsonl.stream() |> Enum.to_list()
    assert failure["outcome"] == "unknown"
  end

  test "a ledger failure after observing an existing merge preserves the known outcome", ctx do
    api = fn method, path, body ->
      case {method, path} do
        {"get", "repos/owner/repo/pulls/1"} ->
          {:ok, raw} = response(method, path, body)

          {:ok,
           Map.merge(raw, %{
             "state" => "closed",
             "merged" => true,
             "merge_commit_sha" => "confirmed-merge-sha",
             "merged_by" => %{"login" => "operator"},
             "merged_at" => DateTime.utc_now() |> DateTime.to_iso8601()
           })}

        _ ->
          response(method, path, body)
      end
    end

    step = fn current, callback -> if current == :record, do: raise("ledger failed"), else: callback.() end

    assert PrMerge.run(ctx.opts, deps(ctx, api: api, step: step)) == 1
    assert Enum.any?(outputs(), &(&1 =~ "aiur pr merge: record failed: ledger failed" and &1 =~ "GitHub confirms the PR is already merged"))
    [failure] = ctx.root |> Path.join("logs/merges.ndjson") |> Aiur.Jsonl.stream() |> Enum.to_list()
    assert failure["outcome"] == "merged"
  end

  test "ledger directory setup failure reports the record phase before delivery", ctx do
    step = fn current, callback -> if current == :record_setup, do: raise("directory setup failed"), else: callback.() end

    assert PrMerge.run(ctx.opts, deps(ctx, step: step)) == 1
    assert Enum.any?(outputs(), &(&1 =~ "aiur pr merge: record failed: directory setup failed" and &1 =~ "nothing was merged"))
    [failure] = ctx.root |> Path.join("logs/merges.ndjson") |> Aiur.Jsonl.stream() |> Enum.to_list()
    assert failure["failed_step"] == "record"
    assert failure["outcome"] == "not_merged"
  end
end
