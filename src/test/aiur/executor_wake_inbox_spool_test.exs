defmodule Aiur.ExecutorWakeInboxSpoolTest do
  use Aiur.TestSupport

  alias Aiur.ExecutorWakeInbox

  setup do
    root = Aiur.TestSupport.tmp_root!("aiur-wake-spool")
    on_exit(fn -> Aiur.TestCleanup.rm_rf!(root) end)

    opts = [
      name: __MODULE__,
      debounce_ms: 10,
      path: Path.join(root, "wakes.ndjson"),
      cursor_path: Path.join(root, "cursor.json"),
      pending_path: Path.join(root, "pending.json")
    ]

    %{opts: opts}
  end

  # #8248: a blocked inbox timed the listener's enqueue call out, and the wake
  # only lived in that inbox's mailbox.
  test "a wake enqueued while the inbox is blocked survives the inbox dying", %{opts: opts} do
    pid = start_supervised!({ExecutorWakeInbox, opts})
    :ok = :sys.suspend(pid)

    enqueue = Task.async(fn -> ExecutorWakeInbox.enqueue(record(), __MODULE__) end)
    assert {:ok, :ok} = Task.yield(enqueue, 1_000) || Task.shutdown(enqueue, :brutal_kill)

    Process.exit(pid, :kill)
    :ok = stop_supervised(ExecutorWakeInbox)
    start_supervised!({ExecutorWakeInbox, opts})

    assert {:ok, [%{"ticket" => "8248", "topic" => "ticket.8248.pr.review"}]} = ExecutorWakeInbox.wait(2_000, __MODULE__)
    assert File.ls!(opts[:pending_path] <> ".spool") == []
  end

  defp record do
    now = DateTime.utc_now() |> DateTime.to_iso8601()

    %{
      "topic" => "ticket.8248.pr.review",
      "topic_class" => "ticket.pr.review",
      "event_id" => 1,
      "ticket" => "8248",
      "count" => 1,
      "first_seen_at" => now,
      "last_seen_at" => now
    }
  end
end
