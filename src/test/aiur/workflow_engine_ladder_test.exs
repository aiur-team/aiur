Code.require_file("../support/decision_store_case.ex", __DIR__)

defmodule Aiur.WorkflowEngineLadderTest do
  use Aiur.DecisionStoreCase, async: false

  import ExUnit.CaptureIO

  alias Aiur.AgentRunner
  alias Aiur.Events.Exchange
  alias Aiur.Project
  alias Aiur.Project.{Context, Registry}
  alias Aiur.WorkflowEngine

  @head String.duplicate("a", 40)
  @tests %{"command" => "mix test test/feature_test.exs", "passed" => true}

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

    tickets =
      for id <- ["801", "802", "803"] do
        %Issue{id: id, identifier: id, state: "in-progress", title: "Request #{id}", url: "https://example.test/issues/#{id}", labels: ["role:design"]}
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
    {:ok, inputs} = Agent.start_link(fn -> %{comments: [], missing: []} end)

    opts = [
      name: Project.name(WorkflowEngine, project.id),
      root: Path.join(dir, "instances"),
      definitions: Path.join(dir, "workflows"),
      commands: store,
      interval: nil,
      comments: fn "801" -> {:ok, Agent.get(inputs, & &1.comments)} end,
      evidence: fn %Issue{id: "801"}, @head -> Agent.get(inputs, & &1.missing) end
    ]

    %{engine: start_supervised!({WorkflowEngine, opts}), store: store, inputs: inputs}
  end

  test "one ticket climbs mock, prototype, implementation and verification, with a send-back that keeps earlier rounds", ctx do
    assert {:ok, types} = WorkflowEngine.list_types(ctx.engine)
    assert Enum.any?(types, &(&1["id"] == "request-ladder"))
    assert {:ok, instance} = WorkflowEngine.start("request-ladder", "801", ctx.engine)
    assert instance["skipped"] == nil
    assert %{"ticket" => %{"identifier" => "801"}, "current" => [%{"stage" => "mock", "round" => 1}]} = cli_instance("801")

    # The mock stage takes in a new request comment and records its changed plan on the instance.
    mock = current(instance, "mock")
    token = claim(ctx.engine, mock)
    add_comment(ctx.inputs, %{"id" => 1, "body" => "## Agent Workpad\nnotes", "user" => %{"login" => "agent"}})
    add_comment(ctx.inputs, %{"id" => 2, "body" => "A blue title screen.", "user" => %{"login" => "creator"}, :authoritative => true})
    assert {:ok, %{"context" => [%{"id" => "2", "author" => "creator", "trusted" => true}]}} = op(ctx.engine, mock, token, "refresh")
    assert {:ok, _} = op(ctx.engine, mock, token, "revise", %{"plan" => "Mock a blue title screen.", "context" => ["2"]})
    add_comment(ctx.inputs, %{"id" => 3, "body" => "Make it dark instead.", "user" => %{"login" => "visitor"}})
    assert {:ok, %{"context" => [%{"id" => "3", "trusted" => false}]}} = op(ctx.engine, mock, token, "refresh")
    assert {:ok, %{"context" => []}} = op(ctx.engine, mock, token, "refresh")
    assert {:ok, _} = op(ctx.engine, mock, token, "revise", %{"plan" => "Mock a dark title screen.", "context" => ["3"]})
    assert {:error, {:invalid_workflow, _}} = op(ctx.engine, mock, token, "revise", %{"plan" => "x", "context" => ["99"]})
    finish(ctx.engine, mock, token, %{"artifact" => "mock-v1"})

    saved = show(ctx.engine)
    assert Enum.map(saved["request_context"], & &1["id"]) == ["2", "3"]
    assert [%{"plan" => "Mock a blue title screen.", "context" => ["2"]}, %{"plan" => "Mock a dark title screen.", "context" => ["3"]}] = attempt(saved, mock["id"])["plans"]

    mock_review = gate(ctx, "mock_review")
    assert option_ids(ctx.store, mock_review) == ["approve", "request_changes", "reject"]
    answer_gate(ctx.store, mock_review, "approve", nil)
    reconcile(ctx.engine)

    prototype = current(show(ctx.engine), "prototype")
    complete(ctx.engine, prototype, %{"artifact" => "prototype-v1"})
    prototype_review = gate(ctx, "prototype_review")
    assert option_ids(ctx.store, prototype_review) == ["approve", "return:prototype", "return:mock"]
    assert %{"current" => [%{"stage" => "prototype_review", "status" => "waiting"}]} = cli_instance("801")

    # A send-back at the prototype gate returns to mock with the feedback, and the new round shows the earlier one.
    send_back = answer_gate(ctx.store, prototype_review, "return:mock", "The palette does not read in engine.")
    reconcile(ctx.engine)
    saved = show(ctx.engine)
    assert %{"status" => "returned", "action_id" => ^send_back} = attempt(saved, prototype_review["id"])

    assert %{
             "round" => 2,
             "status" => "ready",
             "feedback" => %{"rationale" => "The palette does not read in engine."},
             "returned_from" => %{"stage" => "prototype_review", "by" => "command_gate", "action_id" => ^send_back},
             "earlier_rounds" => [%{"round" => 1, "status" => "completed", "output" => %{"artifact" => "mock-v1"}}]
           } = mock2 = current(saved, "mock")

    # The instance list names the send-back source, so the Build view can draw its return arrow (#8852).
    assert %{"current" => [%{"stage" => "mock", "round" => 2, "returned_from" => "prototype_review"}]} = cli_instance("801")

    refute saved["current"]["prototype"]
    assert attempt(saved, prototype["id"])["output"] == %{"artifact" => "prototype-v1"}

    complete(ctx.engine, mock2, %{"artifact" => "mock-v2"})
    answer_gate(ctx.store, gate(ctx, "mock_review"), "approve", nil)
    reconcile(ctx.engine)
    prototype2 = current(show(ctx.engine), "prototype")
    assert %{"round" => 2, "earlier_rounds" => [%{"output" => %{"artifact" => "prototype-v1"}}]} = prototype2
    complete(ctx.engine, prototype2, %{"artifact" => "prototype-v2"})
    answer_gate(ctx.store, gate(ctx, "prototype_review"), "approve", nil)
    reconcile(ctx.engine)

    implementation = current(show(ctx.engine), "implementation")
    complete(ctx.engine, implementation, %{"pr" => 42, "head" => @head})
    implementation_review = gate(ctx, "implementation_review")
    assert option_ids(ctx.store, implementation_review) == ["approve", "return:implementation", "return:prototype", "return:mock"]
    answer_gate(ctx.store, implementation_review, "approve", nil)
    reconcile(ctx.engine)

    # Verification refuses an incomplete receipt and missing evidence, and can send its own stage back.
    verification = current(show(ctx.engine), "verification")
    token = claim(ctx.engine, verification)
    assert {:error, {:invalid_workflow, "verification output needs the verified" <> _}} = op(ctx.engine, verification, token, "complete", %{"output" => %{}})
    failing = %{"head" => @head, "tests" => Map.put(@tests, "passed", false)}
    assert {:error, {:invalid_workflow, "verification needs passing tests" <> _}} = op(ctx.engine, verification, token, "complete", %{"output" => failing})
    Agent.update(ctx.inputs, &%{&1 | missing: ["check:design-parity: PR check `design-parity` has not concluded success"]})
    assert {:error, {:invalid_workflow, "verification evidence is missing: check:design-parity" <> _}} = op(ctx.engine, verification, token, "complete", %{"output" => receipt()})
    assert {:error, {:invalid_workflow, _}} = op(ctx.engine, verification, token, "send_back", %{"to" => "verification", "reason" => "loop"})
    assert {:ok, _} = op(ctx.engine, verification, token, "send_back", %{"to" => "implementation", "reason" => "The parity check fails."})

    saved = show(ctx.engine)
    assert %{"status" => "returned"} = attempt(saved, verification["id"])

    assert %{"round" => 2, "feedback" => %{"rationale" => "The parity check fails."}, "returned_from" => %{"stage" => "verification", "by" => "stage"}} =
             implementation2 = current(saved, "implementation")

    complete(ctx.engine, implementation2, %{"pr" => 42, "head" => @head})
    answer_gate(ctx.store, gate(ctx, "implementation_review"), "approve", nil)
    reconcile(ctx.engine)
    Agent.update(ctx.inputs, &%{&1 | missing: []})
    complete(ctx.engine, current(show(ctx.engine), "verification"), receipt())

    assert %{"finished" => true, "current" => []} = cli_instance("801")
    assert {:ok, %{"finished_at" => finished}} = WorkflowEngine.timing("801", ctx.engine)
    assert is_binary(finished)
  end

  test "a request skips stages that do not apply", ctx do
    assert {:ok, backend} = WorkflowEngine.start("request-ladder", "802", %{"skip" => ["mock", "prototype"]}, ctx.engine)
    assert backend["skipped"] == ["mock", "mock_review", "prototype", "prototype_review"]
    assert Map.keys(backend["current"]) == ["implementation"]
    complete(ctx.engine, current(backend, "implementation"), %{"pr" => 7}, "802")
    assert option_ids(ctx.store, gate(ctx, "implementation_review", "802")) == ["approve", "request_changes", "reject"]

    assert {:ok, no_mock} = WorkflowEngine.start("request-ladder", "803", %{"skip" => ["mock"]}, ctx.engine)
    assert no_mock["skipped"] == ["mock", "mock_review"]
    assert Map.keys(no_mock["current"]) == ["prototype"]
    complete(ctx.engine, current(no_mock, "prototype"), %{"artifact" => "p"}, "803")
    assert option_ids(ctx.store, gate(ctx, "prototype_review", "803")) == ["approve", "request_changes", "reject"]

    assert {:error, {:invalid_workflow, "stage implementation is not optional"}} =
             WorkflowEngine.start("request-ladder", "801", %{"skip" => ["implementation"]}, ctx.engine)

    assert ["802", "803"] = capture_instances() |> Enum.map(& &1["ticket"]["identifier"])
  end

  test "an edited request comment comes back as fresh context", ctx do
    assert {:ok, instance} = WorkflowEngine.start("request-ladder", "801", ctx.engine)
    mock = current(instance, "mock")
    token = claim(ctx.engine, mock)
    add_comment(ctx.inputs, %{"id" => 2, "body" => "A blue title screen.", "user" => %{"login" => "creator"}, "updated_at" => "2026-12-08T00:00:00Z"})
    assert {:ok, %{"context" => [%{"id" => "2", "body" => "A blue title screen."}]}} = op(ctx.engine, mock, token, "refresh")

    edited = %{"id" => 2, "body" => "A dark title screen.", "user" => %{"login" => "creator"}, "updated_at" => "2026-12-08T01:00:00Z"}
    Agent.update(ctx.inputs, &%{&1 | comments: [edited]})
    assert {:ok, %{"context" => [%{"id" => "2", "body" => "A dark title screen."}]}} = op(ctx.engine, mock, token, "refresh")
    assert {:ok, %{"context" => []}} = op(ctx.engine, mock, token, "refresh")
    assert ["A blue title screen.", "A dark title screen."] = Enum.map(show(ctx.engine)["request_context"], & &1["body"])
  end

  test "a skipped middle stage still waits for the work before it", ctx do
    assert {:ok, instance} = WorkflowEngine.start("request-ladder", "803", %{"skip" => ["prototype"]}, ctx.engine)
    assert instance["skipped"] == ["prototype"]
    assert Map.keys(instance["current"]) == ["mock"]

    complete(ctx.engine, current(instance, "mock"), %{"artifact" => "m"}, "803")
    answer_gate(ctx.store, gate(ctx, "mock_review", "803"), "approve", nil)
    reconcile(ctx.engine)
    assert option_ids(ctx.store, gate(ctx, "prototype_review", "803")) == ["approve", "request_changes", "reject"]
    assert current(show(ctx.engine, "803"), "implementation") == nil
  end

  test "a dispatched worker sees its current stage and runs it through the agent tool", ctx do
    issue = %Issue{id: "801", identifier: "801", title: "Request 801", state: "in-progress"}
    tool = AgentRunner.ToolExecutor.build(issue, nil, nil, %{}, workflow_stages: WorkflowEngine)
    prompt_opts = [workflow_stages: WorkflowEngine]
    run = fn args -> tool.("aiur_workflow_stage", args) end

    assert %{"success" => false, "output" => missing} = run.(%{"operation" => "show"})
    assert missing =~ "no_workflow_instance"
    refute AgentRunner.TurnPrompt.build_turn_prompt(issue, prompt_opts, 1, nil) =~ "Native workflow"

    assert {:ok, _} = WorkflowEngine.start("request-ladder", "801", ctx.engine)
    prompt = AgentRunner.TurnPrompt.build_turn_prompt(issue, prompt_opts, 1, nil)
    assert prompt =~ "Native workflow `request-ladder` runs this ticket"
    assert prompt =~ "- `mock` (ready, round 1, attempt "
    assert prompt =~ "Produce a mock of the requested outcome"

    assert %{"success" => true, "output" => shown} = run.(%{"operation" => "show"})
    mock = current(Jason.decode!(shown), "mock")
    assert %{"success" => true, "output" => claimed} = run.(%{"operation" => "claim", "attempt" => mock["id"]})
    token = Jason.decode!(claimed)["lease"]["token"]
    assert %{"success" => false, "output" => refused} = run.(%{"operation" => "send_back", "attempt" => mock["id"], "token" => token, "to" => "verification", "reason" => "x"})
    assert refused =~ "invalid_workflow"
    assert %{"success" => true} = run.(%{"operation" => "complete", "attempt" => mock["id"], "token" => token, "output" => %{"artifact" => "mock-v1"}})
    assert %{"status" => "completed", "output" => %{"artifact" => "mock-v1"}} = attempt(show(ctx.engine), mock["id"])

    # The gate is a Command: the worker is told to wait, and a send-back brings the next round to the prompt.
    review = gate(ctx, "mock_review")
    assert AgentRunner.TurnPrompt.build_turn_prompt(issue, prompt_opts, 1, nil) =~ "- `mock_review` (waiting, round 1, attempt "
    answer_gate(ctx.store, review, "request_changes", "Use the dark palette.")
    reconcile(ctx.engine)
    assert AgentRunner.TurnPrompt.build_turn_prompt(issue, prompt_opts, 1, nil) =~ "- `mock` (ready, round 2, attempt "
    assert %{"success" => true, "output" => shown} = run.(%{"operation" => "show"})
    assert %{"feedback" => %{"rationale" => "Use the dark palette."}} = current(Jason.decode!(shown), "mock")
  end

  defp receipt, do: %{"head" => @head, "tests" => @tests}

  defp add_comment(inputs, comment), do: Agent.update(inputs, &%{&1 | comments: &1.comments ++ [comment]})

  defp cli_instance(ticket), do: Enum.find(capture_instances(), &(&1["ticket"]["identifier"] == ticket))

  defp capture_instances do
    output = capture_io(fn -> assert 0 == WorkflowEngine.CLI.run(verb: :instances, error_fun: &flunk/1) end)
    Jason.decode!(output)
  end

  defp gate(ctx, stage, ticket \\ "801") do
    reconcile(ctx.engine)
    assert %{"status" => "waiting", "command_id" => id} = gate = current(show(ctx.engine, ticket), stage)
    assert is_binary(id)
    gate
  end

  defp option_ids(store, gate) do
    assert {:ok, %Decision{kind: "workflow_gate", options: options}} = DecisionStore.get(gate["command_id"], store)
    Enum.map(options, & &1.id)
  end

  defp reconcile(engine), do: assert({:ok, nil} = GenServer.call(engine, %{op: "reconcile"}, 20_000))

  defp show(engine, ticket \\ "801") do
    assert {:ok, instance} = WorkflowEngine.show(ticket, engine)
    instance
  end

  defp current(instance, stage), do: attempt(instance, instance["current"][stage])
  defp attempt(instance, id), do: Enum.find(instance["attempts"], &(&1["id"] == id))

  defp claim(engine, attempt, ticket \\ "801") do
    assert {:ok, %{"lease" => %{"token" => token}}} = WorkflowEngine.work(ticket, %{"op" => "claim", "attempt" => attempt["id"]}, engine)
    token
  end

  defp op(engine, attempt, token, name, params \\ %{}, ticket \\ "801") do
    WorkflowEngine.work(ticket, Map.merge(params, %{"op" => name, "attempt" => attempt["id"], "token" => token}), engine)
  end

  defp finish(engine, attempt, token, output, ticket \\ "801") do
    assert {:ok, _} = op(engine, attempt, token, "complete", %{"output" => output}, ticket)
  end

  defp complete(engine, attempt, output, ticket \\ "801") do
    finish(engine, attempt, claim(engine, attempt, ticket), output, ticket)
  end

  defp answer_gate(store, gate, option, rationale) do
    id = gate["command_id"]
    payload = %{idempotency_key: id, expected_version: 1, option_id: option, rationale: rationale}
    assert {:ok, %{action: action}} = DecisionStore.answer(id, payload, [actor: %{kind: :operator, id: "workflow-test"}], store)
    action.action_id
  end
end
