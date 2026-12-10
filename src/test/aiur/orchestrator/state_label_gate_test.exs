defmodule Aiur.Orchestrator.StateLabelGateTest do
  use Aiur.TestSupport

  alias Aiur.Orchestrator
  alias Aiur.Orchestrator.{Dispatcher, State, StateLabelGate}

  defmodule CandidateFetchFailureGitHubClient do
    def ensure_preflight, do: :ok
    def fetch_candidate_issues, do: {:error, :candidate_fetch_failed}
  end

  @missing_topic "system.tracker.state_labels_missing"
  @failed_topic "system.tracker.state_label_preflight_failed"

  defp emitter(parent) do
    fn name, opts ->
      send(parent, {:label_alert, name, opts})
      :ok
    end
  end

  defp no_open_alerts(_topic), do: false
  defp present_labels, do: {:ok, %{repo: "owner/repo", missing: [], present: ["agent:todo", "agent:in-progress"]}}
  defp missing_labels, do: {:ok, %{repo: "owner/repo", missing: ["agent:todo", "agent:in-progress"], present: []}}
  defp record(state, result, emit, active \\ &no_open_alerts/1), do: StateLabelGate.record(state, result, emit, active)

  test "missing labels raise one needs-attention alert naming them, then resolve once created" do
    emit = emitter(self())

    state = record(%State{}, missing_labels(), emit)

    assert_receive {:label_alert, @missing_topic, opts}, 1_000
    assert opts[:needs_attention] == true
    assert opts[:reason] =~ "owner/repo"
    assert opts[:reason] =~ "gh label create 'agent:todo' --repo owner/repo"
    assert opts[:reason] =~ "agent:in-progress"
    refute state.state_label_preflight.checked
    assert is_integer(state.state_label_preflight.retry_at_ms)

    state = record(state, missing_labels(), emit)
    refute_receive {:label_alert, @missing_topic, _opts}, 100

    state = record(state, present_labels(), emit)

    assert_receive {:label_alert, @missing_topic <> ".resolved", resolved}, 1_000
    assert resolved[:needs_attention] == false
    refute_receive {:label_alert, @failed_topic <> ".resolved", _opts}, 100
    assert state.state_label_preflight.checked
    assert state.state_label_preflight.signature == nil
  end

  test "all labels present completes the check without alerting, and a completed check never runs again" do
    state = record(%State{}, present_labels(), emitter(self()))

    assert state.state_label_preflight.checked
    refute_receive {:label_alert, _name, _opts}, 100
    assert StateLabelGate.maybe_check(%{state | initial_dispatch_cycle: true}) == %{state | initial_dispatch_cycle: true}
  end

  test "an alert left open before a restart is resolved from the attention snapshot" do
    state = record(%State{}, present_labels(), emitter(self()), &(&1 == @missing_topic))

    assert_receive {:label_alert, @missing_topic <> ".resolved", _opts}, 1_000
    refute_receive {:label_alert, @failed_topic <> ".resolved", _opts}, 100
    assert state.state_label_preflight.checked
  end

  test "one failed list call only retries; a repeat alerts once and resolves on recovery" do
    emit = emitter(self())
    failing = {:error, {:github_api_status, 500}}

    state = record(%State{}, failing, emit)
    refute state.state_label_preflight.checked
    assert state.state_label_preflight.retry_at_ms > System.monotonic_time(:millisecond)
    refute_receive {:label_alert, _name, _opts}, 100

    state = record(state, failing, emit)
    assert_receive {:label_alert, @failed_topic, opts}, 1_000
    assert opts[:needs_attention] == true
    assert opts[:reason] =~ "github_api_status, 500"

    state = record(state, failing, emit)
    refute_receive {:label_alert, @failed_topic, _opts}, 100

    state = record(state, present_labels(), emit)
    assert_receive {:label_alert, @failed_topic <> ".resolved", _opts}, 1_000
    refute_receive {:label_alert, @missing_topic <> ".resolved", _opts}, 100
    assert state.state_label_preflight.checked
  end

  test "non-GitHub trackers skip the check" do
    state = StateLabelGate.start_check(%State{}, "linear", fn -> flunk("checked a linear tracker") end)
    assert state.state_label_preflight.checked
  end

  test "the scan runs off the calling process and the orchestrator applies its result" do
    parent = self()

    check = fn ->
      send(parent, {:scan_started, self()})
      receive do: (:finish -> present_labels())
    end

    state = StateLabelGate.start_check(%State{}, "github", check)
    assert_receive {:scan_started, scanner}, 1_000
    refute scanner == self()
    assert state.state_label_preflight.pid == scanner
    refute state.state_label_preflight.checked

    send(scanner, :finish)
    assert_receive {:state_label_preflight_result, token, result}, 1_000
    assert token == state.state_label_preflight.token

    # A stale token is ignored.
    assert StateLabelGate.handle_result(state, make_ref(), result) == state

    assert {:noreply, next} = Orchestrator.handle_info({:state_label_preflight_result, token, result}, state)
    assert next.state_label_preflight.checked
    assert next.state_label_preflight.pid == nil
    assert next.state_label_preflight.token == nil
  end

  test "the dispatch cycle runs the configured check on the initial cycle and when a retry is due" do
    write_workflow_file!(Workflow.workflow_file_path(), tracker_kind: "github", tracker_repo: "owner/repo")
    parent = self()

    Application.put_env(:aiur, :state_label_preflight_fun, fn ->
      send(parent, :label_check_ran)
      present_labels()
    end)

    on_exit(fn -> Application.delete_env(:aiur, :state_label_preflight_fun) end)

    idle = %State{initial_dispatch_cycle: false}
    assert StateLabelGate.maybe_check(idle) == idle
    refute_receive :label_check_ran, 100

    future = put_in(idle.state_label_preflight.retry_at_ms, System.monotonic_time(:millisecond) + 60_000)
    assert StateLabelGate.maybe_check(future) == future
    refute_receive :label_check_ran, 100

    elapsed = put_in(idle.state_label_preflight.retry_at_ms, System.monotonic_time(:millisecond) - 1)
    StateLabelGate.maybe_check(elapsed)
    assert_receive :label_check_ran, 1_000

    StateLabelGate.maybe_check(%State{initial_dispatch_cycle: true})
    assert_receive :label_check_ran, 1_000
  end

  test "the initial GitHub dispatch cycle starts the state-label preflight" do
    write_workflow_file!(Workflow.workflow_file_path(), tracker_kind: "github", tracker_repo: "owner/repo")
    parent = self()
    previous_client = Application.get_env(:aiur, :github_client_module)
    previous_token = System.get_env("GITHUB_TOKEN")
    System.put_env("GITHUB_TOKEN", "test-gh-token")
    Application.put_env(:aiur, :github_client_module, CandidateFetchFailureGitHubClient)

    Application.put_env(:aiur, :state_label_preflight_fun, fn ->
      send(parent, :state_label_preflight_started)
      present_labels()
    end)

    on_exit(fn ->
      Application.delete_env(:aiur, :state_label_preflight_fun)
      if previous_client, do: Application.put_env(:aiur, :github_client_module, previous_client), else: Application.delete_env(:aiur, :github_client_module)
      if previous_token, do: System.put_env("GITHUB_TOKEN", previous_token), else: System.delete_env("GITHUB_TOKEN")
    end)

    next = Dispatcher.maybe_dispatch(%State{initial_dispatch_cycle: true})

    assert_receive :state_label_preflight_started, 1_000
    assert is_pid(next.state_label_preflight.pid)
  end
end
