Code.require_file("../support/decision_store_case.ex", __DIR__)
Code.require_file("conversation/journal_support.exs", __DIR__)

defmodule Aiur.WorkflowEngineTest do
  use Aiur.DecisionStoreCase, async: false

  import Plug.Conn, only: [put_req_header: 3]

  alias Aiur.Application.WorkflowRequest
  alias Aiur.Config.Paths
  alias Aiur.Conversation.{HeadTable, History, Ingest, Ref, TestSupport}
  alias Aiur.Events.Exchange
  alias Aiur.Project
  alias Aiur.Project.{Context, Registry}
  alias Aiur.TestSupport.Isolation
  alias Aiur.WorkflowEngine
  alias AiurWeb.Endpoint

  defmodule RequestIdentity do
    def project_identity, do: Context.current_id() || "test/machine"
  end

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

  test "a gate records its cause and wait through the accepted Command verdict", ctx do
    Aiur.TestSupport.start_owned_endpoint!()
    assert :ok = Exchange.subscribe("ticket.801.workflow.#", ctx.exchange)
    assert {:ok, instance} = WorkflowEngine.start("mock-review", "801", ctx.engine)
    mock_id = complete(ctx.engine, current(instance, "mock"), %{"artifact" => "mock"})
    reconcile(ctx.engine)

    review = current(show(ctx.engine), "review")
    review_id = review["id"]
    entered = review["entered_at"]
    command = review["command_id"]

    assert_receive {:event, %{"attempt" => ^mock_id, "duration_ms" => stage_ms, topic: "ticket.801.workflow.stage.exited"}}, 1_000
    assert stage_ms >= 0

    assert_receive {:event, %{"attempt" => ^review_id, "instance_id" => "801", "cause" => "command_gate", "at" => ^entered, topic: "ticket.801.workflow.wait.started"}},
                   1_000

    assert %{"observed_at" => observed, "lead_time_ms" => nil} = running = workflow_http(:get, "/801/timing")
    assert %{"cause" => "command_gate", "started_at" => ^entered, "ended_at" => nil, "duration_ms" => open_ms} = timing_attempt(running, review_id)["wait"]
    assert open_ms == milliseconds_between(entered, observed)

    action = answer_gate(ctx.store, review, "request_changes", "Try a different mock")
    assert {:ok, decision} = DecisionStore.get(command, ctx.store)
    accepted = decision |> Decision.active_answer() |> Map.fetch!(:accepted_at) |> DateTime.to_iso8601()
    waited = milliseconds_between(entered, accepted)
    reconcile(ctx.engine)

    assert_receive {:event,
                    %{
                      "attempt" => ^review_id,
                      "cause" => "command_gate",
                      "duration_ms" => ^waited,
                      "at" => ^accepted,
                      "action_id" => ^action,
                      topic: "ticket.801.workflow.wait.ended"
                    }},
                   1_000

    assert_receive {:event, %{"attempt" => ^review_id, "round" => 1, "status" => "returned", topic: "ticket.801.workflow.review.round"}}, 1_000

    assert %{"wait" => %{"cause" => "command_gate", "command_id" => ^command, "ended_at" => ^accepted, "duration_ms" => ^waited}} =
             :get |> workflow_http("/801/timing") |> timing_attempt(review_id)

    # The pre-timing engine saved the transition and action but had no verdict timestamp.
    assert :ok = stop_supervised(WorkflowEngine)
    [path] = Path.wildcard(Path.join(ctx.opts[:root], "*.json"))
    persisted = path |> File.read!() |> Jason.decode!()
    legacy = update_in(persisted["attempts"], fn attempts -> Enum.map(attempts, &Map.delete(&1, "wait_ended_at")) end)
    File.write!(path, Jason.encode!(legacy))
    start_supervised!({WorkflowEngine, ctx.opts})

    assert %{"wait" => %{"action_id" => ^action, "ended_at" => nil, "duration_ms" => nil}} =
             :get |> workflow_http("/801/timing") |> timing_attempt(review_id)
  end

  test "lead time uses the original conversation time and interpretation edits preserve the source", ctx do
    start_supervised!(HeadTable)
    Aiur.TestSupport.start_owned_endpoint!()
    journal = TestSupport.setup(ctx)
    separate_conversation_roots(journal.root)
    original = "Please put a new mock in production."
    occurred = DateTime.add(journal.now, -3600, :second)
    request_at = DateTime.to_iso8601(occurred)
    assert :ok = Ingest.append(journal.ref, TestSupport.source(), [%{role: "user", body: original, msg_id: "request-1", timestamp: occurred}])
    assert :ok = TestSupport.flush(journal.ref)
    id = Ref.conversation_id(journal.ref)
    ref = %{"conversation_id" => id, "pos" => 1}
    assert {:ok, %{entries: [%{pos: 1, body: ^original}]}} = History.list_entries(id, around: 1, limit: 1, principal: :internal)
    File.write!(Path.join(ctx.definitions, "publish.yaml"), "version: 1\nid: publish\nstages: [{id: mock, lane: primary, work: Publish the mock}]")
    params = %{"type" => "publish", "ticket" => "801", "request_ref" => ref, "interpretation" => "Build a mock."}

    assert %{"request_ref" => ^ref, "request_at" => ^request_at, "interpretation" => "Build a mock."} = instance = workflow_http(:post, "", params)

    assert %{"request_ref" => ^ref, "request_at" => ^request_at, "interpretation" => "Publish a revised mock."} =
             workflow_http(:patch, "/801/interpretation", %{"interpretation" => "Publish a revised mock.", "request_ref" => %{ref | "pos" => 2}})

    assert %{"entries" => [%{"pos" => 1, "body" => ^original, "occurred_at" => ^request_at}]} =
             http(:get, "/api/v1/conversations/#{id}/entries?around=1&limit=1", nil)

    assert %{"request_ref" => ^ref, "request_at" => ^request_at, "finished_at" => nil, "observed_at" => observed, "lead_time_ms" => lead} =
             workflow_http(:get, "/801/timing")

    assert lead == milliseconds_between(request_at, observed)
    assert lead >= 3_600_000
    complete(ctx.engine, current(instance, "mock"), %{})
    finished = current(show(ctx.engine), "mock")["exited_at"]
    assert %{"finished_at" => ^finished, "lead_time_ms" => final_lead} = workflow_http(:get, "/801/timing")
    assert final_lead == milliseconds_between(request_at, finished)
  end

  test "a native voice request uses the time of the original user turn", ctx do
    journal = TestSupport.setup(ctx)
    separate_conversation_roots(journal.root)
    assert {:ok, root} = Context.without(&Paths.voice_conversation_state_dir/0)
    assert {:ok, project_root} = Paths.voice_conversation_state_dir()
    refute root == project_root
    id = "vc_abcdefghijklmnopqrstuv"
    request_at = journal.now |> DateTime.add(-1_800, :second) |> DateTime.to_iso8601()
    assert {:ok, transcript} = VoiceConverse.TranscriptStore.open(root, id, %{target: "executor"})

    try do
      assert :ok = VoiceConverse.TranscriptStore.append(transcript, %{type: "user_turn", turn_id: "user", text: "Publish the new mock.", at: request_at})
    after
      VoiceConverse.TranscriptStore.close(transcript)
    end

    ref = %{"conversation_id" => id, "pos" => 2}
    assert {:ok, %{"request_ref" => ^ref, "request_at" => ^request_at}} = WorkflowEngine.start("mock-review", "801", %{"request_ref" => ref}, ctx.engine)
    assert {:ok, %{"lead_time_ms" => elapsed}} = WorkflowEngine.timing("801", ctx.engine)
    assert elapsed >= 1_800_000
  end

  test "deploy and verify stages publish completed milestones and preserve artifact capture time", ctx do
    Aiur.TestSupport.start_owned_endpoint!()

    File.write!(Path.join(ctx.definitions, "release.yaml"), """
    version: 1
    id: release
    stages:
      - {id: release, lane: delivery, work: Deploy the result, milestone: deploy}
      - {id: smoke, lane: delivery, needs: [release], work: Check the result, milestone: verify}
    """)

    assert :ok = Exchange.subscribe("ticket.801.workflow.#", ctx.exchange)
    captured_at = DateTime.utc_now() |> DateTime.add(-60, :second) |> DateTime.to_iso8601()
    artifact = %{"ref" => "artifacts/smoke.png", "captured_at" => captured_at}
    assert {:ok, instance} = WorkflowEngine.start("release", "801", ctx.engine)
    release = complete(ctx.engine, current(instance, "release"), %{})
    smoke = complete(ctx.engine, current(show(ctx.engine), "smoke"), %{"artifact" => artifact["ref"]}, %{"artifacts" => [artifact]})
    reconcile(ctx.engine)
    assert_receive {:event, %{"attempt" => ^release, topic: "ticket.801.workflow.deploy"}}, 1_000
    assert_receive {:event, %{"attempt" => ^smoke, "stage" => "smoke", "artifacts" => [^artifact], topic: "ticket.801.workflow.artifacts.captured"}}, 1_000
    assert_receive {:event, %{"attempt" => ^smoke, topic: "ticket.801.workflow.verify"}}, 1_000

    finished = current(show(ctx.engine), "smoke")["exited_at"]
    assert captured_at != finished
    assert %{"finished_at" => ^finished} = timing = workflow_http(:get, "/801/timing")
    assert timing_attempt(timing, smoke)["artifacts"] == [Map.put(artifact, "stage", "smoke")]
  end

  defp separate_conversation_roots(root) do
    Isolation.with_app_env!(:aiur, :conversation_state_dir, nil)
    Isolation.with_app_env!(:aiur, :decision_state_dir, nil)
    Isolation.with_app_env!(:aiur, :project_identity_source, RequestIdentity)
    Isolation.with_system_env!("AIUR_BG_STATE_DIR", root)
    Isolation.with_system_env!("AIUR_INSTANCE_KEY", "workflow-request")
  end

  defp timing_attempt(timing, id), do: Enum.find(timing["attempts"], &(&1["attempt"] == id))

  defp milliseconds_between(from, to) do
    {:ok, start, _} = DateTime.from_iso8601(from)
    {:ok, finish, _} = DateTime.from_iso8601(to)
    DateTime.to_unix(finish, :millisecond) - DateTime.to_unix(start, :millisecond)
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
