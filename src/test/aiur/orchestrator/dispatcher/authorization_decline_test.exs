defmodule Aiur.Orchestrator.Dispatcher.AuthorizationDeclineTest do
  use Aiur.DispatcherTestSupport

  import ExUnit.CaptureIO
  import ExUnit.CaptureLog
  import Aiur.GitHub.DispatchAuthorization.TestFixtures, only: [authorize_with_events: 3, labeled_event: 4]

  alias Aiur.GitHub.DispatchAuthorization
  alias Aiur.GitHub.Issues.Normalize
  alias Aiur.Orchestrator.DispatchPolicy
  alias Aiur.Orchestrator.StatusCLI.{AgentsTable, StatusTable}

  setup do
    DispatchAuthorization.clear_cache()
    on_exit(&DispatchAuthorization.clear_cache/0)
  end

  test "an unchecked GitHub ticket defers and logs the provenance reason only when it changes" do
    raw = %{"number" => 42, "title" => "Awaiting authorization", "state" => "open", "labels" => [%{"name" => "agent:rework"}]}
    candidate = Normalize.normalize_issue(raw, "owner", "repo", "agent")
    state = %State{max_concurrent_agents: 4, effective_concurrent_agents: 4}

    assert candidate.dispatch_authorization_reason == :provenance_unchecked
    assert DispatchPolicy.dispatch_decision(candidate, state) == {:skip, {:authorization_deferred, :provenance_unchecked}}

    log =
      capture_log([level: :info], fn ->
        declined = Dispatcher.choose_issues(state, [candidate])
        assert {:authorization_deferred, detail} = declined.dispatch_declines[candidate.id]
        assert detail =~ "reason=provenance_unchecked"
        Dispatcher.choose_issues(declined, [candidate])
      end)

    assert length(Regex.scan(~r/decline=authorization_deferred .*reason=provenance_unchecked/, log)) == 1
  end

  test "a revalidated denial carries the same provenance into the alert and both CLI renderers" do
    candidate = %{issue("42") | state: "todo"}
    events = [labeled_event(91, "agent:todo", "outsider", "2026-01-01T00:00:00Z")]
    :ok = AgentPubSub.subscribe_agent(candidate.identifier)

    state =
      Dispatcher.dispatch_issue(%State{max_concurrent_agents: 4, effective_concurrent_agents: 4}, candidate, nil, nil,
        issue_fetcher: fn _ids -> {:ok, [authorize_with_events(candidate, events, ["trusted"])]} end
      )

    detail = "source=label_applier actor=outsider label_event_id=91 reason=label_applier_not_allowed"
    assert state.dispatch_declines[candidate.id] == {:unauthorized, detail}
    assert_receive {:alert, %{name: "dispatch.candidate_declined", reason: reason}}, 2_000
    assert reason =~ "unauthorized (#{detail})"

    row = %{issue_id: candidate.id, identifier: candidate.identifier, state: :idle, title: candidate.title, dispatch_decline_reason: state.dispatch_declines[candidate.id]}
    assert AgentsTable.idle_attention_row?(row)
    assert capture_io(fn -> AgentsTable.print_agents_table([row]) end) =~ "dispatch_decline=unauthorized (#{detail})"
    assert capture_io(fn -> StatusTable.print_status_table([row]) end) =~ "dispatch_decline=unauthorized (#{detail})"
  end
end
