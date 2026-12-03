defmodule Aiur.Gateway.SummaryTest do
  use ExUnit.Case, async: false

  alias Aiur.Gateway.Summary
  alias Aiur.Orchestrator.InstanceHeartbeatMetadata
  alias Aiur.Project

  defp build(data, now \\ ~U[2026-11-06 12:00:05Z]), do: Summary.build(now_fun: fn -> now end, metadata_fun: fn -> data end)

  test "every project carries observed_at and age_ms" do
    data = %{"data" => %{"agent_count" => 3, "agent_capacity" => 8, "projects" => [%{"repo" => "acme/widgets", "running" => 2, "owned_tickets" => 2}, %{"repo" => "acme/api", "running" => 1}]}}
    summary = build(data)

    assert [%{repo: "acme/widgets", observed_at: "2026-11-06T12:00:05Z", age_ms: 0, running: 2}, %{repo: "acme/api", observed_at: "2026-11-06T12:00:05Z", age_ms: 0}] = summary.projects
    assert summary.workload == "active"
  end

  test "unreadable values are nil, never zero" do
    summary = build(%{})

    assert summary.capacity == %{max: nil, running: nil}
    assert summary.workload == nil
    assert summary.projects == []
    assert summary.executor_present == nil
    summary = build(%{"data" => %{"projects" => [%{"repo" => "a/b"}]}})
    assert [%{owned_tickets: nil, running: nil, ready: nil, paused: nil, focus_features: nil}] = summary.projects
  end

  test "agents, queue entry and Decisions are known with their age, and unknown (never 0) when unreadable" do
    row = %{"repo" => "a/b", "agents" => 2, "next_queue" => %{"number" => 41}, "pending_decisions" => 3}
    [known] = build(%{"data" => %{"projects" => [row]}}).projects
    assert %{agents: %{state: "known", value: 2, age_ms: 0}, next_queue: %{state: "known", value: %{"number" => 41}}} = known
    assert %{pending_decisions: %{state: "known", value: 3, observed_at: "2026-11-06T12:00:05Z"}} = known

    [unknown] = build(%{"data" => %{"projects" => [%{"repo" => "a/b"}]}}).projects
    for field <- [:agents, :next_queue, :pending_decisions], do: assert(%{state: "unknown", value: nil} = Map.fetch!(unknown, field))
  end

  test "a failing reader degrades to nulls" do
    assert Summary.build(metadata_fun: fn -> raise "boom" end).capacity == %{max: nil, running: nil}
  end

  test "gateway summary includes active agents and open local queue groups with observation ages" do
    captured_at = ~U[2026-11-06 12:00:00Z]

    queue = %{
      status: :running,
      snapshot: %{captured_at: captured_at},
      queues: [
        %{queue_id: "later", name: "Later", set_rank: 2, items: [%{number: 42, state: :held, verdict: :waiting}]},
        %{
          queue_id: "first",
          name: "First",
          set_rank: 1,
          items: [%{number: 40, state: :completed, verdict: :ready}, %{number: 41, state: :ready, verdict: :ready}]
        }
      ]
    }

    summary = build_workload([%{identifier: "acme/api#12", title: "Adjust indexing", state: :running}], queue)

    assert summary.agents == %{
             state: "known",
             value: [%{"identifier" => "acme/api#12", "title" => "Adjust indexing", "state" => "running"}],
             observed_at: "2026-11-06T12:00:05Z",
             age_ms: 0
           }

    assert summary.local_queue == %{
             state: "known",
             value: [
               %{id: "first", name: "First", items: [%{number: 41, state: "ready"}]},
               %{id: "later", name: "Later", items: [%{number: 42, state: "held"}]}
             ],
             observed_at: "2026-11-06T12:00:00Z",
             age_ms: 5_000
           }
  end

  test "gateway summary distinguishes unreadable workload lists from known empty lists" do
    unknown = build_workload(nil, %{status: :store_unavailable, queues: []})
    assert %{state: "unknown", value: nil} = unknown.agents
    assert %{state: "unknown", value: nil} = unknown.local_queue

    empty = build_workload([], %{status: :running, queues: [], snapshot: %{captured_at: ~U[2026-11-06 12:00:05Z]}})
    assert %{state: "known", value: []} = empty.agents
    assert %{state: "known", value: []} = empty.local_queue
  end

  @tag :tmp_dir
  test "gateway workload includes every registered project and keeps the oldest observation", %{
    tmp_dir: tmp_dir
  } do
    ids = ["acme/api", "acme/web"]
    timing = %{"acme/api" => ~U[2026-11-06 12:00:00Z], "acme/web" => ~U[2026-11-06 12:00:03Z]}
    Enum.each(ids, &register_project(&1, tmp_dir))

    queue = fn ->
      case Project.Context.current_id() do
        nil -> %{status: :disabled}
        id -> %{status: :running, snapshot: %{captured_at: timing[id]}, queues: [queue_group()]}
      end
    end

    statuses = fn ->
      case Project.Context.current_id() do
        nil -> nil
        id -> {[%{identifier: "42", title: id, state: :running}], timing[id]}
      end
    end

    read_summary = fn queue_fun ->
      workload_options()
      |> Keyword.merge(summary_status_fun: statuses, queue_fun: queue_fun)
      |> InstanceHeartbeatMetadata.metadata()
      |> build()
    end

    summary = read_summary.(queue)

    assert %{state: "known", age_ms: 5_000, observed_at: "2026-11-06T12:00:00Z", value: agents} =
             summary.agents

    assert Enum.map(agents, &{&1["repo"], &1["identifier"]}) == [
             {"acme/api", "42"},
             {"acme/web", "42"}
           ]

    assert %{state: "known", age_ms: 5_000, value: queues} = summary.local_queue

    assert Enum.map(queues, &{&1.repo, &1.id, &1.items}) ==
             [
               {"acme/api", "focus", [%{number: 42, state: "ready"}]},
               {"acme/web", "focus", [%{number: 42, state: "ready"}]}
             ]

    selected =
      Project.Context.with_project(Project.Registry.project("acme/web"), fn ->
        read_summary.(queue)
      end)

    assert selected.agents == summary.agents
    assert selected.local_queue == summary.local_queue

    partial =
      read_summary.(fn ->
        if Project.Context.current_id() == "acme/web",
          do: %{status: :store_unavailable},
          else: queue.()
      end)

    assert %{state: "unknown", value: nil} = partial.local_queue
    assert partial.agents == summary.agents
  end

  defp register_project(id, state_root) do
    project = %Project{
      id: id,
      repo: id,
      config_path: Aiur.Workflow.workflow_file_path(),
      state_root: state_root
    }

    parent = self()

    start_supervised!(%{
      id: id,
      start:
        {Task, :start_link,
         [
           fn ->
             {:ok, _} = Project.Registry.register_root(project)
             send(parent, {:project_registered, id})
             receive do: (:stop -> :ok)
           end
         ]}
    })

    assert_receive {:project_registered, ^id}, 1_000
  end

  defp queue_group,
    do: %{
      queue_id: "focus",
      name: "Focus",
      set_rank: 1,
      items: [%{number: 42, state: :ready, verdict: :ready}]
    }

  defp build_workload(statuses, queue) do
    workload_options()
    |> Keyword.merge(statuses_fun: fn -> statuses end, queue_fun: fn -> queue end)
    |> InstanceHeartbeatMetadata.metadata()
    |> build()
  end

  defp workload_options do
    [
      summary?: true,
      max_bytes: 1,
      held_tickets_fun: fn -> [] end,
      ownership_metadata_fun: fn -> %{} end,
      gateway_identity_fun: fn -> %{gateway_id: "gateway", gateway_label: "Gateway", gateway_identity: "available"} end,
      host_kind_fun: fn -> "home" end,
      public_url_fun: fn -> nil end,
      capacity_fun: fn -> 4 end,
      pending_decisions_fun: fn -> %{} end
    ]
  end

  test "workload rules" do
    for {running, max, expected} <- [{0, 8, "idle"}, {3, 8, "active"}, {8, 8, "saturated"}] do
      assert build(%{"data" => %{"agent_count" => running, "agent_capacity" => max}}).workload == expected
    end
  end
end

defmodule Aiur.Gateway.SummaryMetadataSourceTest do
  use ExUnit.Case, async: false

  alias Aiur.Gateway.Summary

  test "default metadata comes from the :gateway_summary_metadata hook set at boot" do
    previous = Application.get_env(:aiur, :gateway_summary_metadata)
    Application.put_env(:aiur, :gateway_summary_metadata, fn -> %{"data" => %{"agent_count" => 2, "agent_capacity" => 5}} end)

    on_exit(fn ->
      if previous,
        do: Application.put_env(:aiur, :gateway_summary_metadata, previous),
        else: Application.delete_env(:aiur, :gateway_summary_metadata)
    end)

    assert Summary.build().capacity == %{max: 5, running: 2}
  end
end
