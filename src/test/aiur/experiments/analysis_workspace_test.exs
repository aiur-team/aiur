defmodule Aiur.Experiments.AnalysisWorkspaceTest do
  use ExUnit.Case, async: false

  alias Aiur.Experiments
  alias Aiur.Experiments.{AnalysisWorkspace, Paths, Store}

  setup do
    root = Path.join(System.tmp_dir!(), "analysis-workspace-#{System.unique_integer([:positive])}")
    previous = Application.get_env(:aiur, :experiments_dir)
    Application.put_env(:aiur, :experiments_dir, root)
    :ok = Aiur.TestSupport.ensure_pubsub_running()
    start_supervised!(Store)

    workspaces = Path.join(System.tmp_dir!(), "analysis-workspaces-#{System.unique_integer([:positive])}")

    on_exit(fn ->
      if previous, do: Application.put_env(:aiur, :experiments_dir, previous), else: Application.delete_env(:aiur, :experiments_dir)
      Aiur.TestCleanup.rm_rf!(root)
      Aiur.TestCleanup.rm_rf!(workspaces)
    end)

    attrs = %{
      title: "Analysis workspace",
      design: %{kind: "before_after", change: %{type: "manual", ref: "test", time: "2026-10-01T00:00:00Z"}},
      metrics: [%{ref: "delivery-speed/start_to_merge", direction: "decrease"}]
    }

    {:ok, experiment} = Experiments.create(attrs, freeze: false)
    {:ok, request} = Experiments.request_analysis(experiment.id, "spec", trigger: "created")
    ticket = %{"number" => 777, "url" => "https://github.com/example/repo/issues/777"}
    {:ok, _} = Experiments.attach_analysis_ticket(experiment.id, request["request_id"], ticket)
    %{id: experiment.id, workspaces: workspaces}
  end

  test "copies the frozen spec read-only into the ticket's workspace", %{id: id, workspaces: workspaces} do
    workspace = Path.join(workspaces, "777")
    File.mkdir_p!(workspace)

    assert :ok = AnalysisWorkspace.install(workspace)
    copied = Path.join([workspace, AnalysisWorkspace.relative_dir(), id, "spec.json"])
    assert File.read!(copied) == File.read!(Paths.file(id, "spec.json"))
    assert {:error, :eacces} = File.open(copied, [:write])

    assert :ok = AnalysisWorkspace.install(workspace)
  end

  test "leaves unrelated ticket workspaces untouched", %{workspaces: workspaces} do
    workspace = Path.join(workspaces, "123")
    File.mkdir_p!(workspace)

    assert :ok = AnalysisWorkspace.install(workspace)
    refute File.exists?(Path.join(workspace, AnalysisWorkspace.relative_dir()))
  end
end
