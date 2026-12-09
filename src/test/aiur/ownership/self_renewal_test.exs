defmodule Aiur.Ownership.SelfRenewalTest do
  @moduledoc "One owner, the real ref adapter and fence, across several renewals (#8799)."
  use ExUnit.Case, async: true

  alias Aiur.Ownership
  alias Aiur.Ownership.{CLI, Fence, GitHubRef, LeaseGate, Record, WaitingLabel}
  alias Aiur.TestSupport.OwnershipGitStub, as: Stub

  @t0 ~U[2026-12-08 19:07:10Z]
  @pc %{gateway_id: String.duplicate("a", 26), gateway_label: "orangekid", daemon_key: "pc"}

  setup do
    {:ok, agent} = Stub.start()
    github = [request_fun: Stub.request_fun(agent), token: "t"]
    read = fn repo, ticket, _ -> GitHubRef.read(repo, ticket, github) end
    test = self()
    {:ok, fence} = Fence.start_link(name: nil, renew_interval_ms: nil, read_fun: read, notify: fn id, epoch -> send(test, {:moved, id, epoch}) end)
    claimant = Map.merge(@pc, %{actor: %{kind: "daemon", id: "pc"}, reason: "dispatch"})
    {:won, record} = GitHubRef.claim("o/r", "8041", claimant, [now: @t0] ++ github)
    issue = %{identifier: "8041", labels: []}
    :ok = Fence.register(issue, record, fence)
    {:ok, agent: agent, github: github, read: read, fence: fence, issue: issue}
  end

  defp heartbeat(ctx, now) do
    LeaseGate.heartbeat(ctx.issue,
      now: now,
      lease_registered_fun: &Fence.registered(&1, ctx.fence),
      lease_register_fun: &Fence.renewed(&1, &2, ctx.fence),
      lease_fence_fun: &Fence.check(&1, server: ctx.fence, now: now),
      ownership_read_fun: ctx.read,
      ownership_heartbeat_fun: fn repo, ticket, observed, opts -> GitHubRef.heartbeat(repo, ticket, observed, opts ++ ctx.github) end
    )
  end

  test "a single owner renewing across three half-lives keeps its epoch and its agent", ctx do
    for {minutes, check_ms} <- [{15, 0}, {30, 60_000}, {45, 120_000}] do
      now = DateTime.add(@t0, minutes, :minute)

      assert {:renewed, %Record{epoch: 1} = renewed} = heartbeat(ctx, now)
      assert renewed.lease_expires_at == now |> DateTime.add(30, :minute) |> DateTime.to_iso8601()
      assert {:ok, %{epoch: 1}} = Fence.check("8041", server: ctx.fence, now: now, now_ms: check_ms)
    end

    refute_received {:moved, _, _}
  end

  test "`ticket owner` shows the lease the claim wrote and its latest heartbeat", ctx do
    now = DateTime.add(@t0, 15, :minute)
    {:renewed, _} = heartbeat(ctx, now)

    output =
      ExUnit.CaptureIO.capture_io(fn ->
        assert 0 ==
                 CLI.owner(
                   ticket: "8041",
                   repo: "o/r",
                   now: now,
                   read_fun: fn repo, ticket -> ctx.read.(repo, ticket, []) end,
                   liveness_fun: fn _ -> %{status: :online, source: :self, age_ms: nil} end
                 )
      end)

    assert output =~ "#8041 owned by orangekid"
    assert output =~ "lease: live, expires 2026-12-08T19:52:10Z (heartbeat 2026-12-08T19:22:10Z)"
  end

  test "a read retries a transient GraphQL error and gives up after three", ctx do
    test = self()
    failing = :counters.new(1, [])

    flaky = fn limit ->
      fn request ->
        :counters.add(failing, 1, 1)

        if :counters.get(failing, 1) <= limit,
          do: {:ok, %{status: 200, body: %{"errors" => [%{"message" => "Something went wrong"}]}}},
          else: ctx.github[:request_fun].(request)
      end
    end

    opts = &[request_fun: flaky.(&1), token: "t", sleep_fun: fn ms -> send(test, {:slept, ms}) end]

    assert {:ok, %{record: %Record{epoch: 1}}} = GitHubRef.read("o/r", "8041", opts.(2))
    assert_received {:slept, 250}
    assert_received {:slept, 1000}

    :counters.put(failing, 1, 0)
    assert {:unknown, {:rest_fallback_failed, {:graphql, "Something went wrong"}, _}} = GitHubRef.read("o/r", "8041", opts.(99))
    # Three GraphQL attempts, then the REST fallback stops at its first failed request (#8822).
    assert :counters.get(failing, 1) == 4
  end

  test "a read does not retry a rate or permission error" do
    test = self()

    request = fn _ ->
      send(test, :requested)
      {:ok, %{status: 200, body: %{"errors" => [%{"type" => "FORBIDDEN", "message" => "Resource not accessible"}]}}}
    end

    assert {:unknown, _} = GitHubRef.read("o/r", "8041", request_fun: request, token: "t", sleep_fun: fn _ -> :ok end)
    assert_received :requested
    refute_received :requested
  end

  test "the fence reads once, so a retry never blocks other tickets' registrations", ctx do
    test = self()

    read = fn repo, ticket, opts ->
      send(test, {:fence_read, opts})
      ctx.read.(repo, ticket, opts)
    end

    {:ok, fence} = Fence.start_link(name: nil, renew_interval_ms: nil, read_fun: read)
    {:ok, record} = Fence.registered("8041", ctx.fence)
    :ok = Fence.register(ctx.issue, record, fence)

    assert {:ok, _} = Fence.check("8041", server: fence, now: @t0)
    assert_received {:fence_read, [max_attempts: 1]}
  end

  test "redispatching an owned ticket reuses the record instead of failing to create it", ctx do
    issue = %Aiur.Issue{id: "n", identifier: "8041", title: "t", state: "in-progress", labels: ["gateway:orangekid"]}

    assert {:ok, %Record{epoch: 1}} =
             Ownership.ensure_owned(
               %{issue | tracker_identity: %Aiur.TrackerIdentity{status: :joinable, kind: :github, owner: "o", repository: "r", provider_id: "n", identifier: "8041", reason: nil}},
               ownership_enabled: true,
               ownership_self: @pc,
               ownership_read_fun: ctx.read,
               now: @t0,
               waiting_pass: false,
               legacy_owner_fun: fn _ -> nil end
             )
  end

  test "the waiting label pass handles a ticket with no owner or an unreadable ref" do
    test = self()
    issue = %{identifier: "8041", labels: []}
    opts = [peer_fun: fn _ -> flunk("no owner, no peer lookup") end, write_fun: fn _, _, _ -> send(test, :wrote) end]

    # The pass rescues its own crash, so the log is the only evidence of one.
    log =
      ExUnit.CaptureLog.capture_log(fn ->
        for ref <- [:unowned, {:unreadable, :timeout}] do
          assert :ok = WaitingLabel.run(issue, "o/r", "8041", ref, @pc.gateway_id, opts)
        end
      end)

    refute log =~ "waiting label pass failed for #8041"
    refute_received :wrote
  end
end
