defmodule Aiur.Orchestrator.BeforeRunRetryTest do
  use Aiur.TestSupport

  alias Aiur.AgentRunner.BeforeRun
  alias Aiur.Events.{Exchange, Publisher}
  alias Aiur.{Issue, TrackerIdentity}
  alias Aiur.Orchestrator
  alias Aiur.Orchestrator.{Reconciler, State, StatusReason}
  alias Aiur.Orchestrator.Reconciler.{BeforeRunRetry, PreflightBlock}
  alias Aiur.Orchestrator.StatusReport.AgentStatuses

  setup do
    Publisher.set_tracked_fn(fn _ -> true end)
    on_exit(fn -> for pattern <- Exchange.bindings_for(self()), do: Exchange.unsubscribe(pattern) end)
  end

  test "a hook that fails once is retried after its backoff and the ticket dispatches" do
    root = Aiur.TestSupport.tmp_root!("before-run-retry")
    marker = Path.join(root, "failed-once")
    codex = Path.join(root, "fake-codex")
    File.mkdir_p!(root)
    on_exit(fn -> Aiur.TestCleanup.rm_rf!(root) end)

    File.write!(codex, """
    #!/bin/sh
    while IFS= read -r line; do
      case "$line" in
        *'"method":"initialize"'*) printf '%s\\n' '{"id":1,"result":{}}' ;;
        *'"method":"thread/start"'*) printf '%s\\n' '{"id":2,"result":{"thread":{"id":"thread-retry"}}}' ;;
        *'"method":"turn/start"'*)
          printf '%s\\n' '{"id":3,"result":{"turn":{"id":"turn-retry"}}}'
          printf '%s\\n' '{"method":"turn/completed","params":{"turn":{"status":"completed"}}}'
          ;;
      esac
    done
    """)

    File.chmod!(codex, 0o755)

    write_workflow_file!(Workflow.workflow_file_path(),
      tracker_kind: "memory",
      workspace_root: Path.join(root, "workspaces"),
      codex_command: "#{codex} app-server",
      max_turns: 1,
      hook_after_create: "git init --quiet -b main && git -c user.email=t@example.com -c user.name=T commit --quiet --allow-empty -m initial",
      hook_before_run: "test -f #{marker} || { touch #{marker}; echo deps-stale >&2; exit 7; }"
    )

    issue = issue("RETRY-#{System.unique_integer([:positive])}")
    id = issue.id
    test_pid = self()

    task =
      Task.Supervisor.async_nolink(Aiur.TaskSupervisor, fn ->
        AgentRunner.run(issue, test_pid, issue_state_fetcher: fn _ids -> {:ok, [%{issue | state: "Done"}]} end)
      end)

    on_exit(fn -> if Process.alive?(task.pid), do: Process.exit(task.pid, :kill) end)

    assert_receive {:worker_control_state, ^id, :paused, payload}, 10_000
    state = state_for(issue, %{pid: task.pid, control: control(:working)})
    {:noreply, state} = Orchestrator.handle_info({:worker_control_state, id, :paused, payload}, state)

    assert %{failures: 1, step: "before_run", exit_status: 7, output_tail: "deps-stale"} = state.running[id].before_run_retry

    assert [%{reason: reason}] = AgentStatuses.agent_statuses(state, fn _ -> {:unavailable, nil} end)
    assert StatusReason.render(reason) == "preflight failure: before_run exit 7, 1 failure(s); retry ~2m"

    state = Reconciler.maybe_reactivate_or_refresh(state, issue)
    refute_receive {:codex_worker_update, ^id, %{event: :session_started}}, 200

    Reconciler.maybe_reactivate_or_refresh(make_due(state, id), issue)
    assert_receive {:codex_worker_update, ^id, %{event: :session_started}}, 10_000
    assert_received {:worker_control_state, ^id, :working, %{preflight: :passed}}
    assert {:ok, :ok} = Task.yield(task, 10_000)
  end

  test "a hook that keeps failing raises one attention and stays on the hourly cadence" do
    issue = issue("BRF-ALERT")
    topic = "ticket.BRF-ALERT.agent.attention.before_run_resume_exhausted"
    :ok = Exchange.subscribe(topic)
    :ok = Exchange.subscribe(topic <> ".resolved")
    :ok = Exchange.subscribe("ticket.BRF-ALERT.agent.attention.paused-before_run_failure")
    payload = %{kind: :before_run_failure, failure: %{step: "before_run", exit_status: 7, output_tail: "ws-deps-fresh.sh failed"}}

    id = issue.id
    state = state_for(issue, %{pid: self(), control: control(:working)})

    # Six rounds of fail, wait out the backoff, resume: retries never stop.
    state =
      Enum.reduce(1..6, state, fn failure, state ->
        before_ms = System.monotonic_time(:millisecond)
        {:noreply, state} = Orchestrator.handle_info({:worker_control_state, id, :paused, payload}, state)

        delay = Enum.at([:timer.minutes(2), :timer.minutes(10), :timer.minutes(30)], failure - 1, :timer.hours(1))
        assert_in_delta state.running[id].before_run_retry.retry_at_ms - before_ms, delay, 5_000
        if failure < 3, do: refute_received({:event, %{topic: ^topic}})

        state = Reconciler.maybe_reactivate_or_refresh(make_due(state, id), issue)
        assert_receive {:resume_agent, request_id, 1}, 1_000
        {:noreply, state} = Orchestrator.handle_info({:worker_control_state, id, :working, %{request_id: request_id, generation: 1}}, state)
        refute Map.has_key?(state.running[id], :paused_reason)
        state
      end)

    assert_receive {:event, %{"needs_attention" => true, topic: ^topic} = event}, 1_000
    assert event["message"] =~ "step before_run exit status 7"
    assert event["message"] =~ "ws-deps-fresh.sh failed"
    refute_receive {:event, %{topic: ^topic}}, 200
    assert_received {:event, %{"needs_attention" => false, topic: "ticket.BRF-ALERT.agent.attention.paused-before_run_failure"}}
    refute_received {:event, %{"needs_attention" => true}}

    {:noreply, state} = Orchestrator.handle_info({:worker_control_state, id, :working, %{preflight: :passed}}, state)
    refute Map.has_key?(state.running[id], :before_run_retry)
    resolved = topic <> ".resolved"
    assert_receive {:event, %{topic: ^resolved}}, 1_000
  end

  test "hook output that is not UTF-8 is made safe to encode" do
    issue = issue("BRF-BYTES")
    parent = self()
    task = Task.async(fn -> BeforeRun.pause_for_failure(Aiur.TestSupport.tmp_root!("brf-bytes"), issue, parent, nil, 7, <<"bad ", 255>>, :hook) end)

    assert_receive {:worker_control_state, _, :paused, %{failure: %{output_tail: tail}}}, 1_000
    assert String.valid?(tail)
    send(task.pid, {:resume_agent, 1})
    Task.await(task)
  end

  test "a run-wide pause holds a due retry" do
    issue = issue("BRF-HELD")
    state = state_for(issue, %{pid: self(), control: control(:paused), paused_reason: :before_run_failure})

    BeforeRunRetry.resume(%{state | globally_paused: true}, state.running[issue.id], issue, 0)
    refute_receive {:resume_agent, _, _}, 100
  end

  test "a due retry that cannot start for thirty minutes raises the attention" do
    issue = issue("BRF-BLOCKED")
    topic = "ticket.BRF-BLOCKED.agent.attention.before_run_resume_exhausted"
    :ok = Exchange.subscribe(topic)
    state = state_for(issue, %{pid: self(), control: control(:paused), paused_reason: :before_run_failure})
    busy = %{identifier: "BUSY", issue: %{issue | id: "busy"}, pid: nil, ref: nil, control: control(:working), started_at: DateTime.utc_now()}
    state = %{state | running: Map.put(state.running, "busy", busy), max_concurrent_agents: 1}

    state = BeforeRunRetry.resume(state, state.running[issue.id], issue, 0)
    refute_received {:event, %{topic: ^topic}}
    assert StatusReason.render(BeforeRunRetry.status_reason(state.running[issue.id], 0)) =~ "retry blocked: max concurrent agents reached"

    BeforeRunRetry.resume(state, state.running[issue.id], issue, :timer.minutes(30))
    assert_receive {:event, %{"needs_attention" => true, topic: ^topic}}, 1_000
    refute_received {:resume_agent, _, _}
  end

  describe "a deterministic preflight failure (#8828)" do
    setup do
      test_pid = self()
      Application.put_env(:aiur, :preflight_block_sync, true)

      Application.put_env(:aiur, :preflight_block_effects, %{
        request: fn payload, _opts ->
          send(test_pid, {:command, payload})
          {:ok, %{status: :accepted, decision: %{decision_id: "dec-1"}}}
        end,
        comment: fn id, body -> send(test_pid, {:comment, id, body}) && :ok end,
        label: fn id, label -> send(test_pid, {:label, id, label}) && :ok end,
        unlabel: fn id, label -> send(test_pid, {:unlabel, id, label}) && :ok end,
        # The read runs in a bounded task, so the status lives in app env, not the test's dictionary.
        decision_status: fn _id -> Application.get_env(:aiur, :preflight_block_test_status, :open) end
      })

      on_exit(fn ->
        Application.delete_env(:aiur, :preflight_block_test_status)
        Application.delete_env(:aiur, :preflight_block_sync)
        Application.delete_env(:aiur, :preflight_block_effects)
      end)
    end

    defp skill_gate_payload,
      do: %{kind: :before_run_failure, failure: %{step: "mandatory_skills", exit_status: nil, output_tail: "not installed: ce-work", deterministic: true}}

    test "skips the retry ladder, raises one Command and one comment, and marks the ticket" do
      issue = issue("PB-1")
      id = issue.id
      state = state_for(issue, %{pid: self(), control: control(:working)})

      {:noreply, state} = Orchestrator.handle_info({:worker_control_state, id, :paused, skill_gate_payload()}, state)

      assert %{deterministic: true, retry_at_ms: nil, command_id: "dec-1"} = state.running[id].before_run_retry
      assert_received {:command, %{blocking: false, question: question, context: %{long_context_markdown: hint}}}
      assert question =~ "mandatory_skills"
      assert hint =~ "agent.skills"
      assert_received {:label, "PB-1", "blocked"}
      assert_received {:comment, "PB-1", comment}
      assert comment =~ "not installed: ce-work"

      assert [%{reason: reason}] = AgentStatuses.agent_statuses(state, fn _ -> {:unavailable, nil} end)
      assert StatusReason.render(reason) == "blocked: preflight mandatory_skills: not installed: ce-work"

      # Unchanged inputs: no resume, however many polls pass.
      state = Reconciler.maybe_reactivate_or_refresh(state, issue)
      state = Reconciler.maybe_reactivate_or_refresh(state, issue)
      refute_received {:resume_agent, _, _}

      # A second failure does not announce again.
      {:noreply, state} = Orchestrator.handle_info({:worker_control_state, id, :working, %{}}, state)
      {:noreply, state} = Orchestrator.handle_info({:worker_control_state, id, :paused, skill_gate_payload()}, state)
      refute_received {:command, _}
      refute_received {:comment, _, _}

      # A label edit changes the inputs, so the ticket retries.
      Reconciler.maybe_reactivate_or_refresh(state, %{issue | labels: ["agent:in-progress", "complexity:2"]})
      assert_received {:resume_agent, _, 1}

      {:noreply, state} = Orchestrator.handle_info({:worker_control_state, id, :working, %{preflight: :passed}}, state)
      assert_received {:unlabel, "PB-1", "blocked"}
      refute Map.has_key?(state.running[id], :before_run_retry)
    end

    test "answering the Command retries the ticket" do
      issue = issue("PB-2")
      id = issue.id
      state = state_for(issue, %{pid: self(), control: control(:working)})
      {:noreply, state} = Orchestrator.handle_info({:worker_control_state, id, :paused, skill_gate_payload()}, state)

      state = Reconciler.maybe_reactivate_or_refresh(state, issue)
      refute_received {:resume_agent, _, _}

      Application.put_env(:aiur, :preflight_block_test_status, :decided)
      Reconciler.maybe_reactivate_or_refresh(state, issue)
      assert_received {:resume_agent, _, 1}
    end

    test "the resume check stats the skill files instead of calling the skill resolver (#8844)" do
      test_pid = self()
      workspace = Aiur.TestSupport.tmp_root!("preflight-block-skills")
      on_exit(fn -> Aiur.TestCleanup.rm_rf!(workspace) end)

      put_effect(:resolve, fn _issue, ^workspace ->
        send(test_pid, :resolved)
        %Aiur.AgentSkills.Preload{missing: [%Aiur.AgentSkills.Preload.Skill{name: "ce-work", reason: "label"}]}
      end)

      issue = issue("PB-4")
      id = issue.id
      state = state_for(issue, %{pid: self(), control: control(:working), workspace_path: workspace})
      {:noreply, state} = Orchestrator.handle_info({:worker_control_state, id, :paused, skill_gate_payload()}, state)
      assert_received :resolved

      state = Reconciler.maybe_reactivate_or_refresh(state, issue)
      state = Reconciler.maybe_reactivate_or_refresh(state, issue)
      refute_received :resolved
      refute_received {:resume_agent, _, _}

      # Installing the missing skill changes the inputs, so the ticket retries.
      skill = Path.join([workspace, hd(Aiur.AgentSkills.install_paths()), "ce-work", "SKILL.md"])
      File.mkdir_p!(Path.dirname(skill))
      File.write!(skill, "---\nname: ce-work\n---\n")
      Reconciler.maybe_reactivate_or_refresh(state, issue)
      refute_received :resolved
      assert_received {:resume_agent, _, 1}
    end

    test "a hung decision-status read returns not answered within the bound (#8844)" do
      # Blocks forever without a sleep (the test sleep ratchet).
      put_effect(:decision_status, fn _id -> receive do: (:never -> :ok) end)

      task = Task.async(fn -> PreflightBlock.answered?(%{command_id: "dec-1"}) end)
      assert {:ok, false} = Task.yield(task, 1_000)
    end

    defp put_effect(key, fun),
      do: Application.put_env(:aiur, :preflight_block_effects, Map.put(Application.get_env(:aiur, :preflight_block_effects), key, fun))

    test "a transient hook failure keeps the backoff ladder" do
      issue = issue("PB-3")
      id = issue.id
      state = state_for(issue, %{pid: self(), control: control(:working)})
      payload = %{kind: :before_run_failure, failure: %{step: "before_run", exit_status: 7, output_tail: "x", deterministic: false}}
      {:noreply, state} = Orchestrator.handle_info({:worker_control_state, id, :paused, payload}, state)

      assert %{failures: 1, retry_at_ms: at} = state.running[id].before_run_retry
      assert is_integer(at)
      refute_received {:command, _}
      refute_received {:label, _, _}
    end
  end

  defp make_due(state, id), do: put_in(state.running[id].before_run_retry.retry_at_ms, System.monotonic_time(:millisecond))

  defp state_for(issue, entry) do
    entry = Map.merge(%{identifier: issue.identifier, issue: issue, ref: nil, started_at: DateTime.utc_now()}, entry)
    %State{running: %{issue.id => entry}, max_concurrent_agents: 10}
  end

  defp control(status), do: %{status: status, can_interrupt: true, application_confirmation: :confirmed, generation: 1, version: 0}

  defp issue(identifier) do
    %Issue{
      id: "issue-#{identifier}",
      identifier: identifier,
      state: "in-progress",
      labels: ["agent:in-progress"],
      tracker_identity: %TrackerIdentity{version: 1, status: :joinable, kind: :github, owner: "owner", repository: "repo", provider_id: identifier, identifier: "42", reason: nil}
    }
  end
end
