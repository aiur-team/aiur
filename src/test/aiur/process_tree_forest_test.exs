defmodule Aiur.ProcessTreeForestTest do
  use ExUnit.Case, async: true

  alias Aiur.ProcessTree

  test "one process census protects overlapping handoff trees and leaves unrelated processes outside" do
    parent = self()

    census = fn ->
      send(parent, :process_census)
      {" 100 1\n 200 100\n 300 200\n 400 1\n 500 400\n 900 1\n", 0}
    end

    assert ProcessTree.process_forest([100, 200, 400], census) |> Enum.sort() == [100, 200, 300, 400, 500]
    assert_received :process_census
    refute_received :process_census
  end
end
