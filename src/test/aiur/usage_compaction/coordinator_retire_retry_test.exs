defmodule Aiur.UsageCompaction.CoordinatorRetireRetryTest do
  # #8253: a failed retire used to halt compaction until a daemon restart.
  use ExUnit.Case, async: false

  import ExUnit.CaptureLog
  import Aiur.TestSupport.UsageAggregate, only: [envelope: 1]

  alias Aiur.UsageCompaction.{Coordinator, Manifest, Paths, Policy}
  alias Aiur.UsageLedger.Store, as: Ledger

  setup do
    ledger_root = Aiur.TestSupport.tmp_root!("aiur-ccr-ledger")
    comp_root = Aiur.TestSupport.tmp_root!("aiur-ccr-comp")
    File.mkdir_p!(ledger_root)
    File.mkdir_p!(comp_root)
    ledger = :"ccr_ledger_#{System.unique_integer([:positive])}"
    {:ok, _} = Ledger.start_link(name: ledger, state_dir: ledger_root, filesystem_sync_fun: fn -> :ok end)

    on_exit(fn ->
      Aiur.TestCleanup.rm_rf!(ledger_root)
      Aiur.TestCleanup.rm_rf!(comp_root)
    end)

    for _ <- 1..10, do: {:ok, _} = GenServer.call(ledger, {:append, envelope(%{tokens: %{input: 10}})})
    %{ledger: ledger, comp_root: comp_root}
  end

  # The retire fails like the production call did: the ledger is too slow to
  # answer within the call timeout. `failures` counts down the failing attempts.
  defp start_coordinator(context, failures) do
    test = self()
    {:ok, remaining} = Agent.start_link(fn -> failures end)

    retire = fn watermark ->
      if Agent.get_and_update(remaining, &{&1, &1 - 1}) > 0,
        do: exit({:timeout, {GenServer, :call, [context.ledger, {:retire, watermark}, 60_000]}}),
        else: Ledger.retire(context.ledger, watermark)
    end

    start_supervised!(
      {Coordinator,
       name: :"ccr_#{System.unique_integer([:positive])}",
       state_dir: context.comp_root,
       filesystem_sync_fun: fn -> :ok end,
       interval_ms: 0,
       policy: Policy.new(min_retained_positions: 3, max_retained_positions: 1, retire_batch: 1_000, max_retained_bytes: :infinity),
       alert_fun: fn topic, opts -> send(test, {:alert, topic, opts}) end,
       ledger_scan_fun: fn opts -> GenServer.call(context.ledger, {:scan, opts}) end,
       ledger_generation_fun: fn -> GenServer.call(context.ledger, :generation) end,
       ledger_retire_fun: retire}
    )
  end

  defp raw_positions(ledger) do
    {:ok, records} = GenServer.call(ledger, {:scan, [after: 0]})
    Enum.map(records, & &1.position)
  end

  test "a failed retire logs its cause and completes on the next cycle", context do
    coordinator = start_coordinator(context, 1)

    log = capture_log(fn -> assert Coordinator.compact(coordinator).status == {:aborted, :retire_failed} end)
    assert log =~ "reason=:retire_failed"
    assert log =~ "error={:exit, :timeout}"

    assert raw_positions(context.ledger) == Enum.to_list(1..10)
    {:ok, manifest} = Manifest.load(Paths.manifest_path(context.comp_root))
    assert %{phase: :source_retired} = Manifest.pending(manifest)

    assert %{status: :retire_recovered, health: :ok, retired_through: 7} = Coordinator.compact(coordinator)
    assert raw_positions(context.ledger) == [8, 9, 10]
    {:ok, manifest} = Manifest.load(Paths.manifest_path(context.comp_root))
    assert Manifest.pending(manifest) == nil
    assert manifest.retired_through == 7
    refute_received {:alert, _topic, _opts}
  end

  test "raises an attention after repeated retire failures and resolves it on recovery", context do
    coordinator = start_coordinator(context, 3)

    capture_log(fn ->
      for _ <- 1..2, do: assert(Coordinator.compact(coordinator).health == {:retrying, :retire_failed})
      refute_received {:alert, _topic, _opts}
      assert Coordinator.compact(coordinator).health == {:retrying, :retire_failed}
    end)

    assert_received {:alert, "system.usage_compaction.retire_failed", alert}
    assert alert[:needs_attention] == true
    assert alert[:message] =~ "{:exit, :timeout}"

    assert Coordinator.compact(coordinator).retired_through == 7
    assert_received {:alert, "system.usage_compaction.retire_failed.resolved", resolved}
    assert resolved[:needs_attention] == false
  end
end
