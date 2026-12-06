defmodule Aiur.AgentTools.ErrorsTest do
  use ExUnit.Case, async: true

  alias Aiur.AgentTools.Errors

  describe "payload/1 — linear tool family" do
    test ":missing_query renders correct message" do
      assert %{"error" => %{"message" => msg}} = Errors.payload(:missing_query)
      assert msg =~ "non-empty `query` string"
    end

    test "{:linear_api_status, 500} includes status code" do
      assert %{"error" => %{"message" => msg, "status" => 500}} =
               Errors.payload({:linear_api_status, 500})

      assert msg =~ "500"
    end

    test ":invalid_variables renders correct message" do
      assert %{"error" => %{"message" => msg}} = Errors.payload(:invalid_variables)
      assert msg =~ "variables"
    end
  end

  describe "payload/1 — alert tool family" do
    test ":invalid_alert_arguments renders correct message" do
      assert %{"error" => %{"message" => msg}} = Errors.payload(:invalid_alert_arguments)
      assert msg =~ "emit_alert"
    end

    test ":missing_alert_name renders correct message" do
      assert %{"error" => %{"message" => msg}} = Errors.payload(:missing_alert_name)
      assert msg =~ "name"
    end
  end

  describe "payload/1 — event tool family" do
    test ":event_name_not_in_allowlist renders agent vocabulary message with examples" do
      result = Errors.payload(:event_name_not_in_allowlist)
      assert result["error"]["message"] =~ "agent vocabulary"
      assert is_list(result["error"]["examples"])
    end
  end

  describe "payload/1 — subscription family" do
    test ":missing_topic_pattern renders correct message" do
      assert %{"error" => %{"message" => msg}} = Errors.payload(:missing_topic_pattern)
      assert msg =~ "topic_pattern"
    end

    test ":agent_subscription_scope_forbidden renders the allowed boundary" do
      assert %{"error" => %{"message" => msg}} = Errors.payload(:agent_subscription_scope_forbidden)
      assert msg =~ "literal ticket"
      assert msg =~ "ticket.42.#"
    end
  end

  describe "payload/1 — blocker family" do
    test ":invalid_issue_number renders correct message" do
      assert %{"error" => %{"message" => msg}} = Errors.payload(:invalid_issue_number)
      assert msg =~ "positive integer"
    end

    test ":cycle_detected renders correct message" do
      assert %{"error" => %{"message" => msg}} = Errors.payload(:cycle_detected)
      assert msg =~ "cycle"
    end
  end

  describe "payload/1 — review thread family" do
    test "ownership lookup failures remain distinct from authorization denials" do
      result =
        Errors.payload({:review_thread_resolution_ownership_unavailable, %{review_thread_id: "PRRT_test", reason: :quota_hold}})

      assert result["error"]["message"] =~ "could not be determined"
      assert result["error"]["reason"] == "review_thread_resolution_ownership_unavailable"
      assert result["error"]["detail"]["reason"] == "quota_hold"
    end
  end

  test "missing pre-PR evidence exposes the recovery command in the tool message" do
    message = Aiur.PrePrEvidence.repair_instructions()
    result = Errors.payload({:missing_passing_pre_pr, message})

    assert result["error"]["reason"] == "missing_passing_pre_pr"
    assert result["error"]["message"] =~ "Run `aiur pre-pr`"
  end

  test "unavailable pre-PR evidence exposes the retry instruction" do
    message = "The current PR head and pre-pr evidence could not be read. Retry the handoff."

    assert Errors.payload({:pr_evidence_unavailable, message}) ==
             %{"error" => %{"reason" => "pr_evidence_unavailable", "message" => message}}
  end

  test "publication failures give an actionable base retry and review-body repair" do
    base_error = Errors.payload({:publication, :base_commit_changed})["error"]
    pr_base_error = Errors.payload({:publication, :pull_request_base_changed})["error"]
    review_error = Errors.payload({:publication, :review_url_placeholder_missing})["error"]

    assert base_error["reason"] == "publication_base_commit_changed"
    assert String.downcase(base_error["message"]) =~ "rebase"
    assert base_error["message"] =~ "aiur pre-pr"
    assert pr_base_error["reason"] == "publication_pull_request_base_changed"
    assert pr_base_error["message"] =~ "refresh the body"
    assert review_error["reason"] == "publication_review_url_placeholder_missing"
    assert review_error["message"] =~ "Review: pending"
  end

  describe "payload/1 — catch-all" do
    test "unknown atom renders the Aiur catch-all message with inspected reason" do
      result = Errors.payload(:some_unknown_error)
      assert result["error"]["message"] == "Aiur tool execution failed."
      assert result["error"]["reason"] == ":some_unknown_error"
    end

    test "unknown tuple renders the Aiur catch-all message" do
      result = Errors.payload({:something_weird, "detail"})
      assert result["error"]["message"] == "Aiur tool execution failed."
    end
  end
end
