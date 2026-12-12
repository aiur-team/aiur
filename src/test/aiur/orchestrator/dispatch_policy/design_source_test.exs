defmodule Aiur.Orchestrator.DispatchPolicy.DesignSourceTest do
  use ExUnit.Case, async: true

  alias Aiur.Config.Schema
  alias Aiur.Issue
  alias Aiur.Orchestrator.DispatchPolicy.{DesignGate, DesignSource}
  alias Aiur.Orchestrator.StatusReport.RowFacts
  alias Aiur.Orchestrator.WaitingReason.Dispatch, as: WaitingDispatch
  alias Aiur.RepoBase.Settings, as: RepoBaseSettings
  alias Aiur.Workspace.WipPreservation.Command

  @key {"1", "123", "Design: example", ["area:ui", "design:approved"], "check {ticket} {repo}", "owner/repo", "/checkout", "head"}

  test "optional config parses old and new shapes" do
    assert {:ok, old} = Schema.parse(%{})
    assert old.dispatch.design_gate.command == nil
    assert {:ok, configured} = Schema.parse(%{"dispatch" => %{"design_gate" => %{"command" => "check {ticket}"}}})
    assert configured.dispatch.design_gate.command == "check {ticket}"
  end

  test "only already approved todo UI tickets qualify" do
    issue = %Issue{state: "todo", labels: ["area:ui", "design:approved"], description: "Design: example"}
    assert DesignGate.approved?(issue)
    refute DesignGate.approved?(%{issue | labels: ["area:ui"]})
    refute DesignGate.approved?(%{issue | labels: ["design:approved"]})
    refute DesignGate.approved?(%{issue | description: "other"})
    refute DesignGate.approved?(%{issue | state: "rework"})
    assert DesignGate.held?(%{issue | labels: ["area:ui"]})
  end

  test "exit status and errors select hold or fail open with an alert" do
    parent = self()
    alert = fn text -> send(parent, {:alert, text}) end
    runner = fn result -> fn _, _, _ -> result end end
    response = fn kind, reason -> {:ok, {Jason.encode!(%{kind: kind, reason: reason}), 0}} end
    assert DesignSource.evaluate(@key, runner.(response.("allow", "")), alert) == :dispatch
    assert DesignSource.evaluate(@key, runner.(response.("hold", "missing export")), alert) == {:skip, {:design_source, "missing export"}}
    assert DesignSource.evaluate(@key, runner.(response.("unavailable", "not found")), alert) == :dispatch
    assert_receive {:alert, "Design source command unavailable: not found"}, 1_000
    assert DesignSource.evaluate(@key, runner.(response.("hold", "invalid source")), alert) == {:skip, {:design_source, "invalid source"}}
    assert DesignSource.evaluate(@key, runner.({:error, :timeout}), alert) == :dispatch
    assert_receive {:alert, "Design source check unavailable: {:error, :timeout}"}, 1_000
    assert DesignSource.evaluate(put_elem(@key, 6, nil), runner.(response.("allow", "")), alert) == :dispatch
    assert_receive {:alert, "Design source check unavailable: repository checkout or identity missing"}, 1_000
  end

  @tag :tmp_dir
  test "the configured command runs in the checkout with escaped placeholders and captures stderr", %{tmp_dir: dir} do
    key = {"1", "123", "body", [], "printf '%s %s ' {ticket} {repo} >&2; pwd >&2; exit 1", "owner/repo", dir, "head"}
    assert {:skip, {:design_source, reason}} = DesignSource.evaluate(key)
    assert reason == "123 owner/repo " <> dir
    assert :dispatch = DesignSource.evaluate(put_elem(key, 4, "test -d . && exit 0"))
    parent = self()
    assert :dispatch = DesignSource.evaluate(put_elem(key, 4, "aiur_nonexistent_design_gate_8886"), &Command.run/3, fn message -> send(parent, {:alert, message}) end)
    assert_receive {:alert, message}, 1_000
    assert message =~ "command unavailable"
  end

  test "status describes the source check's hold reason" do
    state = %Aiur.Orchestrator.State{dispatch_decline_since: %{}, dispatch_declines: %{"1" => {:design_source, "missing export"}}}
    row = %{tracker_state: "todo", issue_id: "1", dispatch_decline_reason: {:design_source, "missing export"}}
    assert %{kind: :design_approval, release: "missing export"} = WaitingDispatch.for_row(row, state, DateTime.utc_now())
    assert RowFacts.capacity_waiting(state, nil, %Issue{id: "1", identifier: "1", state: "todo"}) == "missing export"
  end

  test "a configured check enables a base checkout without prewarm" do
    settings = %{prewarm: %{enabled: false}, dispatch: %{design_gate: %{command: "check"}}}
    assert RepoBaseSettings.build_command(settings) == {:ok, nil}
    assert RepoBaseSettings.build_command(%{prewarm: %{enabled: false}}) == :disabled
    assert RepoBaseSettings.build_command(%{settings | prewarm: %{enabled: true, base_build: "build"}}) == {:ok, "build"}
  end

  test "cached result is scoped to the ticket revision" do
    parent = self()

    runner = fn key ->
      send(parent, {:started, key, self()})

      receive do
        :finish -> :dispatch
      end
    end

    {:ok, server} = GenServer.start_link(DesignSource, runner: runner)
    assert {:skip, {:design_source, _}} = GenServer.call(server, {:check, @key})
    assert_receive {:started, @key, first}, 1_000
    send(server, {:result, @key, first, {:skip, {:design_source, "missing"}}})
    assert GenServer.call(server, {:check, @key}) == {:skip, {:design_source, "missing"}}
    revised = put_elem(@key, 2, "Design: changed")
    assert {:skip, {:design_source, "Checking design source"}} = GenServer.call(server, {:check, revised})
    assert_receive {:started, ^revised, second}, 1_000
    send(first, :finish)
    send(second, :finish)
  end

  test "alternating revisions retain independent in-flight checks" do
    parent = self()

    runner = fn key ->
      send(parent, {:started, key, self()})

      receive do
        :finish -> :dispatch
      end
    end

    {:ok, server} = GenServer.start_link(DesignSource, runner: runner)
    GenServer.call(server, {:check, @key})
    assert_receive {:started, @key, first}, 1_000
    revised = put_elem(@key, 2, "changed")
    GenServer.call(server, {:check, revised})
    assert_receive {:started, ^revised, second}, 1_000
    assert {:skip, {:design_source, "Checking design source"}} = GenServer.call(server, {:check, @key})
    assert %{entries: entries} = :sys.get_state(server)
    assert {:pending, ^first, _} = entries[@key]
    assert {:pending, ^second, _} = entries[revised]
    send(server, {:result, @key, first, :dispatch})
    assert GenServer.call(server, {:check, @key}) == :dispatch
    send(server, {:result, revised, second, {:skip, {:design_source, "missing"}}})
    assert GenServer.call(server, {:check, revised}) == {:skip, {:design_source, "missing"}}
    send(first, :finish)
    send(second, :finish)
  end
end
