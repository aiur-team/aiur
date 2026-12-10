defmodule Aiur.Orchestrator.BoundedStoreHoldsTest do
  use ExUnit.Case, async: true

  alias Aiur.AgentRunner.CiWaitTransition
  alias Aiur.Issue
  alias Aiur.Orchestrator.Dispatcher.Candidates
  alias Aiur.Orchestrator.DispatchPolicy
  alias Aiur.Orchestrator.SpendCap.{Record, Store}
  alias Aiur.Orchestrator.State
  alias Aiur.Project.{Context, Table}
  alias Aiur.TrackerIdentity

  @hold_ms 600_000
  @dispatch_table Aiur.Orchestrator.SpendCap.DispatchTable

  setup do
    recipient = self()
    table = :ets.new(:isolated_outages, [:set])

    alert = fn topic, opts ->
      send(recipient, {:outage_alert, topic, opts[:needs_attention]})
      :ok
    end

    %{opts: [table: table, alert: alert]}
  end

  test "decision-store failures hold new dispatch until the ten-minute deadline and alert once", %{opts: opts} do
    state = %State{}
    candidate = %Issue{id: "42", identifier: "42"}
    store = :test_unavailable_decision_store_8620
    refresh = fn state, now -> Candidates.refresh_blocked_ticket_ids(state, store, Keyword.put(opts, :now_ms, now)) end

    first = refresh.(state, 0)
    assert DispatchPolicy.blocked_on_decision?(candidate, first.blocked_ticket_ids)
    almost = refresh.(first, @hold_ms - 1)
    assert DispatchPolicy.blocked_on_decision?(candidate, almost.blocked_ticket_ids)
    refute_received {:outage_alert, _, _}

    expired = refresh.(almost, @hold_ms)
    refute DispatchPolicy.blocked_on_decision?(candidate, expired.blocked_ticket_ids)
    assert_receive {:outage_alert, "system.dispatch.decision_store_timeout", true}, 100

    again = refresh.(expired, @hold_ms + 1)
    refute DispatchPolicy.blocked_on_decision?(candidate, again.blocked_ticket_ids)
    refute_received {:outage_alert, _, _}
  end

  test "unreadable spend-cap evidence releases dispatch at ten minutes and recovery restores a recorded cap", %{opts: opts} do
    project = Aiur.Project.from_machine_entry(%{repo: "fixture/cap-outage", config: "fixture.yml"}, "unused")
    repo = {"fixture", "cap-outage"}
    {:ok, identity} = TrackerIdentity.from_github(%{"node_id" => "I_example", "number" => 42}, repo, repo)

    Context.with_project(project, fn ->
      table = Table.new(@dispatch_table, [:set])
      admission = fn now -> Store.dispatch_admission(identity, Keyword.put(opts, :now_ms, now)) end
      assert admission.(0) == {:skip, :spend_cap_unavailable}
      assert admission.(@hold_ms - 1) == {:skip, :spend_cap_unavailable}
      assert admission.(@hold_ms) == :allow
      assert_receive {:outage_alert, "system.dispatch.spend_cap_store_timeout." <> _ = timeout_topic, true}, 100

      record_key = Record.key(identity)
      :ets.insert(table, {record_key, :budget_exhausted})
      assert admission.(@hold_ms + 1) == {:skip, :spend_cap_exhausted}

      :ets.insert(table, {:health, :healthy})
      assert admission.(@hold_ms + 2) == {:skip, :spend_cap_exhausted}
      resolved_topic = timeout_topic <> ".resolved"
      assert_receive {:outage_alert, ^resolved_topic, false}, 100

      :ets.delete(table, record_key)
      :ets.delete(table, :health)
      assert admission.(@hold_ms + 3) == {:skip, :spend_cap_unavailable}
    end)

    Table.drop(project.id)
  end

  test "review handoff releases only unreadable outcome evidence after ten minutes", %{opts: opts} do
    coord = %{
      outcome_gate_labels: ["creator-facing"],
      outcome_gate_identifier: "42",
      outcome_decisions_fun: fn -> exit(:unreadable) end,
      ci_wait_pr_fetcher: fn "42" -> {:ok, nil} end,
      open_commands_fun: fn _ -> {:ok, ["c1"]} end,
      set_ticket_state: fn "42", "human-review" -> :ok end
    }

    write = fn coord, now ->
      coord
      |> Map.put(:outcome_outage_opts, Keyword.put(opts, :now_ms, now))
      |> CiWaitTransition.write("42", "human-review")
    end

    assert write.(coord, 0) == {:error, {:creator_review_gate, :outcome_evidence_unavailable}}
    assert write.(coord, @hold_ms - 1) == {:error, {:creator_review_gate, :outcome_evidence_unavailable}}
    assert {:ok, %{state: "human-review", issue: "42"}} = write.(coord, @hold_ms)
    assert_receive {:outage_alert, "system.dispatch.outcome_store_timeout", true}, 100

    recovered = %{coord | outcome_decisions_fun: fn -> [] end}
    assert write.(recovered, @hold_ms + 1) == {:error, {:creator_review_gate, :missing_actionable_creator_command}}
    assert_receive {:outage_alert, "system.dispatch.outcome_store_timeout.resolved", false}, 100
  end
end
