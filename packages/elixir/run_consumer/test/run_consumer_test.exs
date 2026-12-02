defmodule RunConsumerTest do
  use ExUnit.Case, async: true

  defmodule Backend do
    def start_session(workspace, opts) do
      send(self(), {:started, workspace, opts})

      if opts[:fail],
        do: {:error, :backend_unavailable},
        else: {:ok, %{owner: self(), thread: opts[:resume_thread_id]}}
    end

    def run_turn(%{owner: owner} = session, prompt, %{id: id}, []) do
      send(owner, {:turn, id})

      if prompt == "raise",
        do: raise("backend turn failed"),
        else: {:ok, Map.put(session, :reply, String.upcase(prompt))}
    end

    def stop_session(%{owner: owner, thread: thread}), do: send(owner, {:stopped, thread})
  end

  test "starts, runs and stops a session for a dispatchable ticket without loading the daemon" do
    assert :code.which(Aiur.Application) == :non_existing
    assert :code.which(Phoenix.Endpoint) == :non_existing

    opts = [resume_thread_id: "thread-1"]
    assert {:ok, %{thread: "thread-1", reply: "HELLO"}} = run(" ToDo ", "hello", opts)
    assert_receive {:started, "/workspace", ^opts}, 0
    assert_receive {:turn, "1"}, 0
    assert_receive {:stopped, "thread-1"}, 0
    refute_receive {:stopped, _}, 0
  end

  test "declines waiting, terminal and inactive states before startup" do
    assert {:skip, :no_agent_work_state} = run("human-review")
    assert {:skip, :terminal_state} = run("Closed")
    assert {:skip, :terminal_state} = run("done")
    assert {:skip, :inactive_state} = run(nil)
    refute_receive {:started, _, _}, 0
  end

  test "passes startup failure through without running or stopping a nonexistent session" do
    assert {:error, :backend_unavailable} = run("todo", "hello", fail: true)
    assert_receive {:started, "/workspace", [fail: true]}, 0
    refute_receive {:turn, _}, 0
    refute_receive {:stopped, _}, 0
  end

  test "cleans up if backend work raises" do
    assert_raise RuntimeError, "backend turn failed", fn -> run("todo", "raise") end
    assert_receive {:stopped, nil}, 0
  end

  defp run(state, prompt \\ "hello", opts \\ []) do
    RunConsumer.run(%{id: "1", state: state, prompt: prompt}, Backend, "/workspace", opts)
  end
end
