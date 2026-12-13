defmodule Aiur.Ownership.ReworkForwarderTest do
  use Aiur.TestSupport, async: false

  import ExUnit.CaptureIO

  alias Aiur.AgentControlCLI.Rework
  alias Aiur.AgentQueueStore
  alias Aiur.AgentQueueStore.Items
  alias Aiur.ControlCall
  alias Aiur.ControlCall.ReplayStore
  alias Aiur.Issue
  alias Aiur.Orchestrator
  alias Aiur.Orchestrator.OperatorMessages.ExternalRework
  alias Aiur.Orchestrator.OperatorMessages.PendingStore
  alias Aiur.Ownership.{GitHubRef, RemoteRework}
  alias Aiur.Ownership.View.Refresh
  alias Aiur.TestSupport.OwnershipGitStub, as: Stub

  setup do
    root = Aiur.TestSupport.tmp_root!("forwarded-rework")
    old_queue = Application.get_env(:aiur, :pending_operator_messages_store_path)
    old_replay = Application.get_env(:aiur, :control_replay_state_dir)
    source_path = Path.join(root, "source.json")
    target_path = Path.join(root, "target.json")
    Application.put_env(:aiur, :pending_operator_messages_store_path, source_path)
    Application.put_env(:aiur, :control_replay_state_dir, Path.join(root, "receipts"))
    ReplayStore.reload()

    on_exit(fn ->
      restore(:pending_operator_messages_store_path, old_queue)
      restore(:control_replay_state_dir, old_replay)
      ReplayStore.reload()
      Aiur.TestCleanup.rm_rf!(root)
    end)

    {:ok, git} = Stub.start()
    now = DateTime.utc_now() |> DateTime.truncate(:second)
    github = [request_fun: Stub.request_fun(git), token: "test", now: now, sleep_fun: fn _ -> :ok end]
    owner = %{gateway_id: String.duplicate("b", 26), gateway_label: "pc", daemon_key: "pc-daemon", actor: %{kind: "daemon", id: "pc-daemon"}, reason: "dispatch"}
    assert {:won, record} = GitHubRef.claim("o/r", "328", owner, github)
    %{source_path: source_path, target_path: target_path, github: github, now: now, record: record, owner: owner}
  end

  test "a paused remote gateway receives durable rework once even when the first reply is lost", ctx do
    forward_while_paused(ctx, String.duplicate("a", 26))
  end

  test "a second daemon on the same gateway receives its own rework", ctx do
    forward_while_paused(ctx, ctx.owner.gateway_id)
  end

  defp forward_while_paused(ctx, source_id) do
    source = Module.concat(__MODULE__, Source)
    target = Module.concat(__MODULE__, Target)
    {:ok, source_pid} = Orchestrator.start_link(name: source, initial_poll?: false)
    Application.put_env(:aiur, :pending_operator_messages_store_path, ctx.target_path)
    {:ok, target_pid} = Orchestrator.start_link(name: target, initial_poll?: false)
    issue = %Issue{id: "328", identifier: "328", state: "in-progress", selected_backend: "codex"}
    entry = %{identifier: "328", issue: issue, pid: self(), control: %{status: :working, can_interrupt: true, safe_checkpoints: true, immediate_delivery: false}}
    :sys.replace_state(target, &%{&1 | globally_paused: true, running: %{"328" => entry}})
    Application.put_env(:aiur, :pending_operator_messages_store_path, ctx.source_path)

    send_source = fn destination, text, opts ->
      payload = %{kind: :text, body: text, actor: opts[:actor], message_id: opts[:message_id], persist_across_restart?: true}
      Orchestrator.send_operator_message(source, destination, payload)
    end

    capture_io(fn ->
      Rework.rework("328", "fix the board", identifier: & &1, owner: fn _ -> {:remote, ctx.record} end, pin: fn _ -> :ok end, send: send_source, state: fn _, _, _ -> :ok end)
    end)

    read = fn repo, ticket, _ -> GitHubRef.read(repo, ticket, ctx.github) end
    calls = :counters.new(1, [])

    send_target = fn ticket, text, opts ->
      Application.put_env(:aiur, :pending_operator_messages_store_path, ctx.target_path)
      payload = %{kind: :text, body: text, actor: opts[:actor], message_id: opts[:message_id], delivery_mode: opts[:delivery_mode], persist_across_restart?: true}
      result = Orchestrator.send_operator_message(target, ticket, payload)
      Application.put_env(:aiur, :pending_operator_messages_store_path, ctx.source_path)
      result
    end

    control = fn _peer, expression ->
      assert {:ok, %{args: [options], project: {"o/r", nil}}} = ControlCall.parse(expression, remote: true)
      pin = fn ticket -> GenServer.call(target, {:pin_rework, ticket}) end

      state = fn ticket, "rework", _ ->
        assert %{issue: %{state: "rework"}, lifecycle_fence: %{authoritative_state: "rework"}} = :sys.get_state(target).running[ticket]
        :ok
      end

      options =
        options ++ [repo: "o/r", now: ctx.now, ownership_enabled: true, identity: {ctx.owner.gateway_id, ctx.owner.daemon_key}, read_fun: read, send_fun: send_target, pin_fun: pin, state_fun: state]

      assert {:ok, _} = RemoteRework.receive_message(options)
      :counters.add(calls, 1, 1)
      if :counters.get(calls, 1) == 1, do: {:error, :timeout}, else: :ok
    end

    registry = fn -> {:ok, %{instances: %{"pc" => %{"gateway_id" => ctx.owner.gateway_id, "instance_key" => ctx.owner.daemon_key}}, last_error: nil}} end
    opts = [server: source, now: ctx.now, identity: %{gateway_id: source_id}, daemon_key: "source-daemon", registry_fun: registry, control_fun: control]
    assert {:ok, entries} = GitHubRef.list_owned("o/r", "refs/aiur/owners/", ctx.github)

    opts = [list_owned_fun: fn _, _, _ -> {:ok, entries} end] ++ opts
    assert :ok = Refresh.run("o/r", opts)
    assert {:ok, %{"328" => [_]}} = ExternalRework.pending(source, [{"328", ctx.record.epoch}])
    assert :ok = Refresh.run("o/r", opts)
    assert {:ok, %{"328" => []}} = ExternalRework.pending(source, [{"328", ctx.record.epoch}])
    assert [%{body: %{text: text}}] = target |> :sys.get_state() |> Map.fetch!(:queue_store) |> AgentQueueStore.list_pending("328")
    assert text =~ "fix the board"
    assert :sys.get_state(target).globally_paused

    GenServer.stop(source_pid)
    GenServer.stop(target_pid)
    Application.put_env(:aiur, :pending_operator_messages_store_path, ctx.target_path)
    {:ok, restarted} = Orchestrator.start_link(name: target, initial_poll?: false)
    assert [%{body: %{text: ^text}}] = target |> :sys.get_state() |> Map.fetch!(:queue_store) |> AgentQueueStore.list_pending("328")
    GenServer.stop(restarted)
  end

  test "an unknown receipt after restart retries a multibyte reason in pin, queue, state order", ctx do
    text = String.duplicate("🍎", 2_100)
    key = "receipt-1"
    args = {"o/r", "328", ctx.record.epoch, text}
    hash = :crypto.hash(:sha256, :erlang.term_to_binary({"remote-rework", args})) |> Base.encode16(case: :lower)
    assert :new = ReplayStore.claim("cli:remote-rework", key, hash)
    assert :ok = ReplayStore.reload()
    parent = self()

    pin = fn id ->
      send(parent, {:pin, id})
      :ok
    end

    queue = fn id, received, opts ->
      send(parent, {:queue, id, received, opts[:message_id]})
      {:ok, 82}
    end

    state = fn id, label, _ ->
      send(parent, {:state, id, label})
      :ok
    end

    read = fn repo, ticket, _ -> GitHubRef.read(repo, ticket, ctx.github) end

    opts = [
      ticket: "328",
      epoch: ctx.record.epoch,
      text: text,
      key: key,
      message_key: "message-1",
      repo: "o/r",
      now: ctx.now,
      ownership_enabled: true,
      identity: {ctx.owner.gateway_id, ctx.owner.daemon_key},
      read_fun: read,
      send_fun: queue,
      pin_fun: pin,
      state_fun: state
    ]

    assert {:ok, 82} = RemoteRework.receive_message(opts)
    assert_received {:pin, "328"}
    assert_received {:queue, "328", ^text, "remote-rework:message-1"}
    assert_received {:state, "328", "rework"}
  end

  test "rework follows ownership back to an earlier gateway without duplicating its queued reason", ctx do
    source = Module.concat(__MODULE__, TransferSource)
    target = Module.concat(__MODULE__, TransferTarget)
    {:ok, source_pid} = Orchestrator.start_link(name: source, initial_poll?: false)
    Application.put_env(:aiur, :pending_operator_messages_store_path, ctx.target_path)
    {:ok, target_pid} = Orchestrator.start_link(name: target, initial_poll?: false)
    Application.put_env(:aiur, :pending_operator_messages_store_path, ctx.source_path)
    payload = %{kind: :text, body: "fix the board", actor: "rework", message_id: "intent-328", persist_across_restart?: true}
    assert {:ok, _} = Orchestrator.send_operator_message(source, ExternalRework.target("328"), payload)
    other = %{gateway_id: String.duplicate("c", 26), gateway_label: "cloud", daemon_key: "cloud-daemon", actor: %{kind: "daemon", id: "cloud-daemon"}, reason: "dispatch"}
    peers = %{"pc" => %{"gateway_id" => ctx.owner.gateway_id, "instance_key" => ctx.owner.daemon_key}, "cloud" => %{"gateway_id" => other.gateway_id, "instance_key" => other.daemon_key}}
    parent = self()
    read = fn repo, ticket, _ -> GitHubRef.read(repo, ticket, ctx.github) end

    send_target = fn ticket, text, opts ->
      Application.put_env(:aiur, :pending_operator_messages_store_path, ctx.target_path)
      result = Orchestrator.send_operator_message(target, ticket, %{kind: :text, body: text, actor: opts[:actor], message_id: opts[:message_id], persist_across_restart?: true})
      Application.put_env(:aiur, :pending_operator_messages_store_path, ctx.source_path)
      result
    end

    control = fn peer, expression ->
      assert {:ok, %{args: [options]}} = ControlCall.parse(expression, remote: true)
      send(parent, {:delivery, peer["gateway_id"], options[:epoch], options[:key], options[:message_key]})

      if peer["gateway_id"] == ctx.owner.gateway_id do
        options =
          options ++
            [
              repo: "o/r",
              now: ctx.now,
              ownership_enabled: true,
              identity: {ctx.owner.gateway_id, ctx.owner.daemon_key},
              read_fun: read,
              send_fun: send_target,
              pin_fun: fn _ -> :ok end,
              state_fun: fn _, _, _ -> :ok end
            ]

        assert {:ok, _} = RemoteRework.receive_message(options)
      end

      :ok
    end

    list = fn repo, prefix, _ -> GitHubRef.list_owned(repo, prefix, ctx.github) end

    opts = [
      server: source,
      now: ctx.now,
      identity: %{gateway_id: String.duplicate("a", 26)},
      daemon_key: "source-daemon",
      registry_fun: fn -> {:ok, %{instances: peers, last_error: nil}} end,
      control_fun: control,
      list_owned_fun: list
    ]

    assert :ok = Refresh.run("o/r", opts)
    assert_received {:delivery, _, 1, first_key, message_key}
    assert {:ok, observed} = GitHubRef.read("o/r", "328", ctx.github)
    assert {:won, %{epoch: 2}} = GitHubRef.transfer("o/r", "328", observed, other, ctx.github)
    assert :ok = Refresh.run("o/r", opts)
    assert_received {:delivery, _, 2, _, ^message_key}
    assert {:ok, observed} = GitHubRef.read("o/r", "328", ctx.github)
    assert {:won, %{epoch: 3}} = GitHubRef.transfer("o/r", "328", observed, ctx.owner, ctx.github)
    assert :ok = Refresh.run("o/r", opts)
    assert_received {:delivery, _, 3, last_key, ^message_key}
    refute first_key == last_key
    assert [_] = target |> :sys.get_state() |> Map.fetch!(:queue_store) |> AgentQueueStore.list_pending("328")
    assert {:ok, %{"328" => []}} = ExternalRework.pending(source, [{"328", 3}])
    GenServer.stop(source_pid)
    GenServer.stop(target_pid)
  end

  test "expired ownership recovers and promotes rework even when the source queue is full", ctx do
    recover_full_queue(ctx, %{gateway_id: String.duplicate("a", 26), gateway_label: "source"}, "source-daemon", false)
  end

  test "an expired same-daemon claim recovers an acknowledged but unconsumed rework", ctx do
    recover_full_queue(ctx, %{gateway_id: ctx.owner.gateway_id, gateway_label: ctx.owner.gateway_label}, ctx.owner.daemon_key, true)
  end

  defp recover_full_queue(ctx, identity, daemon_key, acknowledged?) do
    source = Module.concat(__MODULE__, FullSource)
    {:ok, pid} = Orchestrator.start_link(name: source, initial_poll?: false)

    store =
      Enum.reduce(1..PendingStore.capacity(), AgentQueueStore.new(), fn n, store ->
        ticket = if n == 1, do: "328", else: Integer.to_string(1_000 + n)
        attrs = Aiur.AgentQueue.operator_message(ExternalRework.target(ticket), "fix #{ticket}", actor: "rework", persist_across_restart?: true) |> Map.put(:message_id, "source-#{n}")
        {:ok, store, _, :accepted} = AgentQueueStore.enqueue_idempotent(store, attrs)
        store
      end)

    store =
      if acknowledged? do
        item = AgentQueueStore.get(store, 1)
        Items.put_item(store, %{item | delivery: Map.put(item.delivery, :external_rework_ack_epoch, ctx.record.epoch)})
      else
        store
      end

    assert :ok = PendingStore.save(store)
    :sys.replace_state(source, &%{&1 | queue_store: store, globally_paused: true})
    later = DateTime.add(ctx.now, 31, :minute)
    github = Keyword.put(ctx.github, :now, later)
    list = fn repo, prefix, _ -> GitHubRef.list_owned(repo, prefix, github) end

    opts =
      [
        server: source,
        identity: identity,
        daemon_key: daemon_key,
        registry_fun: fn -> {:error, :unavailable} end,
        state_fun: fn "328", "rework", _ -> :ok end,
        list_owned_fun: list,
        placement_fun: fn _, _ -> :unchanged end
      ] ++ github

    assert :ok = Refresh.run("o/r", Keyword.put(opts, :placement_fun, fn _, _ -> {:hold, :requirements_not_met} end))
    assert {:ok, %{record: %{epoch: 1}}} = GitHubRef.read("o/r", "328", github)
    assert :ok = Refresh.run("o/r", opts)
    assert {:ok, %{record: %{gateway_label: label, epoch: 2, reason: "reclaim"}}} = GitHubRef.read("o/r", "328", github)
    assert label == identity.gateway_label
    assert {:ok, %{"328" => []}} = ExternalRework.pending(source, [{"328", 2}])
    queue = :sys.get_state(source).queue_store
    assert [%{body: %{text: "fix 328"}}] = AgentQueueStore.list_pending(queue, "328")
    assert PendingStore.active_count(queue) == PendingStore.capacity()
    assert :sys.get_state(source).globally_paused
    GenServer.stop(pid)
  end

  defp restore(key, nil), do: Application.delete_env(:aiur, key)
  defp restore(key, value), do: Application.put_env(:aiur, key, value)
end
