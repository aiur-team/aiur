defmodule Aiur.GitHub.Listeners.ChildOrderTest do
  use ExUnit.Case, async: true

  alias Aiur.Application.ProjectChildren
  alias Aiur.Config.SettingsSnapshot
  alias Aiur.Orchestrator.QueueShare
  alias Aiur.Project
  alias Aiur.Project.Context

  setup do
    settings = Aiur.Config.settings!() |> put_in([Access.key(:build_queue), Access.key(:enabled)], true)
    Process.put({SettingsSnapshot, :settings}, {Context.current_id(), {:ok, settings}})
    :ok
  end

  test "listeners start immediately before the orchestrator in every startup shape" do
    for headless? <- [false, true], dashboard? <- [false, true], ticker? <- [false, true], recording? <- [false, true], github? <- [false, true] do
      children =
        Aiur.Application.child_specs(
          interactive_cli?: not headless?,
          headless?: headless?,
          dashboard?: dashboard?,
          ls_remote_ticker?: ticker?,
          recording?: recording?,
          github_tracker?: github?,
          repository_services?: true,
          projects: []
        )

      ids = Enum.map(children, &Supervisor.child_spec(&1, []).id)
      assert QueueShare in ids == recording?
      assert Aiur.OverlapReviewer in ids == github?
      index = Enum.find_index(ids, &(&1 == Aiur.Orchestrator))
      assert Enum.at(ids, index - 1) == Aiur.GitHub.Listeners
      if recording?, do: assert(Enum.find_index(ids, &(&1 == QueueShare)) < index - 1)
    end
  end

  test "listeners start immediately before the project orchestrator with queue sharing enabled" do
    project = Project.from_machine_entry(%{repo: "test/share", config: "/x/config"}, "/x/state")
    children = ProjectChildren.specs(project, recording?: true)
    ids = Enum.map(children, &Supervisor.child_spec(&1, []).id)

    assert QueueShare in ids
    index = Enum.find_index(ids, &(&1 == Aiur.Orchestrator))
    assert Enum.at(ids, index - 1) == Aiur.GitHub.Listeners
    assert Enum.find_index(ids, &(&1 == QueueShare)) < index - 1
  end
end
