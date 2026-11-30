defmodule AiurWeb.TicketIntakeControllerTest do
  use Aiur.TestSupport

  import Plug.Test

  alias AiurWeb.TicketIntakeController

  defmodule Corpus do
    def find(%{title: "Archive retries"}, _opts), do: {:ok, [%{repository: "owner/storage", number: 42, state: "open"}]}
  end

  test "HTTP create requires a find receipt and returns the matching ticket" do
    write_workflow_file!(Workflow.workflow_file_path(), tracker_kind: "github", tracker_repo: "owner/repo")
    original = Application.fetch_env!(:aiur, :ticket_intake_corpus)
    Application.put_env(:aiur, :ticket_intake_corpus, Corpus)
    on_exit(fn -> Application.put_env(:aiur, :ticket_intake_corpus, original) end)

    conn = conn(:post, "/api/v1/ticket-intake")
    response = TicketIntakeController.submit(conn, %{"title" => "Archive retries", "operation" => "create"})
    assert response.status == 409
    assert %{"error" => "find_required", "matches" => [%{"repository" => "owner/storage", "number" => 42}]} = Jason.decode!(response.resp_body)
  end
end
