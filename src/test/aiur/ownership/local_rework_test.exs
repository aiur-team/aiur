defmodule Aiur.Ownership.LocalReworkTest do
  use Aiur.TestSupport, async: false

  import ExUnit.CaptureIO

  alias Aiur.AgentControlCLI.Rework
  alias Aiur.{AgentQueueStore, Issue, Orchestrator}
  alias Aiur.ControlCall.ReplayStore
  alias Aiur.Orchestrator.OperatorMessages.{ExternalRework, PendingStore}
  alias Aiur.Ownership.{GitHubRef, RemoteRework, ReworkForwarder, ReworkRoute, ReworkWake}
  alias Aiur.TestSupport.OwnershipGitStub, as: Stub

  setup do
    root = Aiur.TestSupport.tmp_root!("local-owned-rework")
    previous = Application.get_env(:aiur, :pending_operator_messages_store_path)
    previous_replay = Application.get_env(:aiur, :control_replay_state_dir)
    Application.put_env(:aiur, :pending_operator_messages_store_path, Path.join(root, "pending.json"))
    Application.put_env(:aiur, :control_replay_state_dir, Path.join(root, "replay"))
    ReplayStore.reload()

    on_exit(fn ->
      if previous, do: Application.put_env(:aiur, :pending_operator_messages_store_path, previous), else: Application.delete_env(:aiur, :pending_operator_messages_store_path)
      if previous_replay, do: Application.put_env(:aiur, :control_replay_state_dir, previous_replay), else: Application.delete_env(:aiur, :control_replay_state_dir)
      ReplayStore.reload()
      Aiur.TestCleanup.rm_rf!(root)
    end)

    {:ok, git} = Stub.start()
    now = DateTime.utc_now() |> DateTime.truncate(:second)
    github = [request_fun: Stub.request_fun(git), token: "test", now: now, sleep_fun: fn _ -> :ok end]
    owner = %{gateway_id: String.duplicate("a", 26), gateway_label: "pc", daemon_key: "pc", actor: %{kind: "daemon", id: "pc"}, reason: "dispatch"}
    assert {:won, record} = GitHubRef.claim("o/r", "328", owner, github)
    name = Module.concat(__MODULE__, Orchestrator)
    {:ok, pid} = Orchestrator.start_link(name: name, initial_poll?: false)
    issue = %Issue{id: "328", identifier: "328", state: "in-progress", selected_backend: "codex"}
    entry = %{identifier: "328", issue: issue, pid: self(), control: %{status: :working, can_interrupt: true, safe_checkpoints: true, immediate_delivery: false}}
    :sys.replace_state(name, &%{&1 | globally_paused: true, running: %{"328" => entry}})
    read = fn repo, ticket, _ -> GitHubRef.read(repo, ticket, github) end
    parent = self()

    resume = fn ticket ->
      send(parent, {:resume, ticket})
      {:error, :globally_paused}
    end

    opts = [server: name, identity: owner, daemon_key: owner.daemon_key, now: now, read_fun: read, resume_fun: resume, deferred_fun: fn ticket -> send(parent, {:deferred, ticket}) end]
    %{name: name, pid: pid, record: record, owner: owner, github: github, opts: opts, read: read}
  end

  test "local owned rework persists the receipt and fences the paused worker before success", ctx do
    state = fn "328", "rework", _ ->
      current = :sys.get_state(ctx.name)
      assert [%{id: id, body: %{text: text}}] = AgentQueueStore.list_pending(current.queue_store, "328")
      assert text =~ "fix the board"
      assert %{issue: %{state: "rework"}, lifecycle_fence: %{pending_item_ids: ids}} = current.running["328"]
      assert MapSet.member?(ids, id)
      assert [%{delivery: %{external_rework_prepared_epoch: 1}}] = PendingStore.load() |> AgentQueueStore.list_pending(ExternalRework.target("328"))
      :ok
    end

    route_opts = [ownership_enabled: true, repo: "o/r", identity: {ctx.owner.gateway_id, ctx.owner.daemon_key}, read_fun: ctx.read, now: ctx.opts[:now]]
    local = fn record, text, message_id -> ReworkForwarder.local_rework(record, text, message_id, Keyword.put(ctx.opts, :state_fun, state)) end
    output = capture_io(fn -> Rework.rework("328", "fix the board", identifier: & &1, owner: &ReworkRoute.owner(&1, route_opts), managed_local: local) end)

    assert output =~ "rework queued for owning host pc"
    assert output =~ "__AIUR_CONTROL_EXIT__:0"
    assert_received {:resume, "328"}
    assert_received {:deferred, "328"}
    assert {:ok, %{"328" => [%{ack_epoch: 1}]}} = ExternalRework.pending(ctx.name, [{"328", 0}])
    assert :sys.get_state(ctx.name).globally_paused
    GenServer.stop(ctx.pid)
  end

  test "an ownership transfer during the local state write leaves the receipt uncertain", ctx do
    parent = self()
    other = %{gateway_id: String.duplicate("b", 26), gateway_label: "cloud", daemon_key: "cloud", actor: %{kind: "daemon", id: "cloud"}, reason: "dispatch"}

    state = fn "328", "rework", _ ->
      assert {:ok, observed} = GitHubRef.read("o/r", "328", ctx.github)
      assert {:won, %{epoch: 2}} = GitHubRef.transfer("o/r", "328", observed, other, ctx.github)
      :ok
    end

    opts = ctx.opts ++ [state_fun: state, uncertain_fun: fn repo, ticket, epoch, id -> send(parent, {:uncertain, repo, ticket, epoch, id}) end]
    assert {:error, {:delivery_uncertain, id, :not_owner}} = ReworkForwarder.local_rework(ctx.record, "fix once", "intent-1", opts)
    assert_received {:uncertain, "o/r", "328", 1, ^id}
    refute_received {:resume, "328"}
    assert {:ok, %{"328" => [%{id: ^id, prepared_epoch: 1, ack_epoch: nil}]}} = ExternalRework.pending(ctx.name, [{"328", 0}])
    assert [%{body: %{text: "fix once"}}] = AgentQueueStore.list_pending(:sys.get_state(ctx.name).queue_store, "328")
    GenServer.stop(ctx.pid)
  end

  test "rework requests an individual worker resume when dispatch is available", ctx do
    parent = self()

    :sys.replace_state(ctx.name, fn state ->
      state = %{state | globally_paused: false}
      put_in(state.running["328"].control.status, :paused)
    end)

    opts = ctx.opts |> Keyword.put(:state_fun, fn _, _, _ -> :ok end) |> Keyword.put(:resume_fun, fn ticket -> send(parent, {:resumed, ticket}) && {:ok, :resumed} end)

    assert {:ok, _id} = ReworkForwarder.local_rework(ctx.record, "fix once", "intent-resume", opts)
    assert_received {:resumed, "328"}
    refute_received {:deferred, "328"}
    GenServer.stop(ctx.pid)
  end

  test "paused dispatch raises a separate actionable attention for each ticket", ctx do
    parent = self()
    emit = fn topic, opts -> send(parent, {topic, opts[:message], opts[:needs_attention]}) && :ok end
    opts = [repo: "o/r", resume_fun: fn _ -> {:error, :globally_paused} end, emit_fun: emit]
    assert :ok = ReworkWake.resume("328", opts)
    assert :ok = ReworkWake.resume("329", opts)
    assert_received {first, message, true}
    assert_received {second, _, true}
    refute first == second
    assert message =~ "resume this ticket"
    GenServer.stop(ctx.pid)
  end

  test "a stale owner listing cannot promote rework to the old local owner", ctx do
    assert {:ok, observed} = GitHubRef.read("o/r", "328", ctx.github)
    payload = %{kind: :text, body: "fix once", actor: "rework", message_id: "intent-2", persist_across_restart?: true}
    assert {:ok, id} = Orchestrator.send_operator_message(ctx.name, ExternalRework.target("328"), payload)
    other = %{gateway_id: String.duplicate("b", 26), gateway_label: "cloud", daemon_key: "cloud", actor: %{kind: "daemon", id: "cloud"}, reason: "dispatch"}
    assert {:won, %{epoch: 2}} = GitHubRef.transfer("o/r", "328", observed, other, ctx.github)
    parent = self()

    opts =
      ctx.opts ++
        [registry_fun: fn -> {:error, :unavailable} end, state_fun: fn _, _, _ -> send(parent, :wrong_write) && :ok end, uncertain_fun: fn _, _, _, item -> send(parent, {:uncertain, item}) end]

    assert :ok = ReworkForwarder.run("o/r", [{"328", {:ok, observed}}], opts)
    assert_received {:uncertain, ^id}
    refute_received :wrong_write
    assert [] = AgentQueueStore.list_pending(:sys.get_state(ctx.name).queue_store, "328")
    assert {:ok, %{"328" => [%{id: ^id, prepared_epoch: 1}]}} = ExternalRework.pending(ctx.name, [{"328", 0}])
    GenServer.stop(ctx.pid)
  end

  test "remote delivery does not acknowledge or wake an owner displaced during its state write", ctx do
    parent = self()
    other = %{gateway_id: String.duplicate("b", 26), gateway_label: "cloud", daemon_key: "cloud", actor: %{kind: "daemon", id: "cloud"}, reason: "dispatch"}

    state = fn "328", "rework", _ ->
      assert {:ok, observed} = GitHubRef.read("o/r", "328", ctx.github)
      assert {:won, %{epoch: 2}} = GitHubRef.transfer("o/r", "328", observed, other, ctx.github)
      :ok
    end

    opts = [
      ticket: "328",
      epoch: 1,
      text: "fix once",
      key: "remote-key",
      message_key: "remote-message",
      repo: "o/r",
      now: ctx.opts[:now],
      ownership_enabled: true,
      identity: {ctx.owner.gateway_id, ctx.owner.daemon_key},
      read_fun: ctx.read,
      enqueue_fun: &ExternalRework.enqueue_owner(ctx.name, &1, &2),
      state_fun: state,
      resume_fun: fn _ -> send(parent, :wrong_resume) && {:ok, :resumed} end
    ]

    assert {:error, {:queue_failed, _}} = RemoteRework.receive_message(opts)
    assert {:error, :not_owner} = RemoteRework.receive_message(opts)
    refute_received :wrong_resume
    assert [%{body: %{text: "fix once"}}] = AgentQueueStore.list_pending(:sys.get_state(ctx.name).queue_store, "328")
    GenServer.stop(ctx.pid)
  end
end
