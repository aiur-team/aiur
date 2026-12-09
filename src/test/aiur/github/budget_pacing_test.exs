defmodule Aiur.GitHub.BudgetPacingTest do
  use ExUnit.Case, async: false

  alias Aiur.GitHub.{Budget, CredentialHeadroom}

  setup do
    root = Aiur.TestSupport.tmp_root!("aiur-github-budget-pacing")
    File.mkdir_p!(root)

    previous = Application.get_env(:aiur, :github_budget_enabled?)
    Application.put_env(:aiur, :github_budget_enabled?, true)
    CredentialHeadroom.reset()

    on_exit(fn ->
      Aiur.TestCleanup.rm_rf!(root)

      if is_nil(previous),
        do: Application.delete_env(:aiur, :github_budget_enabled?),
        else: Application.put_env(:aiur, :github_budget_enabled?, previous)

      CredentialHeadroom.reset()
    end)

    {:ok, root: root}
  end

  # The live daemon token sat at 120 admissions per minute for a fifth of an
  # hour while its rolling hour was 4,163 of 12,000 (#4496): the default pacer
  # allowed only 7,200 an hour, so it held below the hourly ceiling.
  test "the default pacer does not hold a burst while the rolling hour is under the ceiling", %{root: root} do
    opts = [state_dir: root, stagger_ms: 0, timeout_ms: 2_000, daemon_core_limit_per_hour: 12_000, agent_core_limit_per_hour: 12_000]
    request = request("busy-daemon-token", "/repos/owner/repo/issues/4496")

    # The first admission creates the ledger the burst is injected into.
    assert {:ok, first} = acquire_retrying_timeout(request, opts)
    assert :ok = Budget.release(first, opts)
    insert_recent_admissions(Budget.database_path(state_dir: root), "busy-daemon-token", "daemon:burst", 150)

    assert {:ok, lease} = acquire_retrying_timeout(request, opts)
    assert :ok = Budget.release(lease, opts)
  end

  test "headroom reads still bill against the hour while leaving the minute slot available for a write", %{root: root} do
    opts = pacing_opts(root)
    read = request("daemon-burst", "/repos/owner/repo/issues/8504")
    write = %{read | method: :post}
    observe_headroom(read)

    assert {:ok, read_lease} = acquire_retrying_timeout(read, opts)
    assert :ok = Budget.release(read_lease, opts)
    assert {:ok, write_lease} = acquire_retrying_timeout(write, opts)
    assert :ok = Budget.release(write_lease, opts)
    assert {:hold, %{local_minute_used: 1, local_minute_limit: 1}} = acquire_retrying_timeout(write, opts)

    hourly_cap = Keyword.put(opts, :daemon_core_limit_per_hour, 2)
    assert {:hold, %{reason: :actor_budget}} = acquire_retrying_timeout(read, hourly_cap)
  end

  test "the daemon can run its free Core probe with a full minute and no observation", %{root: root} do
    opts = pacing_opts(root)
    read = request("daemon-full-minute", "/repos/owner/repo/issues/8504")
    assert {:ok, lease} = acquire_retrying_timeout(read, opts)
    assert :ok = Budget.release(lease, opts)
    assert {:hold, %{local_minute_used: 1}} = acquire_retrying_timeout(read, opts)

    assert {:ok, probe_lease} = acquire_retrying_timeout(request(read.token, "/rate_limit"), opts)
    assert :ok = Budget.release(probe_lease, opts)
  end

  test "the minute hold reset waits for enough paced admissions to expire", %{root: root} do
    opts = pacing_opts(root)
    request = request("daemon-lowered-minute-cap", "/repos/owner/repo/issues/8504")
    assert {:ok, lease} = acquire_retrying_timeout(request, opts)
    assert :ok = Budget.release(lease, opts)
    insert_recent_admissions(Budget.database_path(opts), request.token, "daemon:other", 2, 35_000)

    assert {:hold, %{local_minute_used: 3, reset_at: reset}} = acquire_retrying_timeout(request, opts)
    assert DateTime.diff(reset, DateTime.utc_now(), :second) in 55..61
  end

  defp pacing_opts(root), do: [state_dir: root, consumer_key: "daemon:pacing-test", requests_per_minute: 1, stagger_ms: 0, timeout_ms: 2_000]

  defp observe_headroom(request) do
    reset = DateTime.utc_now() |> DateTime.add(600, :second) |> DateTime.to_unix()
    headers = [{"x-ratelimit-resource", "core"}, {"x-ratelimit-limit", "5000"}, {"x-ratelimit-remaining", "4763"}, {"x-ratelimit-reset", Integer.to_string(reset)}]
    CredentialHeadroom.observe(request, {:ok, %{status: 200, headers: headers}})
  end

  defp request(token, path), do: %{method: :get, url: "https://api.github.com#{path}", token: token}

  # Retries only a python3 startup that raced the deadline; a hold is returned as is.
  defp acquire_retrying_timeout(request, opts, attempts \\ 40) do
    case Budget.acquire(request, opts) do
      {:error, :github_budget_broker_timeout} when attempts > 0 -> acquire_retrying_timeout(request, opts, attempts - 1)
      result -> result
    end
  end

  defp insert_recent_admissions(db, token, consumer_label, count, step_ms \\ 100) do
    script =
      "import sqlite3,sys,time; c=sqlite3.connect(sys.argv[1]); now=int(time.time()*1000); " <>
        "c.execute('DROP TRIGGER IF EXISTS admissions_require_lease'); " <>
        "c.executemany('INSERT INTO admissions(token_key, consumer_key, lease_id, endpoint_family, admitted_at_ms, billable) " <>
        "VALUES (?,?,NULL,?,?,1)', [(sys.argv[2], sys.argv[3], 'issues', now - i * int(sys.argv[5])) for i in range(int(sys.argv[4]))]); c.commit()"

    args = ["-c", script, db, Budget.token_key(token), Budget.token_key(consumer_label), Integer.to_string(count), Integer.to_string(step_ms)]

    case System.cmd("python3", args, stderr_to_stdout: true) do
      {_output, 0} -> :ok
      {output, status} -> flunk("could not inject admissions: #{status}: #{output}")
    end
  end
end
