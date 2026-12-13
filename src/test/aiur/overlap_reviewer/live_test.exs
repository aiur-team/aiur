Code.require_file("../../support/decision_store_case.ex", __DIR__)

defmodule Aiur.OverlapReviewer.LiveTest do
  use Aiur.DecisionStoreCase, async: false

  alias Aiur.AgentRunner.OverlapPrompt
  alias Aiur.OverlapReviewer.Live
  alias Aiur.Project
  alias Aiur.Project.{Context, Table}
  alias Aiur.TestSupport.WorkflowFiles

  @left %Project{id: "overlap-fixture/left", repo: "overlap-fixture/left", config_path: "/unused", state_root: "/unused"}
  @right %Project{id: "overlap-fixture/right", repo: "overlap-fixture/right", config_path: "/unused", state_root: "/unused"}
  @manifest [%{id: "gateway-registry", paths: ["src/gateway/**"]}]
  @left_file "src/gateway/local.ts"
  @right_file "src/gateway/remote.ts"
  @shared_file "src/gateway/registry.ts"

  setup %{dir: dir} do
    File.mkdir_p!(dir)
    left = register_project(@left, dir)
    right = register_project(@right, dir)

    on_exit(fn ->
      Enum.each([@left, @right], &Table.drop(&1.id))
    end)

    %{left_project: left, right_project: right}
  end

  test "ignores late Git port output without restarting", %{left_project: project} do
    pid = start_supervised!(%{id: Live, start: {GenServer, :start_link, [Live, [project: project]]}, restart: :temporary})
    state = :sys.get_state(pid)
    port = Port.open({:spawn_executable, System.find_executable("cat")}, [:binary])
    Port.close(port)

    send(pid, {port, {:data, "error: git-remote-https died of signal 15\n"}})

    assert :sys.get_state(pid) == state
  end

  test "running workers in separate repositories each see the peer PR and its changed paths", %{left_project: left_project, right_project: right_project} do
    left = work(left_project, 11, 4, [@left_file], ["cache", "warmup"])
    right = work(right_project, 22, 4, [@right_file], ["publish", "report"])

    left_state = scanner(left_project, left)
    right_state = scanner(right_project, right)
    scan(right_project, right_state)
    scan(left_project, left_state)

    assert_receive {:overlap, "11", notice}, 1_000
    assert notice =~ @right_file
    refute notice =~ @left_file

    Context.put(left_project)
    prompt = OverlapPrompt.render(%Issue{identifier: "11"})
    assert prompt =~ ~s("repository":"overlap-fixture/right")
    assert prompt =~ ~s("pull_request":4)
    assert prompt =~ ~s("changed_paths":["src/gateway/remote.ts"])
    assert prompt =~ ~s("shared_components":["gateway-registry"])

    scan(right_project, right_state)
    assert_receive {:overlap, "22", notice}, 1_000
    assert notice =~ @left_file

    Context.put(right_project)
    assert OverlapPrompt.render(%Issue{identifier: "22"}) =~ ~s("changed_paths":["src/gateway/local.ts"])
  end

  test "strong text and changed-path overlap persists one non-blocking Command without an Executor", %{
    dir: dir,
    left_project: left_project,
    right_project: right_project
  } do
    store = start_supervised_store!(dir)
    request = fn payload, opts -> DecisionStore.request(payload, opts, store) end
    terms = ["gateway", "registry", "reconciliation"]
    left = work(left_project, 11, 4, [@shared_file], terms)
    right = work(right_project, 22, 4, [@shared_file], terms)

    left_state = scanner(left_project, left, request: request)
    right_state = scanner(right_project, right, request: request)
    right_state = scan(right_project, right_state)
    left_state = scan(left_project, left_state)
    scan(right_project, right_state)
    scan(left_project, %{left_state | commands: MapSet.new()})

    assert [%{blocking: false, authority: :supervisor_allowed, origin: :overlap_review, source: %{agent_id: "overlap-review"}} = command] = DecisionStore.list(store)
    assert command.question =~ "overlap-fixture/left#11 and overlap-fixture/right#22"
    assert Enum.map(command.options, & &1.id) == ["sequence", "fold"]
    assert DecisionStore.blocked_ticket_ids(store) == {:ok, MapSet.new()}
  end

  defp register_project(project, dir) do
    config_path = Path.join(dir, String.replace(project.id, "/", "-") <> ".yaml")
    WorkflowFiles.write_workflow_file!(config_path, tracker_kind: "memory")
    project = %{project | config_path: config_path, state_root: dir}
    assert {:ok, _} = Project.Registry.register_root(project)
    project
  end

  defp scanner(project, row, delivery \\ []) do
    Context.put(project)
    table = Table.new(OverlapPrompt, [:protected, :set])
    ticket = row.tickets |> hd() |> Integer.to_string()
    running = %{hd(row.tickets) => %{identifier: ticket, session_id: ticket}}
    capture = fn cache, now -> {[%{row | observed_at: now}], @manifest, running, cache, []} end
    pid = self()

    notify = fn identifier, notice ->
      send(pid, {:overlap, identifier, notice})
      :ok
    end

    %{table: table, read: capture, delivery: [notify: notify] ++ delivery, cache: %{}, notices: MapSet.new(), commands: MapSet.new()}
  end

  defp scan(project, state) do
    Context.put(project)
    Live.tick(state)
  end

  defp work(project, ticket, pr, paths, terms) do
    %{
      repo: project.repo,
      pr: pr,
      branch: "aiur/#{ticket}-registry",
      head: String.duplicate(Integer.to_string(ticket), 20),
      tickets: [ticket],
      running: [ticket],
      paths: paths,
      planned_paths: [],
      title_terms: terms,
      observed_at: nil
    }
  end
end
