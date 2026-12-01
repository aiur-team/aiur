defmodule Aiur.Executor.WakeHealthTest do
  use Aiur.TestSupport

  alias Aiur.Executor.{Claims, WakeHealth}
  alias Aiur.ExecutorWakeInbox

  setup do
    root = Aiur.TestSupport.tmp_root!("executor-wake-health")
    on_exit(fn -> Aiur.TestCleanup.rm_rf!(root) end)

    start_supervised!(
      {ExecutorWakeInbox, name: __MODULE__, path: Path.join(root, "wakes.ndjson"), cursor_path: Path.join(root, "cursor.json"), pending_path: Path.join(root, "pending.json"), debounce_ms: 60_000}
    )

    test = self()

    emit = fn topic, opts ->
      send(test, {:alert, topic, opts})
      :ok
    end

    %{inbox: __MODULE__, emit: emit}
  end

  test "a renewing owner opens one wake stall and acknowledgement resolves it", %{inbox: inbox, emit: emit} do
    claimed_at = DateTime.add(DateTime.utc_now(), -90, :second)
    assert {:ok, _receipt} = Claims.claim("executor-stall-test", now: claimed_at)
    opts = [inbox: inbox, emit: emit, stall_after_ms: 60_000]

    enqueue_wakes(inbox)
    assert {false, %{pending: 12, cursor: 0}} = WakeHealth.observe(false, opts)
    refute_received {:alert, _, _}

    assert {:ok, _receipt} = Claims.renew("executor-stall-test")
    assert {true, %{state: :stalled, pending: 12, cursor: 0}} = WakeHealth.observe(false, opts)
    assert_received {:alert, "system.executor.wakes_stalled", open}
    assert open[:needs_attention]
    assert open[:message] == "Executor is not draining wakes (pending 12): run executor-wait; see the aiur-run skill"

    assert {true, %{state: :stalled}} = WakeHealth.observe(true, opts)
    refute_received {:alert, _, _}

    [first | _others] = ExecutorWakeInbox.pending(inbox)
    assert :ok = ExecutorWakeInbox.acknowledge_as("executor-stall-test", [first], inbox)

    assert {false, %{state: :active, pending: 11, cursor: 1}} = WakeHealth.observe(true, opts)
    assert_received {:alert, "system.executor.wakes_stalled.resolved", resolved}
    assert resolved[:needs_attention] == false

    assert {false, %{cursor: 1}} = WakeHealth.observe(false, opts)
    refute_received {:alert, _, _}
  end

  defp enqueue_wakes(inbox) do
    for id <- 1..12 do
      :ok =
        ExecutorWakeInbox.enqueue(
          %{"event_id" => id, "topic" => "ticket.#{id}.ci.failed", "topic_class" => "ticket.ci.failed", "ticket" => Integer.to_string(id)},
          inbox
        )
    end

    send(Process.whereis(inbox), :flush)
  end
end
