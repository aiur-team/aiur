defmodule Aiur.LandingWatch.ApprovedLandingFailureTest do
  use ExUnit.Case, async: true

  alias Aiur.LandingWatch

  test "failed CI on an approved auto-merging PR does not route rework" do
    observation = %{
      approved_observation()
      | auto_merge_request: %{"enabledAt" => "2026-10-16T07:54:08Z"}
    }

    assert :ok = process(observation)
    refute_received :rework
  end

  test "failed CI on an approved queued PR does not route rework" do
    observation = %{approved_observation() | merge_queue_entry: %{"id" => "MQE_1"}}
    assert :ok = process(observation)
    refute_received :rework
  end

  test "failed CI on an approved PR that is not landing still routes rework" do
    assert :ok = process(approved_observation())
    assert_received :rework
  end

  test "an observation without landing fields holds rework and raises attention" do
    observation = Map.drop(approved_observation(), [:auto_merge_request, :merge_queue_entry])
    assert :ok = process(observation)
    assert_received {:alert, "system.pr.landing.state_unavailable"}
    refute_received :rework
  end

  test "on-green queues a green open PR without calling the approval gate" do
    parent = self()

    observation = %{
      approved_observation()
      | review_decision: nil,
        raw: %{
          "state" => "OPEN",
          "reviewDecision" => nil,
          "headRefOid" => "head-sha",
          "isDraft" => false,
          "reviews" => %{"nodes" => []}
        }
    }

    assert :ok =
             LandingWatch.process(observation,
               merge_on_green_fun: fn -> true end,
               approved_fun: fn _, _ ->
                 flunk("approval gate must be bypassed for on-green mode")
               end,
               required_checks_fun: fn _ -> {:ok, [%{name: "ci gate", app_id: nil}]} end,
               ci_status_fun: fn _, _ ->
                 {:ok,
                  %{
                    check_runs: [
                      %{"name" => "ci gate", "status" => "completed", "conclusion" => "success"}
                    ],
                    commit_status: %{"state" => "success", "statuses" => []}
                  }}
               end,
               ticket_state_fun: fn _, _ ->
                 {:ok, %{state: "ci-wait", paused?: false, held?: false}}
               end,
               revalidate_fun: fn number, head, opts ->
                 send(parent, {:revalidated, number, head, Keyword.get(opts, :merge_on_green?)})
                 :ok
               end,
               attribution_fun: fn _ -> {:ok, :clean} end,
               enqueue_fun: fn _ ->
                 send(parent, :queued)
                 {:ok, "entry-1"}
               end,
               journal_path: journal_path()
             )

    assert_received :queued
    assert_received {:revalidated, 17, "head-sha", true}
  end

  test "on-green does not enqueue tickets waiting in human review" do
    observation = on_green_observation()

    assert :ok = process_on_green(observation, [passing_gate()], "success", "human-review")
    refute_received :queued
  end

  test "on-green waits when a required check is pending or red" do
    pending = %{"name" => "ci gate", "status" => "in_progress"}
    failed = %{"name" => "ci gate", "status" => "completed", "conclusion" => "failure"}

    assert :ok = process_on_green(on_green_observation(), [pending], "pending")
    refute_received :queued

    assert :ok = process_on_green(on_green_observation(), [failed], "failure")
    refute_received :queued
  end

  defp process_on_green(observation, runs, commit_state, ticket_state \\ "ci-wait") do
    parent = self()

    LandingWatch.process(observation,
      merge_on_green_fun: fn -> true end,
      required_checks_fun: fn _ -> {:ok, [%{name: "ci gate", app_id: nil}]} end,
      ci_status_fun: fn _, _ ->
        {:ok, %{check_runs: runs, commit_status: %{"state" => commit_state, "statuses" => []}}}
      end,
      jobs_fun: fn _, _ -> {:ok, []} end,
      ticket_state_fun: fn _, _ -> {:ok, %{state: ticket_state, paused?: false, held?: false}} end,
      rerun_classifier_fun: fn _, _, _, _ -> {:ok, :rework} end,
      rework_fun: fn _, _, _ -> :ok end,
      attribution_fun: fn _ -> {:ok, :clean} end,
      enqueue_fun: fn _ -> send(parent, :queued) && {:ok, "entry"} end,
      journal_path: journal_path()
    )
  end

  defp on_green_observation do
    %{
      number: 17,
      node_id: "PR_node",
      head: "head-sha",
      draft?: false,
      review_decision: nil,
      merge_queue_entry: nil,
      auto_merge_request: nil,
      rest: %{"head" => %{"ref" => "aiur/17-work"}},
      raw: %{"state" => "OPEN", "headRefOid" => "head-sha", "isDraft" => false}
    }
  end

  defp passing_gate,
    do: %{"name" => "ci gate", "status" => "completed", "conclusion" => "success"}

  defp process(observation) do
    parent = self()

    LandingWatch.process(observation,
      approved_fun: fn _, _ -> {:ok, true} end,
      required_checks_fun: fn _ -> {:ok, [%{name: "ci gate", app_id: nil}]} end,
      ci_status_fun: fn _, _ ->
        {:ok,
         %{check_runs: [failed_gate()], commit_status: %{"state" => "success", "statuses" => []}}}
      end,
      jobs_fun: fn 99, _ ->
        {:ok,
         [
           %{
             "name" => "ci gate",
             "conclusion" => "failure",
             "steps" => [%{"conclusion" => "failure"}]
           }
         ]}
      end,
      alert_emitter: fn topic, _details ->
        send(parent, {:alert, topic})
        :ok
      end,
      rerun_classifier_fun: fn _, _, _, _ -> {:ok, :rework} end,
      journal_path: journal_path(),
      rework_fun: fn _, _, _ ->
        send(parent, :rework)
        :ok
      end
    )
  end

  defp approved_observation do
    %{
      number: 17,
      node_id: "PR_node",
      head: "head-sha",
      draft?: false,
      review_decision: "APPROVED",
      merge_queue_entry: nil,
      auto_merge_request: nil,
      rest: %{"head" => %{"ref" => "aiur/17-work"}},
      raw: %{
        "reviewDecision" => "APPROVED",
        "headRefOid" => "head-sha",
        "isDraft" => false,
        "reviews" => %{"nodes" => [%{"commit" => %{"oid" => "head-sha"}}]}
      }
    }
  end

  defp journal_path do
    path =
      Path.join(
        System.tmp_dir!(),
        "landing-approved-failure-#{System.unique_integer([:positive])}.json"
      )

    ExUnit.Callbacks.on_exit(fn -> Aiur.TestCleanup.rm_rf!(path) end)
    path
  end

  defp failed_gate do
    %{
      "id" => 50,
      "run_id" => 99,
      "name" => "ci gate",
      "status" => "completed",
      "conclusion" => "failure",
      "check_suite" => %{"id" => 100}
    }
  end
end
