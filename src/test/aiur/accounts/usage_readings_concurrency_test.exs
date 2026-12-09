defmodule Aiur.Accounts.UsageReadingsConcurrencyTest do
  use ExUnit.Case, async: false

  alias Aiur.Accounts.UsageReadings

  setup do
    UsageReadings.reset()
    on_exit(&UsageReadings.reset/0)
  end

  test "harnesses recording at the same time lose no reading" do
    names = Enum.map(1..200, &"account-#{&1}")
    observed_at = DateTime.utc_now()

    writers =
      for harness <- ["claude", "codex"] do
        Task.async(fn ->
          receive do: (:go -> :ok)
          Enum.each(names, &UsageReadings.record(harness, &1, {:ok, %{windows: []}}, observed_at))
        end)
      end

    Enum.each(writers, &send(&1.pid, :go))
    Task.await_many(writers)

    expected = for harness <- ["claude", "codex"], name <- names, into: MapSet.new(), do: {harness, name}
    assert MapSet.new(Map.keys(UsageReadings.snapshot())) == expected
  end
end
