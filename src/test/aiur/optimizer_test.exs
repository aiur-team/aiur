defmodule Aiur.OptimizerTest do
  use Aiur.DecisionStoreCase, async: false

  alias Aiur.{AgentTriggers, Config.Schema, JsonStore, Optimizer}

  test "disabled by default and runs exactly once per weekly window across restart without an Executor or meta logs", %{dir: dir} do
    {:ok, defaults} = Schema.parse(%{})
    assert defaults.optimizer.cadence == "weekly"
    assert AgentTriggers.definitions(defaults) == []

    {:ok, enabled} = Schema.parse(%{"optimizer" => %{"enabled" => true}})
    triggers = AgentTriggers.definitions(enabled)
    slot = System.system_time(:millisecond)
    clock = :atomics.new(1, signed: true)
    :atomics.put(clock, 1, slot)
    parent = self()

    opts = [
      name: nil,
      triggers: triggers,
      state_dir: {:ok, dir},
      leader?: fn -> true end,
      clock: fn -> :atomics.get(clock, 1) end,
      interval_ms: :timer.hours(1),
      start: fn request, _since ->
        send(parent, {:analysis_started, request})
        Optimizer.start(request, state_dir: {:ok, dir}, project: "sample", sources: %{})
      end
    ]

    pid = start_supervised!({AgentTriggers, opts})
    :sys.get_state(pid)
    assert_received {:analysis_started, %{"occurrence" => ["weekly", first_slot]}}
    assert DateTime.from_unix!(first_slot, :millisecond) |> DateTime.to_date() |> Date.day_of_week() == 1

    assert %{"project" => "sample", "reports" => [report]} = reports(dir)
    assert report["window"]["to"] == DateTime.to_iso8601(DateTime.from_unix!(first_slot, :millisecond))
    assert report["verdict"]["headline"] =~ "No lifecycle or resource telemetry"
    assert report["questions"] == []
    stop_supervised!(AgentTriggers)

    pid = start_supervised!({AgentTriggers, opts})
    :sys.get_state(pid)
    refute_received {:analysis_started, _}
    assert reports(dir)["reports"] == [report]

    :atomics.put(clock, 1, first_slot + :timer.hours(168))
    send(pid, :tick)
    :sys.get_state(pid)
    assert_received {:analysis_started, %{"occurrence" => ["weekly", next_slot]}}
    assert next_slot == first_slot + :timer.hours(168)
    assert %{"reports" => [^report, %{"window" => %{"from" => boundary}}]} = reports(dir)
    assert boundary == report["window"]["to"]
  end

  test "only an operator can approve a recommendation and only an approved deployment is measured", %{dir: dir} do
    store = start_supervised_store!(dir, allow_reversible_human_required_answers: fn -> true end)
    telemetry = Path.join(dir, "telemetry.ndjson")
    config = Path.join(dir, "config")
    File.write!(config, "optimizer: {enabled: true, cadence: hourly}\n")

    now = DateTime.utc_now() |> DateTime.truncate(:second)
    first = now |> DateTime.add(-1, :hour) |> DateTime.to_unix(:millisecond)
    File.write!(telemetry, commands(first - 60_000, ["failed", "success", "failed", "failed"]))
    opts = [state_dir: {:ok, dir}, project: "team/repo", sources: %{telemetry: [telemetry]}, store: store]

    assert {:ok, _} = start("first", first, opts)
    assert {:ok, _} = start("first", first, opts)
    assert [%{kind: "optimizer_recommendation", authority: :human_required, answer: nil} = decision] = DecisionStore.list(store)
    assert decision.context.short_summary =~ "75% (n=4)"
    assert decision.context.long_context_markdown =~ "18.8 percentage points"
    assert %{"reports" => [%{"questions" => [%{"default" => "no"}]}]} = reports(dir)
    id = decision.decision_id
    payload = %{idempotency_key: "approval", expected_version: 1, option_id: "approve"}

    for kind <- [:executor, :agent, :operator_relayed] do
      assert {:error, _reason} = DecisionStore.answer(id, payload, [actor: %{kind: kind, id: "non-operator"}], store)
    end

    assert {:error, :human_required_basis_cannot_be_reclassified} =
             DecisionStore.reclassify_authority(id, %{expected_version: 1, executor_id: "executor", rationale: "Allow delegation."}, store)

    assert File.read!(config) == "optimizer: {enabled: true, cadence: hourly}\n"

    shipped = DateTime.add(now, 1, :second)
    after_slot = DateTime.to_unix(DateTime.add(shipped, 1, :hour), :millisecond)
    File.write!(telemetry, commands(after_slot - 60_000, ["success", "success", "success", "success"]))
    File.touch!(telemetry, DateTime.to_unix(shipped))
    assert :ok = JsonStore.write(Path.join(dir, "optimizer/shipments.json"), %{id => %{shipped_at: DateTime.to_iso8601(shipped)}})

    assert {:ok, _} = start("unapproved", after_slot, opts)
    assert List.last(reports(dir)["reports"])["short"]["followups"] == []
    assert {:ok, _} = DecisionStore.answer(id, payload, [actor: %{kind: :operator, id: "operator"}, now: now], store)

    assert {:ok, _} = start("approved", after_slot + :timer.hours(1), opts)
    assert [%{"outcome" => "open"}] = List.last(reports(dir)["reports"])["short"]["followups"]

    assert {:ok, _} = start("measured", after_slot, opts)
    assert [_, _, %{"short" => %{"followups" => [%{"outcome" => "done", "note" => note}]}}, _] = reports(dir)["reports"]
    assert note =~ "Met the target"
    assert note =~ "75% (n=4)"
    assert note =~ "0% (n=4)"
    assert File.read!(config) == "optimizer: {enabled: true, cadence: hourly}\n"
  end

  defp start(id, slot, opts), do: Optimizer.start(%{"id" => id, "occurrence" => ["hourly", slot]}, opts)
  defp reports(dir), do: dir |> Path.join("optimizer/reports.json") |> File.read!() |> Jason.decode!()

  defp commands(timestamp, outcomes) do
    timestamp = DateTime.to_iso8601(DateTime.from_unix!(timestamp, :millisecond))

    Enum.map(outcomes, fn outcome ->
      [Jason.encode!(%{kind: "lifecycle", timestamp: timestamp, attributes: %{event: "build_test", boundary: "end", command_class: "test", outcome: outcome}}), "\n"]
    end)
  end
end
