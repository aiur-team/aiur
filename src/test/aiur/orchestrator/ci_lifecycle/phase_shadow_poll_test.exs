defmodule Aiur.Orchestrator.CiLifecycle.PhaseShadowPollTest do
  # #8626 C1: the CI poll compares each ticket's label with the phase its pull request implies.
  use Aiur.TestSupport

  alias Aiur.Issue
  alias Aiur.Orchestrator.CiLifecycle
  alias Aiur.Orchestrator.CiLifecycle.PhaseShadow
  alias Aiur.OrchestratorDeactivateSupport.CIWatcherGitHubClient

  import Aiur.OrchestratorDeactivateSupport

  setup do
    previous = for key <- [:github_client_module, :ci_watcher_recipient], into: %{}, do: {key, Application.get_env(:aiur, key)}

    write_workflow_file!(Workflow.workflow_file_path(),
      tracker_kind: "github",
      tracker_repo: "owner/repo",
      tracker_label_prefix: "agent",
      tracker_active_states: ["todo", "in-progress", "rework", "merging"],
      tracker_terminal_states: ["done", "cancelled", "canceled"]
    )

    Application.put_env(:aiur, :github_client_module, CIWatcherGitHubClient)
    Application.put_env(:aiur, :ci_watcher_recipient, self())

    parent = self()
    handler = "phase-shadow-poll-#{inspect(make_ref())}"
    :telemetry.attach(handler, PhaseShadow.event(), fn _event, _measurements, metadata, _config -> send(parent, {:phase_shadow, metadata}) end, nil)

    on_exit(fn ->
      :telemetry.detach(handler)
      Enum.each(previous, fn {key, value} -> restore_application_env(key, value) end)
    end)

    :ok
  end

  test "a ci-wait ticket whose pull request is in the merge queue reports a mismatch" do
    issue = %Issue{id: "8626", identifier: "8626", state: "ci-wait", title: "Queued"}

    result = %{
      target: "8626",
      decision: :pending,
      pending_reason: :merge_queue,
      head_sha: "h",
      pr_number: 8626,
      draft?: false,
      mergeable: "MERGEABLE",
      review_decision: "APPROVED",
      auto_merge_request: nil,
      merge_queue_entry: %{"id" => "MQ", "state" => "QUEUED"}
    }

    CiLifecycle.poll_github_ci(empty_orchestrator_state(),
      ci_issue_fetcher: fn _states -> {:ok, [issue]} end,
      ci_poller: fn ["8626"], _opts -> {:ok, %{results: [result], errors: []}} end
    )

    assert_received {:phase_shadow, %{label: "ci-wait", derived: "merging", match?: false}}
  end

  test "an empty target poll breaks mismatch persistence" do
    issue = %Issue{id: "8626", identifier: "8626", state: "ci-wait", title: "Queued"}

    result = %{
      target: "8626",
      decision: :passed,
      head_sha: "h",
      pr_number: 8626,
      draft?: false,
      mergeable: "MERGEABLE",
      review_decision: "REVIEW_REQUIRED",
      auto_merge_request: nil,
      merge_queue_entry: nil
    }

    issues = %{"8626" => issue}
    state = PhaseShadow.observe(empty_orchestrator_state(), [result], issues)
    assert_received {:phase_shadow, %{match?: false, persistent?: false}}

    state = CiLifecycle.poll_github_ci(state, ci_issue_fetcher: fn _states -> {:ok, []} end)

    PhaseShadow.observe(state, [result], issues)
    assert_received {:phase_shadow, %{match?: false, persistent?: false}}
  end

  test "a failed target fetch breaks mismatch persistence" do
    assert_interruption(fn _issue -> [ci_issue_fetcher: fn _ -> {:error, :unavailable} end] end)
  end

  test "a budget-held poll breaks mismatch persistence" do
    assert_interruption(fn issue ->
      [ci_issue_fetcher: fn _ -> {:ok, [issue]} end, ci_batch_fetcher: fn _, _ -> {:error, {:aiur, :locally_held, :quota}} end]
    end)
  end

  test "a failed CI poll breaks mismatch persistence" do
    assert_interruption(fn issue ->
      [ci_issue_fetcher: fn _ -> {:ok, [issue]} end, ci_poller: fn _, _ -> {:error, :unavailable} end]
    end)
  end

  test "an unexpected CI result breaks mismatch persistence" do
    assert_interruption(fn issue ->
      [ci_issue_fetcher: fn _ -> {:ok, [issue]} end, ci_poller: fn _, _ -> :unexpected end]
    end)
  end

  defp assert_interruption(options) do
    issue = %Issue{id: "8626", identifier: "8626", state: "ci-wait", title: "Queued"}

    result = %{
      target: "8626",
      decision: :passed,
      head_sha: "h",
      pr_number: 8626,
      draft?: false,
      mergeable: "MERGEABLE",
      review_decision: "REVIEW_REQUIRED",
      auto_merge_request: nil,
      merge_queue_entry: nil
    }

    issues = %{"8626" => issue}

    state = PhaseShadow.observe(empty_orchestrator_state(), [result], issues)
    assert_received {:phase_shadow, %{match?: false, persistent?: false}}

    state = CiLifecycle.poll_github_ci(state, options.(issue))
    PhaseShadow.observe(state, [result], issues)
    assert_received {:phase_shadow, %{match?: false, persistent?: false}}
  end
end
