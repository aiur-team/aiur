defmodule Aiur.AgentRunner.WorkflowStageWiringTest do
  use ExUnit.Case, async: false

  alias Aiur.AgentRunner.{QueueDrain, ToolExecutor, TurnLoop}
  alias Aiur.Issue
  alias Aiur.TestSupport.WorkflowFiles
  alias Aiur.Workspace.Provisioner

  # Stands in for the engine module the dispatcher names in the runner options.
  defmodule Engine do
    def stage_prompt(ticket), do: "\nSTAGE LIST FOR #{ticket}\n"
    def worker_stage(ticket, params), do: {:ok, %{"ticket" => ticket, "op" => params["op"]}}
  end

  defmodule Orchestrator do
    use GenServer

    def start_link(item), do: GenServer.start_link(__MODULE__, item)

    @impl true
    def init(item), do: {:ok, item}

    @impl true
    def handle_call({:claim_next_queue_item, _identifier}, _from, item) when is_map(item), do: {:reply, {:ok, item}, nil}
    def handle_call({:claim_next_queue_item, _identifier}, _from, state), do: {:reply, :empty, state}
    def handle_call({:control_capabilities, _identifier}, _from, state), do: {:reply, {:ok, %{queue_depth: 0}}, state}
    def handle_call({:acknowledge_queue_item_delivery, _id, _metadata}, _from, state), do: {:reply, :ok, state}
    def handle_call({_call, _identifier}, _from, state), do: {:reply, :ok, state}
    def handle_call({_call, _identifier, _reason}, _from, state), do: {:reply, :ok, state}
  end

  setup do
    identifier = "WS-#{System.unique_integer([:positive])}"
    root = Aiur.TestSupport.tmp_root!("workflow-stage-wiring")
    workspace = Path.join(root, "workspace")
    config_path = Aiur.TestSupport.prepare_workflow_file_path!(Path.join(root, "config"))
    original_config_path = Aiur.Workflow.workflow_file_path()

    on_exit(fn ->
      Aiur.Workflow.set_workflow_file_path(original_config_path)
      :ok = Aiur.WorkflowStore.force_reload()
      Aiur.TestCleanup.rm_rf!(root)
    end)

    File.mkdir_p!(workspace)
    assert :ok = Provisioner.maybe_install_agent_support(workspace, nil)
    WorkflowFiles.write_workflow_file!(config_path, tracker_kind: "memory", tracker_active_states: ["todo", "in-progress"])
    Aiur.Workflow.set_workflow_file_path(config_path)
    :ok = Aiur.WorkflowStore.force_reload()

    %{issue: %Issue{id: "gid-#{identifier}", identifier: identifier, state: "in-progress", labels: ["agent:in-progress"]}, workspace: workspace}
  end

  test "the turn loop puts the stage list in the first prompt and binds the tool to the ticket", %{issue: issue, workspace: workspace} do
    parent = self()
    {:ok, orchestrator} = Orchestrator.start_link(nil)

    run_turn = fn _session, prompt, _issue, opts ->
      send(parent, {:turn, prompt, ToolExecutor.execute(Keyword.fetch!(opts, :tool_executor), "aiur_workflow_stage", %{"operation" => "show"}, "wiring-show")})
      {:ok, %{session_id: "wiring"}}
    end

    TurnLoop.run_turns(
      %{backend: "codex", thread_id: "wiring", workspace: workspace, worker_host: nil},
      workspace,
      issue,
      nil,
      [
        resumed: true,
        run_turn: run_turn,
        workflow_stages: Engine,
        workspace_probe: fn _workspace, _worker_host -> {:ok, "changed"} end,
        noop_backoff_ms: 0,
        open_pr_fetcher: fn _ -> {:ok, nil} end
      ],
      fn _ids -> {:ok, [%{issue | state: "human-review", labels: ["agent:human-review"]}]} end,
      orchestrator,
      nil,
      1,
      1
    )

    assert_received {:turn, prompt, %{"success" => true, "output" => output}}
    assert prompt =~ "STAGE LIST FOR #{issue.id}"
    assert Jason.decode!(output) == %{"ticket" => issue.id, "op" => "show"}
  end

  test "a queued operator turn binds the tool to the ticket", %{issue: issue, workspace: workspace} do
    parent = self()
    {:ok, orchestrator} = Orchestrator.start_link(%{category: :operator_message, id: 1, body: %{text: "next stage"}})

    run_turn = fn _session, _text, _issue, opts ->
      send(parent, {:tool, ToolExecutor.execute(Keyword.fetch!(opts, :tool_executor), "aiur_workflow_stage", %{"operation" => "show"}, "wiring-queue")})
      {:ok, %{session_id: "wiring-queue"}}
    end

    assert :ok =
             QueueDrain.drain_operator_messages(
               %{backend: "codex", thread_id: "wiring-queue", workspace: workspace},
               issue,
               fn _message -> :ok end,
               orchestrator,
               nil,
               run_turn: run_turn,
               workflow_stages: Engine
             )

    assert_received {:tool, %{"success" => true, "output" => output}}
    assert Jason.decode!(output) == %{"ticket" => issue.id, "op" => "show"}
  end
end
