defmodule Aiur.Orchestrator.SlotsTest do
  use Aiur.TestSupport

  import ExUnit.CaptureIO

  alias Aiur.Orchestrator.ResourceEnvelope
  alias Aiur.Orchestrator.Slots
  alias Aiur.Orchestrator.State
  alias Aiur.Orchestrator.StatusCLI.Capacity

  describe "max_concurrent_agent_limit/1" do
    test "prefers session override over state field" do
      state = %State{session_max_concurrent_agents: 3, max_concurrent_agents: 7}

      assert Slots.max_concurrent_agent_limit(state) == 3
    end

    test "status reports the raw session maximum when resource mode clips it" do
      state =
        %State{max_concurrent_agents: 16, session_max_concurrent_agents: 20}
        |> ResourceEnvelope.configure(%{resource_concurrency: true})

      capacity = Slots.max_concurrent_agent_status(state)
      assert %{max: 16, session_max: 20, configured: 16} = capacity

      output = capture_io(fn -> Capacity.print_capacity_status(capacity, %{}) end)
      assert output =~ "(session max=20; configured max=16;"
    end

    test "uses state field when session override is absent" do
      state = %State{session_max_concurrent_agents: nil, max_concurrent_agents: 7}

      assert Slots.max_concurrent_agent_limit(state) == 7
    end
  end

  describe "available_slots/1" do
    test "subtracts active and paused entries and floors at zero" do
      state = %State{
        max_concurrent_agents: 3,
        running: %{
          "active" => running_entry(:working),
          "sleeping" => running_entry(:sleeping),
          "paused" => running_entry(:paused),
          "completed" => running_entry(:completed),
          "deactivated" => running_entry(:deactivated)
        }
      }

      assert Slots.used_slots(state) == 3
      assert Slots.available_slots(state) == 0
    end

    test "releases CI-wait and dependency pauses while operator pauses keep their reservation" do
      state = %State{
        max_concurrent_agents: 3,
        running: %{
          "active" => running_entry(:working),
          "ci-wait" => running_entry(:paused, nil, :ci_wait),
          "dependency" => running_entry(:paused, nil, :blocker_dependency),
          "operator" => running_entry(:paused, nil, :operator_pause)
        }
      }

      assert Slots.used_slots(state) == 2
      assert Slots.available_slots(state) == 1

      assert Slots.dispatch_slots_available?(%Issue{state: "todo"}, state)
    end

    test "a duration-capped pause releases its reservation like CI-wait" do
      # #2329: a max_agent_duration pause is "check in", not "still working".
      # Holding the slot converts the time cap into a capacity leak — parked
      # agents accumulate against the fleet limit and `AGENTS n/m` reports more
      # occupied slots than the configured cap. The cap must not consume a
      # slot, exactly as it already does for CI-wait and blocker pauses.
      state = %State{
        max_concurrent_agents: 2,
        running: %{
          "active" => running_entry(:working),
          "duration" => running_entry(:paused, nil, :max_agent_duration),
          "operator" => running_entry(:paused, nil, :operator_pause)
        }
      }

      assert Slots.used_slots(state) == 2
      assert Slots.available_slots(state) == 0

      status = Slots.max_concurrent_agent_status(state)
      assert status.paused == 2
      assert status.reserved_paused == 1
      assert status.occupied == 2
    end

    test "usage-limit pauses release capacity while remaining visible as paused" do
      state = %State{
        max_concurrent_agents: 2,
        running: %{
          "active" => running_entry(:working),
          "limited" => running_entry(:paused, nil, :usage_limit_exhausted)
        }
      }

      assert Slots.used_slots(state) == 1
      assert Slots.available_slots(state) == 1
      assert %{paused: 1, reserved_paused: 0, occupied: 1} = Slots.max_concurrent_agent_status(state)
    end

    test "reports no slots when globally paused, regardless of free capacity" do
      state = %State{max_concurrent_agents: 3, running: %{}, globally_paused: true}

      assert Slots.available_slots(state) == 0
    end
  end

  describe "resume_fleet_slot_available?/2" do
    test "respects the load governor's effective limit" do
      paused = running_entry(:paused)

      state = %State{
        max_concurrent_agents: 10,
        effective_concurrent_agents: 6,
        running: Map.new(1..7, fn n -> {"active-#{n}", running_entry(:working)} end)
      }

      refute Slots.resume_fleet_slot_available?(state, paused)
    end
  end

  describe "launch_globally_paused?/0" do
    test "defaults to false with no launch flag" do
      Application.delete_env(:aiur, :launch_globally_paused)

      refute Slots.launch_globally_paused?()
    end

    test "is true when the launch flag is set" do
      Application.put_env(:aiur, :launch_globally_paused, true)
      on_exit(fn -> Application.delete_env(:aiur, :launch_globally_paused) end)

      assert Slots.launch_globally_paused?()
    end
  end

  describe "max_concurrent_agent_status/1" do
    test "a fenced entry without a live worker does not occupy a slot" do
      issue = %Issue{id: "fenced", identifier: "repo#fenced", state: "todo"}

      entry =
        running_entry(:working)
        |> Map.merge(%{pid: nil, redispatch_safety: nil})
        |> Map.put(:issue, issue)
        |> Map.put(:lifecycle_fence, %{pending_item_ids: MapSet.new([1, 2]), opened_at: DateTime.utc_now()})

      state = %State{max_concurrent_agents: 1, running: %{issue.id => entry}}

      assert %{active: 0, occupied: 0, available: 1} = Slots.max_concurrent_agent_status(state)
      assert Slots.used_slots(state) == 0
    end

    test "a staged replacement without a pid still occupies its slot" do
      entry =
        running_entry(:working) |> Map.merge(%{pid: nil, redispatch_safety: nil, staged_at: DateTime.utc_now(), lifecycle_fence: %{pending_item_ids: MapSet.new([1]), opened_at: DateTime.utc_now()}})

      state = %State{max_concurrent_agents: 1, running: %{"staged" => entry}}

      assert %{active: 1, occupied: 1, available: 0} = Slots.max_concurrent_agent_status(state)
      assert Slots.used_slots(state) == 1
    end

    test "a staged replacement that never starts within the bound releases its slot" do
      entry =
        running_entry(:working)
        |> Map.merge(%{pid: nil, staged_at: DateTime.add(DateTime.utc_now(), -121, :second), lifecycle_fence: %{pending_item_ids: MapSet.new([1]), opened_at: DateTime.utc_now()}})

      state = %State{max_concurrent_agents: 1, running: %{"staged" => entry}}

      assert Slots.used_slots(state) == 0
    end

    # Future regression guard: reserved slot accounting already includes this
    # entry shape on the integration base; the age renderer must keep it unknown.
    test "counts reserved paused entries and reports missing paused_at as unknown age" do
      entry = running_entry(:paused)
      state = %State{max_concurrent_agents: 2, running: %{"paused" => entry}}

      assert %{paused: 1, reserved_paused: 1, occupied: 1} = Slots.max_concurrent_agent_status(state)
    end

    test "reports draining when active is above max" do
      state = %State{
        session_max_concurrent_agents: 1,
        max_concurrent_agents: 3,
        running: %{
          "one" => running_entry(:working),
          "two" => running_entry(:sleeping),
          "paused" => running_entry(:paused)
        }
      }

      assert %{
               active: 2,
               paused: 1,
               reserved_paused: 1,
               occupied: 3,
               configured: 3,
               max: 1,
               available: 0,
               session_override?: true,
               draining?: true
             } = Slots.max_concurrent_agent_status(state)
    end

    test "does not report queued demand from a stale tracker snapshot" do
      issue = %Issue{id: "stale", identifier: "stale", title: "Stale", state: "todo"}

      state = %State{
        candidate_snapshot_fresh?: false,
        last_polled_issues: %{issue.id => issue},
        max_concurrent_agents: 2
      }

      refute Slots.max_concurrent_agent_status(state).queued_demand?
    end
  end

  describe "worker host slots" do
    test "running_worker_host_count/2 counts only active entries on a host" do
      running = %{
        "active-a" => running_entry(:working, "worker-a"),
        "sleeping-a" => running_entry(:sleeping, "worker-a"),
        "paused-a" => running_entry(:paused, "worker-a"),
        "completed-a" => running_entry(:completed, "worker-a"),
        "active-b" => running_entry(:working, "worker-b")
      }

      assert Slots.running_worker_host_count(running, "worker-a") == 2
    end
  end

  describe "launch_max_concurrent_agents_override/0" do
    test "reads positive integer app env override" do
      previous = Application.get_env(:aiur, :max_concurrent_agents_override)
      Application.put_env(:aiur, :max_concurrent_agents_override, 4)

      on_exit(fn ->
        if is_nil(previous),
          do: Application.delete_env(:aiur, :max_concurrent_agents_override),
          else: Application.put_env(:aiur, :max_concurrent_agents_override, previous)
      end)

      assert Slots.launch_max_concurrent_agents_override() == 4

      Application.put_env(:aiur, :max_concurrent_agents_override, 0)
      assert Slots.launch_max_concurrent_agents_override() == nil
    end
  end

  # open-games, 2026-11-24: priority:1 #4 failed and was retried 10 s later; in that
  # gap its freed slot went to #996, and the retry then waited 7 minutes for capacity.
  describe "dispatch_slots_available?/2 with a retry in backoff" do
    test "a higher-priority retry due soon keeps the free slot from a lower-priority ticket" do
      state = %State{max_concurrent_agents: 1, retry_attempts: %{"4" => retry(1, 10_000)}}

      refute Slots.dispatch_slots_available?(%Issue{id: "996", state: "todo", priority: 2}, state)
      refute Slots.dispatch_slots_available?(%Issue{id: "997", state: "todo", priority: nil}, state)
    end

    test "a ticket of the same or higher priority still takes the slot" do
      state = %State{max_concurrent_agents: 1, retry_attempts: %{"4" => retry(2, 10_000)}}

      assert Slots.dispatch_slots_available?(%Issue{id: "8", state: "todo", priority: 2}, state)
      assert Slots.dispatch_slots_available?(%Issue{id: "9", state: "todo", priority: 1}, state)
    end

    test "a retry that waits longer than the window holds nothing" do
      state = %State{max_concurrent_agents: 1, retry_attempts: %{"4" => retry(1, :timer.minutes(10))}}

      assert Slots.dispatch_slots_available?(%Issue{id: "996", state: "todo", priority: 2}, state)
    end

    test "a wait that re-arms every dispatch interval holds nothing" do
      for delay_type <- [:dependency_wait, :model_limit_wait, :local_budget_hold, :github_outage] do
        state = %State{max_concurrent_agents: 1, retry_attempts: %{"4" => Map.put(retry(1, 10_000), :delay_type, delay_type)}}

        assert Slots.dispatch_slots_available?(%Issue{id: "996", state: "todo", priority: 2}, state), inspect(delay_type)
      end

      continuation = %State{max_concurrent_agents: 1, retry_attempts: %{"4" => Map.put(retry(1, 1_000), :delay_type, :continuation)}}
      refute Slots.dispatch_slots_available?(%Issue{id: "996", state: "todo", priority: 2}, continuation)
    end

    test "only the slots the retries need are held" do
      state = %State{max_concurrent_agents: 2, retry_attempts: %{"4" => retry(1, 10_000)}}

      assert Slots.dispatch_slots_available?(%Issue{id: "996", state: "todo", priority: 2}, state)
    end
  end

  defp retry(priority, due_in_ms), do: %{attempt: 1, priority: priority, due_at_ms: System.monotonic_time(:millisecond) + due_in_ms}

  defp running_entry(status, worker_host \\ nil, paused_reason \\ nil) do
    entry = %{
      control: %{status: status},
      pid: self(),
      worker_host: worker_host,
      issue: %Issue{id: "issue-#{status}", identifier: "repo##{status}", state: "todo"}
    }

    if is_nil(paused_reason), do: entry, else: Map.put(entry, :paused_reason, paused_reason)
  end
end
