defmodule Aiur.Orchestrator.OperatorHoldsTest do
  use ExUnit.Case, async: true

  alias Aiur.{Issue, WorkflowEngine}
  alias Aiur.Orchestrator.{OperatorHolds, OperatorHoldSweep}

  @moduletag :tmp_dir
  @applied ~U[2026-10-12 12:00:00Z]

  setup %{tmp_dir: directory} do
    {:ok, policy} = WorkflowEngine.start_policy_session()

    opts = [
      policy: &WorkflowEngine.operator_holds(&1, policy),
      hold_directory: {:ok, directory},
      leader: fn -> true end,
      author: fn -> {:ok, "aiur[bot]"} end,
      bot_account: "aiur-worker",
      pause_writer: fn _ -> {:ok, nil} end,
      current_issue: &{:ok, &1}
    ]

    %{opts: opts}
  end

  test "the sweep reads the timeline only when it discovers a hold or a scheduled action is due", %{opts: opts} do
    labels = ["agent:conversation"]
    rows = %{"71" => %{labels: labels, updated_at: @applied}, "72" => %{labels: ["agent:parked"], updated_at: @applied}}
    {:ok, tracker} = Agent.start_link(fn -> %{comments: [], removed: [], reads: 0} end)

    opts =
      opts
      |> tracker_callbacks(tracker, [])
      |> Keyword.put(:timeline, fn _ ->
        Agent.update(tracker, &Map.update!(&1, :reads, fn reads -> reads + 1 end))
        {:ok, [event("agent:conversation", 10, @applied)]}
      end)

    for {minutes, reads} <- [{0, 1}, {5, 1}, {23 * 60 - 1, 1}, {23 * 60, 2}, {23 * 60 + 5, 2}, {24 * 60, 4}] do
      assert Enum.all?(sweep(rows, opts, minutes), &(&1 == :ok))
      assert Agent.get(tracker, & &1.reads) == reads
    end

    assert Agent.get(tracker, & &1.removed) == labels
  end

  test "the sweep spaces out retries when label evidence is temporarily unusable", %{opts: opts} do
    labels = ["agent:conversation"]
    rows = %{"71" => %{labels: labels, updated_at: @applied}}
    applied = DateTime.add(@applied, 61, :minute)
    {:ok, tracker} = Agent.start_link(fn -> %{comments: [], removed: []} end)

    opts =
      opts
      |> tracker_callbacks(tracker, [])
      |> Keyword.put(:timeline, fn _ ->
        if Agent.get(tracker, & &1.now) == @applied do
          {:error, :timeline_page_limit_exceeded}
        else
          {:ok, [event("agent:conversation", 10, applied)]}
        end
      end)

    assert sweep(rows, opts, 0) == [{:error, :timeline_page_limit_exceeded}]
    assert sweep(rows, opts, 5) == []
    assert sweep(rows, opts, 60) == [:ok]
    assert sweep(rows, opts, 65) == []
    assert sweep(rows, opts, 120) == [:ok]
    assert sweep(rows, opts, 125) == []
  end

  test "warns once in the final hour and removes each operator hold at 24 hours with a comment", %{opts: opts} do
    labels = ["agent:paused", "agent:executor:kevin", "agent:conversation"]
    issue = %Issue{id: "71", labels: ["agent:todo" | labels]}
    events = Enum.with_index(labels, 10) |> Enum.map(fn {label, id} -> event(label, id, @applied) end)
    {:ok, tracker} = Agent.start_link(fn -> %{comments: [], removed: []} end)
    opts = tracker_callbacks(opts, tracker, events)

    assert :ok = run(issue, opts, 23 * 60 - 1)
    assert Agent.get(tracker, & &1.comments) == []

    assert :ok = run(issue, opts, 23 * 60)
    assert :ok = run(issue, opts, 23 * 60 + 1)
    %{comments: notices, removed: removed} = Agent.get(tracker, & &1)
    assert length(notices) == 3
    assert Enum.all?(notices, &String.contains?(&1["body"], "expires at 2026-10-13T12:00:00.000Z"))
    assert removed == []

    assert :ok = run(issue, opts, 24 * 60)
    %{comments: all, removed: removed} = Agent.get(tracker, & &1)
    assert Enum.sort(removed) == Enum.sort(labels)
    assert Enum.count(all, &String.contains?(&1["body"], "expired at 2026-10-13T12:00:00.000Z")) == 3
  end

  test "a renewal detected after the expiry notice preserves the new hold and resets its reminder", %{opts: opts} do
    issue = %Issue{id: "71", labels: ["agent:paused"]}
    old = event("agent:paused", 10, @applied)
    reapplied = event("agent:paused", 12, DateTime.add(@applied, 24, :hour))
    {:ok, tracker} = Agent.start_link(fn -> %{comments: [], removed: [], events: [old]} end)

    opts =
      opts
      |> tracker_callbacks(tracker, [old])
      |> Keyword.merge(
        timeline: fn _ -> {:ok, Agent.get(tracker, & &1.events)} end,
        current_issue: fn issue ->
          Agent.update(tracker, &%{&1 | events: [reapplied, old]})
          {:ok, issue}
        end
      )

    assert :ok = run(issue, opts, 23 * 60)
    assert :ok = run(issue, opts, 24 * 60)
    assert Agent.get(tracker, & &1.removed) == []
    assert :ok = run(issue, opts, 47 * 60)
    assert Enum.any?(Agent.get(tracker, & &1.comments), &String.contains?(&1["body"], "expires at 2026-10-14T12:00:00.000Z"))
    assert Agent.get(tracker, & &1.removed) == []
  end

  test "retains automation pauses even when the local approval journal has no record", %{opts: opts} do
    issue = %Issue{id: "71", labels: ["agent:paused"]}
    {:ok, tracker} = Agent.start_link(fn -> %{comments: [], removed: []} end)

    for login <- ["aiur-worker", "other-gateway[bot]", "operator-shared-pat"] do
      events = [event("agent:paused", 10, @applied, login)]
      opts = opts |> Keyword.put(:author, fn -> {:ok, "operator-shared-pat"} end) |> tracker_callbacks(tracker, events)
      assert :ok = run(issue, opts, 24 * 60)
    end

    assert %{comments: [], removed: []} = Agent.get(tracker, & &1)
  end

  test "defers an overdue operator expiry until its reminder succeeds and an hour passes", %{opts: opts} do
    issue = %Issue{id: "71", labels: ["agent:paused"]}
    {:ok, tracker} = Agent.start_link(fn -> %{comments: [], removed: []} end)
    opts = tracker_callbacks(opts, tracker, [event("agent:paused", 10, @applied)])

    offline = Keyword.put(opts, :write_notice, fn _, _ -> {:error, :offline} end)
    assert {:error, :offline} = run(issue, offline, 24 * 60)
    assert Agent.get(tracker, & &1.removed) == []

    assert :ok = run(issue, opts, 24 * 60 + 1)
    assert Agent.get(tracker, & &1.removed) == []
    assert Enum.any?(Agent.get(tracker, & &1.comments), &String.contains?(&1["body"], "Aiur will release it in one hour"))

    assert :ok = run(issue, opts, 25 * 60)
    assert Agent.get(tracker, & &1.removed) == []

    assert :ok = run(issue, opts, 25 * 60 + 1)
    assert Agent.get(tracker, & &1.removed) == ["agent:paused"]
  end

  defp tracker_callbacks(opts, tracker, events) do
    Keyword.merge(opts,
      test_tracker: tracker,
      timeline: fn _ -> {:ok, events} end,
      comments: fn "71" -> {:ok, Agent.get(tracker, & &1.comments)} end,
      write_notice: fn "71", body ->
        Agent.update(tracker, fn state ->
          comment = %{"user" => %{"login" => "aiur[bot]"}, "body" => body, "created_at" => DateTime.to_iso8601(state.now)}
          %{state | comments: [comment | state.comments]}
        end)
      end,
      remove: fn "71", label -> Agent.update(tracker, &%{&1 | removed: [label | &1.removed]}) end
    )
  end

  defp run(issue, opts, minutes) do
    opts = advance(opts, minutes)
    OperatorHolds.reconcile(issue, "agent", opts)
  end

  defp sweep(rows, opts, minutes) do
    opts = advance(opts, minutes)

    for issue <- OperatorHoldSweep.batch(rows, "agent", nil, opts) do
      OperatorHolds.reconcile(issue, "agent", opts)
    end
  end

  defp advance(opts, minutes) do
    now = DateTime.add(@applied, minutes, :minute)
    Agent.update(opts[:test_tracker], &Map.put(&1, :now, now))
    Keyword.put(opts, :now, now)
  end

  defp event(label, id, time, login \\ "kevin") do
    %{"label" => %{"name" => label}, "id" => id, "created_at" => DateTime.to_iso8601(time), "actor" => %{"login" => login}, "event" => "labeled"}
  end
end
