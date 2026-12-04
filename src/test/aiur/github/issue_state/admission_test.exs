defmodule Aiur.GitHub.IssueState.AdmissionTest do
  use Aiur.TestSupport

  alias Aiur.GitHub.ResourceStore
  alias Aiur.Orchestrator.TicketTransition

  @token_cache_key {Aiur.GitHub.Access.Token, :resolved_token}

  setup do
    previous = System.get_env("GITHUB_TOKEN")
    System.put_env("GITHUB_TOKEN", "test-gh-token")
    cached = :persistent_term.get(@token_cache_key, :unset)
    :persistent_term.erase(@token_cache_key)
    ResourceStore.reset()
    write_workflow_file!(Workflow.workflow_file_path(), tracker_kind: "github", tracker_repo: "owner/repo")

    on_exit(fn ->
      restore_env("GITHUB_TOKEN", previous)
      if cached == :unset, do: :persistent_term.erase(@token_cache_key), else: :persistent_term.put(@token_cache_key, cached)
      ResourceStore.reset()
    end)
  end

  test "an illegal transition stops before the first lifecycle mutation" do
    emit = fn topic, details -> send(self(), {topic, details[:needs_attention]}) end

    assert {:error, {:illegal_ticket_transition, {"todo", "rework", :dispatcher}}} =
             TicketTransition.write_state("42", "rework",
               writer: :dispatcher,
               request_fun: read_only(["agent:todo"]),
               emit_state_label_alert_fun: emit
             )

    assert_received {"ticket.42.state_transition_refused", true}
  end

  test "a foreign state cannot be mistaken for an unlabelled ticket during promotion" do
    assert {:error, :foreign_lifecycle_state} =
             TicketTransition.write_state("42", "todo",
               writer: :build_queue,
               expected_state: :none,
               request_fun: read_only(["nuc:rework"])
             )
  end

  defp read_only(labels) do
    fn %{method: :get} ->
      {:ok, %{status: 200, body: %{"state" => "open", "labels" => Enum.map(labels, &%{"name" => &1})}}}
    end
  end
end
