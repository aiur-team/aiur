defmodule Aiur.TicketLedger.ReasonsTest do
  use ExUnit.Case, async: true

  alias Aiur.OpenTicketSource.Snapshot
  alias Aiur.TicketLedger.{ReasonLabelRetirement, Reasons}

  @moduletag :tmp_dir

  test "restores local waiting events from disk and dependencies from tracker facts", %{tmp_dir: directory} do
    opts = [directory: {:ok, directory}]

    for {reason, index} <- Enum.with_index(~w(retrying handed-off paused-agent paused-decision paused-usage-limit), 1) do
      id = Integer.to_string(index)
      assert :ok = Reasons.update(id, [], [reason], opts)

      row = %{identifier: id, state: "in-progress", labels: ["nuc:in-progress"]}
      assert fresh_project(row, opts).reason_labels == ["nuc:#{reason}"]
      assert :ok = Reasons.update(id, [reason], [], opts)
      assert fresh_project(row, opts).reason_labels == []
    end

    assert :ok = Reasons.replace_ci("10", ["merge-queued"], opts)
    assert :ok = Reasons.replace_ci("11", ["ci-red"], opts)
    assert :ok = Reasons.record_fallback("12", "claude", opts)
    rolling = %{identifier: "12", labels: ["model:claude"]}
    assert fresh_project(%{identifier: "10", state: :paused, tracker_state: "ci-wait"}, opts).reason_labels == ["nuc:merge-queued"]
    assert fresh_project(%{identifier: "11", state: :idle, tracker_state: "rework"}, opts).reason_labels == ["nuc:ci-red"]
    assert fresh_project(rolling, opts).reason_labels == ["nuc:rate-limit-fallback"]
    assert fresh_project(%{rolling | labels: []}, opts).reason_labels == []

    waiting = %{identifier: "13", labels: ["nuc:ci-red"], blocked_by: [%{state: "open"}]}
    assert %{labels: [], reason_labels: ["nuc:blocked"]} = fresh_project(waiting, opts)
    assert fresh_project(%{waiting | blocked_by: [%{state: "done"}]}, opts).reason_labels == []
  end

  test "migration paces writes and records fallback provenance before deleting the marker", %{tmp_dir: directory} do
    opts = [directory: {:ok, directory}, known_backends: ["claude"]]
    labels = ["agent:rate-limit-fallback", "Agent:Paused-Agent", "model:claude", "nuc:retrying", "agent:in-progress"]
    snapshot = %Snapshot{status: :available, tickets: [%{identifier: "42", labels: labels}]}

    remove = fn id, label ->
      assert Reasons.fallback(id, opts) == {:ok, "claude"}
      send(self(), {:remove, id, label})
      :ok
    end

    assert :ok = ReasonLabelRetirement.run(snapshot, "agent", opts ++ [remove: remove, sleep: &send(self(), {:pace, &1})])

    events =
      Enum.map(1..3, fn _ ->
        assert_receive event, 0
        event
      end)

    assert events == [{:remove, "42", "Agent:Paused-Agent"}, {:pace, 30_000}, {:remove, "42", "agent:rate-limit-fallback"}]
    refute_received {:remove, _, _}
    refute_received {:pace, _}

    reboot = %{snapshot | truncated?: true}
    assert :ok = ReasonLabelRetirement.run(reboot, "agent", opts ++ [list_labeled: fn _ -> flunk("migration already completed") end])
  end

  test "a resumed worker overrides a persisted pause while ledger cleanup is pending", %{tmp_dir: directory} do
    opts = [directory: {:ok, directory}]
    assert :ok = Reasons.update("42", [], ~w(paused-agent paused-decision paused-usage-limit), opts)
    assert :ok = Reasons.record_fallback("42", "claude", opts)

    row = %{identifier: "42", state: "in-progress", labels: ["model:claude"]}
    resumed = Map.merge(row, %{work_state: :working, pause_reason: nil, waiting_reason: :active})

    for state <- ["in-progress", :running] do
      assert fresh_project(%{resumed | state: state}, opts).reason_labels == ["nuc:rate-limit-fallback"]
    end

    saved = ~w(nuc:paused-agent nuc:paused-decision nuc:paused-usage-limit nuc:rate-limit-fallback)
    assert fresh_project(row, opts).reason_labels == saved
    paused = %{resumed | work_state: :paused}
    assert fresh_project(paused, opts).reason_labels == saved
  end

  defp fresh_project(row, opts),
    do: Task.async(fn -> Reasons.project(row, "nuc", opts) end) |> Task.await()
end
