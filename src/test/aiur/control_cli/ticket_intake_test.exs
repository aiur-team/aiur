defmodule Aiur.ControlCLI.TicketIntakeTest do
  use Aiur.TestSupport

  alias Aiur.ControlCall
  alias Aiur.ControlCLI.TicketIntake

  import Aiur.TestSupport.EngineCase

  test "CLI create returns the gateway match and refuses a write before find" do
    write_workflow_file!(Workflow.workflow_file_path(), tracker_kind: "github", tracker_repo: "owner/repo")
    proposal = Jason.encode!(%{"title" => "Archive retries"})
    match = %{repository: "owner/storage", number: 42, machine: "test-gateway", in_work: true}
    opts = [actor: "test-executor", lookup: fn _ -> {:ok, [match]} end, create: fn _, _ -> flunk("unreviewed CLI write") end]

    assert {65, %{error: "find_required", matches: [^match]}} = TicketIntake.run("create", proposal, opts)
    assert {0, %{receipt: receipt, matches: [^match]}} = TicketIntake.run("find", proposal, opts)
    assert is_binary(receipt)
  end

  test "launcher sends the selected gateway project with the intake proposal" do
    script = ~S"""
    run_control_rpc() { printf '%s\n' "$1"; }
    unset AIUR_AGENT_WORKSPACE
    AIUR_FLAGS_CONSUMED=0
    aiur_project_args ticket find --project owner/storage - || exit $?
    printf '%s' '{"title":"Archive retries"}' | cmd_ticket "${AIUR_ARGS[@]:1}"
    """

    assert {expression, 0} = run_sourced_engine(script, [])

    assert {:ok, %{module: TicketIntake, function: :rpc, project: {"owner/storage", nil}, args: ["find", proposal]}} =
             ControlCall.parse(expression, remote: true)

    assert Jason.decode!(proposal) == %{"title" => "Archive retries"}
  end
end
