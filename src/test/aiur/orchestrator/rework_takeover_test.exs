defmodule Aiur.Orchestrator.ReworkTakeoverTest do
  use Aiur.TestSupport

  alias Aiur.{Executor.TakeoverAlert.Store, Issue}
  alias Aiur.Orchestrator.{ReworkTakeover, State}

  test "dispatches one fresh fixer for each PR head" do
    dir = Aiur.TestSupport.tmp_root!("rework_takeover_dispatch")
    name = Module.concat(__MODULE__, :Store)
    {:ok, _pid} = Store.start_link(name: name, state_dir: dir)
    on_exit(fn -> Aiur.TestCleanup.rm_rf!(dir) end)

    issue = %Issue{id: "6121", identifier: "repo#6121", state: "human-review"}
    parent = self()

    replace = fn state, dispatched_issue, _entry, pr, opts ->
      send(parent, {:dispatch, dispatched_issue, pr, opts})
      {{:ok, :started}, state}
    end

    opts = [store: name, admission_fun: fn _, _, _ -> :ok end, replace_fun: replace]
    state = %State{}
    pr = %{"number" => 42, "head" => %{"ref" => "aiur/6121-fix"}}

    next = ReworkTakeover.dispatch(state, issue, nil, pr, "head-a", opts)
    _same_head = ReworkTakeover.dispatch(next, issue, nil, pr, "head-a", opts)

    assert_receive {:dispatch, %{state: "rework"}, %{head_ref: "aiur/6121-fix", number: 42}, dispatch_opts}, 1000
    assert dispatch_opts[:fresh_session]
    assert dispatch_opts[:prior_work]
    assert dispatch_opts[:rework_head_sha] == "head-a"
    refute_receive {:dispatch, _, _, _}, 100

    ReworkTakeover.dispatch(next, issue, nil, pr, "head-b", opts)
    assert_receive {:dispatch, %{state: "rework"}, %{head_ref: "aiur/6121-fix", number: 42}, next_opts}, 1000
    assert Keyword.get(next_opts, :rework_head_sha) == "head-b"
  end

  test "reports the existing attention when replacement cannot start" do
    dir = Aiur.TestSupport.tmp_root!("rework_takeover_failure")
    name = Module.concat(__MODULE__, :FailureStore)
    {:ok, _pid} = Store.start_link(name: name, state_dir: dir)
    on_exit(fn -> Aiur.TestCleanup.rm_rf!(dir) end)
    parent = self()
    state = %State{rework_attempts: %{{"6121", "head-a"} => State.rework_attempt_limit()}}
    issue = %Issue{id: "6121", identifier: "repo#6121", state: "human-review"}

    result =
      ReworkTakeover.dispatch(state, issue, nil, %{"head" => %{"ref" => "aiur/6121-fix"}}, "head-a",
        store: name,
        admission_fun: fn _, _, _ -> :ok end,
        replace_fun: fn current, _, _, _, _ -> {{:error, :replacement_failed}, current} end,
        emit_alert_fun: fn name, _opts -> send(parent, {:alert, name}) end
      )

    assert result.rework_attempt_alerted == MapSet.new([{"6121", "head-a"}])
    assert_receive {:alert, "ticket.6121.agent.attention.rework_attempt_limit"}, 1000
  end

  test "does not dispatch when the durable fixer claim cannot be written" do
    root = Aiur.TestSupport.tmp_root!("rework_takeover_claim_failure")
    File.mkdir_p!(root)
    blocked_dir = Path.join(root, "not-a-directory")
    File.write!(blocked_dir, "blocked")
    name = Module.concat(__MODULE__, :ClaimFailureStore)
    {:ok, _pid} = Store.start_link(name: name, state_dir: blocked_dir)
    on_exit(fn -> Aiur.TestCleanup.rm_rf!(root) end)

    parent = self()
    state = %State{rework_attempts: %{{"6121", "head-a"} => State.rework_attempt_limit()}}
    issue = %Issue{id: "6121", identifier: "repo#6121", state: "human-review"}

    result =
      ReworkTakeover.dispatch(state, issue, nil, %{"head" => %{"ref" => "aiur/6121-fix"}}, "head-a",
        store: name,
        admission_fun: fn _, _, _ -> :ok end,
        replace_fun: fn current, _, _, _, _ ->
          send(parent, :unexpected_dispatch)
          {{:ok, :started}, current}
        end,
        emit_alert_fun: fn alert, _opts -> send(parent, {:alert, alert}) end
      )

    assert result.rework_attempt_alerted == MapSet.new([{"6121", "head-a"}])
    assert_receive {:alert, "ticket.6121.agent.attention.rework_attempt_limit"}, 1000
    refute_receive :unexpected_dispatch, 100
    assert Store.record("repo#6121", name) == nil
  end
end
