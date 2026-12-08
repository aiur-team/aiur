Code.require_file("../support/decision_store_case.ex", __DIR__)
Code.require_file("workflow_engine_timing_cases.exs", __DIR__)

defmodule Aiur.WorkflowEngineTest do
  use Aiur.DecisionStoreCase, async: false
  use Aiur.WorkflowEngineTimingCases

  import Plug.Conn, only: [put_req_header: 3]

  alias Aiur.Application.WorkflowRequest
  alias Aiur.Events.Exchange
  alias Aiur.Orchestrator.{Calls, Dispatcher, Slots, State, TrackerTasks}
  alias Aiur.PrMerge.Gate
  alias Aiur.Project
  alias Aiur.Project.{Context, Registry}
  alias Aiur.WorkflowEngine
  alias Aiur.WorkflowEngine.Expedite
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
    Aiur.TestSupport.write_workflow_file!(config, tracker_kind: "memory", tracker_active_states: ["todo", "in-progress"])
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

    opts = [
      name: Project.name(WorkflowEngine, project.id),
      root: Path.join(dir, "instances"),
      definitions: definitions,
      commands: store,
      interval: nil,
      request_time: &WorkflowRequest.time/2
    ]

    %{engine: start_supervised!({WorkflowEngine, opts}), store: store, opts: opts, definitions: definitions, exchange: exchange}
  end

  test "the real Command gate retains rejection feedback and dispatches the approved successor while its ticket is open", ctx do
    assert :ok = Exchange.subscribe("ticket.801.workflow.stage.#", ctx.exchange)
    assert {:ok, [%{"id" => "expedite"}, %{"id" => "request-ladder"}, %{"id" => "mock-review"}]} = WorkflowEngine.list_types(ctx.engine)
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
    opaque_output = %{"artifacts" => ["legacy-reference"], "captured_at" => "legacy-value"}
    accepted = Map.merge(reject, %{"token" => actual, "output" => opaque_output})
    assert {:ok, saved} = WorkflowEngine.work("801", accepted, ctx.engine)
    assert attempt(saved, mock["id"])["output"] == opaque_output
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

  test "expedite admits only five of eight eligible tickets into ten slots", %{engine: engine} do
    state = dispatch(1..8, &fast_issue/1)

    assert map_size(state.running) == 5
    assert Map.values(state.dispatch_declines) == List.duplicate({:fast_lane_share, 5, 5}, 3)
    assert Slots.available_slots(state) == 5

    for {id, entry} <- state.running do
      assert_receive {:workflow_worker_started, ^id}, 3_000
      assert entry.fast_lane
      assert is_binary(entry.issue.expedite_work)
      assert {:ok, %{"definition" => %{"id" => "expedite"}}} = WorkflowEngine.show(entry.issue.id, engine)
    end

    assert %Issue{expedite_work: nil} = WorkflowEngine.classify_expedite(%{fast_issue(9) | labels: ["complexity:1"]}, engine)
    assert %Issue{expedite_work: nil} = WorkflowEngine.classify_expedite(%{fast_issue(10) | labels: ["fast-lane", "complexity:1", "risk:high"]}, engine)
  end

  test "a suspended workflow engine blocks candidate validation without blocking the orchestrator", %{engine: engine} do
    issue = fast_issue(801)
    :ok = :sys.suspend(engine)

    {pending, ref} =
      try do
        pending = dispatch_candidate(dispatch_state(), issue)
        assert [{ref, _job}] = Map.to_list(pending.tracker_tasks)
        assert pending.running == %{}
        refute_receive {^ref, _result}, 100
        {pending, ref}
      after
        :ok = :sys.resume(engine)
      end

    assert_receive {^ref, {:validated, _, {:ok, %Issue{expedite_work: work}}} = result}, 3_000
    assert is_binary(work)
    assert {:error, :not_found} = WorkflowEngine.show("801", engine)
    :ok = :sys.suspend(engine)

    try do
      assert {:handled, next} = TrackerTasks.result(pending, ref, result)
      assert next.running["801"].fast_lane
      refute_receive {:workflow_worker_started, "801"}, 100
    after
      :ok = :sys.resume(engine)
    end

    assert_receive {:workflow_worker_started, "801"}, 3_000
  end

  # Forward guard for the ordinary path, which needs no workflow runtime.
  test "ordinary dispatch can use all ten slots without expedite demand" do
    assert :ok = stop_supervised(WorkflowEngine)
    state = dispatch(1..10, &%{fast_issue(&1) | labels: ["complexity:1"]})

    assert map_size(state.running) == 10
    assert Enum.all?(state.running, fn {_id, entry} -> is_nil(entry.issue.expedite_work) end)
    assert Slots.available_slots(state) == 0
  end

  test "an oversized published PR is demoted durably and the existing merge gates still apply", %{dir: dir, engine: engine, opts: engine_opts} do
    issue = fast_issue(801)
    state = dispatch(801..801, fn _ -> issue end)
    assert_receive {:workflow_worker_started, "801"}, 3_000
    assert state.running["801"].fast_lane

    workspace = Path.join(dir, "checkout")
    File.mkdir_p!(workspace)
    git!(workspace, ["init"])
    git!(workspace, ["-c", "user.name=Workflow Test", "-c", "user.email=workflow@example.test", "commit", "--allow-empty", "-m", "Base"])
    base = git!(workspace, ["rev-parse", "HEAD"])
    File.write!(Path.join(workspace, "change.txt"), String.duplicate("line\n", 151))
    git!(workspace, ["add", "change.txt"])
    git!(workspace, ["-c", "user.name=Workflow Test", "-c", "user.email=workflow@example.test", "commit", "-m", "Oversized change"])
    head = git!(workspace, ["rev-parse", "HEAD"])
    pr = %{"head" => %{"sha" => head}, "base" => %{"sha" => base}, "labels" => []}
    opts = [workflow_engine: engine, expedite_orchestrator: self(), expedite_issue_fetcher: fn ["801"] -> {:ok, [issue]} end]
    assert :ok = Expedite.check_pr("801", pr, workspace, nil, opts)
    assert_receive {:"$gen_cast", {:fast_lane_demoted, "801"} = notice}, 1_000
    assert {:noreply, demoted} = Calls.handle_cast(notice, state)
    refute demoted.running["801"].fast_lane
    assert is_nil(demoted.running["801"].issue.expedite_work)
    assert %{"status" => "superseded"} = current(show(engine), "implementation")

    assert :ok = stop_supervised(WorkflowEngine)
    engine = start_supervised!({WorkflowEngine, engine_opts})
    assert %{"fast_lane" => %{"mode" => "normal", "reason" => "diff_too_large", "checked_head" => ^head}} = show(engine)
    assert %Issue{expedite_work: nil} = WorkflowEngine.classify_expedite(issue, engine)

    facts = %{head: head, draft: false, state: "OPEN", conflict: false, approved: false, failed: [], required: ["tests", "build"], passed: ["tests"], full_ci: false}
    merge_opts = %{reviewed_sha: head, approve_body: nil, inherited: []}
    policy = %{ci: "wait", attribution_scan: false}
    assert Gate.refusals(facts, policy, merge_opts) == ["approval at current head required", "waiting for CI (policy ci=wait)"]
    assert Gate.refusals(%{facts | approved: true, passed: ["tests", "build"]}, policy, merge_opts) == []
  end

  defp dispatch(ids, issue_for) do
    Enum.reduce(ids, dispatch_state(), fn n, state ->
      assert Slots.available_slots(state) > 0
      pending = dispatch_candidate(state, issue_for.(n))
      assert [ref] = for({ref, %{key: {:dispatch, _}}} <- pending.tracker_tasks, do: ref)
      next = receive_result(pending, ref)

      cleanups = for {cleanup, %{key: {:runtime_reason_labels, _}}} <- next.tracker_tasks, do: cleanup
      Enum.reduce(cleanups, next, &receive_result(&2, &1))
    end)
  end

  defp receive_result(state, ref) do
    assert_receive {^ref, result}, 3_000
    assert {:handled, next} = TrackerTasks.result(state, ref, result)
    next
  end

  defp dispatch_state, do: %State{max_concurrent_agents: 10, snapshot_key: self(), blocked_ticket_ids: MapSet.new()}

  defp dispatch_candidate(state, issue) do
    recipient = self()

    Dispatcher.dispatch_issue(state, issue, nil, nil,
      issue_fetcher: fn _ -> {:ok, [issue]} end,
      blocked_by_hydrator: fn hydrated -> {:ok, hydrated} end,
      runner: fn started, _, _ -> send(recipient, {:workflow_worker_started, started.id}) end
    )
  end

  defp fast_issue(n) do
    %Issue{id: to_string(n), identifier: to_string(n), title: "Small fix", state: "in-progress", url: "https://example.test", labels: ["fast-lane", "complexity:1"]}
  end

  defp git!(workspace, args) do
    {output, 0} = System.cmd("git", ["-C", workspace | args], stderr_to_stdout: true)
    String.trim(output)
  end

  defp workflow_http(method, suffix, body \\ nil) do
    http(method, "/api/v1/workflows/instances#{suffix}?project=test/workflow", body)["data"]
  end

  defp claim_over_http(attempt) do
    Aiur.TestSupport.start_owned_endpoint!()
    %{"data" => workflow_http(:post, "/801/work", work("claim", attempt))}
  end

  defp http(method, path, body) do
    config = Endpoint.config(:dashboard_writable, false)
    Phoenix.Config.put(Endpoint, :dashboard_writable, true)

    try do
      conn =
        method
        |> Plug.Test.conn(path, if(body, do: Jason.encode!(body), else: ""))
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

  defp complete(engine, attempt, output, options \\ %{}) do
    assert {:ok, %{"lease" => %{"token" => token}}} = WorkflowEngine.work("801", work("claim", attempt), engine)
    params = Map.merge(options, %{"op" => "complete", "attempt" => attempt["id"], "token" => token, "output" => output})
    assert {:ok, _} = WorkflowEngine.work("801", params, engine)
    attempt["id"]
  end

  defp answer_gate(store, gate, option, rationale) do
    id = gate["command_id"]
    payload = %{idempotency_key: id, expected_version: 1, option_id: option, rationale: rationale}
    assert {:ok, %{action: action}} = DecisionStore.answer(id, payload, [actor: %{kind: :operator, id: "workflow-test"}], store)
    action.action_id
  end
end
