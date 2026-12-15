defmodule Aiur.Ownership.ExternalClaimsTest do
  use ExUnit.Case, async: true

  alias Aiur.Ownership.{ExternalClaims, ExternalClaimsCLI, GitHubRef, Lease, Record}
  alias Aiur.TestSupport.OwnershipGitStub, as: Stub

  setup do
    {:ok, git} = Stub.start()
    now = DateTime.utc_now() |> DateTime.truncate(:second)
    opts = [request_fun: Stub.request_fun(git), token: "test", now: now, sleep_fun: fn _ -> :ok end]
    %{git: git, now: now, opts: opts}
  end

  test "two hosts racing to claim one ticket have exactly one owner", %{git: git, opts: opts} do
    Stub.barrier(git, 2)

    results =
      ["pc", "cloud"]
      |> Enum.map(&Task.async(fn -> ExternalClaims.claim("o/r", "12", &1, opts) end))
      |> Enum.map(&Task.await(&1, 10_000))

    assert [{:won, %Record{} = owner}] = Enum.filter(results, &match?({:won, _}, &1))
    assert [{:lost, ^owner}] = Enum.filter(results, &match?({:lost, _}, &1))
    assert {:ok, %{record: ^owner}} = GitHubRef.read("o/r", "12", opts)
  end

  test "simultaneous attempts from the same host write distinct claim objects", %{git: git, opts: opts} do
    Stub.barrier(git, 2)

    results =
      1..2
      |> Enum.map(fn _ -> Task.async(fn -> ExternalClaims.claim("o/r", "24", "pc", opts) end) end)
      |> Enum.map(&Task.await(&1, 10_000))

    assert Enum.count(results, &match?({:won, _}, &1)) == 1
    assert Enum.count(results, &match?({:lost, _}, &1)) == 1
    blobs = for %{url: url, body: %{"content" => content}} <- Stub.log(git), String.ends_with?(url, "/git/blobs"), do: content
    assert length(blobs) == 2
    assert length(Enum.uniq(blobs)) == 2
  end

  test "a second claim, including from the same host, names the live owner and heartbeat age", %{now: now, opts: opts} do
    assert {:won, owner} = ExternalClaims.claim("o/r", "13", "pc", opts)
    later = Keyword.put(opts, :now, DateTime.add(now, 42, :second))

    for host <- ["pc", "cloud"] do
      assert {:lost, ^owner} = ExternalClaims.claim("o/r", "13", host, later)
      assert ExternalClaims.age_seconds(owner, later[:now]) == 42
    end
  end

  test "heartbeat and release require the host and epoch of a live claim", %{now: now, opts: opts} do
    assert {:won, first} = ExternalClaims.claim("o/r", "14", "pc", opts)
    assert {:lost, ^first} = ExternalClaims.heartbeat("o/r", "14", "cloud", first.epoch, opts)
    assert {:lost, ^first} = ExternalClaims.release("o/r", "14", "pc", first.epoch + 1, opts)

    later = Keyword.put(opts, :now, DateTime.add(now, 10, :minute))
    assert {:won, renewed} = ExternalClaims.heartbeat("o/r", "14", "pc", first.epoch, later)
    assert renewed.epoch == first.epoch
    assert renewed.heartbeat_at == DateTime.to_iso8601(later[:now])
    assert {:won, released} = ExternalClaims.release("o/r", "14", "pc", first.epoch, later)
    assert released.state == "released"
    assert {:won, second} = ExternalClaims.claim("o/r", "14", "pc", later)
    assert second.epoch > first.epoch
    assert {:lost, ^second} = ExternalClaims.release("o/r", "14", "pc", first.epoch, later)
  end

  test "an expired claim cannot heartbeat and a new host reclaims it with an alert", %{now: now, opts: opts} do
    assert {:won, first} = ExternalClaims.claim("o/r", "15", "pc", opts)
    parent = self()
    later = opts |> Keyword.put(:now, DateTime.add(now, Lease.ttl_seconds(), :second)) |> Keyword.put(:external_claim_alert_fun, &send(parent, {:expired, &1}))

    assert {:lost, ^first} = ExternalClaims.heartbeat("o/r", "15", "pc", first.epoch, later)
    assert {:won, second} = ExternalClaims.claim("o/r", "15", "cloud", later)
    assert second.epoch == first.epoch + 1
    assert_received {:expired, ^first}
    assert {:lost, ^second} = ExternalClaims.release("o/r", "15", "pc", first.epoch, later)
  end

  test "the ownership sweep releases expired external claims once and leaves live claims alone", %{now: now, opts: opts} do
    assert {:won, expired} = ExternalClaims.claim("o/r", "16", "pc", opts)
    later = Keyword.put(opts, :now, DateTime.add(now, Lease.ttl_seconds(), :second))
    assert {:won, live} = ExternalClaims.claim("o/r", "17", "cloud", later)
    parent = self()
    later = Keyword.put(later, :external_claim_alert_fun, &send(parent, {:expired, &1}))
    assert {:ok, entries} = GitHubRef.list_owned("o/r", "refs/aiur/owners/", later)

    swept = ExternalClaims.expire("o/r", entries, later)
    assert {"16", {:ok, %{record: %{state: "released"}}}} = Enum.find(swept, &(elem(&1, 0) == "16"))
    assert {"17", {:ok, %{record: ^live}}} = Enum.find(swept, &(elem(&1, 0) == "17"))
    assert_received {:expired, ^expired}
    assert {:ok, %{record: %{state: "released"}}} = GitHubRef.read("o/r", "16", later)
    ExternalClaims.expire("o/r", swept, later)
    refute_received {:expired, _}
  end

  test "a daemon reclaims an expired external claim even if an old gateway label remains", %{now: now, opts: opts} do
    assert {:won, expired} = ExternalClaims.claim("o/r", "18", "pc", opts)
    later = DateTime.add(now, Lease.ttl_seconds(), :second)
    parent = self()
    github = Keyword.put(opts, :now, later)
    identity = %{gateway_id: String.duplicate("b", 26), gateway_label: "new", daemon_key: "daemon"}
    tracker = %Aiur.TrackerIdentity{status: :joinable, kind: :github, owner: "o", repository: "r", provider_id: "18", identifier: "18", reason: nil}
    issue = %Aiur.Issue{id: "18", identifier: "18", title: "t", state: "rework", labels: ["gateway:old"], tracker_identity: tracker}

    assert {:ok, %Record{gateway_id: gateway_id}} =
             Aiur.Ownership.ensure_owned(issue,
               ownership_enabled: true,
               ownership_self: identity,
               now: later,
               waiting_pass: false,
               ownership_read_fun: fn repo, ticket, _ -> GitHubRef.read(repo, ticket, github) end,
               ownership_reclaim_fun: fn repo, ticket, observed, claimant, _ -> GitHubRef.reclaim(repo, ticket, observed, claimant, github) end,
               ownership_label_fun: fn _, _ -> :ok end,
               ownership_unlabel_fun: fn _, _ -> :ok end,
               external_claim_alert_fun: &send(parent, {:expired, &1})
             )

    assert gateway_id == identity.gateway_id
    assert_received {:expired, ^expired}
  end

  test "a released external claim does not leave an old gateway label blocking daemon dispatch", %{opts: opts} do
    assert {:won, owner} = ExternalClaims.claim("o/r", "19", "pc", opts)
    assert {:won, _} = ExternalClaims.release("o/r", "19", "pc", owner.epoch, opts)
    parent = self()
    identity = %{gateway_id: String.duplicate("b", 26), gateway_label: "new", daemon_key: "daemon"}
    tracker = %Aiur.TrackerIdentity{status: :joinable, kind: :github, owner: "o", repository: "r", provider_id: "19", identifier: "19", reason: nil}
    issue = %Aiur.Issue{id: "19", identifier: "19", title: "t", state: "rework", labels: ["gateway:old"], tracker_identity: tracker}

    assert {:ok, %Record{gateway_id: gateway_id}} =
             Aiur.Ownership.ensure_owned(issue,
               ownership_enabled: true,
               ownership_self: identity,
               waiting_pass: false,
               legacy_owner_fun: fn _ -> nil end,
               ownership_read_fun: fn repo, ticket, _ -> GitHubRef.read(repo, ticket, opts) end,
               ownership_claim_fun: fn repo, ticket, claimant, _ -> GitHubRef.claim(repo, ticket, claimant, opts) end,
               ownership_label_fun: fn _, slug -> send(parent, {:project, slug}) end,
               ownership_unlabel_fun: fn _, label -> send(parent, {:remove, label}) end
             )

    assert gateway_id == identity.gateway_id
    assert_received {:remove, "gateway:old"}
    assert_received {:project, "new"}
  end

  test "a record copied to a different ticket ref is not accepted or changed", %{git: git, opts: opts} do
    assert {:won, owner} = ExternalClaims.claim("o/r", "20", "pc", opts)
    Stub.put_ref(git, "refs/aiur/owners/21", Record.encode(owner))

    assert {:unknown, :record_identity_mismatch} = ExternalClaims.claim("o/r", "21", "cloud", opts)
    assert {:unknown, :record_identity_mismatch} = ExternalClaims.release("o/r", "21", "pc", owner.epoch, opts)
    assert {:ok, entries} = GitHubRef.list_owned("o/r", "refs/aiur/owners/", opts)
    assert {"21", {:unknown, :record_identity_mismatch}} = Enum.find(ExternalClaims.expire("o/r", entries, opts), &(elem(&1, 0) == "21"))
    assert {:ok, %{record: ^owner}} = GitHubRef.read("o/r", "21", opts)
  end

  test "the daemon refuses claims when ownership is off or the selected repository differs", %{opts: opts} do
    parent = self()
    base = [verb: :claim, ticket: "22", host: "pc", configured_repo: "o/r", error_fun: &send(parent, {:error, &1})] ++ opts

    assert 64 == ExternalClaimsCLI.run([ownership_enabled: false] ++ base)
    assert_received {:error, message}
    assert message =~ "instance.ownership: github"
    assert 64 == ExternalClaimsCLI.run([ownership_enabled: true, repo: "other/repo"] ++ base)
    assert_received {:error, message}
    assert message =~ "does not match the selected project"
    assert {:ok, %{record: nil}} = GitHubRef.read("o/r", "22", opts)
  end

  test "an expiry sweep reports an unavailable ownership read instead of hiding it", %{now: now, opts: opts} do
    assert {:won, _} = ExternalClaims.claim("o/r", "23", "pc", opts)
    assert {:ok, entries} = GitHubRef.list_owned("o/r", "refs/aiur/owners/", opts)
    failing = fn _ -> {:error, %Req.TransportError{reason: :timeout}} end
    later = opts |> Keyword.put(:now, DateTime.add(now, Lease.ttl_seconds(), :second)) |> Keyword.put(:request_fun, failing)

    assert [{"23", {:unknown, {:expiry_read_failed, _}}}] = ExternalClaims.expire("o/r", entries, later)
  end
end
