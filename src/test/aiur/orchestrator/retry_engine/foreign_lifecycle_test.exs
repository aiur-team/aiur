defmodule Aiur.Orchestrator.RetryEngine.ForeignLifecycleTest do
  use Aiur.TestSupport

  alias Aiur.Events.Exchange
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

  test "a ticket with another lane's lifecycle label is declined with one attention (#8831)" do
    issue = %Issue{id: "issue-foreign", identifier: "88313", title: "Foreign", state: "todo", dispatch_authorized?: true, labels: ["agent:todo", "pc:todo", "priority:1"]}
    topic = "ticket.88313.agent.attention.foreign_lifecycle_state"
    assert :ok = Exchange.subscribe(topic)

    assert {:skip, :foreign_lifecycle_state} = DispatchPolicy.dispatch_decision(issue, %State{})
    assert {:skip, :foreign_lifecycle_state} = DispatchPolicy.dispatch_decision(issue, %State{})

    assert_receive {:event, %{:topic => ^topic, "message" => message, "needs_attention" => true}}, 1000
    assert message =~ "agent:todo"
    assert message =~ "pc:todo"
    refute message =~ "priority:1"
    refute_receive {:event, %{topic: ^topic}}, 100
  end

  test "a ticket with only its own lifecycle label is not declined" do
    issue = %Issue{id: "issue-own", identifier: "88314", title: "Own", state: "todo", dispatch_authorized?: true, labels: ["agent:todo", "priority:1"]}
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
