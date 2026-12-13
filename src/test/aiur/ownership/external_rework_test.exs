defmodule Aiur.Ownership.ExternalReworkTest do
  use Aiur.TestSupport, async: false

  import ExUnit.CaptureIO

  alias Aiur.AgentControlCLI.Rework
  alias Aiur.{AgentQueueStore, Issue}
  alias Aiur.AgentQueueStore.Items
  alias Aiur.GitHub.OpenIssueSnapshot
  alias Aiur.Orchestrator
  alias Aiur.Orchestrator.{OperatorMessages, State}
  alias Aiur.Orchestrator.OperatorMessages.ExternalRework
  alias Aiur.Orchestrator.OperatorMessages.PendingStore
  alias Aiur.Ownership.{ExternalClaims, ExternalClaimsCLI, ExternalReworkAlerts, GitHubRef, ReworkForwarder, ReworkRoute}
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
        Rework.rework("327", "Fix the test", identifier: & &1, owner: fn _ -> {:managed, ctx.owner, :remote} end, pin: fn _ -> :ok end, send: send_message, state: fn _, _, _ -> :ok end)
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
        prepare_fun: &ExternalRework.prepare(name, &1, &2, &3, &4),
        state_fun: fn "327", "rework", _ ->
          :counters.add(writes, 1, 1)
          :ok
        end,
        ack_fun: &ExternalRework.acknowledge(name, &1, &2, &3, &4),
        resolved_fun: fn _, _, _ -> :ok end
      ] ++ ctx.github

    assert capture_io(fn -> assert 0 == ExternalClaimsCLI.run(ack) end) =~ "acknowledged rework"
    assert capture_io(fn -> assert 0 == ExternalClaimsCLI.run(ack) end) =~ "acknowledged rework"
    assert :counters.get(writes, 1) == 1
    GenServer.stop(second)
    {:ok, third} = Orchestrator.start_link(name: name, initial_poll?: false)
    assert {:ok, %{"327" => []}} = ExternalRework.pending(name, [{"327", epoch}])
    assert {:ok, %{"327" => []}} = ExternalRework.pending(name, [{"327", epoch + 1}])
    assert {:ok, %{"327" => [%{id: ^id, ack_epoch: ^epoch}]}} = ExternalRework.pending(name, [{"327", 0}])
    GenServer.stop(third)
  end

  test "an ownership change during acknowledgement requires explicit reconciliation", ctx do
    name = Module.concat(__MODULE__, RacingOrchestrator)
    {:ok, pid} = Orchestrator.start_link(name: name, initial_poll?: false)
    target = ExternalRework.target("327")
    assert {:ok, id} = Orchestrator.send_operator_message(name, target, %{kind: :text, body: "fix this", actor: "rework"})

    interleave = fn ticket, message_id, epoch, generation ->
      assert {:won, _} = ExternalClaims.release("o/r", ticket, "pc", epoch, ctx.github)
      assert {:won, _} = ExternalClaims.claim("o/r", ticket, "cloud", ctx.github)
      ExternalRework.acknowledge(name, ticket, message_id, epoch, generation)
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
        prepare_fun: &ExternalRework.prepare(name, &1, &2, &3, &4),
        state_fun: fn _, _, _ -> :ok end,
        ack_fun: interleave,
        resolved_fun: fn _, _, _ -> :ok end
      ] ++ ctx.github

    capture_io(fn -> assert 0 == ExternalClaimsCLI.run(opts) end)
    assert {:ok, %{record: new}} = GitHubRef.read("o/r", "327", ctx.github)
    assert {:ok, %{"327" => []}} = ExternalRework.pending(name, [{"327", new.epoch}])
    list = [verb: :list, configured_repo: "o/r", ownership_enabled: true, host: "cloud", json: true, queue_fun: &ExternalRework.pending(name, &1)] ++ ctx.github
    assert [%{"reconciliation" => [%{"id" => ^id, "text" => "fix this"}]}] = capture_io(fn -> assert 0 == ExternalClaimsCLI.run(list) end) |> Jason.decode!()

    resolve =
      [
        verb: :resolve,
        ticket: "327",
        configured_repo: "o/r",
        ownership_enabled: true,
        host: "cloud",
        epoch: new.epoch,
        message_id: id,
        action: :replay,
        queue_fun: &ExternalRework.pending(name, &1),
        resolve_fun: &ExternalRework.resolve(name, &1, &2, &3, &4, &5),
        resolved_fun: fn _, _, _ -> :ok end
      ] ++ ctx.github

    capture_io(fn -> assert 0 == ExternalClaimsCLI.run(resolve) end)
    assert {:ok, %{"327" => [%{id: ^id, text: "fix this", generation: 1}]}} = ExternalRework.pending(name, [{"327", new.epoch}])
    GenServer.stop(pid)
  end

  test "an interrupted acknowledgement remains uncertain across restart until dismissed", ctx do
    name = Module.concat(__MODULE__, UncertainOrchestrator)
    {:ok, pid} = Orchestrator.start_link(name: name, initial_poll?: false)
    assert {:ok, id} = Orchestrator.send_operator_message(name, ExternalRework.target("327"), %{kind: :text, body: "fix once", actor: "rework"})
    writes = :counters.new(1, [])
    queue = &ExternalRework.pending(name, &1)

    state = fn _, _, _ ->
      :counters.add(writes, 1, 1)
      {:error, :reply_lost}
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
        queue_fun: queue,
        prepare_fun: &ExternalRework.prepare(name, &1, &2, &3, &4),
        state_fun: state,
        ack_fun: &ExternalRework.acknowledge(name, &1, &2, &3, &4),
        error_fun: fn _ -> :ok end
      ] ++ ctx.github

    assert 75 == ExternalClaimsCLI.run(opts)
    assert 75 == ExternalClaimsCLI.run(opts)
    assert :counters.get(writes, 1) == 1
    GenServer.stop(pid)

    {:ok, restarted} = Orchestrator.start_link(name: name, initial_poll?: false)
    list = [verb: :list, configured_repo: "o/r", ownership_enabled: true, host: "pc", json: true, queue_fun: queue] ++ ctx.github
    assert [%{"rework" => [], "reconciliation" => [%{"id" => ^id, "text" => "fix once"}]}] = capture_io(fn -> assert 0 == ExternalClaimsCLI.run(list) end) |> Jason.decode!()

    resolve =
      [
        verb: :resolve,
        ticket: "327",
        configured_repo: "o/r",
        ownership_enabled: true,
        host: "pc",
        epoch: ctx.owner.epoch,
        message_id: id,
        action: :dismiss,
        queue_fun: queue,
        resolve_fun: &ExternalRework.resolve(name, &1, &2, &3, &4, &5),
        resolved_fun: fn _, _, _ -> :ok end
      ] ++ ctx.github

    capture_io(fn -> assert 0 == ExternalClaimsCLI.run(resolve) end)
    assert {:ok, %{"327" => []}} = ExternalRework.pending(name, [{"327", 0}])
    GenServer.stop(restarted)
  end

  test "an owner change during external acknowledgement retains the prepared reason", ctx do
    name = Module.concat(__MODULE__, ExternalTransferOrchestrator)
    {:ok, pid} = Orchestrator.start_link(name: name, initial_poll?: false)
    assert {:ok, id} = Orchestrator.send_operator_message(name, ExternalRework.target("327"), %{kind: :text, body: "fix once", actor: "rework"})

    write = fn ticket, "rework", _ ->
      assert {:won, _} = ExternalClaims.release("o/r", ticket, "pc", ctx.owner.epoch, ctx.github)
      assert {:won, _} = ExternalClaims.claim("o/r", ticket, "cloud", ctx.github)
      :ok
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
        prepare_fun: &ExternalRework.prepare(name, &1, &2, &3, &4),
        state_fun: write,
        ack_fun: &ExternalRework.acknowledge(name, &1, &2, &3, &4),
        error_fun: fn _ -> :ok end
      ] ++ ctx.github

    assert 75 == ExternalClaimsCLI.run(opts)
    assert {:ok, %{"327" => [%{id: ^id, prepared_epoch: 1, ack_epoch: nil}]}} = ExternalRework.pending(name, [{"327", 0}])
    GenServer.stop(pid)
  end

  test "reconciling one uncertain message does not resolve another ticket's attention" do
    parent = self()

    emit = fn topic, opts ->
      send(parent, {topic, opts[:needs_attention]})
      :ok
    end

    assert :ok = ExternalReworkAlerts.emit("o/r", "327", 1, 5, emit_fun: emit)
    assert :ok = ExternalReworkAlerts.emit("o/r", "328", 1, 5, emit_fun: emit)
    assert :ok = ExternalReworkAlerts.resolve("o/r", "327", 5, emit_fun: emit)
    assert_received {first, true}
    assert_received {second, true}
    assert_received {resolved, false}
    refute first == second
    assert resolved == first <> ".resolved"
  end

  test "a stale delivery receipt cannot erase an explicit replay" do
    name = Module.concat(__MODULE__, GenerationOrchestrator)
    {:ok, pid} = Orchestrator.start_link(name: name, initial_poll?: false)
    assert {:ok, id} = Orchestrator.send_operator_message(name, ExternalRework.target("327"), %{kind: :text, body: "fix once", actor: "rework"})
    assert :ok = ExternalRework.prepare(name, "327", id, 1, 0)
    assert :ok = ExternalRework.resolve(name, "327", id, 1, :replay, 0)
    assert {:error, :stale_generation} = ExternalRework.acknowledge(name, "327", id, 1, 0)
    assert {:ok, %{"327" => [%{id: ^id, generation: 1}]}} = ExternalRework.pending(name, [{"327", 1}])
    GenServer.stop(pid)
  end

  test "routing follows the current owner and refuses an expired lease", ctx do
    read = fn repo, ticket, _ -> GitHubRef.read(repo, ticket, ctx.github) end
    opts = [ownership_enabled: true, repo: "o/r", read_fun: read, now: ctx.now]
    assert {:managed, owner, :remote} = ReworkRoute.owner("327", opts)
    assert owner == ctx.owner
    assert {:managed, ^owner, :local} = ReworkRoute.owner("327", Keyword.put(opts, :identity, {owner.gateway_id, owner.daemon_key}))
    expired = Keyword.put(opts, :now, DateTime.add(ctx.now, 30, :minute))
    assert {:error, :owner_lease_expired} = ReworkRoute.owner("327", expired)
    assert {:error, :unowned} = ReworkRoute.owner("329", opts)
    assert {:won, _} = ExternalClaims.release("o/r", "327", "pc", ctx.owner.epoch, ctx.github)
    assert {:error, :unowned} = ReworkRoute.owner("327", opts)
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

  test "a stale closed listing cannot discard a receipt before ownership moves", ctx do
    name = Module.concat(__MODULE__, ClosedListingOrchestrator)
    {:ok, pid} = Orchestrator.start_link(name: name, initial_poll?: false)
    assert {:ok, id} = Orchestrator.send_operator_message(name, ExternalRework.target("327"), %{kind: :text, body: "fix once", actor: "rework"})
    assert :ok = ExternalRework.acknowledge(name, "327", id, ctx.owner.epoch)
    OpenIssueSnapshot.reset()
    on_exit(fn -> OpenIssueSnapshot.reset() end)
    # The issue has since reopened, but the last complete listing still says closed.
    assert :ok = OpenIssueSnapshot.put("o", "r", [], %{}, DateTime.add(DateTime.utc_now(), 1, :second))
    assert {:ok, open, _} = OpenIssueSnapshot.fetch("o", "r", 600_000)
    refute MapSet.member?(open, "327")
    assert :ok = ReworkForwarder.run("o/r", [], server: name, identity: %{gateway_id: "source"}, daemon_key: "source", registry_fun: fn -> {:error, :unavailable} end)
    GenServer.stop(pid)
    assert {:won, _} = ExternalClaims.release("o/r", "327", "pc", ctx.owner.epoch, ctx.github)
    assert {:won, _} = ExternalClaims.claim("o/r", "327", "cloud", ctx.github)
    {:ok, restarted} = Orchestrator.start_link(name: name, initial_poll?: false)
    list = [verb: :list, configured_repo: "o/r", ownership_enabled: true, host: "cloud", json: true, queue_fun: &ExternalRework.pending(name, &1)] ++ ctx.github
    assert [%{"reconciliation" => [%{"id" => ^id, "text" => "fix once"}]}] = capture_io(fn -> assert 0 == ExternalClaimsCLI.run(list) end) |> Jason.decode!()
    GenServer.stop(restarted)
  end

  test "an acknowledged receipt can be inspected and dismissed without replaying it", ctx do
    name = Module.concat(__MODULE__, DismissOrchestrator)
    {:ok, pid} = Orchestrator.start_link(name: name, initial_poll?: false)
    assert {:ok, id} = Orchestrator.send_operator_message(name, ExternalRework.target("327"), %{kind: :text, body: "fix once", actor: "rework"})
    assert :ok = ExternalRework.acknowledge(name, "327", id, ctx.owner.epoch)
    queue = &ExternalRework.pending(name, &1)
    list = [verb: :list, configured_repo: "o/r", ownership_enabled: true, host: "pc", json: true, queue_fun: queue] ++ ctx.github
    assert [%{"acknowledged" => [%{"id" => ^id, "text" => "fix once"}], "reconciliation" => []}] = capture_io(fn -> assert 0 == ExternalClaimsCLI.run(list) end) |> Jason.decode!()

    resolve =
      [
        verb: :resolve,
        ticket: "327",
        configured_repo: "o/r",
        ownership_enabled: true,
        host: "pc",
        epoch: ctx.owner.epoch,
        message_id: id,
        action: :replay,
        queue_fun: queue,
        resolve_fun: &ExternalRework.resolve(name, &1, &2, &3, &4, &5),
        resolved_fun: fn _, _, _ -> :ok end,
        error_fun: fn _ -> :ok end
      ] ++ ctx.github

    assert 64 == ExternalClaimsCLI.run(resolve)
    capture_io(fn -> assert 0 == ExternalClaimsCLI.run(Keyword.put(resolve, :action, :dismiss)) end)
    assert {:ok, %{"327" => []}} = queue.([{"327", 0}])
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
