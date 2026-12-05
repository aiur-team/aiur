defmodule Aiur.Orchestrator.StatusReport.HumanWaitIoTest do
  use ExUnit.Case, async: true

  alias Aiur.Orchestrator.State
  alias Aiur.Orchestrator.StatusReport.HumanWait

  @moduletag :tmp_dir

  test "apply_projection reads nothing from the checkpoint file and writes it off-process", %{tmp_dir: dir} do
    path = Path.join(dir, "declared-waits.json")
    File.write!(path, "not json: apply must never read this")
    test = self()
    now = ~U[2026-08-11 12:00:00Z]
    since = DateTime.add(now, -60, :second)
    stored = %{"900" => %{since: since, alerted?: false, kind: :dependency}}

    io = %{
      stored: stored,
      path: path,
      write: fn ^path, ^stored, episodes -> send(test, {:wrote, self(), episodes}) end
    }

    state = %State{poll_cycles_completed: 3}

    next = HumanWait.apply_projection(state, {:ok, %{"900" => :dependency, "901" => :dependency}, %{}, io}, 3, now)

    # The episode started before this process saw it, so apply used the fetched checkpoint, not the file.
    assert %{"900" => %{since: ^since}, "901" => %{since: ^now}} = next.waiting_for_human_episodes
    assert File.read!(path) == "not json: apply must never read this"

    assert_receive {:wrote, writer, %{"900" => %{since: ^since}, "901" => %{since: ^now}}}, 1_000
    refute writer == test
  end
end
