defmodule Aiur.Ownership.GitHubRefTest do
  use ExUnit.Case, async: true

  alias Aiur.GitHub.ReadCache.Policy
  alias Aiur.Instance.LeaderFence
  alias Aiur.Ownership.{GitHubRef, Record}
  alias Aiur.TestSupport.OwnershipGitStub, as: Stub

  @repo "o/r"
  @ref "refs/aiur/owners/12"

  @pc %{gateway_id: String.duplicate("a", 26), gateway_label: "pc", daemon_key: "pc", actor: %{kind: "daemon", id: "pc"}, reason: "dispatch"}
  @nook %{@pc | gateway_id: String.duplicate("b", 26), gateway_label: "nook", daemon_key: "nook"}

  setup do
    {:ok, agent} = Stub.start()
    {:ok, agent: agent, opts: [request_fun: Stub.request_fun(agent), token: "t", now: DateTime.utc_now()]}
  end

  defp writes(agent), do: Enum.count(Stub.log(agent), &(&1.method == :post and &1.url =~ "/git/"))
  defp query_has?(req, text), do: is_map(req[:body]) and String.contains?(to_string(req.body["query"]), text)
  defp updates(agent), do: Enum.count(Stub.log(agent), &query_has?(&1, "updateRefs"))

  test "concurrent claims give exactly one winner and one loser", %{agent: agent, opts: opts} do
    Stub.barrier(agent, 2)

    results =
      [@pc, @nook]
      |> Enum.map(&Task.async(fn -> GitHubRef.claim(@repo, "12", &1, opts) end))
      |> Task.await_many()

    assert [{:lost, loser_view}, {:won, %Record{epoch: 1, previous_epoch: 0} = won}] = Enum.sort_by(results, &elem(&1, 0))
    assert loser_view.gateway_id == won.gateway_id
    assert updates(agent) == 2
    # the loser's create error has no type: it was classified by one re-read after the failed write
    assert Enum.count(Stub.log(agent), &query_has?(&1, "object(expression:")) == 3
    assert Stub.commit(agent, Stub.ref(agent, @ref)).parents == []
  end

  test "a write that applied but timed out is won only because the re-read finds our commit", %{agent: agent, opts: opts} do
    Stub.inject(agent, [:timeout_after])
    assert {:won, %Record{epoch: 1}} = GitHubRef.claim(@repo, "12", @pc, opts)
  end

  test "a timeout before the write applied is unknown, never won", %{agent: agent, opts: opts} do
    Stub.inject(agent, [:timeout_before])
    assert {:unknown, :timeout} = GitHubRef.claim(@repo, "12", @pc, opts)
    assert Stub.ref(agent, @ref) == nil
  end

  test "a 5xx after the write applied is won via the re-read", %{agent: agent, opts: opts} do
    Stub.inject(agent, [{:status_after, 502}])
    assert {:won, _} = GitHubRef.claim(@repo, "12", @pc, opts)
  end

  test "a 422 that did not apply is unknown with the message, never lost", %{agent: agent, opts: opts} do
    Stub.inject(agent, List.duplicate({:status_before, 422, "Validation Failed"}, 3))
    assert {:unknown, {:http, 422, "Validation Failed"}} = GitHubRef.claim(@repo, "12", @pc, opts)
    assert updates(agent) == 3
  end

  test "a 422 that applied is won", %{agent: agent, opts: opts} do
    Stub.inject(agent, [{:status_after, 422}])
    assert {:won, _} = GitHubRef.claim(@repo, "12", @pc, opts)
  end

  test "claim and transfer bump the epoch; a claim of a released ticket continues the epoch", %{agent: agent, opts: opts} do
    {:won, %{epoch: 1}} = GitHubRef.claim(@repo, "12", @pc, opts)
    {:ok, observed} = GitHubRef.read(@repo, "12", opts)
    assert {:won, %Record{epoch: 2, previous_epoch: 1, state: "released", reason: "release"}} = GitHubRef.release(@repo, "12", observed, opts)

    assert {:won, %Record{epoch: 3, previous_epoch: 2, state: "owned", gateway_id: id}} = GitHubRef.claim(@repo, "12", @nook, opts)
    assert id == @nook.gateway_id

    {:ok, observed} = GitHubRef.read(@repo, "12", opts)
    assert {:won, %Record{epoch: 4, previous_epoch: 3, reason: "transfer", daemon_key: "pc"}} = GitHubRef.transfer(@repo, "12", observed, @pc, opts)

    # history is the audit log: every advance has the previous head as its parent
    head = Stub.ref(agent, @ref)
    assert [parent] = Stub.commit(agent, head).parents
    assert Stub.commit(agent, parent).parents != []
  end

  describe "lease (fake clock)" do
    @t0 ~U[2026-12-06 12:00:00Z]
    defp clock(opts, seconds), do: Keyword.put(opts, :now, DateTime.add(@t0, seconds, :second))

    test "a claim grants a lease and a heartbeat renews it at the same epoch", %{opts: opts} do
      assert {:won, %Record{epoch: 1, lease_expires_at: "2026-12-06T12:30:00Z"}} = GitHubRef.claim(@repo, "12", @pc, clock(opts, 0))
      {:ok, observed} = GitHubRef.read(@repo, "12", opts)

      assert {:won, %Record{epoch: 1, previous_epoch: 0, heartbeat_at: "2026-12-06T12:20:00Z", lease_expires_at: "2026-12-06T12:50:00Z"}} =
               GitHubRef.heartbeat(@repo, "12", observed, clock(opts, 1200))

      assert {:ok, %{record: %Record{lease_expires_at: "2026-12-06T12:50:00Z"}}} = GitHubRef.read(@repo, "12", opts)
    end

    test "another machine cannot claim a live lease but reclaims an expired one", %{agent: agent, opts: opts} do
      {:won, _} = GitHubRef.claim(@repo, "12", @pc, clock(opts, 0))
      before = writes(agent)

      assert {:lost, %Record{daemon_key: "pc"}} = GitHubRef.claim(@repo, "12", @nook, clock(opts, 1799))
      assert writes(agent) == before

      assert {:won, %Record{epoch: 2, previous_epoch: 1, reason: "reclaim", daemon_key: "nook", lease_expires_at: "2026-12-06T13:00:00Z"}} =
               GitHubRef.claim(@repo, "12", @nook, clock(opts, 1800))
    end

    test "a stale heartbeat after a reclaim is lost and leaves the new owner", %{opts: opts} do
      {:won, _} = GitHubRef.claim(@repo, "12", @pc, clock(opts, 0))
      {:ok, stale} = GitHubRef.read(@repo, "12", opts)
      {:won, _} = GitHubRef.claim(@repo, "12", @nook, clock(opts, 2000))

      assert {:lost, %Record{daemon_key: "nook"}} = GitHubRef.heartbeat(@repo, "12", stale, clock(opts, 2001))
    end

    test "two machines reclaiming one expired lease at once give exactly one winner", %{agent: agent, opts: opts} do
      {:won, _} = GitHubRef.claim(@repo, "12", %{@pc | daemon_key: "old"}, clock(opts, 0))
      Stub.barrier(agent, 2)

      results =
        [@pc, @nook]
        |> Enum.map(&Task.async(fn -> GitHubRef.claim(@repo, "12", &1, clock(opts, 3600)) end))
        |> Task.await_many()

      assert [{:lost, seen}, {:won, %Record{epoch: 2, reason: "reclaim"} = won}] = Enum.sort_by(results, &elem(&1, 0))
      assert seen.daemon_key == won.daemon_key
      assert {:ok, %{record: ^won}} = GitHubRef.read(@repo, "12", opts)
    end
  end

  test "a stale beforeOid is lost and leaves the ref alone", %{agent: agent, opts: opts} do
    {:won, _} = GitHubRef.claim(@repo, "12", @pc, opts)
    {:ok, stale} = GitHubRef.read(@repo, "12", opts)
    {:won, %{epoch: 2}} = GitHubRef.transfer(@repo, "12", stale, @nook, opts)
    head = Stub.ref(agent, @ref)

    assert {:lost, %Record{epoch: 2}} = GitHubRef.transfer(@repo, "12", stale, @pc, opts)
    assert Stub.ref(agent, @ref) == head
  end

  test "a stale placement cannot overwrite a manual transfer", %{agent: agent, opts: opts} do
    {:ok, empty} = GitHubRef.read(@repo, "12", opts)
    target = %{@nook | reason: "transfer"} |> Map.put(:note, "Automatic placement")
    assert {:won, %Record{note: "Automatic placement", daemon_key: "nook", epoch: 1}} = GitHubRef.place(@repo, "12", empty, target, opts)
    {:ok, automatic} = GitHubRef.read(@repo, "12", opts)
    manual = @pc |> Map.put(:actor, %{kind: "human", id: "operator"}) |> Map.put(:note, "Manual assignment")
    {:won, assigned} = GitHubRef.transfer(@repo, "12", automatic, manual, opts)
    head = Stub.ref(agent, @ref)

    assert {:lost, ^assigned} = GitHubRef.place(@repo, "12", empty, target, opts)
    assert Stub.ref(agent, @ref) == head
  end

  test "claims of an owned ticket write nothing; same gateway but another daemon_key loses", %{agent: agent, opts: opts} do
    {:won, record} = GitHubRef.claim(@repo, "12", @pc, opts)
    writes = writes(agent)

    assert {:lost, %Record{gateway_id: id}} = GitHubRef.claim(@repo, "12", @nook, opts)
    assert id == @pc.gateway_id
    assert {:won, ^record} = GitHubRef.claim(@repo, "12", @pc, opts)
    assert {:lost, %Record{daemon_key: "pc"}} = GitHubRef.claim(@repo, "12", %{@pc | daemon_key: "pc-test"}, opts)
    assert writes(agent) == writes
  end

  test "the stored record carries daemon_key beside gateway_id", %{agent: agent, opts: opts} do
    {:won, _} = GitHubRef.claim(@repo, "12", @pc, opts)
    assert {:ok, %Record{daemon_key: "pc", gateway_id: id}} = agent |> Stub.blob_of(Stub.ref(agent, @ref)) |> Record.decode()
    assert id == @pc.gateway_id
  end

  test "a corrupt record is unknown, never absent, and nothing is written", %{agent: agent, opts: opts} do
    Stub.put_ref(agent, @ref, ~s({"schema":"x"}))

    assert {:unknown, {:undecodable, _}} = GitHubRef.read(@repo, "12", opts)
    assert {:unknown, {:undecodable, _}} = GitHubRef.claim(@repo, "12", @pc, opts)
    assert updates(agent) == 0
  end

  test "an invalid ticket is refused before any request", %{agent: agent, opts: opts} do
    assert {:unknown, {:invalid_ticket, "../x"}} = GitHubRef.claim(@repo, "../x", @pc, opts)
    assert Stub.log(agent) == []
  end

  test "pr-anchored tickets use their own ref name", %{agent: agent, opts: opts} do
    assert {:won, _} = GitHubRef.claim(@repo, "pr-45", @pc, opts)
    assert Stub.ref(agent, "refs/aiur/owners/pr-45")
  end

  test "reads bypass the read cache and every request declares its caller", %{agent: agent, opts: opts} do
    GitHubRef.read(@repo, "12", opts)
    GitHubRef.read(@repo, "12", opts)
    {:won, _} = GitHubRef.claim(@repo, "13", @pc, opts)

    [read | _] = Stub.log(agent)
    assert {:no_cache, _} = Policy.classify(read)
    assert Enum.all?(Stub.log(agent), &(&1.caller in ["ownership_ref_read", "ownership_ref_write"]))
    refute LeaderFence.repo_global_write?(%{method: :post, caller: "ownership_ref_write"})
  end

  test "one successful claim of an absent ticket is one read, three objects and one updateRefs", %{agent: agent, opts: opts} do
    {:won, _} = GitHubRef.claim(@repo, "12", @pc, opts)
    assert Stub.log(agent) |> Enum.count() == 1 + 3 + 1
    assert writes(agent) == 3
    assert updates(agent) == 1
  end

  describe "retry of an update that did not apply" do
    test "an untyped GraphQL error retries the same update and wins", %{agent: agent, opts: opts} do
      Stub.inject(agent, [{:graphql_before, "Something went wrong"}])
      test = self()
      opts = Keyword.put(opts, :sleep_fun, &send(test, {:slept, &1}))

      assert {:won, %Record{epoch: 1}} = GitHubRef.claim(@repo, "12", @pc, opts)
      assert updates(agent) == 2
      assert_received {:slept, 250}
    end

    test "a transport error is not retried", %{agent: agent, opts: opts} do
      Stub.inject(agent, [:timeout_before])
      assert {:unknown, :timeout} = GitHubRef.claim(@repo, "12", @pc, opts)
      assert updates(agent) == 1
    end
  end

  describe "list_owned/3" do
    defp seed(agent, count), do: for(n <- 1..count, do: Stub.put_ref(agent, "refs/aiur/owners/#{n}", record_json(n)))

    defp record_json(n) do
      {:ok, r} =
        Record.new(%{
          repo: @repo,
          ticket: "#{n}",
          state: "owned",
          gateway_id: String.duplicate("a", 26),
          gateway_label: "pc",
          daemon_key: "pc",
          epoch: 1,
          previous_epoch: 0,
          actor: %{kind: "daemon", id: "pc"},
          reason: "dispatch",
          at: "2026-11-07T00:00:00Z"
        })

      Record.encode(r)
    end

    test "127 refs come back from one listing and two batched reads, uncached", %{agent: agent, opts: opts} do
      seed(agent, 127)
      assert {:ok, list} = GitHubRef.list_owned(@repo, "refs/aiur/owners/", opts)
      assert list |> Enum.map(&elem(&1, 0)) |> Enum.sort() == Enum.map(1..127, &Integer.to_string/1) |> Enum.sort()
      assert Enum.all?(list, &match?({_, {:ok, %{record: %Record{}}}}, &1))
      assert [%{method: :get} = listing, first, _second] = Stub.log(agent)
      assert listing.url =~ "/git/matching-refs/aiur/owners/"
      assert {:no_cache, _} = Policy.classify(listing)
      assert {:no_cache, _} = Policy.classify(first)
      assert Enum.all?(Stub.log(agent), &(&1.caller == "ownership_ref_read"))
    end

    test "an unchanged listing is one conditional request; a moved ref is read again", %{agent: agent, opts: opts} do
      repo = "o/etag-#{System.unique_integer([:positive])}"
      Stub.etags(agent)
      seed(agent, 2)
      assert {:ok, first} = GitHubRef.list_owned(repo, "refs/aiur/owners/", opts)

      assert {:ok, ^first} = GitHubRef.list_owned(repo, "refs/aiur/owners/", opts)
      assert [_listing, _batch, %{method: :get, etag: "W/" <> _}] = Stub.log(agent)

      Stub.put_ref(agent, "refs/aiur/owners/3", record_json(3))
      assert {:ok, moved} = GitHubRef.list_owned(repo, "refs/aiur/owners/", opts)
      assert length(moved) == 3
      assert length(Stub.log(agent)) == 5
    end

    test "a page-2 failure is unknown, never the pages read so far", %{agent: agent, opts: opts} do
      seed(agent, 127)
      Stub.fail_page(agent, 2)
      assert {:unknown, {:page, 2, _}} = GitHubRef.list_owned(@repo, "refs/aiur/owners/", opts)
    end

    test "a malformed body marks only its key", %{agent: agent, opts: opts} do
      seed(agent, 5)
      Stub.put_ref(agent, "refs/aiur/owners/3", ~s({"schema":"x"}))
      assert {:ok, list} = GitHubRef.list_owned(@repo, "refs/aiur/owners/", opts)
      assert {"3", {:unknown, {:undecodable, _}}} = List.keyfind(list, "3", 0)
      assert 4 = Enum.count(list, &match?({_, {:ok, _}}, &1))
    end

    test "exceeding max_pages is unknown", %{agent: agent, opts: opts} do
      seed(agent, 250)
      assert {:unknown, {:too_many_pages, 2}} = GitHubRef.list_owned(@repo, "refs/aiur/owners/", Keyword.put(opts, :max_pages, 2))
    end

    test "an empty prefix is an empty list", %{opts: opts} do
      assert {:ok, []} = GitHubRef.list_owned(@repo, "refs/aiur/owners/", opts)
    end

    test "a listing that is not a ref list is unknown", %{opts: opts} do
      opts = Keyword.put(opts, :request_fun, fn _ -> {:ok, %{status: 200, body: %{"message" => "?"}}} end)
      assert {:unknown, _} = GitHubRef.list_owned(@repo, "refs/aiur/owners/", opts)
    end
  end

  test "no ownership caller is a leader-fenced global write" do
    for caller <- ["ownership_ref_read", "ownership_ref_write"] do
      refute LeaderFence.repo_global_write?(%{method: :post, caller: caller})
    end
  end
end
