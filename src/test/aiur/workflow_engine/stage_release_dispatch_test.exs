Code.require_file("../../support/decision_store_case.ex", __DIR__)

defmodule Aiur.WorkflowEngine.StageReleaseDispatchTest do
  use Aiur.DecisionStoreCase, async: false

  alias Aiur.Events.Exchange
  alias Aiur.Orchestrator.{DependencyGate, DispatchPolicy}
  alias Aiur.Project
  alias Aiur.Project.{Context, Registry}
  alias Aiur.WorkflowEngine
  alias Aiur.WorkflowEngine.StageRelease

  @parent %{id: "8848-parent", identifier: "8848-parent", state: "in-progress"}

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

    tickets = for id <- ["801", "802"], do: blocked(id)
    old_tickets = Application.get_env(:aiur, :memory_tracker_issues)
    Application.put_env(:aiur, :memory_tracker_issues, tickets)

    on_exit(fn ->
      if old_tickets,
        do: Application.put_env(:aiur, :memory_tracker_issues, old_tickets),
        else: Application.delete_env(:aiur, :memory_tracker_issues)
    end)

    store = start_supervised_store!(dir, answer_comment_publisher: fn _ -> :ok end)
    project = Project.from_machine_entry(%{repo: "test/stage-release", config: config}, dir)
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

    %{engine: start_supervised!({WorkflowEngine, opts}), terminal: DispatchPolicy.terminal_state_set()}
  end

  test "a ready workflow stage dispatches past its open parent; a waiting gate or no instance keeps the hold", ctx do
    staged = blocked("801")
    plain = blocked("802")

    assert :ok = WorkflowEngine.refresh_stage_release(ctx.engine)
    assert DispatchPolicy.issue_held_by_dependency?(staged, ctx.terminal)

    assert {:ok, instance} = WorkflowEngine.start("request-ladder", "801", ctx.engine)
    assert :ok = WorkflowEngine.refresh_stage_release(ctx.engine)

    # B's `mock` stage is ready, so its open parent no longer holds it.
    refute DispatchPolicy.issue_held_by_dependency?(staged, ctx.terminal)
    assert %{reason: :workflow_stage_ready, open_parents: ["8848-parent"], stages: [%{"stage" => "mock", "status" => "ready"}]} = DependencyGate.stage_release(staged)
    assert DependencyGate.describe_stage_release(staged) == " workflow_stage_release=mock open_parents=8848-parent"

    # A ticket without an instance keeps the ordinary blocked_by hold.
    assert DispatchPolicy.issue_held_by_dependency?(plain, ctx.terminal)
    assert DependencyGate.stage_release(plain) == nil

    # Once the mock completes, only the `mock_review` gate is current: B is held again.
    mock = Enum.find(instance["attempts"], &(&1["stage"] == "mock"))
    assert {:ok, %{"lease" => %{"token" => token}}} = WorkflowEngine.work("801", %{"op" => "claim", "attempt" => mock["id"]}, ctx.engine)
    assert {:ok, _} = WorkflowEngine.work("801", %{"op" => "complete", "attempt" => mock["id"], "token" => token, "output" => %{"artifact" => "mock.png"}}, ctx.engine)
    assert :ok = WorkflowEngine.refresh_stage_release(ctx.engine)

    assert {:ok, %{"current" => %{"mock_review" => _}}} = WorkflowEngine.show("801", ctx.engine)
    assert StageRelease.lookup("801") == nil
    assert DispatchPolicy.issue_held_by_dependency?(staged, ctx.terminal)
  end

  test "an engine failure clears every release so dispatch fails closed", ctx do
    assert {:ok, _} = WorkflowEngine.start("request-ladder", "801", ctx.engine)
    assert :ok = WorkflowEngine.refresh_stage_release(ctx.engine)
    refute DispatchPolicy.issue_held_by_dependency?(blocked("801"), ctx.terminal)

    %{port: port} = :sys.get_state(ctx.engine)
    send(ctx.engine, {port, {:exit_status, 1}})
    :sys.get_state(ctx.engine)

    assert DispatchPolicy.issue_held_by_dependency?(blocked("801"), ctx.terminal)
  end

  test "a release the engine has not refreshed for three intervals no longer applies", ctx do
    assert {:ok, _} = WorkflowEngine.start("request-ladder", "801", ctx.engine)
    assert :ok = WorkflowEngine.refresh_stage_release(ctx.engine)
    now = System.monotonic_time(:millisecond)

    assert %{stages: [%{"stage" => "mock"}]} = StageRelease.lookup("801", now + 5_000)
    assert StageRelease.lookup("801", now + 7_000) == nil
  end

  defp blocked(id),
    do: %Issue{id: id, identifier: id, state: "todo", title: "Request #{id}", url: "https://example.test/issues/#{id}", blocked_by: [@parent]}
end
