defmodule Aiur.AlertLedgerCompactionTest do
  use Aiur.TestSupport

  alias Aiur.{AlertLedger, TestCleanup, TestSupport}

  # The daemon locks appends with the node-local Registry; a CLI VM uses :global in its own VM.
  # Neither excludes the other, so a compaction must keep records the other domain appends (#8959).
  setup do
    dir = TestSupport.tmp_root!("ledger-compaction")
    File.mkdir_p!(dir)
    on_exit(fn -> TestCleanup.rm_rf!(dir) end)
    unless Process.whereis(AlertLedger.Locks), do: start_supervised!({Registry, keys: :unique, name: AlertLedger.Locks})
    %{opts: [ledger_path: Path.join(dir, "ledger.ndjson"), max_bytes: 4_096]}
  end

  test "appends from the other lock domain during a compaction survive the rewrite", %{opts: opts} do
    path = opts[:ledger_path]
    line = fn topic -> Jason.encode!(%{"event" => "alert", "topic" => topic, "message" => String.duplicate("x", 60)}) <> "\n" end
    # Over the cap, so compact/1 rewrites. The fill bypasses AlertLedger so no earlier compaction runs.
    File.write!(path, Enum.map(1..60, &line.("system.fill.#{&1}")))

    # A writer that does not share this process's lock: an O_APPEND write, which is what an append
    # from a CLI VM (on :global) does while the daemon (on the Registry) compacts, and vice versa.
    Process.put({AlertLedger, :before_rewrite}, fn -> File.write(path, line.("system.cli.ack"), [:append, :raw]) end)
    :ok = AlertLedger.compact(opts)
    Process.delete({AlertLedger, :before_rewrite})

    topics = topics(path)
    assert List.last(topics) == "system.cli.ack"
    assert "system.fill.60" in topics
    refute "system.fill.1" in topics

    :ok = AlertLedger.append(%{"topic" => "system.after"}, opts)
    assert List.last(topics(path)) == "system.after"
  end

  test "an append that compacts keeps a foreign append made during its rewrite", %{opts: opts} do
    path = opts[:ledger_path]
    File.write!(path, Enum.map(1..30, &(Jason.encode!(%{"event" => "alert", "topic" => "system.fill.#{&1}", "message" => String.duplicate("x", 100)}) <> "\n")))
    foreign = Jason.encode!(%{"event" => "alert", "topic" => "system.cli.ack"}) <> "\n"
    Process.put({AlertLedger, :before_rewrite}, fn -> File.write(path, foreign, [:append, :raw]) end)
    :ok = AlertLedger.append(%{"topic" => "system.compacting"}, opts)
    Process.delete({AlertLedger, :before_rewrite})

    topics = topics(path)
    assert "system.compacting" in topics
    assert List.last(topics) == "system.cli.ack"
    refute "system.fill.1" in topics
  end

  defp topics(path), do: path |> File.read!() |> String.split("\n", trim: true) |> Enum.map(&Jason.decode!(&1)["topic"])
end
