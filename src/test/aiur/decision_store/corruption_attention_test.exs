Code.require_file("../../support/decision_store_case.ex", __DIR__)

defmodule Aiur.DecisionStore.CorruptionAttentionTest do
  use Aiur.DecisionStoreCase, async: false

  @topic "system.decision_store.corrupted"
  @resolution @topic <> ".resolved"

  defmodule AlertSink do
    def emit_custom(topic, message, opts), do: emit_system(topic, Keyword.put(opts, :message, message))

    def emit_system(topic, opts) do
      send(Application.fetch_env!(:aiur, :signal)[:test_pid], {:alert, topic, opts})
      :ok
    end
  end

  setup %{dir: dir} do
    seed = start_store!(dir)
    GenServer.stop(seed)
    File.write!(Path.join(dir, "decisions.ndjson"), "not JSON\n")

    original = Application.fetch_env!(:aiur, :signal)
    Application.put_env(:aiur, :signal, Keyword.merge(original, alert_sink: AlertSink, test_pid: self()))
    on_exit(fn -> Application.put_env(:aiur, :signal, original) end)

    parent = self()

    scheduler = fn
      store, {:decision_store_corruption_attention, _token} = message, delay ->
        send(parent, {:scheduled, store, message, delay})
        make_ref()

      store, message, delay ->
        Process.send_after(store, message, delay)
    end

    %{store: start_supervised_store!(dir, dispatch_scheduler: scheduler)}
  end

  test "raises one repair attention after five minutes and resolves it after repair", %{store: store} do
    assert_receive {:scheduled, ^store, message, 300_000}, 5_000
    refute_received {:alert, @topic, _}

    send(store, message)
    assert_receive {:alert, @topic, opts}, 5_000
    assert opts[:needs_attention]
    assert opts[:message] =~ "aiur commands repair"

    send(store, message)
    assert {:ok, %{health: :writable}} = DecisionStore.repair_journal(store)
    assert_receive {:alert, @resolution, resolution}, 5_000
    refute resolution[:needs_attention]
    refute_received {:alert, @topic, _}
  end

  test "suppresses a pending attention when repair finishes within the grace period", %{store: store} do
    assert_receive {:scheduled, ^store, message, 300_000}, 5_000
    assert {:ok, %{health: :writable}} = DecisionStore.repair_journal(store)

    send(store, message)
    assert :writable = DecisionStore.health(store)
    refute_received {:alert, @topic, _}
  end
end
