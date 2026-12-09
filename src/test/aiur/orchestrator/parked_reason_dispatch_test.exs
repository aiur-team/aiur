defmodule Aiur.Orchestrator.ParkedReasonDispatchTest do
  use Aiur.TestSupport

  import ExUnit.CaptureIO

  alias Aiur.AgentControlCLI.Rework
  alias Aiur.AgentQueueStore
  alias Aiur.Memory.Tracker, as: MemoryTracker
  alias Aiur.Orchestrator.{LifecycleFence, State, TrackerTasks}
  alias Aiur.Orchestrator.PauseResume.Resume
  alias Aiur.Workspace.Layout

  defmodule DelayedTracker do
    defdelegate config_module(), to: MemoryTracker
    defdelegate fetch_issue_states_by_ids(ids), to: MemoryTracker
    defdelegate fetch_classified_issue_comments(id), to: MemoryTracker
    defdelegate blocked_by(id), to: MemoryTracker
    defdelegate ticket_pull_request(id), to: MemoryTracker
    defdelegate project_identity(), to: MemoryTracker
    defdelegate default_prompt_template(), to: MemoryTracker
    defdelegate update_issue_state(id, state), to: MemoryTracker

    def update_issue_state(id, "in-progress", opts) do
      send(Application.fetch_env!(:aiur, :memory_tracker_recipient), {:claim_started, self()})

      receive do
        :finish_claim -> MemoryTracker.update_issue_state(id, "in-progress", opts)
      end
    end

    def update_issue_state(id, "rework", _opts) do
      MemoryTracker.update_issue_state(id, "rework", expected_state: "human-review")
    end

    def update_issue_state(id, state, opts), do: MemoryTracker.update_issue_state(id, state, opts)
  end

  setup do
    root = Aiur.TestSupport.tmp_root!("parked-reason")
    File.mkdir_p!(root)
    trace = Path.join(root, "codex.trace")
    previous_ownership_dir = Application.get_env(:aiur, :workspace_ownership_state_dir)
    Application.put_env(:aiur, :workspace_ownership_state_dir, Path.join(root, "ownership"))

    on_exit(fn ->
      if previous_ownership_dir do
        Application.put_env(:aiur, :workspace_ownership_state_dir, previous_ownership_dir)
      else
        Application.delete_env(:aiur, :workspace_ownership_state_dir)
      end

      Aiur.TestCleanup.rm_rf!(root)
    end)

    opts =
      [
        tracker_kind: "memory",
        tracker_active_states: ["in-progress", "rework"],
        workspace_root: Path.join(root, "workspaces")
      ] ++ Aiur.WipPreservationFixtures.fake_codex_opts!(root, trace)

    write_workflow_file!(Workflow.workflow_file_path(), opts)
    issue = %Issue{id: "parked-reason", identifier: "7999", title: "Parked worker", state: "rework", labels: ["agent:rework"]}
    entry = %{issue: issue, identifier: issue.identifier, pid: nil, ref: nil, control: %{status: :deactivated}}
    {:ok, %{issue: issue, entry: entry, trace: trace}}
  end

  test "rework reason reaches the first provider turn after the parked worker's claim lands", context do
    %{server: server, issue: issue} = start_parked_worker(context, "human-review")
    id = issue.identifier
    reason = "recheck the release instructions"

    output =
      capture_io(fn ->
        Rework.rework(id, reason,
          identifier: & &1,
          pin: &GenServer.call(server, {:pin_rework, &1}),
          send: &send_reason(server, &1, &2, &3),
          resume: &Orchestrator.resume_agent(server, &1)
        )
      end)

    assert output =~ "__AIUR_CONTROL_EXIT__:0"
    assert_first_turn_includes(context, server, reason)
  end

  test "a decide reason with no live turn reaches the worker while reactivation is pending", context do
    %{server: server, issue: issue} = start_parked_worker(context, "rework")
    reason = "Decision recorded: use the default board"

    assert {:ok, _request_id} = send_reason(server, issue.identifier, reason, [])
    assert_first_turn_includes(context, server, reason)
  end

  test "a refused rework claim keeps the tracker error in the dispatch failure", %{entry: entry, issue: issue} do
    Application.put_env(:aiur, :memory_tracker_issues, [%{issue | state: "human-review"}])

    assert {{:error, {:dispatch_failed, {:dispatch_declined, {:rework_claim_failed, {:stale_issue_state, "rework", "human-review"}}}}}, state} =
             Resume.reactivate_issue(%State{}, entry)

    assert state.running[issue.id] == entry
  end

  defp start_parked_worker(%{issue: issue, entry: entry} = context, tracker_state) do
    {:ok, workspace} = Layout.workspace_path_for_issue(issue.identifier, nil)
    Aiur.WipPreservationFixtures.committed_repo!(workspace)

    adapters = Application.fetch_env!(:aiur, :tracker_adapters)
    Application.put_env(:aiur, :tracker_adapters, Map.put(adapters, "memory", DelayedTracker))
    tracker_issue = %{issue | state: tracker_state, labels: ["agent:#{tracker_state}"]}
    Application.put_env(:aiur, :memory_tracker_issues, [tracker_issue])
    Application.put_env(:aiur, :memory_tracker_recipient, self())
    on_exit(fn -> Application.put_env(:aiur, :tracker_adapters, adapters) end)

    server = start_supervised!({Orchestrator, name: __MODULE__, initial_poll?: false})

    :sys.replace_state(server, fn state ->
      %{state | running: %{issue.id => %{entry | issue: tracker_issue}}, claimed: MapSet.new([issue.id])}
    end)

    Map.put(context, :server, server)
  end

  defp send_reason(server, identifier, text, opts) do
    payload = Map.merge(%{kind: :text, body: text, origin: :agent_chat, delivery_policy: :listener}, Map.new(opts))
    Orchestrator.send_operator_message(server, identifier, payload)
  end

  defp assert_first_turn_includes(%{issue: issue, trace: trace}, server, reason) do
    receive_barrier({:claim_started, claim_pid})
    pending = :sys.get_state(server)
    assert {:ok, [%Issue{state: "rework"}]} = Tracker.fetch_issue_states_by_ids([issue.id])
    assert TrackerTasks.running?(pending, {:rework_claim, issue.id})
    assert pending.running[issue.id].pid == nil
    assert {:ok, :pending} = Orchestrator.resume_agent(server, issue.identifier)
    assert [item] = AgentQueueStore.list_pending(pending.queue_store, issue.identifier)
    assert item.body.text =~ reason
    assert LifecycleFence.protected_item?(pending, item)
    ref = Process.monitor(claim_pid)
    send(claim_pid, :finish_claim)
    receive_barrier({:DOWN, ^ref, :process, ^claim_pid, :normal})

    state =
      await_orchestrator_state(server, fn state ->
        match?(%{status: :consumed}, AgentQueueStore.get(state.queue_store, item.id)) or Map.has_key?(state.retry_attempts, issue.id)
      end)

    refute Map.has_key?(state.retry_attempts, issue.id), inspect(state.retry_attempts[issue.id])
    assert %{status: :consumed, provider_delivered_at: %DateTime{}} = AgentQueueStore.get(state.queue_store, item.id)

    first_turn =
      trace
      |> File.stream!()
      |> Enum.map(&Jason.decode!(String.trim_leading(&1, "JSON:")))
      |> Enum.find(&(&1["method"] == "turn/start"))

    assert Enum.any?(get_in(first_turn, ["params", "input"]), &String.contains?(&1["text"] || "", reason))
  end
end
