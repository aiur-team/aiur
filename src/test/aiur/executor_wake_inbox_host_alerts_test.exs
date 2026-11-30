defmodule Aiur.ExecutorWakeInboxHostAlertsTest do
  use Aiur.TestSupport

  import ExUnit.CaptureIO

  alias Aiur.ExecutorAttention.DeferredWait
  alias Aiur.ExecutorWakeInbox

  test "imports a host alert once and keeps the same wake after a retry and restart" do
    root = Aiur.TestSupport.tmp_root!("aiur-host-alerts")
    on_exit(fn -> Aiur.TestCleanup.rm_rf!(root) end)
    dir = Path.join(root, "host-alerts")
    File.mkdir_p!(dir)
    opts = [name: __MODULE__, debounce_ms: 0, path: Path.join(root, "wakes.ndjson"), cursor_path: Path.join(root, "cursor.json"), pending_path: Path.join(root, "pending.json"), host_alert_dir: dir]

    record = %{"source" => "ogm", "id" => "job-12", "message" => "Backup failed", "observed_at" => DateTime.to_iso8601(DateTime.utc_now())}
    key = :crypto.hash(:sha256, Jason.encode!(["ogm", "job-12"])) |> Base.encode16(case: :lower)
    file = Path.join(dir, key <> ".json")
    File.write!(file, Jason.encode!(record))

    start_supervised!({ExecutorWakeInbox, opts})
    assert {:ok, [%{"topic" => "system.host.alert", "message" => "Backup failed", "count" => 1} = first]} = ExecutorWakeInbox.wait(500, __MODULE__)
    output = capture_io(fn -> DeferredWait.print_wakes([first], false, :owner, false) end)
    assert output =~ ~s(host=ogm/job-12 message="Backup failed")
    assert File.regular?(Path.join([dir, "delivered", Path.basename(file)]))
    stop_supervised!(ExecutorWakeInbox)

    File.write!(file, Jason.encode!(record))
    start_supervised!({ExecutorWakeInbox, opts})
    assert ExecutorWakeInbox.pending(__MODULE__) == [first]
    assert {:ok, [^first]} = ExecutorWakeInbox.wait(500, __MODULE__)
    refute File.exists?(file)
  end
end
