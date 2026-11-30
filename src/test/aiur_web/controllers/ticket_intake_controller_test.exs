defmodule AiurWeb.TicketIntakeControllerTest do
  use Aiur.TestSupport

  import Plug.Conn
  import Plug.Test

  alias Aiur.TestSupport.EndpointStubs
  alias AiurWeb.Router

  @session_options Plug.Session.init(store: :cookie, key: "_aiur_test_key", signing_salt: "aiur-test-session")

  defmodule Corpus do
    def find(%{title: "Archive retries"}, _opts), do: {:ok, [%{repository: "owner/storage", number: 42, state: "open"}]}
  end

  test "HTTP create requires a find receipt and returns the matching ticket" do
    write_workflow_file!(Workflow.workflow_file_path(), tracker_kind: "github", tracker_repo: "owner/repo")
    original = Application.fetch_env!(:aiur, :ticket_intake_corpus)
    Application.put_env(:aiur, :ticket_intake_corpus, Corpus)
    on_exit(fn -> Application.put_env(:aiur, :ticket_intake_corpus, original) end)

    EndpointStubs.put(dashboard_writable: true)

    response =
      :post
      |> conn("/api/v1/ticket-intake", %{"title" => "Archive retries", "operation" => "create"})
      |> Map.put(:secret_key_base, String.duplicate("s", 64))
      |> put_private(:aiur_dashboard_credentials, {"operator", "secret"})
      |> AiurWeb.Session.call(@session_options)
      |> fetch_session()
      |> put_req_header("origin", "http://127.0.0.1")
      |> put_req_header("x-aiur-request", "1")
      |> put_req_header("authorization", Plug.BasicAuth.encode_basic_auth("operator", "secret"))
      |> Router.call(Router.init([]))

    assert response.status == 409
    assert %{"error" => "find_required", "matches" => [%{"repository" => "owner/storage", "number" => 42}]} = Jason.decode!(response.resp_body)
  end
end
