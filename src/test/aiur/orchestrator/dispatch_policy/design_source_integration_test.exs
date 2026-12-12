defmodule Aiur.Orchestrator.DispatchPolicy.DesignSourceIntegrationTest do
  use Aiur.TestSupport

  alias Aiur.Orchestrator.{DispatchPolicy, State}
  alias Aiur.Orchestrator.DispatchPolicy.DesignSource

  def clone_url(path), do: path

  test "dispatch rechecks the updated base without prewarm" do
    root = Aiur.TestSupport.tmp_root!("design-source")
    File.mkdir_p!(root)
    origin = Path.join(root, "origin")
    git!(root, ["init", "-b", "main", origin])
    File.write!(Path.join(origin, "readme"), "initial")
    commit!(origin, "readme")
    previous = Application.get_env(:aiur, :repo_base_clone_url)
    Application.put_env(:aiur, :repo_base_clone_url, {__MODULE__, :clone_url, [origin]})

    on_exit(fn ->
      if previous, do: Application.put_env(:aiur, :repo_base_clone_url, previous), else: Application.delete_env(:aiur, :repo_base_clone_url)
    end)

    path = Aiur.Workflow.workflow_file_path()
    write_workflow_file_atomic!(path, File.read!(path) <> "\ndispatch:\n  design_gate:\n    command: \"test -f design || { printf 'missing source' >&2; exit 1; }\"\n")
    :ok = Aiur.WorkflowStore.force_reload()
    unless Process.whereis(Aiur.RepoBase), do: start_supervised!(Aiur.RepoBase)
    unless Process.whereis(DesignSource), do: start_supervised!(DesignSource)
    server = Process.whereis(DesignSource)
    base = Process.whereis(Aiur.RepoBase)
    session = :trace.session_create(:design_source_integration, self(), [])
    :trace.process(session, server, true, [:receive])
    :trace.process(session, base, true, [:receive])

    issue = %Issue{
      id: "1",
      identifier: "1",
      title: "Design",
      state: "todo",
      labels: ["role:ui", "design:approved"],
      description: "Design: source",
      tracker_identity: %Aiur.TrackerIdentity{owner: "owner", repository: "repo"}
    }

    state = %State{max_concurrent_agents: 3}

    try do
      unapproved = %{issue | id: "unapproved-#{System.unique_integer([:positive])}", labels: ["role:ui"]}
      entries = :sys.get_state(server).entries
      assert DesignSource.decision(unapproved) == :dispatch
      assert DispatchPolicy.dispatch_decision(unapproved, state) == {:skip, :design_required}
      assert :sys.get_state(server).entries == entries

      assert {:skip, {:design_source, "Checking design source"}} = DispatchPolicy.dispatch_decision(issue, state)
      assert_receive {:trace, ^server, :receive, {:result, _key, _pid, {:checked, _head, {:skip, {:design_source, "missing source"}}}}}, 20_000
      assert DispatchPolicy.dispatch_decision(issue, state) == {:skip, {:design_source, "missing source"}}

      File.write!(Path.join(origin, "design"), "export")
      commit!(origin, "design")
      :sys.replace_state(server, fn s -> %{s | entries: Map.new(s.entries, fn {key, {:done, result, _}} -> {key, {:done, result, System.monotonic_time(:millisecond) - 1}} end)} end)
      assert {:skip, {:design_source, "Checking design source"}} = DispatchPolicy.dispatch_decision(issue, state)
      assert_receive {:trace, ^server, :receive, {:result, _key, _pid, {:checked, _head, :dispatch}}}, 20_000
      assert DispatchPolicy.dispatch_decision(issue, state) == :dispatch

      File.rm!(Path.join(origin, "design"))
      commit!(origin, "design")
      {head, 0} = System.cmd("git", ["-C", origin, "rev-parse", "HEAD"])
      head = String.trim(head)
      Aiur.RepoBase.refresh_async()
      assert_receive {:trace, ^base, :receive, {:build_done, _pid, ^head, {:ok, _path}}}, 20_000
      assert {:ready, _, _} = Aiur.RepoBase.design_gate_snapshot()
      assert {:skip, {:design_source, "Checking design source"}} = DispatchPolicy.dispatch_decision(issue, state)
      assert_receive {:trace, ^server, :receive, {:result, _key, _pid, {:checked, _head, {:skip, {:design_source, "missing source"}}}}}, 20_000
      assert DispatchPolicy.dispatch_decision(issue, state) == {:skip, {:design_source, "missing source"}}

      other = Path.join(root, "other")
      git!(root, ["init", "-b", "main", other])
      File.write!(Path.join(other, "design"), "other export")
      commit!(other, "design")
      Application.put_env(:aiur, :repo_base_clone_url, {__MODULE__, :clone_url, [other]})
      assert {:skip, {:design_source, "Checking design source"}} = DispatchPolicy.dispatch_decision(issue, state)
      assert_receive {:trace, ^server, :receive, {:result, _key, _pid, {:checked, _head, :dispatch}}}, 20_000
      assert DispatchPolicy.dispatch_decision(issue, state) == :dispatch

      Application.put_env(:aiur, :repo_base_clone_url, {__MODULE__, :clone_url, [origin]})
      Aiur.RepoBase.refresh_async()
      assert_receive {:trace, ^base, :receive, {:build_done, _pid, ^head, {:ok, _path}}}, 20_000
      assert {:ready, _, _} = Aiur.RepoBase.design_gate_snapshot()

      write_workflow_file_atomic!(path, File.read!(path) <> "\nprewarm:\n  enabled: true\n  base_build: 'true'\n")
      :ok = Aiur.WorkflowStore.force_reload()
      parent = self()
      original = :sys.get_state(base).remote_head_fun

      :sys.replace_state(base, fn s ->
        %{
          s
          | remote_head_fun: fn _ ->
              send(parent, :unexpected_probe)

              receive do
                :finish -> {:error, :test}
              end
            end
        }
      end)

      on_exit(fn -> if Process.alive?(base), do: :sys.replace_state(base, &%{&1 | remote_head_fun: original}) end)
      :sys.replace_state(server, fn s -> %{s | entries: %{}} end)
      assert {:skip, {:design_source, "Checking design source"}} = DispatchPolicy.dispatch_decision(issue, state)
      assert DispatchPolicy.dispatch_decision(%{issue | labels: ["backend"]}, state) == :dispatch
      assert_receive {:trace, ^server, :receive, {:result, _key, _pid, {:checked, _head, {:skip, {:design_source, "missing source"}}}}}, 20_000
      refute_received :unexpected_probe
      assert {:ready, _, _} = Aiur.RepoBase.design_gate_snapshot()
    after
      :trace.session_destroy(session)
    end
  end

  defp commit!(root, file) do
    git!(root, ["add", file])
    message = Path.join([root, ".git", "message"])
    File.write!(message, "fixture\n")
    git!(root, ["-c", "user.name=Test", "-c", "user.email=test@example.com", "commit", "-F", message])
  end

  defp git!(root, args) do
    assert {_output, 0} = System.cmd("git", ["-C", root | args], stderr_to_stdout: true)
  end
end
