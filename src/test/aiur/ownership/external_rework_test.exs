defmodule Aiur.Ownership.ExternalReworkTest do
  use Aiur.TestSupport, async: false

  import ExUnit.CaptureIO

  alias Aiur.AgentControlCLI.Rework
  alias Aiur.{AgentQueueStore, Issue}
  alias Aiur.AgentQueueStore.Items
  alias Aiur.Orchestrator
  alias Aiur.Orchestrator.{OperatorMessages, State}
  alias Aiur.Orchestrator.OperatorMessages.ExternalRework
  alias Aiur.Orchestrator.OperatorMessages.PendingStore
  alias Aiur.Ownership.{ExternalClaims, ExternalClaimsCLI, GitHubRef, ReworkRoute}
  alias Aiur.TestSupport.OwnershipGitStub, as: Stub

  setup do
    root = Aiur.TestSupport.tmp_root!("external-rework")
    previous = Application.get_env(:aiur, :pending_operator_messages_store_path)
    Application.put_env(:aiur, :pending_operator_messages_store_path, Path.join(root, "pending.json"))

    on_exit(fn ->
      if previous, do: Application.put_env(:aiur, :pending_operator_messages_store_path, previous), else: Application.delete_env(:aiur, :pending_operator_messages_store_path)
      Aiur.TestCleanup.rm_rf!(root)
    end)

    {:ok, git} = Stub.start()
    now = DateTime.utc_now() |> DateTime.truncate(:second)
    github = [request_fun: Stub.request_fun(git), token: "test", now: now, sleep_fun: fn _ -> :ok end]
    assert {:won, owner} = ExternalClaims.claim("o/r", "327", "pc", github)
    %{github: github, owner: owner, now: now}
  end

  test "remote rework survives restart, reaches the owning host, and is acknowledged once", ctx do
    name = Module.concat(__MODULE__, RestartableOrchestrator)
    {:ok, first} = Orchestrator.start_link(name: name, initial_poll?: false)

    send_message = fn target, text, opts ->
      payload = %{kind: :text, body: text, actor: opts[:actor], delivery_mode: opts[:delivery_mode], persist_across_restart?: opts[:persist_across_restart?]}
      Orchestrator.send_operator_message(name, target, payload)
    end

    output =
      capture_io(fn ->
        Rework.rework("327", "Fix the test", identifier: & &1, owner: fn _ -> {:remote, ctx.owner} end, pin: fn _ -> :ok end, send: send_message, state: fn _, _, _ -> :ok end)
      end)

    assert output =~ "rework queued for owning host pc"
    assert output =~ "__AIUR_CONTROL_EXIT__:0"
    GenServer.stop(first)

    {:ok, second} = Orchestrator.start_link(name: name, initial_poll?: false)
    queue = &ExternalRework.pending(name, &1)
    opts = [verb: :list, configured_repo: "o/r", ownership_enabled: true, host: "pc", json: true, queue_fun: queue] ++ ctx.github
    listing = capture_io(fn -> assert 0 == ExternalClaimsCLI.run(opts) end) |> Jason.decode!()
    assert [%{"host" => "pc", "epoch" => epoch, "rework" => [%{"id" => id, "text" => text}]}] = listing
    assert epoch == ctx.owner.epoch
    assert text =~ "Fix the test"

    refused = [verb: :ack, ticket: "327", configured_repo: "o/r", ownership_enabled: true, host: "other", epoch: epoch, message_id: id, error_fun: fn _ -> :ok end] ++ ctx.github
    assert 64 == ExternalClaimsCLI.run(refused)
    assert {:ok, %{"327" => [%{id: ^id}]}} = ExternalRework.pending(name, [{"327", epoch}])

    writes = :counters.new(1, [])

    ack =
      [
        verb: :ack,
        ticket: "327",
        configured_repo: "o/r",
        ownership_enabled: true,
        host: "pc",
        epoch: epoch,
        message_id: id,
        queue_fun: queue,
        state_fun: fn "327", "rework", _ ->
          :counters.add(writes, 1, 1)
          :ok
        end,
        ack_fun: &ExternalRework.acknowledge(name, &1, &2, &3)
      ] ++ ctx.github

    assert capture_io(fn -> assert 0 == ExternalClaimsCLI.run(ack) end) =~ "acknowledged rework"
    assert capture_io(fn -> assert 0 == ExternalClaimsCLI.run(ack) end) =~ "acknowledged rework"
    assert :counters.get(writes, 1) == 1
    GenServer.stop(second)
    {:ok, third} = Orchestrator.start_link(name: name, initial_poll?: false)
    assert {:ok, %{"327" => []}} = ExternalRework.pending(name, [{"327", epoch}])
    assert {:ok, %{"327" => [%{id: ^id}]}} = ExternalRework.pending(name, [{"327", epoch + 1}])
    GenServer.stop(third)
  end

  test "an ownership change during acknowledgement makes the rework visible to the new owner", ctx do
    name = Module.concat(__MODULE__, RacingOrchestrator)
    {:ok, pid} = Orchestrator.start_link(name: name, initial_poll?: false)
    target = ExternalRework.target("327")
    assert {:ok, id} = Orchestrator.send_operator_message(name, target, %{kind: :text, body: "fix this", actor: "rework"})

    interleave = fn ticket, message_id, epoch ->
      assert {:won, _} = ExternalClaims.release("o/r", ticket, "pc", epoch, ctx.github)
      assert {:won, _} = ExternalClaims.claim("o/r", ticket, "cloud", ctx.github)
      ExternalRework.acknowledge(name, ticket, message_id, epoch)
    end

    opts =
      [
        verb: :ack,
        ticket: "327",
        configured_repo: "o/r",
        ownership_enabled: true,
        host: "pc",
        epoch: ctx.owner.epoch,
        message_id: id,
        queue_fun: &ExternalRework.pending(name, &1),
        state_fun: fn _, _, _ -> :ok end,
        ack_fun: interleave
      ] ++ ctx.github

    capture_io(fn -> assert 0 == ExternalClaimsCLI.run(opts) end)
    assert {:ok, %{record: new}} = GitHubRef.read("o/r", "327", ctx.github)
    assert {:ok, %{"327" => [%{id: ^id, text: "fix this"}]}} = ExternalRework.pending(name, [{"327", new.epoch}])
    GenServer.stop(pid)
  end

  test "routing follows the current owner and refuses an expired lease", ctx do
    read = fn repo, ticket, _ -> GitHubRef.read(repo, ticket, ctx.github) end
    opts = [ownership_enabled: true, repo: "o/r", read_fun: read, now: ctx.now]
    assert {:remote, owner} = ReworkRoute.owner("327", opts)
    assert owner == ctx.owner
    assert :local == ReworkRoute.owner("327", Keyword.put(opts, :identity, {owner.gateway_id, owner.daemon_key}))
    expired = Keyword.put(opts, :now, DateTime.add(ctx.now, 30, :minute))
    assert {:error, :owner_lease_expired} = ReworkRoute.owner("327", expired)
  end

  test "a rework message for a parked local worker is persisted while dispatch is paused" do
    issue = %Issue{id: "327", identifier: "327", selected_backend: "codex"}
    entry = %{identifier: "327", issue: issue, pid: self(), control: %{status: :paused, can_interrupt: true, safe_checkpoints: true, immediate_delivery: false}}
    state = %State{globally_paused: true, running: %{"327" => entry}}
    payload = %{kind: :text, body: "fix this", actor: "rework", delivery_mode: :non_interrupting, persist_across_restart?: true}

    assert {:reply, {:ok, id}, next} = OperatorMessages.send_operator_message_call(state, "327", payload)
    assert [%{id: ^id, body: %{text: "fix this"}}] = AgentQueueStore.list_pending(next.queue_store, "327")
    assert [%{id: ^id, body: %{text: "fix this"}}] = PendingStore.load() |> AgentQueueStore.list_pending("327")
    assert next.globally_paused
  end

  test "closed-ticket cleanup keeps unacknowledged, open, and newly queued rework" do
    name = Module.concat(__MODULE__, CleanupOrchestrator)
    {:ok, pid} = Orchestrator.start_link(name: name, initial_poll?: false)
    enqueue = fn ticket -> Orchestrator.send_operator_message(name, ExternalRework.target(ticket), %{kind: :text, body: ticket, actor: "rework"}) end
    assert {:ok, closed} = enqueue.("11")
    assert {:ok, open} = enqueue.("12")
    assert {:ok, unseen} = enqueue.("13")
    assert :ok = ExternalRework.acknowledge(name, "11", closed, 1)
    assert :ok = ExternalRework.acknowledge(name, "12", open, 1)
    before = System.system_time(:millisecond)
    assert {:ok, recent} = enqueue.("14")
    assert :ok = ExternalRework.acknowledge(name, "14", recent, 1)
    # The cutoff precedes the last item's timestamp, without waiting on the clock.
    :sys.replace_state(name, fn state -> update_in(state.queue_store.items[recent].inserted_at, &DateTime.add(&1, 1, :second)) end)

    assert :ok = ExternalRework.prune_closed(name, MapSet.new(["12"]), before)
    assert {:ok, %{"11" => []}} = ExternalRework.pending(name, [{"11", 2}])
    assert {:ok, %{"12" => [%{id: ^open}]}} = ExternalRework.pending(name, [{"12", 2}])
    assert {:ok, %{"13" => [%{id: ^unseen}]}} = ExternalRework.pending(name, [{"13", 2}])
    assert {:ok, %{"14" => [%{id: ^recent}]}} = ExternalRework.pending(name, [{"14", 2}])
    GenServer.stop(pid)
  end

  test "acknowledged remote rework does not fill the ordinary operator queue" do
    store =
      Enum.reduce(1..PendingStore.capacity(), AgentQueueStore.new(), fn n, store ->
        {store, item} = AgentQueueStore.enqueue(store, Aiur.AgentQueue.operator_message(ExternalRework.target(Integer.to_string(n)), "done", actor: "rework", persist_across_restart?: true))
        Items.put_item(store, %{item | delivery: Map.put(item.delivery, :external_rework_ack_epoch, 1)})
      end)

    assert PendingStore.external_rework_receipt_count(store) == PendingStore.capacity()
    assert PendingStore.active_count(store) == 0
    payload = %{kind: :text, body: "ordinary message", persist_across_restart?: true}
    assert {:reply, {:ok, id}, _} = OperatorMessages.send_operator_message_call(%State{queue_store: store}, "500", payload)
    assert [%{id: ^id, body: %{text: "ordinary message"}}] = PendingStore.load() |> AgentQueueStore.list_pending("500")
  end
end
