defmodule Aiur.Ownership.ViewTest do
  use ExUnit.Case, async: false

  alias Aiur.{Issue, Ownership, TrackerIdentity}
  alias Aiur.Orchestrator.{StartupClaimReconciler, State}
  alias Aiur.Ownership.{Record, View}
  alias Aiur.Ownership.View.Refresh

  @repo "owner/repo"
  @gateway String.duplicate("a", 26)

  setup do
    start_supervised!(View)
    :ok
  end

  test "expired snapshots give unknown for both listed and missing tickets" do
    now = DateTime.utc_now()
    stale = DateTime.add(now, -Aiur.PollCadence.stale_after_ms(3, class: :dispatch) - 1, :millisecond)

    assert :ok = View.replace_all(@repo, [{"1", record("1")}], stale)
    assert View.lookup("owner/repo#1") == :unknown
    assert View.lookup("owner/repo#9") == :unknown

    assert :ok = View.put("owner/repo#1", record("1"), now)
    assert View.lookup("owner/repo#1") == :unknown

    assert :ok = View.replace_all(@repo, [{"1", record("1")}], now)
    assert View.lookup("owner/repo#1") == owner("daemon")
    assert View.lookup("owner/repo#9") == :unowned
  end

  test "refresh publishes a complete listing and fails closed on a listing error" do
    fetch = fn "owner/repo", "refs/aiur/owners/", [] ->
      {:ok,
       [
         {"1", {:ok, %{record: record("1")}}},
         {"2", {:ok, %{record: record("2", daemon: "peer")}}},
         {"3", {:unknown, :malformed}},
         {"4", {:ok, %{record: record("4", state: "released")}}},
         {"5", {:ok, %{record: record("9")}}},
         {"pr-6", {:ok, %{record: record("pr-6")}}}
       ]}
    end

    assert View.lookup("owner/repo#1") == :unknown
    assert :ok = Refresh.run(@repo, list_owned_fun: fetch)
    assert View.lookup("OWNER/REPO#1") == owner("daemon")
    assert View.lookup("owner/repo#2") == owner("peer")
    assert View.lookup("owner/repo#3") == :unknown
    assert View.lookup("owner/repo#4") == :released
    assert View.lookup("owner/repo#5") == :unknown
    assert View.lookup("owner/repo#pr-6") == owner("daemon")
    assert View.lookup("owner/repo#9") == :unowned
    assert View.lookup("owner/other#9") == :unknown

    assert :ok = View.replace_all("owner/other", [], DateTime.utc_now())
    assert :ok = Refresh.run(@repo, list_owned_fun: fn _, _, _ -> {:unknown, :rate_limited} end)
    assert View.lookup("owner/repo#1") == :unknown
    assert View.lookup("owner/repo#9") == :unknown
    assert View.lookup("owner/other#9") == :unowned

    assert :ok = Refresh.run(@repo, list_owned_fun: fn _, _, _ -> {:ok, []} end)
    assert View.lookup("owner/repo#1") == :unowned
  end

  test "a slower listing keeps a newer direct observation and replaces it on the next listing" do
    before_listing = DateTime.add(DateTime.utc_now(), -3, :millisecond)
    during_listing = DateTime.add(before_listing, 2, :millisecond)
    assert :ok = View.put("owner/repo#1", record("1", daemon: "peer"), during_listing)
    assert View.lookup("owner/repo#1") == :unknown

    assert :ok = View.replace_all(@repo, [{"1", record("1")}], before_listing)
    assert View.lookup("owner/repo#1") == owner("peer")

    assert :ok = View.replace_all(@repo, [], DateTime.utc_now())
    assert :ok = View.put("owner/repo#1", record("1"), during_listing)
    assert View.lookup("owner/repo#1") == :unowned
  end

  test "a higher durable epoch beats request timing for overlapping observations" do
    listing_at = DateTime.add(DateTime.utc_now(), -3, :millisecond)
    read_at = DateTime.add(listing_at, 2, :millisecond)
    assert :ok = View.put("owner/repo#1", record("1"), read_at)
    assert :ok = View.replace_all(@repo, [{"1", record("1", epoch: 2, state: "released")}], listing_at)
    assert View.lookup("owner/repo#1") == :released

    assert :ok = View.put("owner/repo#1", record("1"), DateTime.utc_now())
    assert View.lookup("owner/repo#1") == :released
  end

  test "dispatch claims feed won and lost refs into the loaded view" do
    :ok = View.replace_all(@repo, [], DateTime.utc_now())
    own_record = record("1")
    peer_record = record("2", daemon: "peer")

    opts = [
      ownership_enabled: true,
      waiting_pass: false,
      ownership_self: %{gateway_id: @gateway, gateway_label: "gateway", daemon_key: "daemon"},
      ownership_read_fun: fn @repo, _, [] -> {:ok, %{record: nil}} end,
      ownership_label_fun: fn _, _ -> :ok end,
      ownership_claim_fun: fn
        @repo, "1", _, [] -> {:won, own_record}
        @repo, "2", _, [] -> {:lost, peer_record}
      end
    ]

    assert {:ok, ^own_record} = Ownership.ensure_owned(issue("1"), opts)
    assert {:declined, :not_owner, ^peer_record} = Ownership.ensure_owned(issue("2"), opts)
    assert View.lookup("owner/repo#1") == owner("daemon")
    assert View.lookup("owner/repo#2") == owner("peer")
  end

  test "startup reconciliation waits for the first usable ownership snapshot" do
    issue = issue("1")
    parent = self()

    opts = [
      ownership_enabled: true,
      ownership_self: %{gateway_id: @gateway, daemon_key: "daemon"},
      grace_ms: 0,
      blocked_ticket_ids_fun: fn -> {:ok, MapSet.new()} end,
      blocked_by_hydrator: &{:ok, &1},
      open_pr_fetcher: fn _ -> {:ok, nil} end,
      create_comment_fun: fn _, _ -> :ok end,
      emit_alert_fun: fn _, _ -> :ok end,
      update_issue_state_fun: fn "1", "todo", "in-progress" ->
        send(parent, :released)
        :ok
      end
    ]

    {waiting, [^issue]} = StartupClaimReconciler.reconcile(%State{}, [issue], opts)
    refute waiting.startup_claim_reconciliation_complete?
    refute_received :released

    :ok = View.replace_all(@repo, [{"1", record("1", daemon: "peer")}], DateTime.utc_now())
    {foreign, [^issue]} = StartupClaimReconciler.reconcile(waiting, [issue], opts)
    refute_received :released

    :ok = View.replace_all([{"owner/repo#1", record("1")}], DateTime.utc_now())
    {processed, [%Issue{state: "todo"}]} = StartupClaimReconciler.reconcile(foreign, [issue], opts)
    assert processed.startup_claim_reconciliation_complete?
    assert_received :released
  end

  defp issue(ticket) do
    %Issue{
      id: "issue-#{ticket}",
      identifier: ticket,
      title: "Owned ticket",
      state: "in-progress",
      tracker_identity: %TrackerIdentity{version: 1, status: :joinable, kind: :github, owner: "owner", repository: "repo", identifier: ticket}
    }
  end

  defp record(ticket, opts \\ []) do
    epoch = Keyword.get(opts, :epoch, 1)

    {:ok, record} =
      Record.new(%{
        repo: @repo,
        ticket: ticket,
        state: Keyword.get(opts, :state, "owned"),
        gateway_id: @gateway,
        gateway_label: "gateway",
        daemon_key: Keyword.get(opts, :daemon, "daemon"),
        epoch: epoch,
        previous_epoch: epoch - 1,
        actor: %{kind: "daemon", id: "daemon"},
        reason: "dispatch",
        at: DateTime.utc_now() |> DateTime.to_iso8601()
      })

    record
  end

  defp owner(daemon), do: {:owner, %{gateway_id: @gateway, daemon_key: daemon, epoch: 1}}
end
