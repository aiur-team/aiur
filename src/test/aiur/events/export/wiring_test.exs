defmodule Aiur.Events.Export.WiringTest do
  use ExUnit.Case, async: false
  alias Aiur.Events.{Catalog, Export}
  alias Aiur.Events.Export.Exporter

  test "exporter precedes the optional backfill writer in every run shape and disabled adds no child" do
    for interactive? <- [false, true], dashboard? <- [false, true] do
      opts = [interactive_cli?: interactive?, headless?: not interactive?, dashboard?: dashboard?]
      disabled = Aiur.Application.child_specs(opts ++ [export_enabled?: false])
      enabled = Aiur.Application.child_specs(opts ++ [export_enabled?: true])
      export_children = Enum.drop_while(enabled, &(!match?({Exporter, _}, &1)))
      assert [{Exporter, callbacks}, Aiur.BuildOrder.History.LabelBackfill, Aiur.Orchestrator.UnresponsiveWatchdog | _] = export_children
      assert is_function(callbacks[:on_unavailable], 1)
      assert is_function(callbacks[:on_appended], 3)
      assert Enum.reject(enabled, &match?({Exporter, _}, &1)) == disabled
      refute Enum.any?(disabled, &match?({Exporter, _}, &1))
    end
  end

  test "export segment is an id floor file, ordered numerically" do
    root = Path.join(System.tmp_dir!(), "export-floor-#{System.unique_integer([:positive])}")
    previous = Application.get_env(:aiur, :runtime_state_dir)
    Application.put_env(:aiur, :runtime_state_dir, root)

    on_exit(fn ->
      Application.put_env(:aiur, :runtime_state_dir, previous)
      Aiur.TestCleanup.rm_rf!(root)
    end)

    assert Export.floor_files() == []
    refute File.exists?(root)
    dir = Path.join(root, "events/export")
    File.mkdir_p!(dir)
    for seq <- [9, 10], do: File.write!(Path.join(dir, "seg.#{seq}.ndjson"), "")
    assert Path.join(dir, "seg.10.ndjson") in Aiur.IdFloorSources.floor_files()
    refute Path.join(dir, "seg.9.ndjson") in Aiur.IdFloorSources.floor_files()
  end

  test "disabled facade does not create a directory or process" do
    :persistent_term.erase({Export, :status})
    assert Export.status() == %{state: :disabled, reason: nil, instance: nil, epoch: nil, head_seq: nil, oldest_seq: nil}
    refute Export.enabled?()
    assert Export.read(0, 1, ["#"]) == {:error, :events_unavailable}
    assert Process.whereis(Exporter) == nil
  end

  test "export failure is cataloged but never exported" do
    entry = Catalog.lookup("system.events.export_unavailable")
    assert entry.class == :ledgered
    refute entry.export?
  end
end
