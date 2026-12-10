defmodule Aiur.Orchestrator.ConvergenceGuardTest do
  use ExUnit.Case, async: true

  alias Aiur.Orchestrator.ConvergenceGuard

  @t0 ~U[2026-01-01 00:00:00Z]
  @settings %{turn_cap_minutes: 90, stale_minutes: %{"1" => 45}, cancel_threshold: 3}

  defp mins(n), do: DateTime.add(@t0, n * 60, :second)

  # Starts a guard whose clock, running snapshot and PR evidence are Agent-held.
  defp start_guard(entry, pr, opts \\ []) do
    test = self()
    {:ok, world} = Agent.start_link(fn -> %{now: @t0, entry: entry, pr: pr} end)
    get = fn key -> Agent.get(world, &Map.fetch!(&1, key)) end

    {:ok, guard} =
      ConvergenceGuard.start_link(
        [
          name: :"guard_#{System.unique_integer([:positive])}",
          start_paused?: true,
          now_fun: fn -> get.(:now) end,
          settings_fun: fn -> @settings end,
          running_fun: fn -> [get.(:entry)] end,
          pr_fun: fn _entry -> {:ok, get.(:pr)} end,
          send_fun: fn id, text -> send(test, {:sent, id, text}) end,
          advisory_fun: fn id, text -> send(test, {:advisory, id, text}) end
        ] ++ opts
      )

    set = fn key, value -> Agent.update(world, &Map.put(&1, key, value)) end
    {guard, set}
  end

  defp entry(extra \\ %{}), do: Map.merge(%{identifier: "1", priority: 1, started_at: mins(100_000)}, extra)
  defp pr(extra \\ %{}), do: Map.merge(%{number: 7, draft?: true, workpad_updated_at: @t0, cancelled_runs: 0}, extra)

  test "turn cap sends the converge directive once at 90 minutes" do
    {guard, set} = start_guard(entry(%{started_at: @t0}), nil)

    set.(:now, mins(89))
    ConvergenceGuard.tick(guard)
    refute_received {:sent, _, _}

    set.(:now, mins(90))
    ConvergenceGuard.tick(guard)
    assert_received {:sent, "1", text}
    assert text =~ "gh pr ready"

    set.(:now, mins(120))
    ConvergenceGuard.tick(guard)
    refute_received {:sent, _, _}
  end

  test "stale workpad on a P1 draft nudges once, then raises the advisory once" do
    {guard, set} = start_guard(entry(), pr())

    set.(:now, mins(44))
    ConvergenceGuard.tick(guard)
    refute_received {:sent, _, _}

    set.(:now, mins(45))
    ConvergenceGuard.tick(guard)
    assert_received {:sent, "1", text}
    assert text =~ "gh pr ready"
    refute_received {:advisory, _, _}

    set.(:now, mins(60))
    ConvergenceGuard.tick(guard)
    refute_received {:sent, _, _}
    refute_received {:advisory, _, _}

    set.(:now, mins(90))
    ConvergenceGuard.tick(guard)
    assert_received {:advisory, "1", _}
    refute_received {:sent, _, _}

    set.(:now, mins(120))
    ConvergenceGuard.tick(guard)
    refute_received {:advisory, _, _}
  end

  test "a workpad update after the nudge suppresses the advisory" do
    {guard, set} = start_guard(entry(), pr())
    set.(:now, mins(45))
    ConvergenceGuard.tick(guard)
    assert_received {:sent, "1", _}

    set.(:pr, pr(%{workpad_updated_at: mins(50)}))
    set.(:now, mins(95))
    ConvergenceGuard.tick(guard)
    refute_received {:advisory, _, _}
  end

  test "stale-draft nudge does not apply to priorities without a threshold or ready PRs" do
    {guard, set} = start_guard(entry(%{priority: 3}), pr())
    set.(:now, mins(60))
    ConvergenceGuard.tick(guard)
    refute_received {:sent, _, _}

    {guard2, set2} = start_guard(entry(), pr(%{draft?: false}))
    set2.(:now, mins(60))
    ConvergenceGuard.tick(guard2)
    refute_received {:sent, _, _}
  end

  test "third cancelled CI run tells the worker to stop pushing once" do
    {guard, set} = start_guard(entry(), pr(%{cancelled_runs: 2, workpad_updated_at: @t0}))
    ConvergenceGuard.tick(guard)
    refute_received {:sent, _, _}

    set.(:pr, pr(%{cancelled_runs: 3}))
    ConvergenceGuard.tick(guard)
    assert_received {:sent, "1", text}
    assert text =~ "Stop pushing"

    set.(:pr, pr(%{cancelled_runs: 4}))
    ConvergenceGuard.tick(guard)
    refute_received {:sent, _, _}
  end

  test "a failed send is retried on the next tick" do
    test = self()
    {:ok, attempts} = Agent.start_link(fn -> 0 end)

    {:ok, guard} =
      ConvergenceGuard.start_link(
        name: :"guard_retry_#{System.unique_integer([:positive])}",
        start_paused?: true,
        now_fun: fn -> mins(90) end,
        settings_fun: fn -> @settings end,
        running_fun: fn -> [entry(%{started_at: @t0})] end,
        pr_fun: fn _entry -> {:ok, nil} end,
        send_fun: fn id, _text ->
          n = Agent.get_and_update(attempts, &{&1 + 1, &1 + 1})
          send(test, {:attempt, id, n})
          if n == 1, do: {:error, :busy}, else: {:ok, 1}
        end
      )

    ConvergenceGuard.tick(guard)
    assert_received {:attempt, "1", 1}
    ConvergenceGuard.tick(guard)
    assert_received {:attempt, "1", 2}
    ConvergenceGuard.tick(guard)
    refute_received {:attempt, _, 3}
  end

  test "paused and resumed ticket does not get the stale-draft nudge or advisory clock reset" do
    {guard, set} = start_guard(entry(), pr())
    set.(:now, mins(45))
    ConvergenceGuard.tick(guard)
    assert_received {:sent, "1", _}

    set.(:entry, entry(%{paused?: true}))
    set.(:now, mins(50))
    ConvergenceGuard.tick(guard)

    set.(:entry, entry())
    set.(:now, mins(60))
    ConvergenceGuard.tick(guard)
    refute_received {:sent, _, _}

    set.(:now, mins(90))
    ConvergenceGuard.tick(guard)
    assert_received {:advisory, "1", _}
  end

  test "turn cap re-arms for a later turn of the same run" do
    {guard, set} = start_guard(entry(%{started_at: @t0, turn_count: 1}), nil)
    ConvergenceGuard.tick(guard)
    set.(:now, mins(90))
    ConvergenceGuard.tick(guard)
    assert_received {:sent, "1", _}

    set.(:entry, entry(%{started_at: @t0, turn_count: 2}))
    set.(:now, mins(100))
    ConvergenceGuard.tick(guard)
    refute_received {:sent, _, _}

    set.(:now, mins(190))
    ConvergenceGuard.tick(guard)
    assert_received {:sent, "1", _}
  end

  test "default turn cap is 90 minutes" do
    assert %Aiur.Config.Schema{}.turn_wall_time_cap_minutes == 90
  end

  test "workpad read sends the cached etag and reuses the answer on 304; pruned after absence" do
    test = self()
    workpad = %{"body" => "## Agent Workpad", "updated_at" => DateTime.to_iso8601(@t0)}

    comments_fun = fn id, opts ->
      send(test, {:comments, id, opts})
      if opts[:etag] == "e1", do: {:not_modified, "e1"}, else: {:ok, [workpad], "e1"}
    end

    pr = Map.delete(pr(), :workpad_updated_at)
    {guard, set} = start_guard(entry(), pr, comments_fun: comments_fun)

    ConvergenceGuard.tick(guard)
    assert_received {:comments, "1", []}

    # Only the 304 path can supply the workpad time now; the nudge proves the cached answer was used.
    set.(:now, mins(45))
    ConvergenceGuard.tick(guard)
    assert_received {:comments, "1", [etag: "e1"]}
    assert_received {:sent, "1", _}

    # Gone longer than the state TTL: the etag cache is pruned with the rest of the ticket state.
    set.(:entry, entry(%{identifier: "2", priority: nil}))
    set.(:now, mins(46))
    ConvergenceGuard.tick(guard)
    set.(:now, mins(46 + 6 * 60 + 1))
    ConvergenceGuard.tick(guard)

    set.(:entry, entry())
    ConvergenceGuard.tick(guard)
    assert_received {:comments, "1", []}
  end
end
