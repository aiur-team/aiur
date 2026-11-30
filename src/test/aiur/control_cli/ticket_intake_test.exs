defmodule Aiur.ControlCLI.TicketIntakeTest do
  use Aiur.TestSupport

  alias Aiur.ControlCLI.TicketIntake

  test "CLI create returns the gateway match and refuses a write before find" do
    write_workflow_file!(Workflow.workflow_file_path(), tracker_kind: "github", tracker_repo: "owner/repo")
    proposal = Jason.encode!(%{"title" => "Archive retries"})
    match = %{repository: "owner/storage", number: 42, machine: "test-gateway", in_work: true}
    opts = [actor: "test-executor", lookup: fn _ -> {:ok, [match]} end, create: fn _, _ -> flunk("unreviewed CLI write") end]

    assert {65, %{error: "find_required", matches: [^match]}} = TicketIntake.run("create", proposal, opts)
    assert {0, %{receipt: receipt, matches: [^match]}} = TicketIntake.run("find", proposal, opts)
    assert is_binary(receipt)
  end
end
