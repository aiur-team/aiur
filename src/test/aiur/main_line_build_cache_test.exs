defmodule Aiur.MainLineBuild.CacheTest do
  use ExUnit.Case, async: true

  alias Aiur.MainLineBuild.Cache

  test "readers use the last published build status while a background refresh is blocked" do
    caller = self()
    table = __MODULE__

    read = fn ->
      send(caller, {:refreshing, self()})

      receive do
        {:publish, line} -> line
      end
    end

    cache = start_supervised!({Cache, table: table, read: read})
    assert_receive {:refreshing, ^cache}, 1_000
    assert Cache.line(table) == "Build freshness unavailable"

    send(cache, {:publish, "2 commits behind origin/main"})
    :sys.get_state(cache)
    assert Cache.line(table) == "2 commits behind origin/main"

    send(cache, :refresh)
    assert_receive {:refreshing, ^cache}, 1_000
    assert Cache.line(table) == "2 commits behind origin/main"

    send(cache, {:publish, "3 commits behind origin/main"})
    :sys.get_state(cache)
    assert Cache.line(table) == "3 commits behind origin/main"
  end
end
