defmodule Aiur.ControlCall.ProjectTest do
  use ExUnit.Case, async: false

  import ExUnit.CaptureIO

  alias Aiur.BuildOrder.Features
  alias Aiur.ControlCall
  alias Aiur.ControlCall.Allowlist
  alias Aiur.ControlCall.Project
  alias Aiur.PauseContainment
  alias Aiur.Project.Context

  @b64_b Base.encode64("t311/b")

  # Runs `fun` in a supervised process that stays alive (so its Registry entries
  # persist) until the test ends; returns once `fun` has finished.
  defp hold(id, fun) do
    parent = self()

    start_supervised!(%{
      id: id,
      start:
        {Task, :start_link,
         [
           fn ->
             fun.()
             send(parent, {:held, id})
             receive do: (:release -> :ok)
           end
         ]}
    })

    assert_receive {:held, ^id}, 1_000
  end

  describe "resolve/3" do
    test "explicit match wins, case-insensitively, in registry case" do
      assert Project.resolve("T311/B", nil, ["t311/a", "t311/b"]) == {:ok, "t311/b"}
    end

    test "two repos and nothing given is ambiguous; a hint breaks the tie only when it matches" do
      repos = ["t311/a", "t311/b"]
      assert Project.resolve(nil, nil, repos) == {:error, {:ambiguous, repos}}
      assert Project.resolve(nil, "t311/b", repos) == {:ok, "t311/b"}
      assert Project.resolve(nil, "x/y", repos) == {:error, {:ambiguous, repos}}
    end

    test "one repo ignores a hint and a matching project, and refuses a different project" do
      assert Project.resolve(nil, "x/y", ["t311/a"]) == {:ok, "t311/a"}
      assert Project.resolve("t311/a", nil, ["t311/a"]) == {:ok, "t311/a"}
      assert Project.resolve("t311/z", nil, ["t311/a"]) == {:error, {:unknown, "t311/z", ["t311/a"]}}
    end
  end

  describe "parse/2 and run/3" do
    test "project: and project_hint: are stripped before validation and carried on the call" do
      expr = ~s|Aiur.AgentControlCLI.queue(project: Base.decode64!("#{@b64_b}"), project_hint: Base.decode64!("#{Base.encode64("t311/a")}"), json: true)|
      assert {:ok, %{args: [[json: true]], project: {"t311/b", "t311/a"}}} = ControlCall.parse(expr, remote: true)
    end

    test "project: on a gateway-scoped function is refused" do
      expr = ~s|Aiur.AgentControlCLI.status(project: Base.decode64!("#{@b64_b}"), json: true)|
      assert {:error, :project_not_applicable} = ControlCall.parse(expr, remote: true)
    end

    test "set_setting accepts a remote call with no caller_cwd" do
      expr = ~s|Aiur.AgentControlCLI.set_setting("k", "1", project: Base.decode64!("#{@b64_b}"), caller_agent_workspace_env: "")|
      assert {:ok, %{project: {"t311/b", nil}, remote: true}} = ControlCall.parse(expr, remote: true)
      assert {:ok, %{remote: false}} = ControlCall.parse(expr, remote: false)
    end

    test "every project-scoped function exists in the allowlist" do
      for {segments, function} <- Project.project_scoped() do
        assert Enum.any?(Allowlist.entries(), fn {{s, f, _arity}, _} -> s == segments and f == function end),
               "#{inspect({segments, function})} is not allowlisted"
      end
    end

    test "every allowlist entry accepts project selection or explicitly rejects it" do
      for {{segments, function, arity}, %{positional: positional}} <- Allowlist.entries() do
        scoped? = {segments, function} in Project.project_scoped()
        args = Enum.map(positional, &sample_arg(&1, scoped?))
        selector = [project: "t311/b"]
        args = if List.last(positional) == :keyword, do: List.replace_at(args, -1, selector), else: args ++ [selector]
        expression = "#{inspect(Module.concat(segments))}.#{function}(#{Enum.map_join(args, ", ", &inspect/1)})"
        result = ControlCall.parse(expression, remote: false)
        label = "#{inspect(Module.concat(segments))}.#{function}/#{arity} parsed as #{inspect(result)}"

        case {scoped?, segments} do
          {true, [:Aiur, :ControlCLI, :ConfigExplain]} ->
            assert match?({:ok, %{args: ["12", [project: "t311/b"]]}}, result), label

          {true, _} ->
            assert match?({:ok, %{project: {"t311/b", nil}}}, result), label

          {false, _} ->
            assert result == {:error, :project_not_applicable}, label
        end
      end
    end

    test "pause and resume with all remain gateway commands" do
      for function <- [:pause, :resume] do
        assert {:ok, %{project: false}} = ControlCall.parse("Aiur.AgentControlCLI.#{function}(:all)", remote: true)
        assert {:error, :project_not_applicable} = ControlCall.parse("Aiur.AgentControlCLI.#{function}(:all, project: \"t311/b\")", remote: true)
      end
    end

    test "forced ticket assignment remains local-only with a project" do
      expr = ~s|Aiur.AgentControlCLI.ticket_assign(ticket: "12", to: "nook", reason: "handoff", force: true, project: "t311/b")|
      assert {:ok, %{project: {"t311/b", nil}}} = ControlCall.parse(expr, remote: false)
      assert {:error, :denied_remote} = ControlCall.parse(expr, remote: true)
    end
  end

  # Refusal happens before argument validation. Only scoped entries need valid samples.
  defp sample_arg(_constraint, false), do: nil
  defp sample_arg(:string, true), do: "12"
  defp sample_arg(:non_empty_string, true), do: "12"
  defp sample_arg({:enum, [value | _]}, true), do: value
  defp sample_arg({:regex, _}, true), do: "12"
  defp sample_arg({:nullable, :string}, true), do: nil
  defp sample_arg(:positive, true), do: 12
  defp sample_arg(:keyword, true), do: []
  defp sample_arg(:string_list, true), do: ["12"]
  defp sample_arg({:one_of, [:string_list, {:enum, [:all]}]}, true), do: ["12"]

  describe "against two registered projects" do
    setup do
      for repo <- ["t311/a", "t311/b"] do
        hold({:project, repo}, fn ->
          Aiur.Project.Registry.register_root(Aiur.Project.from_machine_entry(%{repo: repo, config: "/x/config"}, "/x/state"))
        end)
      end

      :ok
    end

    test "activate/2 puts the explicit project's context on the calling process" do
      assert :ok = Project.activate("t311/b", nil)
      assert Context.current_id() == "t311/b"
      Context.delete()
    end

    test "activate/2 without a project is an exit-64 style ambiguity listing the projects" do
      assert {:error, "pick a project: " <> listed} = Project.activate(nil, nil)
      assert listed =~ "t311/a, t311/b"
    end

    test "run/3 on an ambiguous project-scoped call exits 64 and runs nothing" do
      {:ok, parsed} = ControlCall.parse("Aiur.AgentControlCLI.queue(json: true)", remote: true)
      assert {:ok, output} = ControlCall.run(parsed, 5_000, "token:t")
      assert output =~ "pick a project: "
      assert output =~ "__AIUR_CONTROL_EXIT__:64"
    end

    test "local feature create uses the CLI identity in the selected project" do
      dir = Aiur.TestSupport.tmp_root!("local-feature-create")
      on_exit(fn -> Aiur.TestCleanup.rm_rf!(dir) end)
      name = Aiur.Project.Registry.via("t311/b", Features)
      start_supervised!({Features, name: name, state_dir: dir, general_epics: fn -> {:ok, []} end})

      expression = "Aiur.AgentControlCLI.feature(#{inspect(op: :create, slug: "demo", label: "Demo", who: "operator", project_hint: "t311/b")})"

      assert {:ok, %{category: :tickets, scope: :write} = local_call} = ControlCall.parse(expression, remote: false)
      assert {:error, :option_not_allowed} = ControlCall.parse(expression, remote: true)

      assert_raise ArgumentError, "control call is not authorized by the allowlist", fn ->
        ControlCall.run(local_call, 1_000, "token:t")
      end

      assert capture_io(fn -> Project.run_local(expression) end) =~ "__AIUR_CONTROL_EXIT__:0"
      assert {:ok, %{features: %{"demo" => %{label: "Demo"}}}} = Features.snapshot(server: name)
      assert {:ok, [%{actor: "cli:operator"}]} = Features.journal("demo", server: name)
    end
  end

  describe "single-project gateway (no projects: registry)" do
    defmodule Identity do
      @moduledoc false
      def project_identity, do: "o/a"
    end

    setup do
      previous = Application.get_env(:aiur, :project_identity_source)
      Application.put_env(:aiur, :project_identity_source, Identity)

      on_exit(fn ->
        if previous,
          do: Application.put_env(:aiur, :project_identity_source, previous),
          else: Application.delete_env(:aiur, :project_identity_source)
      end)
    end

    test "refuses a different explicit project and sets no context" do
      assert {:error, "unknown project 'o/z'; this gateway has: o/a"} = Project.activate("o/z", nil)
      assert Context.current_id() == nil
    end

    test "accepts the configured repo (any case) or no project, leaving Context unset" do
      assert :ok = Project.activate("O/A", nil)
      assert :ok = Project.activate(nil, nil)
      assert Context.current_id() == nil
    end

    test "a gateway with no running project trees does not use the legacy tracker" do
      start_supervised!(Aiur.Project.Supervisors)

      assert {:error, "this gateway has no running projects"} = Project.activate("o/a", nil)
      assert {:error, "this gateway has no running projects"} = Project.activate(nil, nil)
      assert Context.current_id() == nil
    end
  end

  describe "run/3 routing on two projects" do
    defmodule QueueStub do
      @moduledoc false
      use GenServer
      def start_link({name, tag}), do: GenServer.start_link(__MODULE__, tag, name: name)
      @impl true
      def init({tag, parent}), do: {:ok, {tag, parent}}
      @impl true
      def handle_call(:read_model, _from, {tag, _parent} = state), do: {:reply, %{"status" => "running", "snapshot" => %{"captured_at" => tag}}, state}

      def handle_call({:park_agent, id}, _from, {tag, parent} = state) do
        send(parent, {:parked, tag, id})
        {:reply, {:ok, :pending}, state}
      end

      def handle_call({:clear_park, ids}, _from, {tag, parent} = state) do
        send(parent, {:park_clear_accepted, tag, ids})
        {:reply, {:ok, :pending}, state}
      end
    end

    setup do
      parent = self()

      for repo <- ["t311/a", "t311/b"] do
        hold({:queue, repo}, fn ->
          Aiur.Project.Registry.register_root(Aiur.Project.from_machine_entry(%{repo: repo, config: "/x/config"}, "/x/state"))

          {:ok, _} = QueueStub.start_link({Aiur.Project.Registry.via(repo, Aiur.BuildQueue.Server), {"DATA-" <> repo, parent}})
        end)
      end

      :ok
    end

    test "park routes overlapping ticket IDs to the selected orchestrator and refuses an ambiguous write" do
      for repo <- ["t311/a", "t311/b"] do
        name = Aiur.Project.Registry.via(repo, Aiur.Orchestrator)
        start_supervised!({QueueStub, {name, {repo, self()}}}, id: name)
      end

      assert {:ok, call} = ControlCall.parse(~s|Aiur.AgentControlCLI.park(["12"], project: "t311/b")|, remote: true)
      assert {:ok, output} = ControlCall.run(call, 5_000, "token:t")
      assert output =~ "__AIUR_CONTROL_EXIT__:0"
      assert_received {:parked, "t311/b", "12"}
      refute_received {:parked, "t311/a", "12"}

      assert capture_io(fn -> Project.run_local(~s|Aiur.AgentControlCLI.park(["12"])|) end) =~ "pick a project: t311/a, t311/b"
      refute_received {:parked, _, _}

      assert {:ok, clear_call} = ControlCall.parse(~s|Aiur.AgentControlCLI.clear_park(["12"], project: "t311/b")|, remote: true)
      assert {:ok, clear_output} = ControlCall.run(clear_call, 5_000, "token:t")
      assert clear_output =~ "__AIUR_CONTROL_EXIT__:0"
      assert_received {:park_clear_accepted, "t311/b", ["12"]}
      refute_received {:park_clear_accepted, "t311/a", _}

      assert capture_io(fn -> Project.run_local(~s|Aiur.AgentControlCLI.clear_park(["12"])|) end) =~ "pick a project: t311/a, t311/b"
      refute_received {:park_clear_accepted, _, _}
    end

    test "pause fallback arms only the selected project when ticket IDs overlap" do
      Application.put_env(:aiur, :agent_control_cli_status_fun, fn -> :timeout end)
      on_exit(fn -> Application.delete_env(:aiur, :agent_control_cli_status_fun) end)

      for repo <- ["t311/a", "t311/b"] do
        hold({:containment, repo}, fn ->
          Context.put(Aiur.Project.Registry.project(repo))
          {:ok, _} = PauseContainment.start_link(grace_ms: 60_000, reap_fun: fn _ -> flunk("test worker was reaped") end, event_fun: fn _, _ -> :ok end)
        end)
      end

      first = Aiur.Project.Registry.via("t311/a", PauseContainment)
      second = Aiur.Project.Registry.via("t311/b", PauseContainment)
      assert {:ok, first_handle} = PauseContainment.register(first, "12", 1212, 1212)
      assert {:ok, second_handle} = PauseContainment.register(second, "12", 1213, 1213)
      expr = ~s|Aiur.AgentControlCLI.pause(["12"], project: "t311/b")|
      assert {:ok, call} = ControlCall.parse(expr, remote: true)
      assert {:ok, output} = ControlCall.run(call, 5_000, "token:t")
      assert output =~ "__AIUR_CONTROL_EXIT__:124"
      refute PauseContainment.paused?(first, first_handle)
      assert PauseContainment.paused?(second, second_handle)
    end

    test "queue show --project B reads B's queue, not A's" do
      expr = ~s|Aiur.AgentControlCLI.queue(project: Base.decode64!("#{@b64_b}"), json: true)|
      {:ok, call} = ControlCall.parse(expr, remote: true)
      assert {:ok, output} = ControlCall.run(call, 5_000, "token:t")
      assert output =~ "DATA-t311/b"
      refute output =~ "DATA-t311/a"
    end

    test "activate/2 returns unknown project when the tree stops between list and lookup" do
      calls = :counters.new(1, [])

      lookup = fn id ->
        :counters.add(calls, 1, 1)
        # the listing pass (2 projects) sees both; the resolved lookup then finds nothing
        if :counters.get(calls, 1) <= 2, do: Aiur.Project.Registry.project(id)
      end

      assert {:error, "unknown project 't311/b'; this gateway has: t311/a, t311/b"} = Project.activate("t311/b", nil, lookup)
      assert Context.current_id() == nil
    end
  end
end
