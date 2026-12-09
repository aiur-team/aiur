Code.require_file("../support/decision_store_case.ex", __DIR__)

defmodule Aiur.WorkflowEngineReviewTest do
  use Aiur.DecisionStoreCase, async: false

  import ExUnit.CaptureIO

  alias Aiur.Events.Exchange
  alias Aiur.Project
  alias Aiur.Project.{Context, Registry}
  alias Aiur.WorkflowEngine

  @spend_flow """
  version: 1
  id: spend-flow
  stages:
    - {id: draft, lane: main, work: Draft the change.}
    - id: draft_review
      lane: main
      needs: [draft]
      gate: {question: Is the draft right?, authority: human_required, authority_basis: product, return_to: draft}
    - id: budget
      lane: main
      needs: [draft_review]
      gate: {question: May this spend money?, authority: human_required, authority_basis: spend, return_to: draft}
    - {id: build, lane: main, needs: [budget], work: Build it.}
    - id: signoff
      lane: main
      needs: [build]
      gate: {question: Ship it?, authority: human_required, authority_basis: product, return_to: build}
  """

  @qa_flow """
  version: 1
  id: qa-flow
  stages:
    - {id: draft, lane: main, work: Draft the change.}
    - id: review
      lane: main
      needs: [draft]
      gate: {question: Is the draft right?, authority: human_required, authority_basis: product, return_to: draft}
    - {id: build, lane: main, needs: [review], work: Build it.}
    - id: qa
      lane: main
      needs: [build]
      gate: {question: Does QA pass?, authority: supervisor_allowed, return_to: build}
  """

  setup %{dir: dir} do
    File.mkdir_p!(Path.join(dir, "workflows"))
    File.write!(Path.join([dir, "workflows", "spend-flow.yaml"]), @spend_flow)
    File.write!(Path.join([dir, "workflows", "qa-flow.yaml"]), @qa_flow)
    config = Path.join(dir, "config")
    Aiur.TestSupport.write_workflow_file!(config, tracker_kind: "memory", tracker_active_states: ["todo", "in-progress"])
    old_config = Application.get_env(:aiur, :workflow_file_path)
    Aiur.Workflow.set_workflow_file_path(config, reload: false)

    on_exit(fn ->
      if old_config,
        do: Application.put_env(:aiur, :workflow_file_path, old_config),
        else: Application.delete_env(:aiur, :workflow_file_path)
    end)

    tickets =
      for id <- ["901", "902", "903", "904"] do
        %Issue{id: id, identifier: id, state: "in-progress", title: "Request #{id}", url: "https://example.test/issues/#{id}"}
      end

    old_tickets = Application.get_env(:aiur, :memory_tracker_issues)
    Application.put_env(:aiur, :memory_tracker_issues, tickets)

    on_exit(fn ->
      if old_tickets,
        do: Application.put_env(:aiur, :memory_tracker_issues, old_tickets),
        else: Application.delete_env(:aiur, :memory_tracker_issues)
    end)

    store = start_supervised_store!(dir, answer_comment_publisher: fn _ -> :ok end)
    project = Project.from_machine_entry(%{repo: "test/workflow", config: config}, dir)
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

    %{engine: start_supervised!({WorkflowEngine, opts}), store: store}
  end

  test "final review raises one human-required Command on the request ladder; stages raises three", ctx do
    output = capture_io(fn -> assert 0 == WorkflowEngine.CLI.run(verb: :start, type: "request-ladder", ticket: "901", review: "final", error_fun: &flunk/1) end)
    assert %{"review" => "final", "reviewers" => reviewers} = Jason.decode!(output)
    assert reviewers == %{"mock_review" => "agent", "prototype_review" => "agent", "implementation_review" => "requester"}
    assert {:ok, %{"review" => "stages"}} = WorkflowEngine.start("request-ladder", "902", %{}, ctx.engine)

    assert climb(ctx, "901") == ["supervisor_allowed", "supervisor_allowed", "human_required"]
    assert climb(ctx, "902") == ["human_required", "human_required", "human_required"]

    assert [%{"review" => "final"}, %{"review" => "stages"}] = capture_instances()
  end

  test "a repeated start with a different review mode is refused", ctx do
    assert {:ok, _} = WorkflowEngine.start("request-ladder", "901", %{"review" => "final"}, ctx.engine)
    assert {:ok, %{"review" => "final"}} = WorkflowEngine.start("request-ladder", "901", %{}, ctx.engine)
    assert {:error, :workflow_exists} = WorkflowEngine.start("request-ladder", "901", %{"review" => "stages"}, ctx.engine)
    assert {:error, {:invalid_workflow, "review must be stages or final"}} = WorkflowEngine.start("request-ladder", "903", %{"review" => "none"}, ctx.engine)
  end

  test "a spend gate stays human-required in both modes", ctx do
    assert {:ok, final} = WorkflowEngine.start("spend-flow", "903", %{"review" => "final"}, ctx.engine)
    assert final["reviewers"] == %{"draft_review" => "agent", "budget" => "requester", "signoff" => "requester"}
    assert {:ok, stages} = WorkflowEngine.start("spend-flow", "904", %{"review" => "stages"}, ctx.engine)
    assert stages["reviewers"] == %{"draft_review" => "requester", "budget" => "requester", "signoff" => "requester"}

    for ticket <- ["903", "904"] do
      complete(ctx.engine, current(show(ctx.engine, ticket), "draft"), ticket)
      gate_authority(ctx, ticket, "draft_review")
      answer_gate(ctx, ticket, "draft_review")
      assert {:human_required, _} = gate_authority(ctx, ticket, "budget")
    end
  end

  test "final review keeps a product gate with the requester when only Executor-answerable gates follow it", ctx do
    assert {:ok, final} = WorkflowEngine.start("qa-flow", "903", %{"review" => "final"}, ctx.engine)
    assert final["reviewers"] == %{"review" => "requester", "qa" => "agent"}
    complete(ctx.engine, current(show(ctx.engine, "903"), "draft"), "903")
    assert {:human_required, _} = gate_authority(ctx, "903", "review")
  end

  # Runs every stage of the ladder, approving each gate, and returns the authority of each gate Command in order.
  defp climb(ctx, ticket) do
    for {work, gate} <- [{"mock", "mock_review"}, {"prototype", "prototype_review"}, {"implementation", "implementation_review"}] do
      complete(ctx.engine, current(show(ctx.engine, ticket), work), ticket)
      authority = gate_authority(ctx, ticket, gate)
      answer_gate(ctx, ticket, gate)
      authority |> elem(0) |> Atom.to_string()
    end
  end

  defp gate_authority(ctx, ticket, stage) do
    reconcile(ctx.engine)
    assert %{"status" => "waiting", "command_id" => id} = current(show(ctx.engine, ticket), stage)
    assert {:ok, %Decision{kind: "workflow_gate", authority: authority, context: context}} = DecisionStore.get(id, ctx.store)
    {authority, context}
  end

  defp answer_gate(ctx, ticket, stage) do
    id = current(show(ctx.engine, ticket), stage)["command_id"]
    payload = %{idempotency_key: id, expected_version: 1, option_id: "approve"}
    assert {:ok, _} = DecisionStore.answer(id, payload, [actor: %{kind: :operator, id: "workflow-test"}], ctx.store)
    reconcile(ctx.engine)
  end

  defp capture_instances do
    output = capture_io(fn -> assert 0 == WorkflowEngine.CLI.run(verb: :instances, error_fun: &flunk/1) end)
    Jason.decode!(output)
  end

  defp reconcile(engine), do: assert({:ok, nil} = GenServer.call(engine, %{op: "reconcile"}, 20_000))

  defp show(engine, ticket) do
    assert {:ok, instance} = WorkflowEngine.show(ticket, engine)
    instance
  end

  defp current(instance, stage), do: Enum.find(instance["attempts"], &(&1["id"] == instance["current"][stage]))

  defp complete(engine, attempt, ticket) do
    assert {:ok, %{"lease" => %{"token" => token}}} = WorkflowEngine.work(ticket, %{"op" => "claim", "attempt" => attempt["id"]}, engine)
    params = %{"op" => "complete", "attempt" => attempt["id"], "token" => token, "output" => %{"artifact" => attempt["stage"] <> "-v1"}}
    assert {:ok, _} = WorkflowEngine.work(ticket, params, engine)
  end
end
