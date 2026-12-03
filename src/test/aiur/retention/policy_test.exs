defmodule Aiur.Retention.PolicyTest do
  use ExUnit.Case, async: true

  alias Aiur.Retention.Policy

  test "native candidate scan reports stale logs and prewarm copies, while skipping live and current logs" do
    root = Aiur.TestSupport.tmp_root!("retention-policy")
    logs = Path.join(root, "logs")
    current = Path.join(logs, "current")
    old = Path.join(logs, "old")
    live = Path.join(logs, "live")
    prewarm = Path.join([root, "prewarm", "owner", "repo", "latest"])
    Enum.each([current, old, live, prewarm], &File.mkdir_p!/1)
    File.write!(Path.join(old, "session.log"), String.duplicate("l", 31))
    File.write!(Path.join(current, "session.log"), "current")
    File.write!(Path.join(live, ".aiur-owner"), "instance\n#{System.pid()}\n")
    File.write!(Path.join(prewarm, "base"), String.duplicate("p", 13))
    on_exit(fn -> Aiur.TestCleanup.rm_rf!(root) end)

    now = DateTime.add(DateTime.utc_now(), 100 * 86_400, :second)

    assert {:ok, candidates} =
             Policy.auxiliary_candidates(
               now: now,
               logs_root: logs,
               current_log_dir: Path.join(current, "daemon.log"),
               prewarm_root: Path.join(root, "prewarm"),
               log_days: 30,
               prewarm_days: 30
             )

    assert Enum.map(candidates, &{&1.path, &1.rule, &1.bytes}) == [
             {old, :session_logs, 31},
             {prewarm, :prewarm_base, 13}
           ]
  end

  test "native apply safety rejects current, live, outside-root and enabled prewarm paths" do
    root = Aiur.TestSupport.tmp_root!("retention-policy-safety")
    logs = Path.join(root, "logs")
    current = Path.join(logs, "current")
    old = Path.join(logs, "old")
    live = Path.join(logs, "live")
    prewarm = Path.join([root, "prewarm", "owner", "repo", "latest"])
    outside = Path.join(root, "outside")
    Enum.each([current, old, live, prewarm, outside], &File.mkdir_p!/1)
    File.write!(Path.join(live, ".aiur-owner"), "instance\n#{System.pid()}\n")
    on_exit(fn -> Aiur.TestCleanup.rm_rf!(root) end)

    opts = [logs_root: logs, current_log_dir: Path.join(current, "daemon.log"), prewarm_root: Path.join(root, "prewarm")]
    assert Policy.auxiliary_candidate_safe?(:session_logs, old, opts)
    refute Policy.auxiliary_candidate_safe?(:session_logs, current, opts)
    refute Policy.auxiliary_candidate_safe?(:session_logs, live, opts)
    refute Policy.auxiliary_candidate_safe?(:session_logs, outside, opts)
    refute Policy.auxiliary_candidate_safe?(:prewarm_base, prewarm, Keyword.put(opts, :prewarm_enabled?, true))
  end

  test "native cleanup gate skips live leases, open pull requests, and unavailable trackers" do
    assert {:skipped, :live_lease} = Policy.cleanup_gate("current", "known", "github", true, :ok_empty)
    assert {:skipped, :open_pull_request} = Policy.cleanup_gate(nil, nil, "github", true, :ok_nonempty)
    assert {:skipped, :pull_request_state_unavailable} = Policy.cleanup_gate(nil, nil, "linear", true, :not_fetched)
    assert {:skipped, :pull_request_state_unavailable} = Policy.cleanup_gate(nil, nil, "github", false, :not_fetched)
    assert :ok = Policy.cleanup_gate("same", "same", "github", true, :ok_empty)
    assert :ok = Policy.cleanup_gate(nil, nil, "memory", false, :not_fetched)
  end

  test "Rust cleanup policy tests compile and execute" do
    root = Aiur.TestSupport.tmp_root!("retention-rust-tests")
    source = Path.expand("../../../lib/aiur/retention/policy.rs", __DIR__)
    binary = Path.join(root, "retention-policy-tests")
    File.mkdir_p!(root)
    on_exit(fn -> Aiur.TestCleanup.rm_rf!(root) end)

    assert {_, 0} = System.cmd("rustc", ["--edition=2021", "--test", source, "-o", binary], stderr_to_stdout: true)
    assert {output, 0} = System.cmd(binary, [], stderr_to_stdout: true)
    assert output =~ "4 passed"
  end
end
