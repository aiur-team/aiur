defmodule Aiur.ExecutorWakeInbox.ExpiryTest do
  use Aiur.TestSupport

  alias Aiur.ExecutorAttention.DeferredWait
  alias Aiur.{ExecutorWakeInbox, Journal, JsonStore}

  test "boot retires only the expired prefix and persists one summary across restarts" do
    dir = Aiur.TestSupport.tmp_root!("aiur-wake-expiry")
    on_exit(fn -> Aiur.TestCleanup.rm_rf!(dir) end)

    opts = [
      name: __MODULE__,
      path: Path.join(dir, "wakes.ndjson"),
      cursor_path: Path.join(dir, "cursor.json"),
      pending_path: Path.join(dir, "pending.json")
    ]

    assert :ok = Journal.prepare(dir, opts[:path])
    now = DateTime.utc_now()
    expired_at = DateTime.add(now, -25, :hour)

    for {id, at} <- [{2, expired_at}, {1, expired_at}, {3, now}, {4, expired_at}] do
      assert :ok = Journal.append(opts[:path], wake(id, at))
    end

    start_supervised!({ExecutorWakeInbox, opts})
    assert {:ok, %{cursor: 2, pending_count: 3}} = ExecutorWakeInbox.stats(__MODULE__)

    assert [
             %{"wake_id" => 3},
             %{"wake_id" => 4},
             %{
               "wake_id" => 5,
               "topic" => "system.executor.wakes_expired",
               "expired_from" => 1,
               "expired_through" => 2,
               "expired_count" => 2,
               "needs_attention" => true
             }
           ] = pending = ExecutorWakeInbox.pending(__MODULE__)

    assert File.read!(opts[:path]) =~ Jason.encode!(wake(1, expired_at))
    assert ExUnit.CaptureIO.capture_io(fn -> DeferredWait.print_wakes([List.last(pending)], false, :owner, false) end) =~ "expired=2 ids=1-2"

    stop_supervised!(ExecutorWakeInbox)
    # Recreate a restart after appending the summary but before saving the cursor.
    :ok = JsonStore.write(opts[:cursor_path], %{"last_seen_wake_id" => 0})
    start_supervised!({ExecutorWakeInbox, opts})
    assert ExecutorWakeInbox.cursor(__MODULE__) == 2
    assert ExecutorWakeInbox.pending(__MODULE__) == pending
  end

  defp wake(id, at) do
    %{
      "wake_id" => id,
      "event_id" => id,
      "topic" => "ticket.42.agent.attention.operator-decision",
      "topic_class" => "ticket.agent.attention.operator-decision",
      "last_seen_at" => DateTime.to_iso8601(at)
    }
  end
end
