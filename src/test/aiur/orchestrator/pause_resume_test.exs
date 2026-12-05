defmodule Aiur.Orchestrator.PauseResumeTest.CrashingOrchestrator do
  @moduledoc false
  use GenServer

  def init(:ok), do: {:ok, :ok}
  def handle_call(_request, _from, _state), do: raise("control handler blew up")
end

defmodule Aiur.Orchestrator.PauseResumeTest do
  use ExUnit.Case, async: true

  import ExUnit.CaptureLog

  alias Aiur.Orchestrator.{PauseResume, State}
  alias Aiur.Orchestrator.PauseResumeTest.CrashingOrchestrator

  # #1634: `:unavailable` reaches the operator as "orchestrator unavailable" —
  # the daemon is not there to answer. A crash raised inside a live, answering
  # orchestrator must not borrow that diagnosis; it has to carry its own reason.
  test "a crash inside a live orchestrator keeps its reason instead of claiming unavailable" do
    {:ok, pid} = GenServer.start(CrashingOrchestrator, :ok)

    capture_log(fn ->
      assert {:error, {:orchestrator_call_failed, reason}} = PauseResume.resume_agent(pid, "repo#44")
      assert inspect(reason) =~ "control handler blew up"
    end)

    # The pause path shares the same wrapper, so it must classify identically.
    {:ok, pause_pid} = GenServer.start(CrashingOrchestrator, :ok)

    capture_log(fn ->
      assert {:error, {:orchestrator_call_failed, _}} = PauseResume.pause_agent(pause_pid, "repo#44")
    end)
  end

  test "a genuinely absent orchestrator still reports unavailable" do
    {:ok, pid} = GenServer.start(CrashingOrchestrator, :ok)
    ref = Process.monitor(pid)
    Process.exit(pid, :kill)
    assert_receive {:DOWN, ^ref, :process, ^pid, :killed}, 1000

    assert PauseResume.resume_agent(pid, "repo#44") == {:error, :unavailable}
    assert PauseResume.resume_agent(:no_such_orchestrator_process, "repo#44") == {:error, :unavailable}
  end

  test "sets control status only for a known running entry" do
    state = %State{running: %{"known" => %{control: %{status: :working}}}}

    updated_state = PauseResume.put_running_control_status(state, "known", :paused)

    assert get_in(updated_state.running, ["known", :control, :status]) == :paused
    assert PauseResume.put_running_control_status(state, "missing", :paused) == state
  end

  test "resets the Codex timestamp for a known entry" do
    now = DateTime.utc_now()
    running = %{"known" => %{last_codex_timestamp: nil}}

    assert get_in(PauseResume.reset_last_codex_timestamp(running, "known", now), ["known", :last_codex_timestamp]) == now
    assert PauseResume.reset_last_codex_timestamp(running, "missing", now) == running
  end

  test "only an operator resume resets a max-duration clock" do
    started_at = DateTime.add(DateTime.utc_now(), -60, :second)
    now = DateTime.utc_now()
    running = %{"capped" => %{started_at: started_at, paused_reason: :max_agent_duration}}

    assert %{started_at: ^now} = PauseResume.reset_duration_clock_if_capped(running, "capped", now, true)["capped"]
    refute Map.has_key?(PauseResume.reset_duration_clock_if_capped(running, "capped", now, true)["capped"], :paused_reason)

    assert %{started_at: ^started_at} = PauseResume.reset_duration_clock_if_capped(running, "capped", now, false)["capped"]
    refute Map.has_key?(PauseResume.reset_duration_clock_if_capped(running, "capped", now, false)["capped"], :paused_reason)
  end

  test "preserves unrelated pause markers on resume" do
    running = %{"paused" => %{paused_reason: :operator}}

    assert PauseResume.reset_duration_clock_if_capped(running, "paused", DateTime.utc_now(), true) == running
  end

  test "completed replacement preserves state committed by a rejected admission" do
    issue = %Aiur.Issue{id: "known", identifier: "repo#known", title: "Known", state: "in-progress", labels: ["agent:in-progress"]}

    running_entry = %{
      issue: issue,
      identifier: issue.identifier,
      completed_provenance: true,
      control: %{status: :completed}
    }

    state = %State{
      running: %{issue.id => running_entry},
      max_concurrent_agents: 1,
      effective_concurrent_agents: 1
    }

    rejected = %{state | claimed: MapSet.new(["durably-tripped"])}

    assert ^rejected =
             PauseResume.dispatch_completed_replacement(state, running_entry, issue,
               admit_fun: fn _state, ^issue, nil ->
                 {:error, :thrash_circuit_open, rejected}
               end,
               replace_fun: fn _, _, _, _ -> flunk("rejected admission must not replace") end
             )
  end

  test "completed replacement returns the exact redispatch admission deferral" do
    issue = %Aiur.Issue{id: "known", identifier: "repo#known", title: "Known", state: "in-progress", labels: ["agent:in-progress"]}

    running_entry = %{
      issue: issue,
      identifier: issue.identifier,
      completed_provenance: true,
      control: %{status: :completed}
    }

    state = %State{
      running: %{issue.id => running_entry},
      max_concurrent_agents: 2,
      effective_concurrent_agents: 2
    }

    rejected = %{state | claimed: MapSet.new(["admission-audited"])}

    assert {{:error, {:redispatch_deferred, :preferred_worker_unavailable}}, ^rejected} =
             PauseResume.dispatch_completed_replacement_result(state, running_entry, issue,
               admit_fun: fn _state, ^issue, nil ->
                 {:error, :preferred_worker_unavailable, rejected}
               end,
               replace_fun: fn _, _, _, _ -> flunk("rejected admission must not replace") end
             )
  end

  test "completed replacement deferral snapshots the effective ceiling and sample time" do
    issue = %Aiur.Issue{id: "completed", identifier: "repo#completed", title: "Completed", state: "in-progress"}

    completed_entry = %{
      issue: issue,
      identifier: issue.identifier,
      completed_provenance: true,
      control: %{status: :completed}
    }

    occupied =
      Map.new(1..4, fn index ->
        id = "occupied-#{index}"
        {id, %{issue: %Aiur.Issue{id: id, identifier: "repo##{index}", state: "in-progress"}, control: %{status: :working}}}
      end)

    measured_at = DateTime.add(DateTime.utc_now(), -12, :second)

    state = %State{
      running: Map.put(occupied, issue.id, completed_entry),
      max_concurrent_agents: 8,
      session_max_concurrent_agents: 8,
      effective_concurrent_agents: 4,
      dispatch_capacity_sample: %{observed_at: measured_at}
    }

    assert {{:error, {:redispatch_deferred, {:max_concurrent_agents_reached, detail}}}, _state} =
             PauseResume.dispatch_completed_replacement_result(state, completed_entry, issue)

    assert detail == %{
             occupied: 4,
             effective: 4,
             configured: 8,
             session_max: 8,
             measured_at: measured_at
           }
  end

  @tag :tmp_dir
  test "a blocking Command gates completed replacement even with an older dispatch snapshot", %{tmp_dir: dir} do
    store = start_supervised!({Aiur.DecisionStore, name: nil, state_dir: dir})
    url = "https://github.com/aiur-team/aiur/issues/632"
    issue = %Aiur.Issue{id: "632", identifier: "632", url: url, state: "in-progress"}
    entry = %{issue: issue, completed_provenance: true, control: %{status: :completed}}
    state = %State{running: %{issue.id => entry}, max_concurrent_agents: 1, blocked_ticket_ids: MapSet.new()}

    assert {:ok, %{decision: %{blocking: true}}} =
             Aiur.Commands.request(%{question: "Has the prerequisite deployed?", blocking: true}, [ticket: %{identifier: issue.identifier, url: url}], store)

    assert {{:error, {:redispatch_deferred, :blocked_on_decision}}, waiting} =
             PauseResume.dispatch_completed_replacement_result(state, entry, issue,
               decision_store: store,
               admit_fun: fn _, _, _ -> flunk("a blocked ticket reached redispatch admission") end
             )

    assert waiting.running[issue.id].control.status == :completed
  end

  test "queued resume returns the recorded dispatch decline instead of a bare category" do
    issue = %Aiur.Issue{id: "known", identifier: "repo#known", title: "Known", state: "in-progress", labels: ["agent:in-progress"]}
    state = %State{last_polled_issues: %{issue.id => issue}}

    declined = %{state | dispatch_declines: %{issue.id => :missing_after_revalidation}}

    assert {{:error, {:dispatch_failed, {:dispatch_declined, :missing_after_revalidation}}}, ^declined} =
             PauseResume.dispatch_resumed_queued_issue(state, issue, dispatch_fun: fn ^state, ^issue -> declined end)
  end

  test "queued resume says explicitly when no dispatch cause can be determined" do
    issue = %Aiur.Issue{id: "known", identifier: "repo#known", title: "Known", state: "in-progress", labels: ["agent:in-progress"]}
    state = %State{last_polled_issues: %{issue.id => issue}}

    assert {{:error, {:dispatch_failed, :cause_unknown}}, ^state} =
             PauseResume.dispatch_resumed_queued_issue(state, issue, dispatch_fun: fn ^state, ^issue -> state end)
  end

  test "queued resume returns concrete pre-dispatch capacity and state causes" do
    issue = %Aiur.Issue{id: "known", identifier: "repo#known", title: "Known", state: "in-progress", labels: ["agent:in-progress"]}
    state = %State{last_polled_issues: %{issue.id => issue}}

    for {decline, expected} <- [
          worker_capacity: :no_worker_capacity,
          state_capacity: :state_capacity,
          fleet_capacity: :fleet_capacity,
          inactive_state: {:dispatch_declined, :inactive_state}
        ] do
      assert {{:error, {:dispatch_failed, ^expected}}, ^state} =
               PauseResume.dispatch_resumed_queued_issue(state, issue,
                 dispatch_decision_fun: fn ^issue, ^state -> {:skip, decline} end,
                 dispatch_fun: fn _, _ -> flunk("a declined issue must not dispatch") end
               )
    end
  end
end
