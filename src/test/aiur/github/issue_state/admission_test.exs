defmodule Aiur.GitHub.IssueState.AdmissionTest do
  use Aiur.TestSupport

  alias Aiur.GitHub.ResourceStore
  alias Aiur.Issue
  alias Aiur.Orchestrator.StartupClaimReconciler.Release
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

  test "orphan release replaces the claim and Beads status in one write" do
    write_workflow_file!(Workflow.workflow_file_path(), tracker_kind: "github", tracker_repo: "owner/repo", tracker_label_prefix: "Agent")
    current = ~w(agent:in-progress agent:legacy-ready status:in_progress area:daemon agent:watch)
    ready = ~w(agent:todo status:open area:daemon agent:watch)
    read = read_only(current)

    request = fn
      %{method: :get} = req ->
        read.(req)

      %{method: :put, url: url, body: %{"labels" => labels}} ->
        assert String.ends_with?(url, "/issues/42/labels")
        assert Enum.sort(Enum.map(labels, &String.downcase/1)) == Enum.sort(ready)
        send(self(), :release_write)
        {:ok, %{status: 200, body: Enum.map(ready, &%{"name" => &1})}}

      req ->
        flunk("unexpected release request: #{req.method}")
    end

    issue = %Issue{
      id: "42",
      identifier: "42",
      state: "in-progress",
      tracker_identity: %Aiur.TrackerIdentity{kind: :github},
      dispatch_authorization: :authorized,
      dispatch_authorization_source: "prior_daemon_triage:aiur-daemon[bot]"
    }

    assert {:ok, "todo"} =
             Release.run(issue,
               active_states: ["todo"],
               forced_target: "todo",
               blocked_ticket_ids_fun: fn -> {:ok, MapSet.new()} end,
               blocked_by_hydrator: &{:ok, &1},
               request_fun: request,
               ownership_fun: fn _ -> :none end,
               record_queue_write: fn "42", "Agent:todo" ->
                 assert_received :release_write
                 send(self(), :queue_provenance_recorded)
                 :ok
               end,
               create_comment_fun: fn "42", _ -> :ok end
             )

    assert_received :queue_provenance_recorded
    refute_received :release_write
  end

  defp read_only(labels) do
    fn %{method: :get} ->
      {:ok, %{status: 200, body: %{"state" => "open", "labels" => Enum.map(labels, &%{"name" => &1})}}}
    end
  end
end
