defmodule Aiur.Orchestrator.ReconcilerRecoveryTest do
  use Aiur.TestSupport

  alias Aiur.{Issue, TrackerIdentity}
  alias Aiur.Orchestrator
  alias Aiur.Orchestrator.{Reconciler, State}

  describe "blocking Command running-agent stop (#1965)" do
    test "stops a running agent when its ticket opens a blocking Command" do
      parent = self()
      identity = tracker_identity("I-blocked-running")

      issue = %Issue{
        id: "issue-blocked-running",
        identifier: "I-blocked-running",
        state: "in-progress",
        tracker_identity: identity
      }

      state = %State{
        blocked_ticket_ids: MapSet.new([{:github, String.downcase(identity.owner), String.downcase(identity.repository), identity.identifier}]),
        running: %{
          issue.id => %{
            pid: nil,
            ref: make_ref(),
            identifier: issue.identifier,
            issue: issue,
            started_at: DateTime.utc_now(),
            control: %{status: :working}
          }
        },
        claimed: MapSet.new([issue.id])
      }

      result =
        Reconciler.reconcile_issue_state(
          issue,
          state,
          MapSet.new(["in-progress"]),
          MapSet.new(),
          fn observed_identity, lifecycle ->
            send(parent, {observed_identity, lifecycle})
            :ok
          end
        )

      assert_received {^identity, :replaced}
      refute Map.has_key?(result.running, issue.id)
      refute MapSet.member?(result.claimed, issue.id)
    end

    test "does not stop a running agent when the blocked set is unknown or the store is unavailable" do
      for blocked_ticket_ids <- [nil, :unavailable, MapSet.new(["other-issue"])] do
        issue = %Issue{
          id: "issue-stays-running",
          identifier: "I-stays-running",
          state: "in-progress"
        }

        state = %State{
          blocked_ticket_ids: blocked_ticket_ids,
          running: %{
            issue.id => %{
              pid: nil,
              ref: make_ref(),
              identifier: issue.identifier,
              issue: issue,
              started_at: DateTime.utc_now(),
              control: %{status: :working}
            }
          },
          claimed: MapSet.new([issue.id])
        }

        result =
          Reconciler.reconcile_issue_state(
            issue,
            state,
            MapSet.new(["in-progress"]),
            MapSet.new(),
            fn _identity, _lifecycle -> :ok end
          )

        assert Map.has_key?(result.running, issue.id),
               "a running agent must survive blocked_ticket_ids=#{inspect(blocked_ticket_ids)}"
      end
    end
  end

  describe "maybe_reactivate_or_refresh/2 before_run_failure recovery" do
    test "resumes a before_run_failure pause on an active-state issue" do
      issue = %Issue{
        id: "issue-brf",
        identifier: "issue-brf",
        state: "rework",
        tracker_identity: tracker_identity("I-before-run-failure")
      }

      entry = %{
        pid: self(),
        identifier: "issue-brf",
        issue: issue,
        control: paused_control(),
        paused_reason: :before_run_failure
      }

      state = %State{running: %{"issue-brf" => entry}, max_concurrent_agents: 10}

      result = Reconciler.maybe_reactivate_or_refresh(state, issue)

      # The parked agent is blocked in AgentRunner.wait_for_before_run_resume/3;
      # a transient hook failure must self-heal by delivering the resume signal
      # to its live pid, not sit paused forever.
      assert_receive {:resume_agent, request_id, 1}, 1000

      assert {:noreply, resumed_state} =
               Orchestrator.handle_info(
                 {:worker_control_state, "issue-brf", :working, %{request_id: request_id, generation: 1}},
                 result
               )

      assert get_in(resumed_state.running, ["issue-brf", :control, :status]) == :working
    end
  end

  defp paused_control do
    %{
      status: :paused,
      can_interrupt: true,
      application_confirmation: :confirmed,
      generation: 1,
      version: 0
    }
  end

  defp tracker_identity(provider_id) do
    %TrackerIdentity{
      version: 1,
      status: :joinable,
      kind: :github,
      owner: "owner",
      repository: "repo",
      provider_id: provider_id,
      identifier: "42",
      reason: nil
    }
  end
end
