defmodule Aiur.AlertFeedCacheTest do
  # open-games, 2026-11-24: each orchestrator read decoded and projected the whole 8 MiB
  # ledger, holding control calls past their deadline under CPU pressure. A reader now
  # reuses its projection until a ledger file changes.
  use ExUnit.Case, async: true

  alias Aiur.AlertFeed

  setup do
    root = Aiur.TestSupport.tmp_root!("aiur-alert-feed-cache")
    ledger = Path.join(root, "project.alerts.ndjson")
    File.mkdir_p!(root)
    File.write!(ledger, alert_line("ticket.42.agent.paused", "2026-06-25T01:00:00Z"))

    on_exit(fn ->
      File.chmod(ledger, 0o644)
      Aiur.TestCleanup.rm_rf!(root)
    end)

    {:ok, ledger: ledger}
  end

  test "an unchanged ledger is projected once per reader", %{ledger: ledger} do
    first = AlertFeed.list(ledger_paths: [ledger])
    again = AlertFeed.list(ledger_paths: [ledger])

    assert :erts_debug.same(first, again)
    assert [%{"topic" => "ticket.42.agent.paused"}] = AlertFeed.list(ledger_paths: [ledger], needs_attention: true)
  end

  # Guard: the cache must not serve a projection older than the ledger.
  test "an appended alert reaches the next read", %{ledger: ledger} do
    assert [_] = AlertFeed.list(ledger_paths: [ledger])

    File.write!(ledger, alert_line("ticket.43.agent.paused", "2026-06-25T01:01:00Z"), [:append])

    assert ["ticket.42.agent.paused", "ticket.43.agent.paused"] = Enum.map(AlertFeed.list(ledger_paths: [ledger]), & &1["topic"])
  end

  # A failed open (EMFILE in production, EACCES here) reads as no alerts while the stat
  # is unchanged; caching that would hide the attentions until the next write.
  test "a failed read of a non-empty ledger is not cached", %{ledger: ledger} do
    File.chmod!(ledger, 0o000)
    assert [] = AlertFeed.list(ledger_paths: [ledger])

    File.chmod!(ledger, 0o644)
    assert [%{"topic" => "ticket.42.agent.paused"}] = AlertFeed.list(ledger_paths: [ledger], needs_attention: true)
  end

  defp alert_line(topic, timestamp) do
    Jason.encode!(%{"event" => "alert", "timestamp" => timestamp, "topic" => topic, "message" => "paused", "needs_attention" => true}) <> "\n"
  end
end
