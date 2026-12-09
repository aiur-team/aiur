defmodule Aiur.CodingAgent.SmartDispatchTest do
  use ExUnit.Case, async: true

  alias Aiur.Capacity.{Ledger, LedgerStore}
  alias Aiur.CodingAgent.SmartDispatch
  alias Aiur.Config.Schema
  alias Aiur.Issue

  @now DateTime.utc_now()
  @policy %{sources: %{"openrouter" => %{billing: "metered"}}, default_burn_percent_per_hour: 1.0}

  defp reading(used, hours), do: %{windows: %{"seven_day" => used}, resets: %{"seven_day" => DateTime.add(@now, hours * 3600)}}

  defp opts(overrides \\ []) do
    cache = make_ref()
    on_exit(fn -> SmartDispatch.reset(smart_cache: cache) end)
    Keyword.merge([now: @now, smart: %{recompute_seconds: 300}, capacity_policy: @policy, capacity_ledger: nil, smart_cache: cache], overrides)
  end

  defp order(ranked), do: Enum.map(ranked, &{&1.candidate.account || &1.candidate.backend, &1.smart.class})

  @static [%{backend: "claude", account: "everdred", route: "claude"}, %{backend: "openrouter", account: nil, route: "openrouter"}, %{backend: "claude", account: "default", route: "claude"}]

  test "promotes an expiring account over the static order and keeps metered after healthy" do
    readings = %{{"claude", "everdred"} => reading(0, 100), {"claude", "default"} => reading(59, 9)}

    assert {:ok, chosen, ranked} = SmartDispatch.select(@static, readings, opts())
    assert chosen.candidate.account == "default"
    assert order(ranked) == [{"default", :expiring}, {"everdred", :healthy}, {"openrouter", :metered}]
    assert Enum.map(ranked, & &1.index) == [0, 1, 2]
    assert chosen.smart.computed_at == @now
  end

  test "the order is reused until recompute_seconds pass, then classified again" do
    expiring = %{{"claude", "everdred"} => reading(0, 100), {"claude", "default"} => reading(59, 9)}
    # default now projects 0% unused: no longer expiring once recomputed.
    drained = %{{"claude", "everdred"} => reading(0, 100), {"claude", "default"} => reading(95, 9)}
    options = opts()

    assert {:ok, %{candidate: %{account: "default"}}, _ranked} = SmartDispatch.select(@static, expiring, options)
    assert {:ok, %{candidate: %{account: "default"}} = cached, _ranked} = SmartDispatch.select(@static, drained, Keyword.put(options, :now, DateTime.add(@now, 299)))
    assert cached.smart.computed_at == @now

    later = DateTime.add(@now, 300)
    assert {:ok, %{candidate: %{account: "everdred"}}, ranked} = SmartDispatch.select(@static, drained, Keyword.put(options, :now, later))
    assert %{class: :at_risk, computed_at: ^later} = Enum.find(ranked, &(&1.candidate.account == "default")).smart
  end

  test "a cached class never chooses an account whose current reading is exhausted" do
    options = opts()
    readings = %{{"claude", "everdred"} => reading(0, 100), {"claude", "default"} => reading(59, 9)}
    assert {:ok, %{candidate: %{account: "default"}}, _ranked} = SmartDispatch.select(@static, readings, options)

    exhausted = Map.put(readings, {"claude", "default"}, reading(100, 9))
    assert {:ok, %{candidate: %{account: "everdred"}}, ranked} = SmartDispatch.select(@static, exhausted, options)
    assert List.last(order(ranked)) == {"default", :exhausted}
  end

  test "within a class a recently explored unknown and a nearly spent short window go last, as under headroom" do
    claude = [hd(@static), List.last(@static)]
    explored = %{{"claude", "everdred"} => %{explored: true}}
    assert {:ok, %{candidate: %{account: "default"}}, ranked} = SmartDispatch.select(claude, explored, opts())
    assert order(ranked) == [{"default", :unknown}, {"everdred", :unknown}]

    low = %{{"claude", "everdred"} => put_in(reading(0, 100).windows["five_hour"], 92), {"claude", "default"} => reading(0, 100)}
    assert {:ok, %{candidate: %{account: "default"}}, ranked} = SmartDispatch.select(claude, low, opts())
    assert order(ranked) == [{"default", :healthy}, {"everdred", :healthy}]
  end

  test "undeclared billing and no default burn: claims teach the burn smart ranks by" do
    server = :"smart_ledger_#{System.unique_integer([:positive])}"
    start_supervised!({LedgerStore, name: server})
    an_hour_ago = DateTime.add(@now, -3600)

    # {backend, account, used before, used an hour later, hours to reset}
    accounts = [{"claude", "everdred", 49, 50, 140}, {"codex", nil, 9, 10, 80}, {"claude", "default", 49, 50, 30}]
    static = for {backend, account, _, _, _} <- accounts, do: %{backend: backend, account: account, route: backend}

    for {backend, account, _, _, _} <- accounts do
      issue = %Issue{id: "#{backend}-#{account}", selected_backend: backend, selected_account: account}
      assert LedgerStore.claim(issue, server: server, now: an_hour_ago, capacity_policy: %{}) == :ok
    end

    readings = fn at, pick ->
      Map.new(accounts, fn {backend, account, before, later, hours} ->
        {{backend, account}, Map.put(reading(pick.(before, later), hours), :observed_at, at)}
      end)
    end

    latest = readings.(@now, fn _, later -> later end)
    LedgerStore.policy_holds(static, readings.(an_hour_ago, fn before, _ -> before end), server)
    LedgerStore.policy_holds(static, latest, server)

    ledger = LedgerStore.ledger(server)
    assert is_number(Ledger.learned_burn(ledger, "claude", "default"))

    assert {:ok, chosen, ranked} = SmartDispatch.select(static, latest, opts(capacity_policy: %{}, capacity_ledger: ledger))
    assert {chosen.candidate.account, chosen.smart.class} == {"default", :expiring}
    assert order(ranked) == [{"default", :expiring}, {"codex", :healthy}, {"everdred", :at_risk}]
  end

  test "undeclared billing holds only teach burn: a reserve never holds on them" do
    server = :"learn_only_ledger_#{System.unique_integer([:positive])}"
    start_supervised!({LedgerStore, name: server})
    policy = %{sources: %{"claude" => %{billing: "unknown", reserve: %{percent: 30}}}}
    static = [%{backend: "claude", account: "default", route: "claude"}]
    issue = fn id -> %Issue{id: id, selected_backend: "claude", selected_account: "default"} end
    opts = [server: server, now: DateTime.add(@now, -3600), capacity_policy: policy]

    assert LedgerStore.claim(issue.("first"), opts) == :ok
    assert LedgerStore.claim(issue.("second"), opts) == :ok
    LedgerStore.rebuild([%{issue: issue.("adopted"), pid: self(), started_at: opts[:now]}], opts)
    assert LedgerStore.policy_holds(static, %{}, server) == []
    assert map_size(LedgerStore.ledger(server).holds) == 3
  end

  test "every candidate exhausted is an error with the ranking" do
    readings = %{{"claude", "everdred"} => %{limited: true}}
    assert {:error, :all_exhausted, [_]} = SmartDispatch.select([hd(@static)], readings, opts())
  end

  test "config: account_selection smart and agent.smart parse with defaults; a bad risk_margin is rejected" do
    assert {:ok, %{agent: agent}} = Schema.parse(%{"agent" => %{"priority" => ["claude"], "account_selection" => "smart", "smart" => %{"promote_within_hours" => 24}}})
    assert agent.account_selection == "smart"

    assert %{promote_within_hours: 24.0, promote_waste_percent: 15.0, risk_margin: 0.1, recompute_seconds: 300, at_risk_before_metered: false} =
             Map.from_struct(agent.smart)

    assert {:error, {:invalid_workflow_config, message}} = Schema.parse(%{"agent" => %{"priority" => ["claude"], "smart" => %{"risk_margin" => 1.5}}})
    assert message =~ "risk_margin"
  end

  test "config: backend@account priority entries are accepted under smart" do
    config = %{"agent" => %{"priority" => ["claude@everdred", "codex"], "accounts" => %{"claude" => ["everdred"]}, "account_selection" => "smart"}}
    assert {:ok, _settings} = Schema.parse(config)
    assert {:error, {:invalid_workflow_config, _}} = Schema.parse(put_in(config, ["agent", "account_selection"], "balance"))
  end
end
