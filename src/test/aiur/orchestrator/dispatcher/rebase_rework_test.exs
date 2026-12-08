defmodule Aiur.Orchestrator.Dispatcher.RebaseReworkTest do
  use Aiur.TestSupport

  alias Aiur.{Issue, Workflow}
  alias Aiur.Orchestrator.{DispatchCandidates, Dispatcher, Dispatcher.RebaseRework, DispatchPolicy, EventTopics, State, TicketTransition}
  alias Aiur.Orchestrator.Dispatcher.RebaseRework.Marks
  alias Aiur.Orchestrator.PauseResume.Resume
  alias Aiur.Orchestrator.StatusReport.RowFacts
  alias Aiur.TicketLedger.Reasons

  setup do
    write_workflow_file!(Workflow.workflow_file_path(),
      tracker_kind: "memory",
      tracker_active_states: ["todo", "in-progress", "rework"],
      max_concurrent_agents: 3,
      max_cpu_pressure: 20.0,
      target_cpu_pressure: 10.0
    )

    fresh = issue("fresh", "todo", priority: 0)
    rebase = issue("rebase", "rework", priority: 3)
    Application.put_env(:aiur, :memory_tracker_issues, [fresh, rebase])
    :ok = RebaseRework.mark(rebase.identifier, true)
    %{fresh: fresh, rebase: rebase}
  end

  test "sorts a marked rework ahead of fresh tickets", %{fresh: fresh, rebase: rebase} do
    assert [%{id: first} | _] = DispatchCandidates.order([fresh, rebase], DispatchPolicy.terminal_state_set())
    assert first == rebase.id
  end

  test "starts past a saturated CPU gate and a full fleet", %{fresh: fresh, rebase: rebase} do
    state = poll(full_state(), [fresh, rebase], 95.0)

    assert state.rebase_workers == %{rebase.id => true}
    assert Map.has_key?(state.running, rebase.id)
    refute Map.has_key?(state.running, fresh.id)
    assert state.priority_dispatch_reservations == %{}
    assert RowFacts.capacity_choice(state.running[rebase.id], state) =~ "rebase-only rework"
  end

  test "starts when no slot is free and the CPU gate is open", %{rebase: rebase} do
    assert Map.has_key?(poll(full_state(), [rebase], 1.0).running, rebase.id)
  end

  test "holds a second rework while the reserved slot is taken", %{rebase: rebase} do
    second = issue("rebase-2", "rework")
    Application.put_env(:aiur, :memory_tracker_issues, [rebase, second])
    :ok = RebaseRework.mark(second.identifier, true)

    state = full_state() |> poll([rebase, second], 95.0) |> poll([rebase, second], 95.0)

    assert Enum.count([rebase.id, second.id], &Map.has_key?(state.running, &1)) == 1
  end

  test "a resume into the reserved slot holds it against the next poll", %{rebase: rebase} do
    second = issue("rebase-2", "rework")
    Application.put_env(:aiur, :memory_tracker_issues, [rebase, second])
    :ok = RebaseRework.mark(second.identifier, true)
    parked = %{issue: rebase, identifier: rebase.identifier, control: %{status: :deactivated}, worker_host: nil}
    state = full_state()
    state = %{state | running: Map.put(state.running, rebase.id, parked)}

    assert {{:ok, :reactivated}, state} = Resume.reactivate_issue(state, parked, dispatch_opts([rebase, second]))
    assert state.rebase_workers == %{rebase.id => true}
    refute RebaseRework.slot_free?(state)
    refute Map.has_key?(poll(state, [second], 95.0).running, second.id)
  end

  test "a reserved start holds the slot even if its mark is cleared while pending", %{rebase: rebase} do
    state = RebaseRework.reserve(full_state(), rebase.id)
    :ok = RebaseRework.mark(rebase.identifier, false)
    state = %{state | running: Map.put(state.running, rebase.id, %{issue: rebase, pid: self(), control: %{status: :working}})}

    state = RebaseRework.started(state, rebase)

    assert state.rebase_workers == %{rebase.id => true}
    refute RebaseRework.slot_free?(state)
  end

  test "a failed reactivation start keeps the priority", %{rebase: rebase} do
    parked = %{issue: rebase, identifier: rebase.identifier, control: %{status: :deactivated}, worker_host: nil}
    state = %{full_state() | running: %{rebase.id => parked}, max_concurrent_agents: 3}
    opts = Keyword.put(dispatch_opts([rebase]), :start_runner_task_fun, fn _, _, _, _, _ -> {:error, :boom} end)

    assert {{:error, _reason}, state} = Resume.reactivate_issue(state, parked, opts)
    assert state.rebase_workers == %{}
    assert RebaseRework.waiting?(rebase)
  end

  test "marks are read from memory and reloaded from the ledger after a restart", %{rebase: rebase} do
    persisted()
    assert Reasons.rebase_only?(rebase.identifier)

    :ok = Reasons.record_rebase_only(rebase.identifier, false)
    assert RebaseRework.waiting?(rebase)

    :ok = Reasons.record_rebase_only(rebase.identifier, true)
    :ok = Supervisor.terminate_child(Aiur.Supervisor, Marks)
    refute RebaseRework.waiting?(rebase)
    {:ok, _pid} = Supervisor.restart_child(Aiur.Supervisor, Marks)
    assert RebaseRework.waiting?(rebase)
  end

  test "a reservation keeps the slot taken while its claim is pending, even once running", %{rebase: rebase} do
    pending = %{make_ref() => %{key: {:rework_claim, rebase.id}}}
    state = %{RebaseRework.reserve(full_state(), rebase.id) | tracker_tasks: pending}
    state = %{state | running: Map.put(state.running, rebase.id, %{control: %{status: :working}})}

    refute RebaseRework.slot_free?(state)
  end

  test "the next poll drops a reservation whose start failed", %{rebase: rebase} do
    state = RebaseRework.reserve(full_state(), rebase.id)

    assert poll(state, [], 1.0).priority_dispatch_reservations == %{}
  end

  test "gives a rework with review findings no priority", %{fresh: fresh, rebase: rebase} do
    RebaseRework.review_feedback(%State{}, rebase.identifier, %{comment: %{state: "CHANGES_REQUESTED", body: "Fix the race."}})

    assert [%{id: first} | _] = DispatchCandidates.order([fresh, rebase], DispatchPolicy.terminal_state_set())
    assert first == fresh.id
    refute Map.has_key?(poll(full_state(), [fresh, rebase], 95.0).running, rebase.id)
  end

  test "a routed PR review comment clears the priority", %{rebase: rebase} do
    event = %{topic: "ticket.#{rebase.identifier}.pr.review_comment", comment: %{state: "CHANGES_REQUESTED", body: "Fix the race."}}
    EventTopics.route(%State{}, event)

    refute RebaseRework.waiting?(rebase)
  end

  test "an approval keeps the priority", %{rebase: rebase} do
    RebaseRework.review_feedback(%State{}, rebase.identifier, %{"comment" => %{"state" => "APPROVED"}})

    assert RebaseRework.waiting?(rebase)
  end

  test "a memory hold still applies", %{rebase: rebase} do
    assert poll(full_state(), [rebase], 95.0, memory_mb: 1).running |> Map.has_key?(rebase.id) == false
  end

  test "loses the priority once a worker has started", %{rebase: rebase} do
    poll(full_state(), [rebase], 95.0)

    refute RebaseRework.waiting?(rebase)
  end

  test "each rework write decides the priority again" do
    ticket = issue("written", "human-review")
    Application.put_env(:aiur, :memory_tracker_issues, [ticket])
    :ok = TicketTransition.write_state(ticket.identifier, "rework", writer: :landing_watch, rebase_only: true)
    persisted()
    assert Reasons.rebase_only?(ticket.identifier)

    Application.put_env(:aiur, :memory_tracker_issues, [ticket])
    :ok = TicketTransition.write_state(ticket.identifier, "rework", writer: :landing_watch)
    persisted()
    refute Reasons.rebase_only?(ticket.identifier)
  end

  test "status names the dispatch reason for a waiting ticket", %{fresh: fresh, rebase: rebase} do
    assert RowFacts.capacity_waiting(%State{}, :awaiting_dispatch, rebase) == "rebase-only rework"
    assert RowFacts.capacity_waiting(%State{}, :awaiting_dispatch, fresh) == nil
  end

  defp issue(name, state, fields \\ []) do
    id = "#{name}-#{System.unique_integer([:positive])}"

    struct!(
      %Issue{id: id, identifier: id, title: name, state: state, state_labels: [state], selected_backend: "codex", labels: ["agent:#{state}"]},
      fields
    )
  end

  defp full_state do
    running = Map.new(1..5, &{"busy-#{&1}", %{issue: %Issue{id: "busy-#{&1}", state: "in-progress"}, control: %{status: :working}, worker_host: nil}})
    %State{max_concurrent_agents: 3, effective_concurrent_agents: 3, running: running}
  end

  # Waits for the queued ledger writes.
  defp persisted, do: :sys.get_state(Aiur.Project.via(Marks))

  defp dispatch_opts(issues) do
    [
      issue_fetcher: fn ids -> {:ok, Enum.filter(issues, &(&1.id in ids))} end,
      blocked_by_hydrator: &{:ok, &1},
      start_runner_task_fun: fn _, _, _, _, _ -> {:ok, self()} end
    ]
  end

  defp poll(state, issues, pressure, overrides \\ []) do
    opts = dispatch_opts(issues)

    now = System.monotonic_time(:millisecond)
    probes = Map.merge(probes(pressure), Map.new([sampled_at_ms: now, sample_id: now] ++ overrides))

    Dispatcher.maybe_choose_under_load(state, issues, &Dispatcher.maybe_choose(&1, &2, opts), now_ms: now, admission_probes_fun: fn -> probes end)
  end

  defp probes(pressure) do
    %{
      cpu_pressure: %{avg10: pressure, avg60: pressure},
      pressure_threshold: 20.0,
      pressure_target: 10.0,
      memory_mb: 8192,
      memory_threshold_mb: 4096,
      fd_sample: :unavailable,
      runnable: 1,
      run_queue_threshold: nil,
      schedulers: 16,
      load: 1.0,
      load_threshold: nil,
      target: nil,
      cpu_snapshot: :unavailable,
      cpu_headroom: :unavailable,
      provider_backends: []
    }
  end
end
