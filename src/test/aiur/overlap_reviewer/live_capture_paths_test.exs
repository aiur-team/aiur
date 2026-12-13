defmodule Aiur.OverlapReviewer.LiveCapturePathsTest do
  use ExUnit.Case, async: true

  alias Aiur.OverlapReviewer.LiveCapture

  test "missing and truncated diffs stay incomplete while an empty diff is complete" do
    row = %{base: "base", head: "head", branch: "aiur/1", tickets: [1]}
    now = System.system_time(:millisecond)
    capture = fn result -> LiveCapture.paths([row], %{}, %{}, now, fn [_] -> result end) end

    assert {[%{paths: [], paths_complete: false}], _} = capture.(%{})
    assert {[%{paths: [], paths_complete: true}], _} = capture.(%{{"base", "head"} => []})

    paths = Enum.map(1..301, &"src/file#{&1}.ts")
    assert {[%{paths: kept, paths_complete: false}], _} = capture.(%{{"base", "head"} => paths})
    assert length(kept) == 300
  end
end
