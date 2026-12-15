defmodule Aiur.AppServer.TurnLoopTest do
  use ExUnit.Case, async: true

  import Aiur.TestSupport, only: [receive_barrier: 1]

  alias Aiur.AppServer.{RelayPort, Rpc, Transport, TurnLoop}

  defmodule StubBackend do
    def send_frame(_port, frame) do
      send(self(), {:frame, frame})
      :ok
    end

    def metadata_from_message(_port, _payload), do: %{backend: :stub}
    def handle_interrupt_error(_state, error), do: {:error, {:turn_interrupt_failed, error}}
    def handle_malformed(state, payload, _port), do: send(state.parent, {:malformed, payload}) && {:continue, state}

    def handle_method(_session, _state, %{"method" => "done"}, _payload_string, _method) do
      {:ok, :done}
    end

    def handle_method(_session, state, payload, _payload_string, _method) do
      send(state.parent, {:method, payload})
      {:continue, state}
    end
  end

  defmodule LimitAwareBackend do
    def send_frame(_port, _frame), do: :ok
    def metadata_from_message(_port, _payload), do: %{backend: :limit_aware}
    def handle_interrupt_error(_state, error), do: {:error, {:turn_interrupt_failed, error}}
    def handle_malformed(state, _payload, _port), do: {:continue, state}
    def handle_method(_session, state, _payload, _payload_string, _method), do: {:continue, state}

    defdelegate classify_stream_failure(diagnostics), to: Aiur.Claude.NotificationPolicy
  end

  defmodule FloodBackend do
    def metadata_from_message(_port, _payload), do: %{backend: :flood}
    def handle_interrupt_error(_state, error), do: {:error, error}
    def handle_malformed(state, _payload, _port), do: {:continue, state}

    def handle_method(_session, state, %{"method" => "done"}, _raw, _method), do: {:ok, state}

    def handle_method(session, state, %{"method" => "flood"}, _raw, _method) do
      if state.flood_count == 0 do
        send(state.parent, {:flood_handler_blocked, self(), session.port})

        receive do
          :release_flood -> :ok
        end
      end

      {:continue, %{state | flood_count: state.flood_count + 1, max_mailbox: max(state.max_mailbox, mailbox_len())}}
    end

    defp mailbox_len do
      {:message_queue_len, count} = Process.info(self(), :message_queue_len)
      count
    end
  end

  test "a limit refusal printed before a nonzero exit pauses instead of failing" do
    port = cat_port()

    send(self(), {port, {:data, {:eol, "You've hit your session limit · resets 11:40pm"}}})
    send(self(), {port, {:exit_status, 1}})

    assert {:paused, pause} = TurnLoop.receive_loop(%{port: port}, state(%{backend: LimitAwareBackend}))
    assert pause.kind == :usage_limit_exhausted
    assert pause.reset_hint == "11:40pm"
  end

  test "an unrelated crash before a nonzero exit stays a port-exit failure" do
    port = cat_port()

    send(self(), {port, {:data, {:eol, "TypeError: undefined is not a function"}}})
    send(self(), {port, {:exit_status, 1}})

    assert TurnLoop.receive_loop(%{port: port}, state(%{backend: LimitAwareBackend})) ==
             {:error, {:port_exit, 1}}
  end

  test "a backend without a stream classifier keeps the port-exit failure" do
    port = cat_port()

    send(self(), {port, {:data, {:eol, "You've hit your session limit · resets 11:40pm"}}})
    send(self(), {port, {:exit_status, 1}})

    assert TurnLoop.receive_loop(%{port: port}, state()) == {:error, {:port_exit, 1}}
    assert_receive {:malformed, _payload}, 1000
  end

  test "reassembles no-eol/eol chunks before dispatch" do
    port = cat_port()
    parent = self()

    send(self(), {port, {:data, {:noeol, ~s({"method":)}}})
    send(self(), {port, {:data, {:eol, ~s("done"})}}})

    assert TurnLoop.receive_loop(%{port: port}, state(%{parent: parent})) == {:ok, :done}
  end

  test "returns port exit and idle timeout errors" do
    port = cat_port()
    send(self(), {port, {:exit_status, 9}})
    assert TurnLoop.receive_loop(%{port: port}, state()) == {:error, {:port_exit, 9}}

    assert TurnLoop.receive_loop(%{port: port}, state(%{timeout_ms: 1})) == {:error, :turn_timeout}
  end

  test "preserves relay errors during a turn and when replaying a handoff" do
    port = cat_port()
    reason = {:relay_error, :io_failure}
    send(self(), {port, {:transport_error, reason}})

    assert TurnLoop.receive_loop(%{port: port}, state()) == {:error, reason}

    Process.put(:handoff_replay_frames, [{:transport_error, reason}])
    assert TurnLoop.receive_loop(%{port: port}, state()) == {:error, reason}
  end

  @tag :tmp_dir
  test "active relay turn keeps a sustained output flood below one hundred mailbox messages", %{tmp_dir: workspace} do
    parent = self()
    provider = Path.join(workspace, "flood.py")

    File.write!(
      provider,
      """
      import json
      print(json.dumps({'method': 'flood'}), flush=True)
      input()
      for _ in range(999):
          print(json.dumps({'method': 'flood'}), flush=True)
      print(json.dumps({'method': 'done'}), flush=True)
      """
    )

    task =
      Task.async(fn ->
        assert {:ok, relay} = RelayPort.start(workspace, "exec python3 #{Aiur.Shell.escape(provider)}", [])
        state = state(%{backend: FloodBackend, parent: parent, timeout_ms: 30_000, flood_count: 0, max_mailbox: 0})
        assert {:ok, final_state} = TurnLoop.receive_loop(%{port: relay}, state)
        final_state
      end)

    runner = task.pid
    receive_barrier({:flood_handler_blocked, ^runner, relay})
    metadata = Transport.metadata(relay)
    # Release the provider only once the turn owns the manual-ack relay.
    assert Transport.command(relay, "start\n")
    expected_size = 1000 * byte_size(~s({"method": "flood"}\n)) + byte_size(~s({"method": "done"}\n))
    wait_for_file_size(Path.join(metadata.directory, "out.journal"), expected_size)
    assert {:message_queue_len, queue_len} = Process.info(runner, :message_queue_len)
    assert queue_len < 100
    send(runner, :release_flood)

    final_state = Task.await(task, :infinity)
    assert final_state.flood_count == 1000
    assert final_state.max_mailbox < 100
  end

  defp wait_for_file_size(path, expected) do
    unless File.stat!(path).size == expected do
      # The external relay writes the journal independently of frame delivery.
      receive do
      after
        10 -> wait_for_file_size(path, expected)
      end
    end
  end

  test "port exit settles a guarded anonymous completion candidate" do
    port = cat_port()

    anonymous_completion = %{
      "method" => "turn/completed",
      "params" => %{"turn" => %{"status" => "completed"}}
    }

    send(self(), {port, {:data, {:eol, Jason.encode!(anonymous_completion)}}})
    send(self(), {port, {:exit_status, 0}})

    guarded_state =
      state(%{
        backend: Aiur.Codex.CodingAgent,
        active_turn_ids: MapSet.new(["turn-1"]),
        accepted_turn_ids: MapSet.new(),
        retired_turn_ids: MapSet.new(),
        anonymous_completion_consumed?: true,
        pending_anonymous_completion?: false
      })

    assert TurnLoop.receive_loop(%{port: port}, guarded_state) == {:ok, :turn_completed}
  end

  test "nonzero port exit does not settle a guarded anonymous completion candidate" do
    port = cat_port()

    anonymous_completion = %{
      "method" => "turn/completed",
      "params" => %{"turn" => %{"status" => "completed"}}
    }

    send(self(), {port, {:data, {:eol, Jason.encode!(anonymous_completion)}}})
    send(self(), {port, {:exit_status, 1}})

    guarded_state =
      state(%{
        backend: Aiur.Codex.CodingAgent,
        active_turn_ids: MapSet.new(["turn-1"]),
        accepted_turn_ids: MapSet.new(),
        retired_turn_ids: MapSet.new(),
        anonymous_completion_consumed?: true,
        pending_anonymous_completion?: false
      })

    assert TurnLoop.receive_loop(%{port: port}, guarded_state) == {:error, {:port_exit, 1}}
  end

  test "pause_agent and deliver-now queue update interrupt the turn" do
    port = cat_port()

    send(self(), {:pause_agent, 7})
    send(self(), {port, {:data, {:eol, Jason.encode!(%{"id" => 123, "result" => %{}})}}})

    assert {:error, :turn_timeout} = TurnLoop.receive_loop(%{port: port, thread_id: "thread-1"}, state(%{timeout_ms: 1}))
    assert_receive {:frame, %{"method" => "turn/interrupt"}}, 1000

    port = cat_port()
    send(self(), {:agent_queue_updated, "ISSUE-1", "item-1", true})
    send(self(), {port, {:data, {:eol, Jason.encode!(%{"id" => 124, "result" => %{}})}}})

    assert {:error, :turn_timeout} = TurnLoop.receive_loop(%{port: port, thread_id: "thread-1"}, state(%{timeout_ms: 1}))
    assert_receive {:frame, %{"method" => "turn/interrupt"}}, 1000
  end

  test "queue update ignore shapes are drained" do
    port = cat_port()

    send(self(), {:agent_queue_updated, "ISSUE-1", "item-1", false})
    send(self(), {:agent_queue_updated, "ISSUE-1", "item-1"})
    send(self(), {:agent_queue_updated, "OTHER", "item-1", true})
    send(self(), {:agent_queue_updated, "OTHER", "item-1"})
    send(self(), {port, {:data, {:eol, Jason.encode!(%{"method" => "done"})}}})

    assert TurnLoop.receive_loop(%{port: port}, state()) == {:ok, :done}
  end

  test "interrupt ack is handled before operator response clauses" do
    port = cat_port()
    parent = self()

    state =
      state(%{
        parent: parent,
        pending_interrupt_request_id: 42,
        pending_operator_requests: %{42 => %{on_success: fn _ -> send(parent, :wrong) end, on_failure: fn _ -> :ok end}}
      })

    send(self(), {port, {:data, {:eol, Jason.encode!(%{"id" => 42, "result" => %{}})}}})
    send(self(), {port, {:data, {:eol, Jason.encode!(%{"method" => "done"})}}})

    assert TurnLoop.receive_loop(%{port: port}, state) == {:ok, :done}
    refute_receive :wrong, 100
  end

  test "drops late sensitive response data before the turn loop can emit it" do
    port = cat_port()
    raw_identity = "person@example.test credential=super-secret"
    parent = self()

    Rpc.retain_late_sensitive_response(port, 5)
    on_exit(fn -> Rpc.clear_late_sensitive_responses(port) end)

    late_response =
      Jason.encode!(%{
        "id" => 5,
        "result" => %{"account" => %{"email" => raw_identity, "planType" => "plus"}}
      })

    send(self(), {port, {:data, {:eol, late_response}}})
    send(self(), {port, {:data, {:eol, Jason.encode!(%{"method" => "done"})}}})

    state = state(%{on_message: fn message -> send(parent, {:event, message}) end})

    assert TurnLoop.receive_loop(%{port: port}, state) ==
             {:ok, :done}

    refute_receive {:event, _event}, 100
  end

  test "keeps malformed late sensitive stream data out of turn-loop events" do
    port = cat_port()
    raw_identity = "person@example.test credential=super-secret"
    parent = self()

    Rpc.retain_late_sensitive_response(port, 5)
    on_exit(fn -> Rpc.clear_late_sensitive_responses(port) end)

    send(self(), {port, {:data, {:eol, "malformed delayed account=#{raw_identity}"}}})
    send(self(), {port, {:data, {:eol, Jason.encode!(%{"method" => "done"})}}})

    state = state(%{on_message: fn message -> send(parent, {:event, message}) end, timeout_ms: 1})

    assert TurnLoop.receive_loop(%{port: port}, state) == {:ok, :done}

    refute_receive {:malformed, _payload}, 100
    refute_receive {:event, _event}, 100
  end

  defp cat_port do
    port =
      Port.open({:spawn_executable, String.to_charlist(System.find_executable("cat"))}, [
        :binary,
        :exit_status,
        line: 64_000
      ])

    on_exit(fn ->
      try do
        Port.close(port)
      rescue
        ArgumentError -> :ok
      end
    end)

    port
  end

  defp state(overrides \\ %{}) do
    Map.merge(
      %{
        backend: StubBackend,
        parent: self(),
        on_message: fn _ -> :ok end,
        on_safe_checkpoint: fn _ -> :noop end,
        tool_executor: fn _, _ -> %{} end,
        timeout_ms: 50,
        pending_line: "",
        outstanding_turns: 1,
        pending_operator_requests: %{},
        current_turn_id: "turn-1",
        issue_identifier: "ISSUE-1",
        pause_request_id: nil,
        pending_interrupt_request_id: nil,
        interrupt_action: nil
      },
      overrides
    )
  end
end
