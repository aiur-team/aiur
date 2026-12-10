defmodule Aiur.Orchestrator.StageRouteLaunchTest do
  use Aiur.DispatcherTestSupport

  alias Aiur.CodingAgent
  alias Aiur.WorkflowEngine.StageRelease

  # The application's workflow engine owns the release table. Publish from inside it, then
  # suspend it so its own refresh cannot replace the row while the test dispatches.
  setup do
    engine = :ets.info(:aiur_workflow_stage_release, :owner)

    release =
      {:ok,
       [
         %{
           "ticket" => %{"id" => "8851"},
           "workflow" => "routed",
           "current" => [%{"attempt" => "a1", "stage" => "mock", "status" => "ready", "route" => %{"backend" => "codex"}}]
         }
       ]}

    :sys.replace_state(engine, fn state ->
      StageRelease.publish(release)
      state
    end)

    :sys.suspend(engine)

    on_exit(fn ->
      :sys.resume(engine)

      :sys.replace_state(engine, fn state ->
        StageRelease.publish({:error, :test_done})
        state
      end)
    end)

    :ok
  end

  test "dispatch launches the worker on the current work stage's routed backend" do
    assert CodingAgent.backend_for(launched(issue())) == "codex"
  end

  # Guard: a forced redispatch backend wins and the stage route adds no label of its own.
  test "a forced backend wins over the stage route and leaves no route label" do
    dispatched = launched(issue(), forced_backend: "claude")
    assert CodingAgent.backend_for(dispatched) == "claude"
    refute "model:codex" in dispatched.labels
  end

  defp launched(issue, opts \\ []) do
    parent = self()

    Dispatcher.do_dispatch_issue(
      %State{max_concurrent_agents: 1, effective_concurrent_agents: 1},
      issue,
      nil,
      nil,
      Keyword.merge(
        [
          lease_claim_fun: fn _issue -> :acquired end,
          runner: fn dispatched, _, _ ->
            send(parent, {:runner_started, dispatched})
            :ok
          end
        ],
        opts
      )
    )

    assert_receive {:runner_started, dispatched}, 2_000
    dispatched
  end

  # The ticket's own label routes it to claude-repl, so only the stage route can make it codex.
  defp issue do
    %Aiur.Issue{
      id: "8851",
      identifier: "8851",
      tracker_identity: %Aiur.TrackerIdentity{
        status: :joinable,
        kind: :github,
        owner: "Acme",
        repository: "Widgets",
        provider_id: "issue-node-8851",
        identifier: "8851",
        reason: nil
      },
      state: "todo",
      labels: ["model:claude-repl"]
    }
  end
end
