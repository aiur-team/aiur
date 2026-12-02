defmodule Aiur.AgentRunner.TicketFollowUpTest do
  use Aiur.TestSupport

  alias Aiur.AgentRunner.ToolExecutor

  test "the worker follow-up tool returns matches before it allows creation" do
    write_workflow_file!(Workflow.workflow_file_path(), tracker_kind: "github", tracker_repo: "owner/repo")
    issue = %Aiur.Issue{id: "19", identifier: "19", url: "https://github.com/owner/repo/issues/19"}
    opts = [lookup: fn _ -> {:ok, [%{repository: "owner/repo", number: 42}]} end, create: fn _, _ -> flunk("unreviewed follow-up write") end]
    execute = ToolExecutor.build(issue, nil, nil, %{}, ticket_intake_opts: opts)

    params = %{"title" => "Archive retries", "operation" => "create"}
    assert %{"success" => false, "output" => output} = execute.("aiur_ticket_follow_up", params)
    assert %{"error" => "find_required", "matches" => [%{"number" => 42}]} = Jason.decode!(output)

    assert %{"success" => true, "output" => output} = execute.("aiur_ticket_follow_up", %{params | "operation" => "find"})
    assert %{"receipt" => receipt} = Jason.decode!(output)
    assert is_binary(receipt)
  end
end
