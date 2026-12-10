defmodule Aiur.Orchestrator.PauseResume.ReactivationSpendCapTest do
  use ExUnit.Case, async: true

  alias Aiur.Issue
  alias Aiur.Orchestrator.{PauseResume, State}
  alias Aiur.Orchestrator.SpendCap.Record
  alias Aiur.Project.{Context, Table}
  alias Aiur.TrackerIdentity

  test "an exhausted spend cap refuses reactivation before any dispatch" do
    project = Aiur.Project.from_machine_entry(%{repo: "fixture/reactivate-cap", config: "fixture.yml"}, "unused")
    repo = {"fixture", "reactivate-cap"}
    {:ok, identity} = TrackerIdentity.from_github(%{"node_id" => "I_reactivate", "number" => 8680}, repo, repo)
    issue = %Issue{id: "8680", identifier: "8680", state: "in-progress", tracker_identity: identity}
    entry = %{identifier: "8680", issue: issue, control: %{status: :deactivated}}
    state = %State{running: %{"8680" => entry}}

    Context.with_project(project, fn ->
      table = Table.new(Aiur.Orchestrator.SpendCap.DispatchTable, [:set])
      :ets.insert(table, [{:health, :healthy}, {Record.key(identity), :budget_exhausted}])

      assert PauseResume.reactivate_issue(state, entry) == {{:error, :spend_cap_exhausted}, state}
    end)

    Table.drop(project.id)
  end

  test "a settled spend cap refuses reactivation from any client until a new reservation" do
    project = Aiur.Project.from_machine_entry(%{repo: "fixture/reactivate-settled", config: "fixture.yml"}, "unused")
    repo = {"fixture", "reactivate-settled"}
    {:ok, identity} = TrackerIdentity.from_github(%{"node_id" => "I_settled", "number" => 8711}, repo, repo)
    issue = %Issue{id: "8711", identifier: "8711", state: "in-progress", tracker_identity: identity}
    entry = %{identifier: "8711", issue: issue, control: %{status: :deactivated}}
    state = %State{running: %{"8711" => entry}}

    Context.with_project(project, fn ->
      table = Table.new(Aiur.Orchestrator.SpendCap.DispatchTable, [:set])
      :ets.insert(table, [{:health, :healthy}, {Record.key(identity), :settled}])

      assert PauseResume.reactivate_issue(state, entry) == {{:error, :spend_cap_settled}, state}
    end)

    Table.drop(project.id)
  end
end
