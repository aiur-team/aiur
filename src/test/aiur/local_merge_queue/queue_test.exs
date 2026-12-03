defmodule Aiur.LocalMergeQueue.QueueTest do
  use ExUnit.Case, async: true

  import Aiur.TestSupport.RestackFixture, only: [git: 2]
  import Aiur.WipPreservationFixtures, only: [assert_eventually: 2]

  alias Aiur.Gateway.Capabilities
  alias Aiur.LocalMergeQueue

  setup do
    root = Aiur.TestSupport.tmp_root!("local-merge")
    source = Path.join(root, "source")
    origin = Path.join(root, "origin.git")
    runner = Path.join(root, "runner")
    File.mkdir_p!(source)
    git(root, ["init", "--bare", origin])
    git(source, ["init", "-b", "main"])
    git(source, ["config", "user.name", "Test"])
    git(source, ["config", "user.email", "test@example.invalid"])
    commit(source, "base")
    git(source, ["push", origin, "main"])

    File.write!(runner, "#!/bin/sh\nexec /bin/sh -c \"$3\"\n")
    File.chmod!(runner, 0o700)
    on_exit(fn -> Aiur.TestCleanup.rm_rf!(root) end)
    %{root: root, source: source, origin: origin, runner: runner, base: tip(origin)}
  end

  test "a failing gate keeps the base unchanged and a passing candidate lands through the daemon", ctx do
    red = pr(ctx, 1)
    green = pr(ctx, 2)
    server = queue(ctx, [red], %{"gates" => gates("test -f pr-2 && test -f base")})

    assert_eventually(fn -> :sys.get_state(server).failed[1] != nil end, 200)
    assert tip(ctx.origin) == ctx.base

    set_observations(server, [red, green])
    assert_eventually(fn -> tip(ctx.origin) != ctx.base end, 200)
    assert git(ctx.origin, ["show", "-s", "--format=%P", "main"]) == "#{ctx.base} #{green.head}"
    assert git(ctx.origin, ["ls-tree", "--name-only", "main"]) == "base\npr-2"
  end

  test "a slow publish sees the landed commit and leaves the next same-lane merge free", ctx do
    first = pr(ctx, 1)
    second = pr(ctx, 2)
    owner = self()

    hook = fn
      "publish", job, runner, command, log ->
        send(owner, {:publishing, self(), tip(ctx.origin)})

        receive do
          :finish_publish -> native_hook("publish", job, runner, command, log)
        after
          10_000 -> {:error, :test_timeout}
        end

      mode, job, runner, command, log ->
        native_hook(mode, job, runner, command, log)
    end

    server = queue(ctx, [first], %{"publish" => "test -f pr-1"}, hook_fun: hook)
    assert_eventually(fn -> tip(ctx.origin) != ctx.base and :sys.get_state(server).lanes == %{} end, 200)
    landed_first = tip(ctx.origin)
    set_observations(server, [%{second | base_oid: landed_first}])

    assert_receive {:publishing, publisher, ^landed_first}, 5_000
    assert_eventually(fn -> tip(ctx.origin) != landed_first end, 200)
    assert git(ctx.origin, ["show", "-s", "--format=%P", "main"]) == "#{landed_first} #{second.head}"
    assert Process.alive?(publisher)
    send(publisher, :finish_publish)
  end

  test "a blocked lane leaves a second lane free and its stale candidate is tested again", ctx do
    first = pr(ctx, 1, "game:a")
    second = pr(ctx, 2, "game:b")
    owner = self()

    hook = fn mode, job, runner, command, log ->
      if command == "test -f pr-1" do
        send(owner, {:gate_waiting, self()})

        receive do
          :release_gate -> :ok
        after
          10_000 -> raise "timed out waiting to release gate"
        end
      end

      native_hook(mode, job, runner, command, log)
    end

    lanes = %{"game:a" => %{"game" => %{"command" => "test -f pr-1"}}, "game:b" => %{}}
    server = queue(ctx, [first], %{"lanes" => lanes}, hook_fun: hook)

    assert_receive {:gate_waiting, gate}, 5_000
    set_observations(server, [first, second])
    assert_eventually(fn -> tip(ctx.origin) != ctx.base end, 200)
    new_base = tip(ctx.origin)
    assert git(ctx.origin, ["show", "-s", "--format=%P", "main"]) == "#{ctx.base} #{second.head}"

    send(gate, :release_gate)
    assert_eventually(fn -> :sys.get_state(server).lanes == %{} end, 200)
    assert tip(ctx.origin) == new_base

    set_observations(server, [%{first | base_oid: new_base}])
    assert_receive {:gate_waiting, retried}, 5_000
    send(retried, :release_gate)
    assert_eventually(fn -> tip(ctx.origin) != new_base end, 200)
    assert git(ctx.origin, ["show", "-s", "--format=%P", "main"]) == "#{new_base} #{first.head}"
  end

  test "an asset gate never executes on a host missing its advertised requirement", ctx do
    entry = pr(ctx, 1)
    owner = self()

    placement = fn issue, opts ->
      requirements = Capabilities.requirements(issue)
      send(owner, {:placement, requirements})
      if Enum.all?(requirements, &(&1 in opts[:advertised])), do: :unchanged, else: {:hold, :requirements_not_met}
    end

    gate_called = Path.join(ctx.root, "gate-called")
    gate = %{"build" => %{"command" => "test -f pr-1 && touch #{gate_called}", "requires" => ["assets:games"]}}
    server = queue(ctx, [entry], %{"gates" => gate}, placement_fun: placement, advertised: [])
    assert_receive {:placement, ["assets:games"]}, 5_000

    assert_eventually(
      fn ->
        state = :sys.get_state(server)
        is_nil(state.poll) and state.lanes == %{}
      end,
      200
    )

    assert tip(ctx.origin) == ctx.base

    refute File.exists?(gate_called)
    :sys.replace_state(server, &put_in(&1.opts[:advertised], ["assets:games"]))
    send(server, :poll)
    assert_eventually(fn -> tip(ctx.origin) != ctx.base end, 200)
    assert File.exists?(gate_called)
  end

  test "withdrawn admission after green checks leaves the base untouched", ctx do
    entry = pr(ctx, 1)
    gate_file = Path.join(ctx.root, "gate")

    admit = fn observation, _settings, _opts ->
      if File.exists?(gate_file), do: :hold, else: {:ok, facts(ctx.origin, observation)}
    end

    server = queue(ctx, [entry], %{"gates" => gates("touch #{gate_file}")}, admit_fun: admit)
    assert_eventually(fn -> File.exists?(gate_file) and :sys.get_state(server).lanes == %{} end, 200)
    assert tip(ctx.origin) == ctx.base
  end

  test "same-candidate retry reports the failed and passing executions before landing", ctx do
    entry = pr(ctx, 1)
    marker = Path.join(ctx.root, "attempted")
    owner = self()

    report = fn json, _opts ->
      evidence = Jason.decode!(json)
      send(owner, {:gate_report, evidence})
      if List.last(evidence["attempts"])["verdict"] == "success", do: {:ok, :suspected_flake}, else: {:ok, :retry}
    end

    command = "if test -f #{marker}; then test -f pr-1; else touch #{marker}; exit 1; fi"
    queue(ctx, [entry], %{"gates" => gates(command)}, report_fun: report)

    assert_receive {:gate_report, %{"test" => "local queue build", "attempts" => [failed]}}, 5_000
    assert %{"attempt" => 1, "verdict" => "failure", "head" => head, "inputs" => inputs, "run" => run} = failed
    assert head == entry.head
    assert_receive {:gate_report, %{"attempts" => [^failed, passed]}}, 5_000
    assert %{"attempt" => 2, "verdict" => "success", "head" => ^head, "inputs" => ^inputs, "run" => ^run} = passed
    assert_eventually(fn -> tip(ctx.origin) != ctx.base end, 200)
  end

  test "a tick bounds live admission reads even with a backlog, and rotates held PRs", ctx do
    head = self()

    entries =
      for id <- 1..20 do
        lane = "game:#{div(id - 1, 2)}"
        %{number: id, state: "OPEN", base: "main", base_oid: ctx.base, head: ctx.base, draft?: false, rest: %{"labels" => [%{"name" => lane}]}}
      end

    lanes = Map.new(0..9, &{"game:#{&1}", %{}})

    api = fn "get", path, nil ->
      send(head, {:request, path})
      {:error, :not_ready}
    end

    server =
      queue(ctx, entries, %{"lanes" => lanes},
        clock: fn -> 0 end,
        admit_fun: &LocalMergeQueue.Admission.read/3,
        policy_api: api
      )

    assert_eventually(fn -> map_size(:sys.get_state(server).held) == 4 end, 200)
    assert requests() == Enum.map([1, 3, 5, 7], &"repos/owner/repo/pulls/#{&1}")

    send(server, :poll)
    assert_eventually(fn -> map_size(:sys.get_state(server).held) == 8 end, 200)
    assert requests() == Enum.map([2, 4, 6, 8], &"repos/owner/repo/pulls/#{&1}")
  end

  test "a lane cannot land if its total deadline expires during a successful gate", ctx do
    entry = pr(ctx, 1)
    clock = :atomics.new(1, [])

    hook = fn mode, job, runner, command, log ->
      :passed = native_hook(mode, job, runner, command, log)
      :atomics.put(clock, 1, 1_800_001)
      :passed
    end

    server = queue(ctx, [entry], %{}, clock: fn -> :atomics.get(clock, 1) end, hook_fun: hook)
    assert_eventually(fn -> :sys.get_state(server).held[1] != nil end, 200)
    assert :atomics.get(clock, 1) == 1_800_001
    assert tip(ctx.origin) == ctx.base
  end

  test "a failing gate stops after three executions even when flake recovery still requests retries", ctx do
    entry = pr(ctx, 1)
    owner = self()

    report = fn json, _opts ->
      send(owner, {:attempt, length(Jason.decode!(json)["attempts"])})
      {:ok, :retry}
    end

    server = queue(ctx, [entry], %{"gates" => gates("false")}, report_fun: report)

    for attempt <- 1..3, do: assert_receive({:attempt, ^attempt}, 5_000)
    assert_eventually(fn -> :sys.get_state(server).failed[1] != nil end, 200)
    refute_received {:attempt, 4}
    assert tip(ctx.origin) == ctx.base
  end

  defp requests, do: Enum.sort(collect_requests([]))

  defp collect_requests(paths) do
    receive do
      {:request, path} -> collect_requests([path | paths])
    after
      0 -> paths
    end
  end

  defp queue(ctx, observations, config, overrides \\ []) do
    supervisor = start_supervised!({Task.Supervisor, []})
    config = Map.merge(%{"runner" => ctx.runner, "gates" => gates("test -f base")}, config)

    settings = %{
      tracker: %{kind: "github", base_branch: "main", github: %{repo: "owner/repo"}},
      merge_policy: %{ci: "external", local_queue: config, premerge_checks: []}
    }

    opts = [
      name: nil,
      task_supervisor: supervisor,
      interval_ms: 60_000,
      state_dir_fun: fn -> {:ok, ctx.root} end,
      remote: ctx.origin,
      git_fun: &native_git/2,
      token: "test",
      observe_fun: fn opts -> {:ok, opts[:observations]} end,
      observations: observations,
      operational_fun: fn -> true end,
      settings_fun: fn -> {:ok, settings} end,
      admit_fun: fn observation, _settings, _opts -> {:ok, facts(ctx.origin, observation)} end,
      report_fun: fn report, _opts ->
        if List.last(Jason.decode!(report)["attempts"])["verdict"] == "success", do: {:ok, :passed}, else: {:ok, :failed}
      end,
      hook_fun: &native_hook/5
    ]

    start_supervised!({LocalMergeQueue, Keyword.merge(opts, overrides)})
  end

  defp native_hook(mode, job, runner, command, log) do
    case native([mode, job, runner, command, log]) do
      {_, 0} -> :passed
      {_, 10} -> :failed
      {output, status} -> {:error, {status, output}}
    end
  end

  defp native_git(args, _token) do
    case native(args) do
      {output, 0} -> {:ok, String.trim(output)}
      {_, 1} -> {:error, :candidate_not_landed}
      {_, 4} -> {:error, :local_queue_push_not_applied}
      {output, status} -> {:error, {status, output}}
    end
  end

  defp native(args) do
    executable = Application.app_dir(:aiur, "priv/local-merge-queue")
    git = System.get_env("AIUR_REAL_GIT") || System.find_executable("git")
    path = Path.dirname(git) <> ":" <> System.get_env("PATH", "")
    System.cmd(executable, args, env: [{"PATH", path}], stderr_to_stdout: true)
  end

  defp set_observations(server, observations) do
    :sys.replace_state(server, &put_in(&1.opts[:observations], observations))
    send(server, :poll)
  end

  defp gates(command), do: %{"build" => %{"command" => command}}

  defp pr(ctx, number, lane \\ nil) do
    git(ctx.source, ["checkout", "-b", "pr-#{number}", "main"])
    commit(ctx.source, "pr-#{number}")
    git(ctx.source, ["push", ctx.origin, "HEAD:refs/pull/#{number}/head"])
    labels = if lane, do: [%{"name" => lane}], else: []
    %{number: number, head: git(ctx.source, ["rev-parse", "HEAD"]), base: "main", draft?: false, state: "OPEN", base_oid: ctx.base, rest: %{"labels" => labels}}
  end

  defp facts(origin, entry) do
    Map.merge(entry, %{base_sha: tip(origin), labels: Enum.map(entry.rest["labels"], & &1["name"])})
  end

  defp commit(path, name) do
    File.write!(Path.join(path, name), name)
    git(path, ["add", name])
    git(path, ["commit", "-m", name])
  end

  defp tip(origin), do: git(origin, ["rev-parse", "refs/heads/main"])
end
