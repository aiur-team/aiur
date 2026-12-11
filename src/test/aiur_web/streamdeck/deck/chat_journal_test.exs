Code.require_file("../../../aiur/conversation/journal_support.exs", __DIR__)

defmodule AiurWeb.Streamdeck.Deck.ChatJournalTest do
  use Aiur.TestSupport
  import Aiur.Conversation.TestSupport
  alias Aiur.Conversation.{Ingest, Ref, TestSupport}
  alias Aiur.TestSupport.EndpointStubs
  alias AiurWeb.Streamdeck.Deck.{Chat, Nav}

  setup context do
    context = TestSupport.setup(context)
    root = Aiur.TestSupport.tmp_root!("deck-chat-journal")
    write_workflow_file!(Workflow.workflow_file_path(), tracker_kind: "github", tracker_repo: "owner/aiur", workspace_root: root)
    on_exit(fn -> Aiur.TestCleanup.rm_rf!(root) end)
    Map.put(context, :workspace_root, root)
  end

  # Tool output longer than the 8,001-character wire field once made the whole deck tail invalid (#8945).
  test "a running Codex or Claude agent with a long tool result shows its turns, not Conversation unavailable", context do
    output = String.duplicate("x", 12_000)

    agents = [
      {"7", "codex", %{role: "command", msg_id: "cmd", body: "", payload: %{command: "cat big.log", output: output, exit_code: 0}}},
      {"8", "claude", %{role: "tool", msg_id: "tool", body: "Read big.log", payload: %{tool: "Read", output: output, success: true}}}
    ]

    running =
      for {id, _harness, _event} <- agents do
        {:ok, identity} = Aiur.TrackerIdentity.from_github(%{"node_id" => "node-#{id}", "number" => String.to_integer(id)}, {"owner", "aiur"}, {"owner", "aiur"})
        %{identifier: id, issue_id: "node-#{id}", tracker_identity: identity, workspace_path: Path.join([context.workspace_root, "owner", "aiur", id])}
      end

    EndpointStubs.scope(build_conversation_snapshot_fun: fn _, _ -> {:ok, %{running: running}} end)

    for {{id, harness, tool}, agent} <- Enum.zip(agents, running) do
      {:ok, worker} = Ref.worker(agent.tracker_identity)
      Ingest.append(worker, %{source("#{harness}-session") | harness: harness}, [event(1), tool, event(2)])
      assert :ok = flush(worker)

      socket = Chat.open(%Phoenix.LiveView.Socket{assigns: %{__changed__: %{}, deck_nav: %Nav{}}}, id)
      Chat.clear(socket)

      assert %{"state" => "live", "latest" => %{"text" => "message 2"}} = socket.assigns.deck_chat_view, harness
      assert [%{text: "message 1"}, %{text: "message 2", tools: 1, entries: [tool_entry, _]}] = socket.assigns.deck_nav.chat.turns
      assert tool_entry.res =~ "[truncated, 12000 bytes]"
    end
  end
end
