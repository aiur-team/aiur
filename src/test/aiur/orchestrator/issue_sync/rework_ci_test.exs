defmodule Aiur.Orchestrator.IssueSync.ReworkCITest do
  use ExUnit.Case, async: false

  alias Aiur.Issue
  alias Aiur.Orchestrator.{IssueSync, State}

  # The retired cancellation hook ran synchronously before fetching or cancelling Actions runs.
  def record_cancel(issue_id), do: send(self(), {:cancel, issue_id})

  test "polling a ticket into rework leaves its current CI running" do
    prior = [
      {:github_rework_ci_canceller, Application.fetch_env(:aiur, :github_rework_ci_canceller)}
    ]

    on_exit(fn -> Aiur.TestSupport.restore_app_env(prior) end)
    Application.put_env(:aiur, :github_rework_ci_canceller, {__MODULE__, :record_cancel})

    issue = %Issue{id: "11", identifier: "11", state: "human-review"}
    state = sync(%State{}, issue)
    state = sync(state, %{issue | state: "rework"})

    assert %{"11" => %Issue{state: "rework"}} = state.last_polled_issues
    refute_received {:cancel, "11"}
  end

  defp sync(state, issue),
    do:
      IssueSync.sync_polled_issue_state(
        state,
        [issue],
        fn _ -> {:ok, []} end,
        fn _, _ -> :ok end,
        MapSet.new(["done"]),
        fn _ -> :ok end,
        fn _, _ -> :ok end
      )
end
