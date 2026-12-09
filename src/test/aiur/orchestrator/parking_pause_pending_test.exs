defmodule Aiur.Orchestrator.ParkingPausePendingTest do
  use ExUnit.Case, async: true

  alias Aiur.ControlCLI.Park
  alias Aiur.{Issue, TrackerIdentity}
  alias Aiur.Orchestrator.{ControlLifecycle, Parking, State}

  # open-games, 2026-11-24: a park sent right after a successful pause was refused as
  # "not paused": the pause is admitted before the worker acknowledges it.

  @now ~U[2026-11-24T11:00:00Z]

  test "a park while the pause is still reaching the worker says so" do
    {:reply, reply, _state} = Parking.park_agent_call(state(pending_pause: true), "4")
    assert reply == {:error, :pause_pending}
  end

  test "a park with no pause on the way is still refused as not paused" do
    {:reply, reply, _state} = Parking.park_agent_call(state(pending_pause: false), "4")
    assert reply == {:error, :agent_not_paused}
  end

  test "the CLI waits for the pause and then parks" do
    replies = :counters.new(1, [])

    call = fn "4" ->
      :counters.add(replies, 1, 1)
      if :counters.get(replies, 1) < 3, do: {:error, :pause_pending}, else: {:ok, :pending}
    end

    assert Park.park("4", now_ms() + 30_000, call) == {:ok, :pending}
    assert :counters.get(replies, 1) == 3
  end

  test "the CLI gives up at its deadline with the pending reason" do
    assert Park.park("4", now_ms(), fn "4" -> {:error, :pause_pending} end) == {:error, :pause_pending}
  end

  # The control RPC has one timeout for the whole park, so N targets must not wait N times.
  test "all targets share one wait budget" do
    started = now_ms()
    results = Park.park_all(["4", "5"], started + 1_500, fn _id -> {:error, :pause_pending} end)

    assert results == [{"4", {:error, :pause_pending}}, {"5", {:error, :pause_pending}}]
    assert now_ms() - started < 1_800
  end

  defp now_ms, do: System.monotonic_time(:millisecond)

  defp state(pending_pause: pending?) do
    issue = %Issue{id: "4", identifier: "4", state: "in-progress"}
    entry = %{issue: issue, identifier: "4", pid: nil, ref: nil, control: %{status: :working}}
    lifecycle = ControlLifecycle.new(now: @now)

    lifecycle =
      if pending? do
        {:ok, _request, lifecycle} = ControlLifecycle.request(lifecycle, pause_attrs(), now: @now)
        lifecycle
      else
        lifecycle
      end

    %State{running: %{"4" => entry}, control_lifecycle: lifecycle, tracker_tasks: %{}}
  end

  defp pause_attrs do
    %{
      request_id: "pause-1",
      issue_id: "4",
      tracker_identity: %TrackerIdentity{
        version: 1,
        status: :joinable,
        kind: :github,
        owner: "its-everdred",
        repository: "open-games",
        provider_id: "I_kwDOissue4",
        identifier: "4",
        reason: nil
      },
      action: :pause,
      generation: "worker-1",
      expected_status: :working,
      expected_version: 3,
      requester: :operator
    }
  end
end
