defmodule Aiur.Retention.LogsTest do
  use ExUnit.Case, async: true

  alias Aiur.Retention.Logs

  test "reports old session directories and protects live owners" do
    root = Path.join(System.tmp_dir!(), "aiur-retention-logs-#{System.unique_integer([:positive])}")
    old = Path.join(root, "old")
    live = Path.join(root, "live")
    File.mkdir_p!(old)
    File.write!(Path.join(old, "session.log"), String.duplicate("x", 31))
    File.mkdir_p!(live)
    File.write!(Path.join(live, ".aiur-owner"), "instance\n#{System.pid()}\n")
    now = DateTime.add(DateTime.utc_now(), 100 * 86_400, :second)
    on_exit(fn -> Aiur.TestCleanup.rm_rf!(root) end)

    assert [%{path: ^old, rule: :session_logs, bytes: 31}] =
             Logs.candidates(30, now, logs_root: root, current_log_dir: "/elsewhere")
  end
end
