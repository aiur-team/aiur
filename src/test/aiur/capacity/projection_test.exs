defmodule Aiur.Capacity.ProjectionTest do
  use ExUnit.Case, async: true

  alias Aiur.Capacity.Projection

  @now ~U[2026-10-10 06:00:00Z]
  defp reading(extra \\ %{}), do: Map.merge(%{windows: %{"seven_day" => 59}, resets: %{"seven_day" => DateTime.add(@now, 9 * 3600)}}, extra)

  test "weekly 41% left, reset in 9h, 1.05 %/agent-h, 2 agents" do
    p = Projection.project(reading(), 1.05, 2, @now)
    assert p.hours_to_reset == 9.0
    assert_in_delta p.burn_percent_per_hour, 2.1, 1.0e-9
    assert_in_delta p.projected_waste_percent, 22.1, 1.0e-9
    assert_in_delta p.dry_in_hours, 19.52, 0.01
    assert p.resets_at == DateTime.add(@now, 9 * 3600)
  end

  test "Codex ledger window labels project, and a passed reset does not" do
    p = Projection.project(%{windows: %{"weekly" => 59}, resets: %{"weekly" => DateTime.add(@now, 9 * 3600)}}, 1.05, 2, @now)
    assert_in_delta p.projected_waste_percent, 22.1, 1.0e-9
    assert Projection.project(%{windows: %{"weekly" => 59}, resets: %{"weekly" => DateTime.add(@now, -60)}}, 1.0, 1, @now).resets_at == nil
  end

  test "no running agents counts as one" do
    assert_in_delta Projection.project(reading(), 1.0, 0, @now).burn_percent_per_hour, 1.0, 1.0e-9
  end

  test "unknown burn leaves burn-fed figures nil, not 0" do
    p = Projection.project(reading(), nil, 2, @now)
    assert %{burn_percent_per_hour: nil, projected_waste_percent: nil, dry_in_hours: nil} = p
    assert p.hours_to_reset == 9.0
  end

  test "stale, reset-less and missing readings project nothing" do
    nothing = %{resets_at: nil, hours_to_reset: nil, burn_percent_per_hour: nil, projected_waste_percent: nil, dry_in_hours: nil}
    assert Projection.project(reading(%{stale: true}), 1.0, 1, @now) == nothing
    assert Projection.project(%{windows: %{"seven_day" => 59}, resets: %{}}, 1.0, 1, @now) == nothing
    assert Projection.project(nil, 1.0, 1, @now) == nothing
  end
end
