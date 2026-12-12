defmodule Aiur.Codex.ThreadSettingsTest do
  use Aiur.TestSupport

  alias Aiur.Codex.CodingAgent
  alias Aiur.Codex.OperatorDelivery
  alias Aiur.CodingAgent.ConversationEffort
  alias Aiur.Issue
  alias Aiur.Workflow

  @moduletag :tmp_dir

  setup %{tmp_dir: root} do
    workspace = Path.join(root, "worker")
    frames_path = Path.join(root, "frames.jsonl")
    binary = Path.join(root, "fake-codex")
    File.mkdir_p!(workspace)
    File.write!(binary, fake_app_server(frames_path))
    File.chmod!(binary, 0o755)

    write_workflow_file!(Workflow.workflow_file_path(),
      agent_kind: "codex",
      workspace_root: root,
      codex_command: binary,
      agent_routing: %{1 => "codex:gpt-5.5:low", 2 => "codex:gpt-5.6-terra:high"}
    )

    {:ok, workspace: workspace, frames_path: frames_path, binary: binary}
  end

  test "resume sends the configured model and effort for the saved thread", ctx do
    session = start_resumed_session(ctx.workspace)

    assert session.resumed
    assert session.thread_id == "saved-thread"

    assert %{"threadId" => "saved-thread", "model" => "gpt-5.5", "config" => %{"model_reasoning_effort" => "low"}} =
             Enum.find_value(frames(ctx), fn frame -> if frame["method"] == "thread/resume", do: frame["params"] end)
  end

  test "continuation turns use current routing and pins on the same thread", ctx do
    session = start_resumed_session(ctx.workspace)
    issue = %Issue{identifier: "AIUR-7947", title: "Change settings", labels: ["complexity:1"]}

    for labels <- [
          issue.labels,
          ["complexity:2", "model:codex-gpt-5.6-sol", "model:xhigh"],
          ["complexity:2"],
          []
        ] do
      assert {:ok, "next-turn"} = CodingAgent.start_turn(session, "Continue", %{issue | labels: labels})
    end

    assert [
             %{"threadId" => "saved-thread", "model" => "gpt-5.5", "effort" => "low"},
             %{"threadId" => "saved-thread", "model" => "gpt-5.6-sol", "effort" => "xhigh"},
             %{"threadId" => "saved-thread", "model" => "gpt-5.6-terra", "effort" => "high"},
             %{"threadId" => "saved-thread", "model" => "gpt-5.5", "effort" => "low"}
           ] = for(%{"method" => "turn/start", "params" => params} <- frames(ctx), do: params)
  end

  test "a conversation override reaches later turns until it is cleared", ctx do
    session = start_resumed_session(ctx.workspace)

    issue = %Issue{
      id: "7947",
      identifier: "7947",
      title: "Conversation",
      description: "<!-- aiur:agent-conversation:owner/repo:chat-1 -->",
      labels: ["complexity:1", "agent:conversation"]
    }

    assert :ok = ConversationEffort.put("7947", "codex", "gpt-5.5", "high")
    assert {:ok, "next-turn"} = CodingAgent.start_turn(session, "First", issue)
    assert {:ok, "next-turn"} = CodingAgent.start_turn(session, "Second", issue)
    assert :ok = ConversationEffort.put("7947", "codex", "gpt-5.5", nil)
    assert {:ok, "next-turn"} = CodingAgent.start_turn(session, "After clearing", issue)

    assert ["high", "high", "low"] ==
             for(%{"method" => "turn/start", "params" => %{"effort" => effort}} <- frames(ctx), do: effort)
  end

  test "clearing restores the effort reported by the provider at launch", ctx do
    File.write!(ctx.binary, fake_app_server(ctx.frames_path, %{"model" => "gpt-5.5", "reasoningEffort" => "medium"}, "medium"))
    assert {:ok, session} = CodingAgent.start_session(ctx.workspace, resume_thread_id: "saved-thread", model: "gpt-5.5")
    assert session.effort == "medium"
    issue = %Issue{id: "7948", identifier: "7948", title: "Conversation", description: "<!-- aiur:agent-conversation:owner/repo:chat-2 -->", labels: []}
    assert :ok = ConversationEffort.put("7948", "codex", "gpt-5.5", "high")
    assert {:ok, "next-turn"} = CodingAgent.start_turn(session, "First", issue)
    assert :ok = ConversationEffort.put("7948", "codex", "gpt-5.5", "low")
    assert :ok = ConversationEffort.clear("7948")
    assert {:ok, "next-turn"} = CodingAgent.start_turn(session, "After clearing", issue)
    assert {:ok, "next-turn"} = CodingAgent.start_turn(%{session | effort: "high"}, "After a restart", issue)
    File.write!(ctx.binary, fake_app_server(ctx.frames_path, %{}, "high"))
    assert {:ok, "next-turn"} = CodingAgent.start_turn(%{session | effort: "high"}, "With a new default", issue)
    assert ["high", "medium", "medium", "high"] == for(%{"method" => "turn/start", "params" => %{"effort" => effort}} <- frames(ctx), do: effort)
  end

  test "catalogue discovery uses the provider workspace config", ctx do
    assert {:ok, %{model: "gpt-5.5", default_effort: "high", efforts: ["medium", "high"]}} =
             Aiur.ModelCatalog.effort_info("codex", nil, workspace: ctx.workspace)

    assert ["initialize", "initialized", "config/read", "model/list"] == Enum.map(frames(ctx), & &1["method"])
  end

  test "a conversation without a workspace can preview provider settings", ctx do
    assert {:ok, %{model: "gpt-5.5", default_effort: "high", efforts: ["medium", "high"]}} =
             Aiur.ModelCatalog.effort_info("codex", nil)

    assert Enum.map(frames(ctx), & &1["method"]) == ["initialize", "initialized", "config/read", "model/list"]
  end

  test "unrelated provider notifications cannot extend the discovery deadline", ctx do
    File.write!(ctx.binary, bad_app_server(ctx.frames_path, "while :; do printf '%s\\n' '{\"method\":\"noise\"}'; done"))
    task = Task.async(fn -> Aiur.ModelCatalog.effort_info("codex", nil, workspace: ctx.workspace, timeout_ms: 200) end)
    assert {:error, :response_timeout} = Task.await(task, :infinity)
    assert Enum.any?(frames(ctx), &(&1["method"] == "config/read"))
  end

  test "an oversized provider response is rejected before it is accumulated", ctx do
    File.write!(ctx.binary, bad_app_server(ctx.frames_path, "head -c 6000000 /dev/zero"))
    assert {:error, :frame_too_large} = Aiur.ModelCatalog.effort_info("codex", nil, workspace: ctx.workspace, timeout_ms: 5_000)
    assert Enum.any?(frames(ctx), &(&1["method"] == "config/read"))
  end

  test "clearing after a model change restores the new model default", ctx do
    File.write!(ctx.binary, fake_app_server(ctx.frames_path, %{"model" => "gpt-5.5", "reasoningEffort" => "high"}, "medium"))
    assert {:ok, session} = CodingAgent.start_session(ctx.workspace, resume_thread_id: "saved-thread", model: "gpt-5.5")
    issue = %Issue{id: "7949", identifier: "7949", title: "Conversation", description: "<!-- aiur:agent-conversation:owner/repo:chat-3 -->", labels: ["model:codex-gpt-5.6-sol"]}
    assert :ok = ConversationEffort.put("7949", "codex", "gpt-5.5", "high")
    assert :ok = ConversationEffort.clear("7949")
    assert {:ok, "next-turn"} = CodingAgent.start_turn(session, "After changing models", issue)
    assert [%{"model" => "gpt-5.6-sol", "effort" => "medium"}] = for(%{"method" => "turn/start", "params" => params} <- frames(ctx), do: Map.take(params, ["model", "effort"]))
  end

  test "clearing preserves an explicit launch effort after routing labels change", ctx do
    session = start_resumed_session(ctx.workspace)
    issue = %Issue{id: "7951", identifier: "7951", title: "Conversation", description: "<!-- aiur:agent-conversation:owner/repo:chat-5 -->", labels: []}
    assert :ok = ConversationEffort.put("7951", "codex", "gpt-5.5", "high")
    assert {:ok, "next-turn"} = CodingAgent.start_turn(session, "Override", issue)
    assert :ok = ConversationEffort.clear("7951")
    assert {:ok, "next-turn"} = CodingAgent.start_turn(session, "Restored", issue)
    assert ["high", "low"] == for(%{"method" => "turn/start", "params" => %{"effort" => effort}} <- frames(ctx), do: effort)
  end

  test "a busy catalogue refuses the turn without sending or crashing", ctx do
    session = start_resumed_session(ctx.workspace)
    issue = %Issue{id: "7950", identifier: "7950", title: "Conversation", description: "<!-- aiur:agent-conversation:owner/repo:chat-4 -->", labels: ["model:codex-gpt-5.6-sol"]}
    assert :ok = ConversationEffort.put("7950", "codex", "gpt-5.5", "high")
    owner = self()

    task =
      Task.async(fn ->
        Aiur.ModelCatalog.with_effort_limit(
          fn ->
            send(owner, :catalogue_busy)

            receive do
              :release -> :ok
            end
          end,
          worker: true
        )
      end)

    receive_barrier(:catalogue_busy)
    assert {:error, {:conversation_effort, :busy}} = CodingAgent.start_turn(session, "Not sent", issue)
    assert {:error, {:turn_start_failed, {:conversation_effort, :busy}}} = CodingAgent.run_turn(session, "Not sent", issue, [])
    session = session |> Map.put(:turn_issue, issue) |> Map.put(:turn_issue_fetcher, fn ["7950"] -> {:ok, [issue]} end)
    assert {:error, {:conversation_effort, :busy}} = OperatorDelivery.send_operator_message(session, %{kind: :text, body: "Not sent"})
    refute Enum.any?(frames(ctx), &(&1["method"] == "turn/start"))
    send(task.pid, :release)
    assert :ok = Task.await(task)
  end

  defp start_resumed_session(workspace) do
    assert {:ok, session} = CodingAgent.start_session(workspace, resume_thread_id: "saved-thread", model: "gpt-5.5", effort: "low")
    session
  end

  defp frames(ctx) do
    ctx.frames_path |> File.read!() |> String.split("\n", trim: true) |> Enum.map(&Jason.decode!/1)
  end

  defp bad_app_server(frames_path, behavior) do
    """
    #!/usr/bin/env bash
    while IFS= read -r line; do
      printf '%s\\n' "$line" >> '#{frames_path}'
      case "$line" in
        *'"id":1,'*) printf '%s\\n' '{"id":1,"result":{}}' ;;
        *'"method":"config/read"'*) #{behavior} ;;
      esac
    done
    """
  end

  defp fake_app_server(frames_path, settings \\ %{}, configured_effort \\ "high") do
    response = Jason.encode!(%{id: 2, result: Map.merge(%{"thread" => %{"id" => "saved-thread"}}, settings)})
    config_response = Jason.encode!(%{id: 9308, result: %{config: %{model: "gpt-5.5", model_reasoning_effort: configured_effort}}})

    """
    #!/usr/bin/env bash
    while IFS= read -r line; do
      printf '%s\\n' "$line" >> '#{frames_path}'
      case "$line" in
        *'"id":1,'*) printf '%s\\n' '{"id":1,"result":{}}' ;;
        *'"method":"config/read"'*) printf '%s\\n' '#{config_response}' ;;
        *'"method":"model/list"'*) printf '%s\\n' '{"id":9307,"result":{"data":[{"model":"gpt-5.5","isDefault":true,"defaultReasoningEffort":"medium","supportedReasoningEfforts":[{"reasoningEffort":"medium"},{"reasoningEffort":"high"}]},{"model":"gpt-5.6-sol","defaultReasoningEffort":"medium","supportedReasoningEfforts":[{"reasoningEffort":"medium"},{"reasoningEffort":"high"}]}]}}' ;;
        *'"method":"thread/resume"'*) printf '%s\\n' '#{response}' ;;
        *'"method":"turn/start"'*) printf '%s\\n' '{"id":3,"result":{"turn":{"id":"next-turn"}}}' ;;
      esac
    done
    """
  end
end
