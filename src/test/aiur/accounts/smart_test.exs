defmodule Aiur.Accounts.SmartTest do
  use ExUnit.Case, async: true

  alias Aiur.Accounts.Smart
  alias Aiur.Capacity.Projection

  @now DateTime.utc_now()

  # A projection of `left` percent remaining, resetting in `hours`, burning `burn` %/h.
  defp projection(left, hours, burn, extra \\ %{}) do
    reading = Map.merge(%{windows: %{"seven_day" => 100 - left}, resets: %{"seven_day" => DateTime.add(@now, round(hours * 3600))}}, extra)
    Projection.project(reading, burn, 1, @now)
  end

  defp entry(name, projection, extra \\ %{}), do: Map.merge(%{candidate: %{name: name}, key: name, projection: projection}, extra)

  defp names(ranked), do: Enum.map(ranked, & &1.key)
  defp classes(ranked), do: Map.new(ranked, &{&1.key, &1.class})

  test "issue #8684 acceptance: expiring default first, at-risk codex after the metered sources" do
    ranked =
      Smart.rank([
        entry("claude@everdred", projection(70, 100, 0.5)),
        entry("codex", projection(18, 120, 4)),
        entry("claude@default", projection(41, 9, 2)),
        entry("openrouter", nil, %{metered: true}),
        entry("deepseek", nil, %{metered: true})
      ])

    assert names(ranked) == ["claude@default", "claude@everdred", "openrouter", "deepseek", "codex"]

    assert classes(ranked) == %{
             "claude@default" => :expiring,
             "claude@everdred" => :healthy,
             "openrouter" => :metered,
             "deepseek" => :metered,
             "codex" => :at_risk
           }

    assert hd(ranked).reason == "resets in 9h with 23% unused"
    assert List.last(ranked).reason == "runs dry in 5h, resets in 120h"
  end

  test "every entry fresh and healthy keeps the static order" do
    static = for {name, left} <- [{"a", 30}, {"b", 90}, {"c", 60}], do: entry(name, projection(left, 100, 0.2))
    ranked = Smart.rank(static)
    assert names(ranked) == ["a", "b", "c"]
    assert Enum.all?(ranked, &(&1.class == :healthy))
  end

  test "an unknown entry is never ahead of a known healthy entry, even first in the static order" do
    stale = projection(90, 5, 1, %{stale: true})
    ranked = Smart.rank([entry("stale", stale), entry("no-burn", projection(90, 5, nil)), entry("healthy", projection(50, 100, 0.2))])

    assert names(ranked) == ["healthy", "stale", "no-burn"]
    assert classes(ranked) == %{"stale" => :unknown, "no-burn" => :unknown, "healthy" => :healthy}
  end

  test "class transitions: expiring, at_risk, metered, unknown and exhausted each move the entry" do
    healthy = projection(50, 100, 0.2)
    assert Smart.classify(entry("x", healthy)).class == :healthy
    assert Smart.classify(entry("x", projection(50, 10, 1))).class == :expiring
    assert Smart.classify(entry("x", projection(50, 100, 1))).class == :at_risk
    assert Smart.classify(entry("x", healthy, %{metered: true})).class == :metered
    assert Smart.classify(entry("x", nil)).class == :unknown
    assert Smart.classify(entry("x", healthy, %{exhausted: true})).class == :exhausted
  end

  test "expiring entries go soonest reset first" do
    ranked = Smart.rank([entry("later", projection(60, 30, 1)), entry("sooner", projection(40, 10, 1))])
    assert names(ranked) == ["sooner", "later"]
  end

  test "exhausted is last, below at_risk" do
    ranked = Smart.rank([entry("dry", projection(50, 100, 0.2), %{exhausted: true}), entry("risk", projection(10, 100, 1))])
    assert names(ranked) == ["risk", "dry"]
  end

  test "at_risk_before_metered swaps the at_risk and metered classes" do
    entries = [entry("metered", nil, %{metered: true}), entry("risk", projection(10, 100, 1))]
    assert names(Smart.rank(entries)) == ["metered", "risk"]
    assert names(Smart.rank(entries, %{at_risk_before_metered: true})) == ["risk", "metered"]
  end

  test "expiring hysteresis: an entry leaves expiring only below half the waste threshold" do
    # 10% projected waste: under the 15% promote threshold, above half of it.
    band = entry("x", projection(20, 10, 1))
    assert Smart.classify(band).class == :healthy
    assert Smart.classify(band, %{}, :expiring).class == :expiring

    below = entry("x", projection(15, 10, 1))
    assert Smart.classify(below, %{}, :expiring).class == :healthy
  end

  test "at_risk hysteresis: an entry leaves at_risk only once it lasts to its reset" do
    # Dry in 95h, reset in 100h: inside the 10% margin, not yet lasting the window.
    band = entry("x", projection(95, 100, 1))
    assert Smart.classify(band).class == :healthy
    assert Smart.classify(band, %{}, :at_risk).class == :at_risk

    lasts = entry("x", projection(100, 100, 1))
    assert Smart.classify(lasts, %{}, :at_risk).class == :healthy
  end
end
