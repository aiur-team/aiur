defmodule Aiur.Claude.Repl.HookTurnTest do
  use ExUnit.Case, async: true
  import Aiur.TestSupport, only: [receive_barrier: 1]

  alias Aiur.AgentRunner.Handoff
  alias Aiur.Claude.HookEvents
  alias Aiur.Claude.Repl.HookTurn
  alias Aiur.Tmux

  setup do
    test_pid = self()
    name = Module.concat(__MODULE__, :"Inst#{System.unique_integer([:positive])}")

    {:ok, _pid} =
      start_supervised({Tmux, [transport: {:mock, test_pid}, name: name, session: "test"]})

    pubsub = Module.concat(__MODULE__, "PubSub#{System.unique_integer([:positive])}")
    start_supervised!({Phoenix.PubSub, name: pubsub})
    Process.put(:hook_test_pubsub, pubsub)

    %{tmux: name, pubsub: pubsub}
  end

  defp dispatch_hook(identifier, raw),
    do: HookEvents.dispatch(identifier, raw, pubsub: Process.get(:hook_test_pubsub))

  defp respond(tmux, body) do
    send(GenServer.whereis(tmux), {:tmux_mock_data, "%begin 1 1 0\n#{body}%end 1 1 0\n"})
  end

  defp respond_error(tmux, body) do
    send(GenServer.whereis(tmux), {:tmux_mock_data, "%begin 1 1 0\n#{body}%error 1 1 0\n"})
  end

  defp hook_session(tmux, identifier) do
    %{
      backend: "claude-repl",
      pane_id: "%50",
      os_pid: 4242,
      workspace: System.tmp_dir!(),
      transcript_path: nil,
      model: nil,
      remote_control: true,
      rc_name: "x",
      identifier: identifier,
      pubsub: Process.get(:hook_test_pubsub),
      tmux: tmux
    }
  end

  # Drive prompt submission through the mock — paste + capture (no chip) + capture (chip) + Enter.
  defp expect_prompt_submit(tmux) do
    assert_receive {:tmux_mock_out, "load-buffer " <> _}, 1_000
    respond(tmux, "")
    assert_receive {:tmux_mock_out, "paste-buffer " <> _}, 1_000
    respond(tmux, "")
    assert_receive {:tmux_mock_out, "capture-pane" <> _}, 1_000
    respond(tmux, "[Pasted text +5 lines]\n")
    assert_receive {:tmux_mock_out, "send-keys -t %50 Enter"}, 1_000
    respond(tmux, "")
  end

  # Drain pane-liveness polls until task yields a result.
  defp drain_pane_pid(tmux, task) do
    receive do
      {:tmux_mock_out, "display-message" <> _} ->
        respond(tmux, "4242\n")
        drain_pane_pid(tmux, task)
    after
      30 ->
        case Task.yield(task, 0) do
          {:ok, result} -> result
          nil -> drain_pane_pid(tmux, task)
        end
    end
  end

  defp await_provider_delivery(tmux) do
    receive do
      {:tmux_mock_out, "display-message" <> _} ->
        respond(tmux, "4242\n")
        await_provider_delivery(tmux)

      {:provider_delivered, metadata} ->
        metadata
    after
      1_000 -> flunk("provider delivery acknowledgement did not arrive")
    end
  end

  test "steer wake types mid-turn while false wake leaves input held", %{tmux: tmux} do
    identifier = "HT-STEER-#{System.unique_integer([:positive])}"
    session = hook_session(tmux, identifier)
    parent = self()

    on_operator = fn ->
      send(parent, :operator_claimed)
      {:deliver_text, "native steer", fn _ -> send(parent, :operator_delivered) end, fn reason -> send(parent, {:delivery_failed, reason}) end}
    end

    task = Task.async(fn -> HookTurn.run(session, "work", poll_interval_ms: 10, on_steer_claim: on_operator, on_operator_message: fn -> flunk("steer must not claim a held sync item") end) end)
    expect_prompt_submit(tmux)
    # False-wake behavior is an intentional existing-behavior guard.
    send(task.pid, {:agent_queue_updated, "test", 1, false})
    send(task.pid, {:agent_queue_updated, "test", 2, :steer})
    expect_steer_input(tmux)
    receive_barrier(:operator_claimed)
    receive_barrier(:operator_delivered)
    dispatch_hook(identifier, %{"hook_event_name" => "Stop", "last_assistant_message" => "done"})
    assert {:ok, %{result: :completed}} = drain_pane_pid(tmux, task)
    refute_received :operator_claimed
    refute_received {:delivery_failed, _}
  end

  @tag timeout: 5_000
  test "adopted turn types steer input through the selective claim", %{tmux: tmux} do
    identifier = "HT-ADOPT-STEER-#{System.unique_integer([:positive])}"
    session = hook_session(tmux, identifier)
    parent = self()
    state = %{repl_acc: %{session_id: nil, message: nil, provider_delivered?: false}}

    on_steer_claim = fn ->
      {:deliver_text, "native steer", fn _ -> send(parent, :adopted_steer_delivered) end, fn reason -> send(parent, {:delivery_failed, reason}) end}
    end

    task =
      Task.async(fn ->
        HookTurn.adopt(session, state, 0,
          poll_interval_ms: 10,
          on_steer_claim: on_steer_claim,
          on_operator_message: fn -> flunk("adopted steer must use its selective claim") end
        )
      end)

    send(task.pid, {:agent_queue_updated, identifier, 1, :steer})
    expect_steer_input(tmux)
    receive_barrier(:adopted_steer_delivered)
    dispatch_hook(identifier, %{"hook_event_name" => "Stop", "session_id" => "adopted-session", "last_assistant_message" => "done"})
    assert {:ok, %{result: :completed, thread_id: "adopted-session"}} = drain_pane_pid(tmux, task)
    refute_received {:delivery_failed, _}
    refute_received {:tmux_mock_out, "load-buffer " <> _}
  end

  defp expect_steer_input(tmux) do
    receive_barrier({:tmux_mock_out, command})

    case command do
      "display-message" <> _ ->
        respond(tmux, "4242\n")
        expect_steer_input(tmux)

      "send-keys -t %50 -l native steer" ->
        respond(tmux, "")
        receive_barrier({:tmux_mock_out, "send-keys -t %50 Enter"})
        respond(tmux, "")
    end
  end

  test "pause_agent mid-turn interrupts (Ctrl+C) and returns {:paused, %{request_id: ^id}}", %{
    tmux: tmux
  } do
    identifier = "HT-PAUSE-#{System.unique_integer([:positive])}"
    session = hook_session(tmux, identifier)

    task = Task.async(fn -> HookTurn.run(session, "work", poll_interval_ms: 10) end)

    expect_prompt_submit(tmux)

    send(task.pid, {:pause_agent, 42})

    assert_receive {:tmux_mock_out, "display-message" <> _}, 1_000
    respond(tmux, "4242\n")

    assert_receive {:tmux_mock_out, "send-keys -t %50 C-c"}, 1_000
    respond(tmux, "")

    assert {:paused, payload} = Task.await(task, 3_000)
    assert payload.request_id == 42
  end

  test "a failed pause interrupt returns an error rather than a paused acknowledgement", %{tmux: tmux} do
    identifier = "HT-PAUSE-FAIL-#{System.unique_integer([:positive])}"
    session = hook_session(tmux, identifier)
    task = Task.async(fn -> HookTurn.run(session, "work", poll_interval_ms: 10) end)

    expect_prompt_submit(tmux)
    send(task.pid, {:pause_agent, 43})

    assert_receive {:tmux_mock_out, "display-message" <> _}, 1_000
    respond(tmux, "4242\n")
    assert_receive {:tmux_mock_out, "send-keys -t %50 C-c"}, 1_000
    respond_error(tmux, "no such pane\n")

    assert {:error, {:pause_interrupt_failed, _reason}} = Task.await(task, 3_000)
  end

  test "a preflight abort mid-turn keeps the hook turn running in the same session", %{tmux: tmux} do
    identifier = "HT-HANDOFF-#{System.unique_integer([:positive])}"
    session = hook_session(tmux, identifier)
    task = Task.async(fn -> HookTurn.run(session, "work", poll_interval_ms: 10) end)

    expect_prompt_submit(tmux)
    Handoff.hold(task.pid)
    snapshot = Task.async(fn -> Handoff.snapshot(task.pid) end)
    assert {:ok, record} = drain_pane_pid(tmux, snapshot)
    assert record["transport"]["kind"] == "repl"
    Handoff.abort(task.pid)

    dispatch_hook(identifier, %{"hook_event_name" => "Stop", "last_assistant_message" => "ok", "session_id" => "sess-abort"})

    assert {:ok, result} = drain_pane_pid(tmux, task)
    assert result.thread_id == "sess-abort"
  end

  test "fully silent session returns {:error, :turn_timeout} after backstop", %{tmux: tmux} do
    identifier = "HT-TIMEOUT-#{System.unique_integer([:positive])}"
    session = hook_session(tmux, identifier)

    task =
      Task.async(fn ->
        HookTurn.run(session, "work", poll_interval_ms: 10, turn_timeout_ms: 100)
      end)

    expect_prompt_submit(tmux)

    assert {:error, :turn_timeout} = drain_pane_pid(tmux, task)
  end

  test "post_tool_use hook resets the deadline so the loop survives past the original timeout", %{
    tmux: tmux
  } do
    identifier = "HT-RESET-#{System.unique_integer([:positive])}"
    session = hook_session(tmux, identifier)
    # The test owns the clock, so scheduler load cannot expire the backstop (#6227).
    {:ok, clock} = Agent.start_link(fn -> 0 end)
    test_pid = self()

    task =
      Task.async(fn ->
        HookTurn.run(session, "work",
          poll_interval_ms: 10,
          turn_timeout_ms: 200,
          clock_ms: fn -> Agent.get(clock, & &1) end,
          on_provider_delivery: &send(test_pid, {:provider_delivered, &1})
        )
      end)

    expect_prompt_submit(tmux)
    # The first liveness poll proves the loop set its deadline at clock 0 (200).
    receive_barrier({:tmux_mock_out, "display-message" <> _})
    respond(tmux, "4242\n")

    Agent.update(clock, fn _ -> 150 end)
    dispatch_hook(identifier, %{"hook_event_name" => "PostToolUse", "tool_name" => "Read"})
    await_provider_delivery(tmux)

    # Past the original 200 ms deadline; the PostToolUse moved it to at least 350.
    Agent.update(clock, fn _ -> 300 end)
    receive_barrier({:tmux_mock_out, "display-message" <> _})
    respond(tmux, "4242\n")

    dispatch_hook(identifier, %{
      "hook_event_name" => "Stop",
      "last_assistant_message" => "done",
      "session_id" => "sess-reset"
    })

    assert {:ok, result} = drain_pane_pid(tmux, task)
    assert result.result == :completed
  end

  test "Stop with a session id returns that raw id as thread_id", %{tmux: tmux} do
    identifier = "HT-SESSID-#{System.unique_integer([:positive])}"
    session = hook_session(tmux, identifier)

    task = Task.async(fn -> HookTurn.run(session, "work", poll_interval_ms: 10) end)

    expect_prompt_submit(tmux)

    dispatch_hook(identifier, %{
      "hook_event_name" => "Stop",
      "last_assistant_message" => "ok",
      "session_id" => "real-session-id"
    })

    assert {:ok, result} = drain_pane_pid(tmux, task)
    assert result.thread_id == "real-session-id"
    assert result.session_id == "real-session-id"
  end

  test "acknowledges provider delivery only after a provider hook", %{tmux: tmux} do
    identifier = "HT-DELIVERY-#{System.unique_integer([:positive])}"
    session = hook_session(tmux, identifier)
    parent = self()

    task =
      Task.async(fn ->
        HookTurn.run(session, "work",
          poll_interval_ms: 10,
          on_provider_delivery: fn metadata ->
            send(parent, {:provider_delivered, metadata})
          end
        )
      end)

    expect_prompt_submit(tmux)
    refute_receive {:provider_delivered, _metadata}, 50

    dispatch_hook(identifier, %{
      "hook_event_name" => "UserPromptSubmit",
      "session_id" => "session-delivery"
    })

    assert %{transport: :claude_hook, session_id: "session-delivery"} =
             await_provider_delivery(tmux)

    dispatch_hook(identifier, %{
      "hook_event_name" => "Stop",
      "last_assistant_message" => "done",
      "session_id" => "session-delivery"
    })

    assert {:ok, _result} = drain_pane_pid(tmux, task)
    refute_receive {:provider_delivered, _metadata}, 50
  end

  test "structured API usage-limit failure pauses the turn", %{tmux: tmux} do
    identifier = "HT-LIMIT-#{System.unique_integer([:positive])}"
    session = hook_session(tmux, identifier)

    task = Task.async(fn -> HookTurn.run(session, "work", poll_interval_ms: 10) end)

    expect_prompt_submit(tmux)

    dispatch_hook(identifier, %{
      "hook_event_name" => "StopFailure",
      "error" => "rate_limit",
      "error_details" => "429 Too Many Requests",
      "last_assistant_message" => "API Error: Rate limit reached"
    })

    assert {:paused, %{kind: :usage_limit_exhausted, reason: reason}} = drain_pane_pid(tmux, task)
    assert reason =~ "rate_limit"
  end

  test "assistant text mentioning a quota does not pause a healthy turn", %{tmux: tmux} do
    identifier = "HT-QUOTA-TEXT-#{System.unique_integer([:positive])}"
    session = hook_session(tmux, identifier)

    task = Task.async(fn -> HookTurn.run(session, "work", poll_interval_ms: 10) end)

    expect_prompt_submit(tmux)

    dispatch_hook(identifier, %{
      "hook_event_name" => "Stop",
      "last_assistant_message" => "The quota and rate limit terminology is documented here."
    })

    assert {:ok, %{result: :completed}} = drain_pane_pid(tmux, task)
  end

  test "non-limit StopFailure fails the turn immediately", %{tmux: tmux} do
    identifier = "HT-FAILURE-#{System.unique_integer([:positive])}"
    session = hook_session(tmux, identifier)

    task = Task.async(fn -> HookTurn.run(session, "work", poll_interval_ms: 10) end)

    expect_prompt_submit(tmux)

    dispatch_hook(identifier, %{
      "hook_event_name" => "StopFailure",
      "error" => "authentication_failed",
      "last_assistant_message" => "Invalid API key"
    })

    assert {:error, {:turn_failed, %{"error" => "authentication_failed"}}} =
             drain_pane_pid(tmux, task)
  end

  test "Stop with no session id returns thread_id == nil and a fallback session_id", %{tmux: tmux} do
    identifier = "HT-NOSESSID-#{System.unique_integer([:positive])}"
    session = hook_session(tmux, identifier)

    task = Task.async(fn -> HookTurn.run(session, "work", poll_interval_ms: 10) end)

    expect_prompt_submit(tmux)

    dispatch_hook(identifier, %{
      "hook_event_name" => "Stop",
      "last_assistant_message" => "ok"
    })

    assert {:ok, result} = drain_pane_pid(tmux, task)
    # thread_id is nil when hook never carried a session id
    assert result.thread_id == nil
    # session_id falls back to the synthetic repl-<n> display value
    assert is_binary(result.session_id)
    assert String.starts_with?(result.session_id, "repl-")
  end
end
