defmodule Aiur.AgentRunner.MergedHandoffTest do
  use ExUnit.Case, async: true

  alias Aiur.AgentRunner.ToolExecutor
  alias Aiur.Issue

  defp handoff(finder) do
    executor =
      ToolExecutor.build(%Issue{id: "8831", identifier: "8831"}, nil, nil, %{},
        coordination_runner: fn _key, operation, _opts -> operation.() end,
        ci_wait_pr_fetcher: fn "8831" -> {:ok, nil} end,
        merged_pr_finder: finder,
        open_commands_fun: fn ["8831"] -> {:ok, []} end,
        override_handoff_recorder: fn _, _, _, _, _, _ -> :ok end,
        ticket_state_writer: fn id, state ->
          send(self(), {:written, id, state})
          :ok
        end
      )

    executor.("aiur_set_ticket_state", %{"state" => "human-review"})
  end

  test "a merged linked PR counts as a PR for the human-review handoff (#8831)" do
    response = handoff(fn "8831" -> {:ok, %{"number" => 1425}} end)

    assert response["success"], response["output"]
    assert_received {:written, "8831", "human-review"}
  end

  test "no merged PR is still refused as no PR" do
    response = handoff(fn "8831" -> {:ok, nil} end)

    refute response["success"]
    assert Jason.decode!(response["output"])["error"]["reason"] == "no_pr_for_human_review"
    refute_received {:written, _, _}
  end
end
