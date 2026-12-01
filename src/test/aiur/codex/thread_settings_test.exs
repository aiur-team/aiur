defmodule Aiur.Codex.ThreadSettingsTest do
  use Aiur.TestSupport

  alias Aiur.Codex.CodingAgent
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

    {:ok, workspace: workspace, frames_path: frames_path}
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

  defp start_resumed_session(workspace) do
    assert {:ok, session} = CodingAgent.start_session(workspace, resume_thread_id: "saved-thread", model: "gpt-5.5", effort: "low")
    session
  end

  defp frames(ctx) do
    ctx.frames_path |> File.read!() |> String.split("\n", trim: true) |> Enum.map(&Jason.decode!/1)
  end

  defp fake_app_server(frames_path) do
    """
    #!/usr/bin/env bash
    while IFS= read -r line; do
      printf '%s\\n' "$line" >> '#{frames_path}'
      case "$line" in
        *'"id":1,'*) printf '%s\\n' '{"id":1,"result":{}}' ;;
        *'"method":"thread/resume"'*) printf '%s\\n' '{"id":2,"result":{"thread":{"id":"saved-thread"}}}' ;;
        *'"method":"turn/start"'*) printf '%s\\n' '{"id":3,"result":{"turn":{"id":"next-turn"}}}' ;;
      esac
    done
    """
  end
end
