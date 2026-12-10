Code.require_file("../../support/decision_store_case.ex", __DIR__)

defmodule Aiur.WorkflowEngine.StageRouteDispatchTest do
  use Aiur.DecisionStoreCase, async: false

  alias Aiur.Events.Exchange
  import ExUnit.CaptureLog

  alias Aiur.CodingAgent
  alias Aiur.Project
  alias Aiur.Project.{Context, Registry}
  alias Aiur.WorkflowEngine
  alias Aiur.WorkflowEngine.StageRoute

  @routed """
  version: 1
  id: routed
  stages:
    - id: mock
      lane: product
      work: Prepare a mock.
      route: {backend: codex}
    - id: implementation
      lane: product
      needs: [mock]
      work: Implement the mock.
      route: {backend: claude}
  """

  @unknown """
  version: 1
  id: unknown-route
  stages:
    - id: mock
      lane: product
      work: Prepare a mock.
      route: {backend: nonesuch}
  """

  setup %{dir: dir} do
    File.mkdir_p!(dir)
    config = Path.join(dir, "config")
    Aiur.TestSupport.write_workflow_file!(config, tracker_kind: "memory", tracker_active_states: ["todo", "in-progress"])
    old_config = Application.get_env(:aiur, :workflow_file_path)
    Aiur.Workflow.set_workflow_file_path(config, reload: false)

    on_exit(fn ->
      if old_config,
        do: Application.put_env(:aiur, :workflow_file_path, old_config),
        else: Application.delete_env(:aiur, :workflow_file_path)
    end)

    File.mkdir_p!(Path.join(dir, "workflows"))
    File.write!(Path.join(dir, "workflows/routed.yaml"), @routed)
    File.write!(Path.join(dir, "workflows/unknown-route.yaml"), @unknown)
    tickets = for id <- ["801", "802"], do: ticket(id)
    old_tickets = Application.get_env(:aiur, :memory_tracker_issues)
    Application.put_env(:aiur, :memory_tracker_issues, tickets)

    on_exit(fn ->
      if old_tickets,
        do: Application.put_env(:aiur, :memory_tracker_issues, old_tickets),
        else: Application.delete_env(:aiur, :memory_tracker_issues)
    end)

    store = start_supervised_store!(dir, answer_comment_publisher: fn _ -> :ok end)
    project = Project.from_machine_entry(%{repo: "test/stage-route", config: config}, dir)
    assert {:ok, _} = Registry.register_root(project)
    Context.put(project)
    start_supervised!({Exchange, name: Project.name(Exchange, project.id)})

    opts = [
      name: Project.name(WorkflowEngine, project.id),
      root: Path.join(dir, "instances"),
      definitions: Path.join(dir, "workflows"),
      commands: store,
      interval: nil
    ]

    %{engine: start_supervised!({WorkflowEngine, opts})}
  end

  test "each work stage dispatches on the backend its route names", ctx do
    issue = ticket("801")
    assert CodingAgent.backend_for(StageRoute.pin(issue)) == "claude-repl"

    assert {:ok, instance} = WorkflowEngine.start("routed", "801", ctx.engine)
    assert :ok = WorkflowEngine.refresh_stage_release(ctx.engine)
    assert %{stage: "mock", backend: "codex", reason: :workflow_stage_route} = StageRoute.resolve(issue)
    assert CodingAgent.backend_for(StageRoute.pin(issue)) == "codex"

    mock = Enum.find(instance["attempts"], &(&1["stage"] == "mock"))
    assert {:ok, %{"lease" => %{"token" => token}}} = WorkflowEngine.work("801", %{"op" => "claim", "attempt" => mock["id"]}, ctx.engine)
    assert {:ok, _} = WorkflowEngine.work("801", %{"op" => "complete", "attempt" => mock["id"], "token" => token, "output" => %{"artifact" => "mock.png"}}, ctx.engine)
    assert :ok = WorkflowEngine.refresh_stage_release(ctx.engine)

    assert %{stage: "implementation", backend: "claude"} = StageRoute.resolve(issue)
    assert CodingAgent.backend_for(StageRoute.pin(issue)) == "claude"
  end

  test "an unknown backend falls back to normal routing with a recorded reason", ctx do
    issue = ticket("802")
    assert {:ok, _} = WorkflowEngine.start("unknown-route", "802", ctx.engine)
    assert :ok = WorkflowEngine.refresh_stage_release(ctx.engine)

    assert %{stage: "mock", backend: nil, reason: :route_unavailable, route: %{"backend" => "nonesuch"}} = StageRoute.resolve(issue)
    assert capture_log(fn -> assert StageRoute.pin(issue) == issue end) =~ "Workflow stage route unavailable"
    assert CodingAgent.backend_for(StageRoute.pin(issue)) == "claude-repl"
  end

  # The ticket's own label routes it to claude-repl, so neither stage route matches normal routing.
  defp ticket(id),
    do: %Issue{id: id, identifier: id, state: "todo", title: "Request #{id}", url: "https://example.test/issues/#{id}", labels: ["model:claude-repl"]}
end
