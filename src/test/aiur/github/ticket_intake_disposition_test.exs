defmodule Aiur.GitHub.TicketIntakeDispositionTest do
  use Aiur.TestSupport

  alias Aiur.GitHub.TicketIntake

  setup do
    write_workflow_file!(Workflow.workflow_file_path(), tracker_kind: "github", tracker_repo: "owner/repo")
    :ok
  end

  test "reviewed operator intake creates an epic-linked ticket with todo and matching dispatch provenance" do
    params = %{"title" => "Archive retries", "body" => "Epic: [Storage](https://github.com/owner/repo/issues/17)\n\n## Acceptance criteria\n\n- [ ] Resumes an interrupted upload."}
    test = self()

    opts = [
      actor: "local:test-executor",
      lookup: fn _ -> {:ok, []} end,
      token: "fixture-token",
      request_fun: fn %{method: :post, body: %{"labels" => labels}} ->
        assert labels == ["agent:todo"]
        {:ok, %{status: 201, body: %{"number" => 42, "html_url" => "https://github.com/owner/repo/issues/42", "labels" => [%{"name" => "agent:todo"}]}}}
      end,
      record_queue_write: fn number, label ->
        send(test, {:queue_receipt, number, label})
        :ok
      end
    ]

    assert {:ok, %{receipt: receipt}} = TicketIntake.submit(Map.put(params, "operation", "find"), opts)
    assert {:ok, %{"number" => 42} = created} = TicketIntake.submit(Map.merge(params, %{"operation" => "create", "receipt" => receipt}), opts)
    refute Map.has_key?(created, "warning")
    assert_received {:queue_receipt, "42", "agent:todo"}
  end

  test "feature-linked work with acceptance queues through intake while the same worker follow-up parks" do
    params = %{"title" => "Archive retries", "body" => "## Acceptance\n- [ ] Retries preserve the prefix.", "labels" => ["feature:storage"]}
    source = %Aiur.Issue{url: "https://github.com/owner/repo/issues/7"}

    opts = [
      actor: "local:test-executor",
      lookup: fn _ -> {:ok, []} end,
      create: fn proposal, "no match" -> {:ok, %{labels: proposal.labels}} end
    ]

    find = Map.put(params, "operation", "find")
    assert {:ok, %{receipt: receipt}} = TicketIntake.submit(find, opts)
    assert {:ok, %{labels: ["agent:todo", "feature:storage"]}} = TicketIntake.submit(create(params, receipt), opts)

    assert {:ok, %{receipt: worker_receipt}} = TicketIntake.follow_up(find, source, opts)
    assert {:ok, %{labels: ["agent:parked", "needs-triage"]}} = TicketIntake.follow_up(create(params, worker_receipt), source, opts)
  end

  defp create(params, receipt), do: Map.merge(params, %{"operation" => "create", "receipt" => receipt})
end
