defmodule Aiur.Orchestrator.RetryEngine.ForeignLifecycleTest do
  use Aiur.TestSupport

  alias Aiur.Issue
  alias Aiur.Orchestrator.Dispatcher.EmptyDispatch
  alias Aiur.Orchestrator.{DispatchPolicy, State}
  alias Aiur.Orchestrator.RetryEngine.Exhaustion

  defmodule ForeignGitHubClient do
    def update_issue_state(_issue_id, _state_name), do: {:error, :foreign_lifecycle_state}
    def update_issue_state(_issue_id, _state_name, _opts), do: {:error, :foreign_lifecycle_state}
  end

  defp with_github_tracker!(test_fn) do
    write_workflow_file!(Aiur.Workflow.workflow_file_path(),
      tracker_kind: "github",
      tracker_repo: "owner/repo",
      tracker_label_prefix: "agent",
      tracker_active_states: ["todo", "in-progress", "rework", "merging"],
      tracker_terminal_states: ["done", "cancelled", "canceled"]
    )

    previous_client = Application.get_env(:aiur, :github_client_module)
    on_exit(fn -> restore_application_env(:github_client_module, previous_client) end)
    test_fn.()
  end

  # Main's rules (#8794 ownership off, #8774 ownership on) let such a ticket dispatch, so the
  # foreign label is handled where the write fails: the park write holds the ticket locally.
  test "a ticket with another lane's lifecycle label is not declined at dispatch (#8794)" do
    refute Aiur.Instance.durable_ownership?()
    issue = %Issue{id: "issue-foreign-off", identifier: "88316", title: "Foreign", state: "todo", dispatch_authorized?: true, labels: ["agent:todo", "nuc:in-progress"]}
    refute match?({:skip, :foreign_lifecycle_state}, DispatchPolicy.dispatch_decision(issue, %State{}))
  end

  test "a park write failing with foreign_lifecycle_state holds the ticket locally (#8831)" do
    with_github_tracker!(fn ->
      Application.put_env(:aiur, :github_client_module, ForeignGitHubClient)

      state = Exhaustion.start_exhausted_state_write(%State{}, "issue-park", "88315", "agent exited: boom", %{open_pr_fetcher: fn _ -> {:ok, nil} end})

      assert EmptyDispatch.holding?(state, "issue-park")
    end)
  end

  defp restore_application_env(key, nil), do: Application.delete_env(:aiur, key)
  defp restore_application_env(key, value), do: Application.put_env(:aiur, key, value)
end
