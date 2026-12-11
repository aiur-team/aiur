defmodule Aiur.TestSupport.CrashReportLogTest do
  use ExUnit.Case, async: false

  import ExUnit.CaptureLog

  alias Aiur.TestSupport.CrashReportLog

  @moduletag :tmp_dir

  defmodule Crasher do
    use GenServer
    def init(:ok), do: {:ok, nil}
    def handle_cast(:crash, _state), do: raise("crash-report-log probe")
  end

  test "a named process crash lands in the evidence file; other errors do not", %{tmp_dir: dir} do
    path = Path.join(dir, "shard-evidence/crash-reports.log")
    handler = :crash_report_log_test
    :ok = CrashReportLog.install(path, handler)
    on_exit(fn -> :logger.remove_handler(handler) end)

    {:ok, pid} = GenServer.start(Crasher, :ok, name: __MODULE__.NamedCrasher)
    ref = Process.monitor(pid)

    capture_log(fn ->
      require Logger
      Logger.error("plain error that is not a crash report")
      GenServer.cast(pid, :crash)
      assert_receive {:DOWN, ^ref, :process, ^pid, _reason}, 5_000
      Logger.flush()
    end)

    :ok = :logger_std_h.filesync(handler)
    log = File.read!(path)
    assert log =~ "registered_name=Aiur.TestSupport.CrashReportLogTest.NamedCrasher"
    assert log =~ "crash-report-log probe"
    refute log =~ "plain error that is not a crash report"
  end

  test "no path installs nothing" do
    assert :ok = CrashReportLog.install(nil, :crash_report_log_unset)
    assert {:error, {:not_found, :crash_report_log_unset}} = :logger.get_handler_config(:crash_report_log_unset)
  end
end
