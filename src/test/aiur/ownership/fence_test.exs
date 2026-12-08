defmodule Aiur.Ownership.FenceTest do
  use ExUnit.Case, async: true

  alias Aiur.Application.Children.Dashboard
  alias Aiur.Ownership.{Fence, FenceCommand, Record}
  alias Aiur.Project
  alias Aiur.Project.Context

  @mine %Record{
    schema: "aiur.ownership/v1",
    repo: "o/r",
    ticket: "42",
    state: "owned",
    gateway_id: "aaaaaaaaaaaaaaaaaaaaaaaaaa",
    gateway_label: "mine",
    daemon_key: "k1",
    epoch: 3,
    previous_epoch: 2,
    actor: %{kind: "daemon", id: "k1"},
    reason: "dispatch",
    at: "2026-11-08T00:00:00Z"
  }

  # The stub serves `ref` (an Agent holding the current record or an error) and counts reads.
  defp start_fence(ref) do
    {:ok, counter} = Agent.start_link(fn -> 0 end)

    read = fn "o/r", "42", _opts ->
      Agent.update(counter, &(&1 + 1))

      case Agent.get(ref, & &1) do
        {:error, why} -> {:unknown, why}
        record -> {:ok, %{record: record, oid: "x", repository_id: "r"}}
      end
    end

    test_pid = self()
    notify = fn id, epoch -> send(test_pid, {:ownership_moved, id, epoch}) end
    {:ok, fence} = Fence.start_link(name: nil, read_fun: read, notify: notify)
    :ok = Fence.register(%{identifier: "42"}, @mine, fence)
    {fence, counter}
  end

  defp check(fence, now), do: Fence.check("42", server: fence, now_ms: now)

  test "an agent started at epoch 3 is moved once the ref is at epoch 4" do
    {:ok, ref} = Agent.start_link(fn -> %{@mine | epoch: 4} end)
    {fence, _} = start_fence(ref)
    assert {:moved, %{epoch: 4, owner: "mine", state: "owned"}} = check(fence, 0)
  end

  test "an unchanged owner passes, a different daemon or a release does not" do
    {:ok, ref} = Agent.start_link(fn -> @mine end)
    {fence, _} = start_fence(ref)
    assert {:ok, %{epoch: 3}} = check(fence, 0)

    Agent.update(ref, fn _ -> %{@mine | daemon_key: "k2"} end)
    assert {:moved, _} = check(fence, 30_001)

    Agent.update(ref, fn _ -> %{@mine | state: "released", epoch: 5} end)
    assert {:moved, %{owner: "-", epoch: 5, state: "released"}} = check(fence, 60_003)
  end

  test "a read is reused for 30 s and refreshed after" do
    {:ok, ref} = Agent.start_link(fn -> @mine end)
    {fence, counter} = start_fence(ref)
    assert {:ok, _} = check(fence, 1_000)
    Agent.update(ref, fn _ -> %{@mine | epoch: 4} end)
    assert {:ok, _} = check(fence, 31_000)
    assert Agent.get(counter, & &1) == 1
    assert {:moved, %{epoch: 4}} = check(fence, 31_001)
    assert Agent.get(counter, & &1) == 2
  end

  test "a failed read fails closed and is not cached" do
    {:ok, ref} = Agent.start_link(fn -> {:error, :timeout} end)
    {fence, counter} = start_fence(ref)
    assert {:unknown, {:read_failed, :timeout}} = check(fence, 0)
    Agent.update(ref, fn _ -> @mine end)
    assert {:ok, _} = check(fence, 1)
    assert Agent.get(counter, & &1) == 2
  end

  test "an unregistered workspace is unknown" do
    {:ok, ref} = Agent.start_link(fn -> @mine end)
    {fence, _} = start_fence(ref)
    assert {:unknown, :no_registration} = Fence.check("43", server: fence)
  end

  test "a moved ref notifies the orchestrator once per ticket and epoch" do
    {:ok, ref} = Agent.start_link(fn -> %{@mine | epoch: 4} end)
    {fence, _} = start_fence(ref)
    assert {:moved, _} = check(fence, 0)
    assert {:moved, _} = check(fence, 1)
    assert_received {:ownership_moved, "42", 3}
    refute_received {:ownership_moved, _, _}
  end

  test "an unchanged owner does not notify" do
    {:ok, ref} = Agent.start_link(fn -> @mine end)
    {fence, _} = start_fence(ref)
    assert {:ok, _} = check(fence, 0)
    refute_received {:ownership_moved, _, _}
  end

  test "a finished run's workspace answers no_registration" do
    {:ok, ref} = Agent.start_link(fn -> @mine end)
    {fence, _} = start_fence(ref)
    assert {:ok, _} = check(fence, 0)
    Fence.unregister("42", fence)
    assert {:unknown, :no_registration} = check(fence, 1)
  end

  describe "lease (#8625)" do
    @leased Map.merge(@mine, %{heartbeat_at: "2026-11-08T00:00:00Z", lease_expires_at: "2026-11-08T00:30:00Z"})

    defp check_at(fence, now_ms, utc), do: Fence.check("42", server: fence, now_ms: now_ms, now: utc)

    test "a run whose renewals keep failing stops two minutes before its lease expires" do
      {:ok, ref} = Agent.start_link(fn -> @leased end)
      {fence, _} = start_fence(ref)

      assert {:ok, _} = check_at(fence, 0, ~U[2026-11-08 00:27:59Z])
      assert {:moved, %{owner: "mine", epoch: 3, state: "lease_expiring"}} = check_at(fence, 1, ~U[2026-11-08 00:28:00Z])
      assert_received {:ownership_moved, "42", 3}
    end

    test "a renewed lease registered by the heartbeat keeps the run" do
      {:ok, ref} = Agent.start_link(fn -> @leased end)
      {fence, _} = start_fence(ref)
      assert {:ok, _} = check_at(fence, 0, ~U[2026-11-08 00:20:00Z])

      renewed = %{@leased | heartbeat_at: "2026-11-08T00:20:00Z", lease_expires_at: "2026-11-08T00:50:00Z"}
      Agent.update(ref, fn _ -> renewed end)
      :ok = Fence.renewed(%{identifier: "42"}, renewed, fence)
      assert {:ok, ^renewed} = Fence.registered("42", fence)
      assert {:ok, _} = check_at(fence, 1, ~U[2026-11-08 00:29:00Z])
    end

    test "a heartbeat finishing after the run ended, or for another epoch, registers nothing" do
      {:ok, ref} = Agent.start_link(fn -> @leased end)
      {fence, _} = start_fence(ref)
      :ok = Fence.register(%{identifier: "42"}, @leased, fence)
      :ok = Fence.renewed(%{identifier: "42"}, %{@leased | epoch: 4}, fence)
      assert {:ok, @leased} = Fence.registered("42", fence)

      Fence.unregister("42", fence)
      :ok = Fence.renewed(%{identifier: "42"}, @leased, fence)
      assert Fence.registered("42", fence) == :error
    end

    test "a run redispatched at the same epoch is stopped again when its lease expires again" do
      test_pid = self()
      notify = fn id, epoch -> send(test_pid, {:ownership_moved, id, epoch}) end
      clock = fn -> ~U[2026-11-08 00:29:00Z] end

      {:ok, fence} =
        Fence.start_link(name: nil, read_fun: fn _, _, _ -> {:unknown, :unreachable} end, notify: notify, clock: clock, renew_interval_ms: 10, renew_fun: fn _ -> :ok end)

      :ok = Fence.register(%{identifier: "42"}, @leased, fence)
      assert_receive {:ownership_moved, "42", 3}, 1_000
      refute_receive {:ownership_moved, "42", 3}, 50

      Fence.unregister("42", fence)
      :ok = Fence.register(%{identifier: "42"}, @leased, fence)
      assert_receive {:ownership_moved, "42", 3}, 1_000
    end

    test "the timer stops a run whose lease is expiring without any GitHub read or guard call" do
      test_pid = self()
      read = fn _, _, _ -> send(test_pid, :read) && {:unknown, :unreachable} end
      notify = fn id, epoch, project -> send(test_pid, {:ownership_moved, id, epoch, project}) end
      clock = fn -> ~U[2026-11-08 00:28:30Z] end

      {:ok, fence} =
        Fence.start_link(name: nil, read_fun: read, notify: notify, clock: clock, renew_interval_ms: 10, renew_fun: &send(test_pid, {:renew, &1}))

      Context.put(%Project{id: "Acme/Games", repo: "acme/games", config_path: "/c", state_root: "/s"})
      :ok = Fence.register(%{identifier: "42"}, @leased, fence)
      :ok = Fence.register(%{identifier: "43"}, %{@leased | lease_expires_at: "2026-11-08T00:45:00Z"}, fence)
      Context.delete()

      assert_receive {:ownership_moved, "42", 3, "Acme/Games"}, 1_000
      assert_receive {:renew, "43"}, 1_000
      refute_receive {:ownership_moved, "42", _, _}, 50
      refute_received {:renew, "42"}
      refute_received :read
    end

    test "a pre-lease record never self-fences" do
      {:ok, ref} = Agent.start_link(fn -> @mine end)
      {fence, _} = start_fence(ref)
      assert {:ok, _} = check_at(fence, 0, ~U[2027-01-01 00:00:00Z])
    end

    test "renews every registered run's lease on its own timer, without tracker polling" do
      test_pid = self()
      read = fn _, _, _ -> {:ok, %{record: @leased}} end
      renew = fn id -> send(test_pid, {:renew, id}) end
      {:ok, fence} = Fence.start_link(name: nil, read_fun: read, notify: fn _, _ -> :ok end, clock: fn -> ~U[2026-11-08 00:05:00Z] end, renew_interval_ms: 10, renew_fun: renew)
      :ok = Fence.register(%{identifier: "42"}, @leased, fence)
      :ok = Fence.register(%{identifier: "43"}, @leased, fence)

      assert_receive {:renew, "42"}, 1_000
      assert_receive {:renew, "43"}, 1_000
      Fence.unregister("43", fence)
      _ = :sys.get_state(fence)
      # Renewal tasks started before the unregister may still report; wait them out, then sample.
      _ = renewals_within(50)
      sampled = renewals_within(100)
      assert "42" in sampled
      refute "43" in sampled
    end
  end

  defp renewals_within(ms) do
    deadline = System.monotonic_time(:millisecond) + ms
    collect_renewals(deadline, [])
  end

  defp collect_renewals(deadline, acc) do
    left = max(deadline - System.monotonic_time(:millisecond), 0)

    receive do
      {:renew, id} -> collect_renewals(deadline, [id | acc])
    after
      left -> acc
    end
  end

  test "command output separates moved from unknown from a bad request" do
    {:ok, ref} = Agent.start_link(fn -> %{@mine | epoch: 4} end)
    {fence, _} = start_fence(ref)
    args = ["fence", "--workspace", "/w/42", "--action", "push"]
    assert {:ok, "moved owner=mine epoch=4 state=owned\n"} = FenceCommand.execute(args, server: fence)
    assert {:ok, "unknown no_registration\n"} = FenceCommand.execute(["fence", "--workspace", "/w/7", "--action", "push"], server: fence)
    assert {:error, :invalid_request} = FenceCommand.execute(["fence", "--workspace", "/w/42", "--action", "rm"], server: fence)
  end

  test "the fence and its socket start with ownership off, so a reload to github needs no restart" do
    refute Aiur.Ownership.enabled?()
    ids = false |> Dashboard.final_children([]) |> Enum.map(&Supervisor.child_spec(&1, []).id)

    assert Fence in ids
    assert Aiur.Ownership.FenceSocket in ids
  end

  @tag :tmp_dir
  test "the socket refuses nothing while the claim's own project has ownership off", %{tmp_dir: dir} do
    {:ok, ref} = Agent.start_link(fn -> %{@mine | epoch: 4} end)
    {fence, _} = start_fence(ref)
    args = ["fence", "--workspace", "/w/42", "--action", "push"]

    assert {:ok, "ok off\n"} = FenceCommand.serve(args, server: fence)
    assert {:ok, "unknown no_registration\n"} = FenceCommand.serve(["fence", "--workspace", "/w/7", "--action", "push"], server: fence)
    assert {:error, :invalid_request} = FenceCommand.serve(["fence"], server: fence)

    # A project on `github` stays fenced although the daemon's own config says `off`.
    config = Path.join(dir, "config")
    File.write!(config, "instance:\n  ownership: github\n")
    project = %Project{id: "Acme/Games", repo: "acme/games", config_path: config, state_root: dir}
    Context.with_project(project, fn -> :ok = Fence.register(%{identifier: "42"}, @mine, fence) end)

    assert {:ok, "moved " <> _} = FenceCommand.serve(args, server: fence, project_fun: fn "Acme/Games" -> project end)
    assert {:ok, "moved " <> _} = FenceCommand.serve(args, server: fence, project_fun: fn _ -> nil end)
  end
end
