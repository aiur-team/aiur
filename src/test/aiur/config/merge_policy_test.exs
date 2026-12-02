defmodule Aiur.Config.MergePolicyTest do
  use ExUnit.Case, async: true

  alias Aiur.Config.Schema

  test "absent section supplies every merge policy default" do
    assert {:ok, settings} = Schema.parse(%{})
    policy = settings.merge_policy
    assert policy.ci == "wait"
    assert policy.local_tests == "partial"
    assert policy.full_ci_labels == ["main-fix"]
    assert policy.full_ci_paths == []
    assert policy.premerge_checks == []
    assert policy.attribution_scan == false
    assert policy.review_policy == nil
    assert policy.local_queue == nil
    assert policy.main_watch.enabled == false
    assert policy.main_watch.workflows == []
    assert policy.main_watch.on_red == "alert"
    assert policy.main_watch.fixer_label == "main-fix"
    assert policy.main_watch.canary_minutes == 45
    assert policy.main_watch.red_fallback_minutes == 0
  end

  test "parses a complete early merge policy and nested watcher overrides" do
    policy = %{
      ci: "wait",
      local_tests: "all",
      full_ci_labels: ["HOTFIX"],
      full_ci_paths: [".github/workflows/**"],
      premerge_checks: ["python3 scripts/check-components.py"],
      attribution_scan: true,
      review_policy: %{"mode" => "required", "basis" => "creative"},
      local_queue: nil,
      main_watch: %{enabled: true, workflows: ["ci"], on_red: "dispatch_fixer", fixer_label: "hotfix", canary_minutes: 0, red_fallback_minutes: 60}
    }

    assert {:ok, settings} = Schema.parse(%{merge_policy: policy})
    actual = Map.from_struct(settings.merge_policy)
    assert Map.delete(actual, :main_watch) == Map.delete(policy, :main_watch)
    assert Map.from_struct(actual.main_watch) == policy.main_watch
  end

  test "null settings use defaults consistently with other config sections" do
    assert {:ok, defaults} = Schema.parse(%{})
    assert {:ok, settings} = Schema.parse(%{merge_policy: %{ci: nil, local_tests: nil, full_ci_labels: nil, main_watch: nil}})
    assert settings.merge_policy == defaults.merge_policy
    assert settings.merge_policy.ci == "wait"
    assert settings.merge_policy.full_ci_labels == ["main-fix"]

    assert {:ok, nested} = Schema.parse(%{merge_policy: %{main_watch: %{enabled: nil, fixer_label: nil, canary_minutes: nil, red_fallback_minutes: nil}}})
    assert nested.merge_policy == defaults.merge_policy
    assert nested.merge_policy.main_watch.canary_minutes == 45
    assert nested.merge_policy.main_watch.red_fallback_minutes == 0
  end

  test "pending_ok is rejected because wait is the only CI mode" do
    assert error(%{ci: "pending_ok"}) =~ "merge_policy.ci must be one of: wait"
  end

  test "dispatching a fixer requires its label in full CI labels" do
    message = error(%{full_ci_labels: [], main_watch: %{on_red: "dispatch_fixer", fixer_label: "hotfix"}})
    assert message =~ "merge_policy.full_ci_labels must include merge_policy.main_watch.fixer_label"
    assert message =~ "merge_policy.main_watch.on_red is dispatch_fixer"
  end

  test "wait permits no local tests and a disabled watcher" do
    assert {:ok, settings} = Schema.parse(%{merge_policy: %{ci: "wait", local_tests: "none"}})
    assert settings.merge_policy.local_tests == "none"
    assert settings.merge_policy.main_watch.enabled == false
  end

  test "invalid enums report dotted paths and allowed values" do
    assert error(%{ci: "maybe"}) =~ "merge_policy.ci must be one of: wait"
    assert error(%{local_tests: "some"}) =~ "merge_policy.local_tests must be one of: all, partial, none"
    assert error(%{main_watch: %{on_red: "ignore"}}) =~ "merge_policy.main_watch.on_red must be one of: alert, dispatch_fixer"
  end

  test "every string list rejects blank entries and invalid list types" do
    for field <- [:full_ci_labels, :full_ci_paths, :premerge_checks], invalid <- [[""], [" \t"], [nil], [7], "main-fix"] do
      assert error(%{field => invalid}) =~ "merge_policy.#{field}"
    end

    for invalid <- [[""], [" \t"], [nil], [7], "ci"] do
      assert error(%{main_watch: %{workflows: invalid}}) =~ "merge_policy.main_watch.workflows"
    end
  end

  test "main watcher validates fixer labels and non-negative whole canary minutes" do
    for value <- ["", " \t"] do
      assert error(%{main_watch: %{fixer_label: value}}) =~ "merge_policy.main_watch.fixer_label must be a non-empty string"
    end

    for value <- [-1, 1.5, "2"] do
      assert error(%{main_watch: %{canary_minutes: value}}) =~ "merge_policy.main_watch.canary_minutes"
    end
  end

  test "invalid booleans and section shapes fail config parsing" do
    for policy <- [%{attribution_scan: "maybe"}, %{main_watch: %{enabled: "maybe"}}, %{main_watch: "on"}] do
      assert error(policy) =~ "merge_policy."
    end

    assert error("wait") =~ "merge_policy"
  end

  test "red fallback accepts zero and whole minutes and rejects coercion" do
    for minutes <- [0, 60] do
      assert {:ok, settings} = Schema.parse(%{merge_policy: %{main_watch: %{red_fallback_minutes: minutes}}})
      assert settings.merge_policy.main_watch.red_fallback_minutes == minutes
    end

    for value <- [-1, 1.5, "60", true] do
      assert error(%{main_watch: %{red_fallback_minutes: value}}) =~ "merge_policy.main_watch.red_fallback_minutes must be a non-negative integer"
    end
  end

  test "ticket policy overrides the repository in either direction and reports its source" do
    for {default, override} <- [{"required", "off"}, {"off", "required"}] do
      override_setting = %{"mode" => override, "basis" => "ticket choice"}
      override_setting = if override == "off", do: Map.put(override_setting, "pull_request", 57), else: override_setting
      review = %{"mode" => default, "basis" => "repository choice", "tickets" => %{"42" => override_setting}}
      assert {:ok, settings} = Schema.parse(%{merge_policy: %{review_policy: review}})

      assert Aiur.ReviewPolicy.effective(settings.merge_policy, "8") == %{mode: default, source: "repository", basis: "repository choice"}
      assert Aiur.ReviewPolicy.ticket_overrides(settings.merge_policy) == [{"42", %{mode: override, source: "ticket #42", basis: "ticket choice"}}]

      Aiur.ReviewPolicyRuntime.with_policy_session(settings.merge_policy, fn ->
        assert {:ok, %{mode: ^override}} = Aiur.ReviewPolicyRuntime.for_pull_request(settings.merge_policy, "42", [], 57)
        assert {:ok, %{mode: "required"}} = Aiur.ReviewPolicyRuntime.for_pull_request(settings.merge_policy, "42", [], 58)
      end)
    end
  end

  test "an invalid override cannot leave the repository default in effect" do
    review = %{"mode" => "off", "basis" => "engineering", "tickets" => %{"42" => %{"mode" => "require", "basis" => "creative"}}}
    assert error(%{review_policy: review}) =~ "merge_policy.review_policy"
  end

  test "change exemptions accept only supported classes and require a reviewer login" do
    review = %{"mode" => "required", "basis" => "engineering", "reviewer" => "human", "exempt_reviewer" => "review-bot", "exempt_classes" => ["docs", "tests", "quarantine"]}
    assert {:ok, %{merge_policy: %{review_policy: ^review}}} = Schema.parse(%{merge_policy: %{review_policy: review}})

    for invalid <- [Map.delete(review, "exempt_reviewer"), %{review | "exempt_classes" => ["code"]}, %{review | "exempt_classes" => "docs"}] do
      assert error(%{review_policy: invalid}) =~ "merge_policy.review_policy"
    end
  end

  describe "agent review keys (#8555)" do
    test "reviewer defaults to human and agent mode defaults to fixing the top two priority levels" do
      assert {:ok, settings} = Schema.parse(%{})
      assert Aiur.ReviewPolicy.agent_review(settings.merge_policy) == nil

      assert {:ok, settings} = Schema.parse(%{merge_policy: %{review_policy: %{"reviewer" => "human"}}})
      assert Aiur.ReviewPolicy.agent_review(settings.merge_policy) == nil

      assert {:ok, settings} = Schema.parse(%{merge_policy: %{review_policy: %{"reviewer" => "agent"}}})
      assert %{fix_up_to_priority: 2, always_human_paths: [".github/**" | _]} = Aiur.ReviewPolicy.agent_review(settings.merge_policy)
      # Agent keys alone do not engage the managed landing gate.
      refute Aiur.ReviewPolicy.configured?(settings.merge_policy)
      assert Aiur.ReviewPolicy.effective(settings.merge_policy).mode == "legacy"
    end

    test "agent keys combine with a gate mode and override the defaults" do
      review = %{"mode" => "required", "basis" => "engineering", "reviewer" => "agent", "agent_review_fix_up_to_priority" => 1, "always_human_paths" => ["docs/**"]}
      assert {:ok, settings} = Schema.parse(%{merge_policy: %{review_policy: review}})
      assert Aiur.ReviewPolicy.configured?(settings.merge_policy)
      assert Aiur.ReviewPolicy.agent_review(settings.merge_policy) == %{fix_up_to_priority: 1, always_human_paths: ["docs/**"]}
    end

    test "rejects invalid agent keys" do
      assert error(%{review_policy: %{"reviewer" => "bot"}}) =~ "reviewer must be human or agent"

      for bad <- [0, -1, "2", 1.5] do
        assert error(%{review_policy: %{"reviewer" => "agent", "agent_review_fix_up_to_priority" => bad}}) =~ "integer of 1 or more"
      end

      assert error(%{review_policy: %{"always_human_paths" => [""]}}) =~ "always_human_paths"
      assert error(%{review_policy: %{"reviewer" => "agent", "basis" => "x"}}) =~ "expected mode"
    end

    test "reads the reviewed head from the Agent review block only" do
      sha = String.duplicate("c", 40)
      assert Aiur.ReviewPolicy.reviewed_head("## Local tests\n\nTested head: #{sha}\n\n## Agent review\n\nReviewed head: `#{sha}`\nSkill: ce-code-review\n") == sha
      assert Aiur.ReviewPolicy.reviewed_head("## Agent review\n\n## Local tests\nReviewed head: #{sha}\n") == nil
      assert Aiur.ReviewPolicy.reviewed_head(nil) == nil
    end
  end

  defp error(policy) do
    assert {:error, {:invalid_workflow_config, message}} = Schema.parse(%{merge_policy: policy})
    message
  end
end
