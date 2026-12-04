defmodule Aiur.CodingAgent.SmartDispatchTest do
  use ExUnit.Case, async: true

  alias Aiur.CodingAgent.SmartDispatch
  alias Aiur.Config.Schema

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
