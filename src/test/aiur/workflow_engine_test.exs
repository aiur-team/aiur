Code.require_file("../support/decision_store_case.ex", __DIR__)

defmodule Aiur.WorkflowEngineTest do
  use Aiur.DecisionStoreCase, async: false

  import Plug.Conn, only: [put_req_header: 3]

  alias Aiur.Events.Exchange
  alias Aiur.Project
  alias Aiur.Project.{Context, Registry}
  alias Aiur.WorkflowEngine
  alias AiurWeb.Endpoint

  @definition """
  version: 1
  id: mock-review
  stages:
    - {id: mock, lane: primary, work: Create a mock}
    - id: review
      lane: primary
      needs: [mock]
      gate:
        question: Is this ready?
        authority: human_required
        authority_basis: product
        return_to: mock
    - {id: implementation, lane: primary, needs: [review], work: Build the approved mock}
    - {id: inventory, lane: assets, work: Inventory the assets}
    - {id: handoff, lane: assets, needs: [inventory], work: Package the inventory}
  """

  setup %{dir: dir} do
    File.mkdir_p!(dir)
    config = Path.join(dir, "config")
    Aiur.TestSupport.write_workflow_file!(config, tracker_kind: "memory")
    old_config = Application.get_env(:aiur, :workflow_file_path)
    Aiur.Workflow.set_workflow_file_path(config, reload: false)

    on_exit(fn ->
      if old_config,
        do: Application.put_env(:aiur, :workflow_file_path, old_config),
        else: Application.delete_env(:aiur, :workflow_file_path)
    end)

    start_ticket = %Issue{
      id: "801",
      identifier: "801",
      state: "in-progress",
      title: "Open workflow parent",
      url: "https://example.test/issues/801"
    }

    old_tickets = Application.get_env(:aiur, :memory_tracker_issues)
    Application.put_env(:aiur, :memory_tracker_issues, [start_ticket])

    on_exit(fn ->
      if old_tickets,
        do: Application.put_env(:aiur, :memory_tracker_issues, old_tickets),
        else: Application.delete_env(:aiur, :memory_tracker_issues)
    end)

    definitions = Path.join(dir, "workflows")
    File.mkdir_p!(definitions)
    File.write!(Path.join(definitions, "mock-review.yaml"), @definition)
    store = start_supervised_store!(dir, answer_comment_publisher: fn _ -> :ok end)
    project = Project.from_machine_entry(%{repo: "test/workflow", config: config}, dir)
    assert {:ok, _} = Registry.register_root(project)
    Context.put(project)
    exchange = start_supervised!({Exchange, name: Project.name(Exchange, project.id)})
    opts = [name: Project.name(WorkflowEngine, project.id), root: Path.join(dir, "instances"), definitions: definitions, commands: store, interval: nil]

    %{engine: start_supervised!({WorkflowEngine, opts}), store: store, opts: opts, definitions: definitions, exchange: exchange}
  end

  test "the real Command gate retains rejection feedback and dispatches the approved successor while its ticket is open", ctx do
    assert :ok = Exchange.subscribe("ticket.801.workflow.stage.#", ctx.exchange)
    assert {:ok, [type]} = WorkflowEngine.list_types(ctx.engine)
    assert type["id"] == "mock-review"
    assert {:ok, original} = WorkflowEngine.start("mock-review", "801", ctx.engine)
    first_mock = complete(ctx.engine, current(original, "mock"), %{"artifact" => "mock-v1"})
    reconcile(ctx.engine)
    assert_receive {:event, %{"stage" => "mock", "attempt" => ^first_mock, topic: "ticket.801.workflow.stage.exited"}}, 1_000

    review = current(show(ctx.engine), "review")
    assert review["status"] == "waiting"
    refute current(show(ctx.engine), "implementation")
    assert {:ok, %Decision{kind: "workflow_gate", blocking: false, answer: nil}} = DecisionStore.get(review["command_id"], ctx.store)
    actor = [actor: %{kind: :operator, id: "workflow-test"}]
    free_text = %{idempotency_key: "free-text", expected_version: 1, custom_response: "Maybe."}
    assert {:error, {:answer_invalid, {:option_id, :required}}} = DecisionStore.answer(review["command_id"], free_text, actor, ctx.store)
    assert {:error, {:conflict, :use_workflow_gate_verdict}} = DecisionStore.dismiss(review["command_id"], actor, ctx.store)
    assert {:ok, %MapSet{} = holds} = DecisionStore.blocked_ticket_ids(ctx.store)
    refute MapSet.member?(holds, "801")

    complete(ctx.engine, current(show(ctx.engine), "inventory"), %{"asset_count" => 4})
    assert current(show(ctx.engine), "handoff")["status"] == "ready"
    assert current(show(ctx.engine), "review")["status"] == "waiting"

    rejection = answer_gate(ctx.store, review, "request_changes", "Use a larger type size.")
    reconcile(ctx.engine)
    assert %{"round" => 2, "status" => "ready", "feedback" => %{"rationale" => "Use a larger type size."}} = retry = current(show(ctx.engine), "mock")
    assert %{"status" => "returned", "action_id" => ^rejection} = attempt(show(ctx.engine), review["id"])
    assert attempt(show(ctx.engine), first_mock)["output"] == %{"artifact" => "mock-v1"}
    assert current(show(ctx.engine), "handoff")["round"] == 1

    assert :ok = stop_supervised(WorkflowEngine)
    engine = start_supervised!({WorkflowEngine, ctx.opts})
    assert current(show(engine), "mock") == retry
    complete(engine, retry, %{"artifact" => "mock-v2"})
    reconcile(engine)
    review2 = current(show(engine), "review")
    assert review2["round"] == 2
    refute review2["command_id"] == review["command_id"]

    approval = answer_gate(ctx.store, review2, "approve", nil)
    reconcile(engine)
    withdrawal = %{expected_version: 1, reason_class: "test"}
    assert {:error, {:conflict, :answer_delivered}} = DecisionStore.moot(review2["command_id"], withdrawal, actor, ctx.store)
    assert %{"status" => "completed", "action_id" => ^approval} = current(show(engine), "review")
    assert %{"status" => "ready", "round" => 1} = implementation = current(show(engine), "implementation")
    assert %{"data" => %{"lease" => %{"token" => token}}} = claim_over_http(implementation)
    assert is_binary(token)
    assert current(show(engine), "implementation")["status"] == "running"
    refute Map.has_key?(current(show(engine), "implementation")["lease"], "token")
    assert {:ok, [%Issue{state: "in-progress"}]} = Aiur.Tracker.fetch_issue_states_by_ids(["801"])
    assert_receive {:event, %{"stage" => "implementation", "round" => 1, topic: "ticket.801.workflow.stage.entered"}}, 1_000
  end

  test "an existing instance pins its definition and rejects stale work receipts", ctx do
    assert {:ok, instance} = WorkflowEngine.start("mock-review", "801", ctx.engine)
    File.write!(Path.join(ctx.definitions, "mock-review.yaml"), String.replace(@definition, "Create a mock", "Create two mocks"))
    assert {:ok, same} = WorkflowEngine.start("mock-review", "801", ctx.engine)
    assert same["revision"] == instance["revision"]
    assert same["definition"] == instance["definition"]

    mock = current(instance, "mock")
    assert {:ok, %{"lease" => %{"token" => actual}}} = WorkflowEngine.work("801", work("claim", mock), ctx.engine)
    assert {:error, {:invalid_workflow, "attempt already claimed"}} = WorkflowEngine.work("801", work("claim", mock), ctx.engine)
    forged = "00000000-0000-0000-0000-000000000000"
    reject = Map.put(work("complete", mock), "token", forged)
    assert {:error, {:invalid_workflow, "attempt lease has expired or changed"}} = WorkflowEngine.work("801", reject, ctx.engine)
    accepted = Map.put(reject, "token", actual)
    assert {:ok, saved} = WorkflowEngine.work("801", accepted, ctx.engine)
    assert {:ok, ^saved} = WorkflowEngine.work("801", accepted, ctx.engine)
  end

  test "the restarted runtime reconciles a persisted Command automatically", ctx do
    assert :ok = Exchange.subscribe("ticket.801.workflow.stage.#", ctx.exchange)
    assert {:ok, instance} = WorkflowEngine.start("mock-review", "801", ctx.engine)
    first = complete(ctx.engine, current(instance, "mock"), %{"artifact" => "first"})
    reconcile(ctx.engine)
    review = current(show(ctx.engine), "review")

    assert :ok = stop_supervised(WorkflowEngine)
    engine = start_supervised!({WorkflowEngine, Keyword.put(ctx.opts, :interval, 20)})
    assert current(show(engine), "review") == review
    rejection = answer_gate(ctx.store, review, "reject", "Try a different layout.")

    assert_receive {:event, %{"stage" => "mock", "round" => 2, topic: "ticket.801.workflow.stage.entered"}}, 3_000
    saved = show(engine)
    assert %{"status" => "returned", "action_id" => ^rejection} = attempt(saved, review["id"])
    assert %{"round" => 2, "feedback" => %{"rationale" => "Try a different layout."}} = current(saved, "mock")
    assert attempt(saved, first)["output"] == %{"artifact" => "first"}
  end

  defp claim_over_http(attempt) do
    Aiur.TestSupport.start_owned_endpoint!()
    config = Endpoint.config(:dashboard_writable, false)
    Phoenix.Config.put(Endpoint, :dashboard_writable, true)

    try do
      conn =
        :post
        |> Plug.Test.conn("/api/v1/workflows/instances/801/work?project=test/workflow", Jason.encode!(work("claim", attempt)))
        |> put_req_header("content-type", "application/json")
        |> put_req_header("origin", "http://localhost")
        |> put_req_header("x-aiur-request", "1")
        |> put_req_header("authorization", "Basic " <> Base.encode64("operator:test-dashboard-secret"))
        |> Endpoint.call(Endpoint.init([]))

      assert conn.status == 200, conn.resp_body
      Jason.decode!(conn.resp_body)
    after
      Phoenix.Config.put(Endpoint, :dashboard_writable, config)
    end
  end

  defp reconcile(engine) do
    assert {:ok, nil} = GenServer.call(engine, %{op: "reconcile"}, 20_000)
  end

  defp show(engine) do
    assert {:ok, instance} = WorkflowEngine.show("801", engine)
    instance
  end

  defp current(instance, stage), do: attempt(instance, instance["current"][stage])
  defp attempt(instance, id), do: Enum.find(instance["attempts"], &(&1["id"] == id))

  defp work(op, attempt), do: %{"op" => op, "attempt" => attempt["id"]}

  defp complete(engine, attempt, output) do
    assert {:ok, %{"lease" => %{"token" => token}}} = WorkflowEngine.work("801", work("claim", attempt), engine)
    assert {:ok, _} = WorkflowEngine.work("801", Map.merge(work("complete", attempt), %{"token" => token, "output" => output}), engine)
    attempt["id"]
  end

  defp answer_gate(store, gate, option, rationale) do
    id = gate["command_id"]
    payload = %{idempotency_key: id, expected_version: 1, option_id: option, rationale: rationale}
    assert {:ok, %{action: action}} = DecisionStore.answer(id, payload, [actor: %{kind: :operator, id: "workflow-test"}], store)
    action.action_id
  end
end
