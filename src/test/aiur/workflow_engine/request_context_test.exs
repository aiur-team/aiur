defmodule Aiur.WorkflowEngine.RequestContextTest do
  use ExUnit.Case, async: true

  alias Aiur.Issue
  alias Aiur.WorkflowEngine.RequestContext

  @head String.duplicate("a", 40)
  @other String.duplicate("b", 40)
  @issue %Issue{id: "801", identifier: "801", labels: ["role:design"]}
  @required %{"role:design" => ["check:design-parity"]}

  defp evidence(pr, runs \\ []) do
    RequestContext.required_evidence(@issue, @head,
      open_pr_fetcher: fn "801" -> pr end,
      required_evidence: @required,
      ci_status_fetcher: fn @head -> {:ok, %{check_runs: runs}} end
    )
  end

  test "verification evidence binds the verified head to the ticket's open pull request" do
    assert evidence({:ok, %{"head" => %{"sha" => @head}}}, [%{"name" => "design-parity", "conclusion" => "success"}]) == []

    assert ["check:design-parity: PR check `design-parity` has not concluded success" <> _] = evidence({:ok, %{"head" => %{"sha" => @head}}})

    assert ["the verified head " <> rest] = evidence({:ok, %{"head" => %{"sha" => @other}}}, [%{"name" => "design-parity", "conclusion" => "success"}])
    assert rest =~ "is not the pull request head \"#{@other}\""

    assert evidence({:ok, nil}) == ["an open pull request for the verified head"]
    assert evidence({:error, :timeout}) == ["the pull request head (lookup failed: :timeout)"]
  end
end
