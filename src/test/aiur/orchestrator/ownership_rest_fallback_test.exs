defmodule Aiur.Orchestrator.OwnershipRestFallbackTest do
  @moduledoc "A GraphQL ownership read that keeps failing falls back to REST, then raises one attention (#8822)."
  use Aiur.DispatcherTestSupport

  alias Aiur.AgentPubSub
  alias Aiur.GitHub.Transport
  alias Aiur.Orchestrator.{Dispatcher, State}
  alias Aiur.Orchestrator.Dispatcher.OwnershipReadBackoff
  alias Aiur.Ownership.{GitHubRef, Record}

  @g String.duplicate("a", 26)
  @me %{gateway_id: @g, gateway_label: "pc", daemon_key: "a"}
  @oid String.duplicate("c", 40)
  @server_error {:ok, %{status: 200, body: %{"errors" => [%{"message" => "Something went wrong while executing your query"}]}}}

  defp ticket(id) do
    %Aiur.Issue{
      id: id,
      identifier: id,
      tracker_identity: %Aiur.TrackerIdentity{status: :joinable, kind: :github, owner: "Acme", repository: "Widgets", provider_id: "n-#{id}", identifier: id, reason: nil},
      state: "todo",
      labels: ["gateway:pc"],
      selected_backend: "codex"
    }
  end

  defp owner_json(ticket) do
    {:ok, record} =
      Record.new(%{
        repo: "Acme/Widgets",
        ticket: ticket,
        state: "owned",
        gateway_id: @g,
        gateway_label: "pc",
        daemon_key: "a",
        epoch: 1,
        previous_epoch: 0,
        actor: %{kind: "daemon", id: "a"},
        reason: "dispatch",
        at: "2026-12-08T20:00:00Z"
      })

    Record.encode(record)
  end

  # GraphQL always answers the server error; `rest` answers each GET by its path under the repository.
  defp github(rest) do
    test = self()

    fn request ->
      send(test, {:request, request.method, request.url})

      if request.url == Transport.graphql_url(),
        do: @server_error,
        else: request.url |> String.split("/repos/Acme/Widgets") |> List.last() |> rest.()
    end
  end

  defp healthy_rest(ticket) do
    fn
      "" -> {:ok, %{status: 200, body: %{"node_id" => "R_1"}}}
      "/git/ref/aiur/owners/" <> ^ticket -> {:ok, %{status: 200, body: %{"object" => %{"sha" => @oid}}}}
      "/contents/owner.json?ref=" <> @oid -> {:ok, %{status: 200, body: %{"encoding" => "base64", "content" => Base.encode64(owner_json(ticket)) <> "\n"}}}
    end
  end

  defp broken_rest, do: fn _ -> {:ok, %{status: 502, body: %{"message" => "bad gateway"}}} end

  defp read(request_fun), do: &GitHubRef.read(&1, &2, Keyword.merge(&3, request_fun: request_fun, token: "t", sleep_fun: fn _ -> :ok end))

  # A poll clears the last decline before each attempt, so decline dedupe cannot hide a repeat.
  defp poll(state, issue, request_fun) do
    test = self()

    Dispatcher.do_dispatch_issue(%{state | dispatch_declines: %{}}, issue, nil, nil,
      ownership_enabled: true,
      ownership_self: @me,
      ownership_read_fun: read(request_fun),
      lease_claim_fun: fn _ -> :disabled end,
      runner: fn i, _, _ ->
        send(test, {:started, i.id})
        :ok
      end
    )
  end

  defp fresh_state, do: %State{max_concurrent_agents: 1, effective_concurrent_agents: 1}

  defp attentions(acc \\ []) do
    receive do
      {:alert, %{needs_attention: true, name: name}} -> attentions([name | acc])
      {:alert, _} -> attentions(acc)
    after
      500 -> Enum.reverse(acc)
    end
  end

  defp requests(acc \\ 0) do
    receive do
      {:request, _, _} -> requests(acc + 1)
    after
      0 -> acc
    end
  end

  test "a ticket whose GraphQL read always fails is admitted from the REST record" do
    state = poll(fresh_state(), ticket("8626"), github(healthy_rest("8626")))

    assert MapSet.member?(state.claimed, "8626")
    assert_received {:started, "8626"}
    # Three GraphQL attempts, then the repository, ref and owner.json reads.
    assert requests() == 6
  end

  test "both reads failing on many polls raises exactly one attention and stops reading" do
    issue = ticket("8627")
    :ok = AgentPubSub.subscribe_agent(issue.identifier)
    request_fun = github(broken_rest())

    state = Enum.reduce(1..5, fresh_state(), fn _, state -> poll(state, issue, request_fun) end)
    assert requests() == 20
    state = Enum.reduce(1..7, state, fn _, state -> poll(state, issue, request_fun) end)

    assert requests() == 0
    refute MapSet.member?(state.claimed, "8627")
    assert state.dispatch_declines["8627"] == :ownership_unknown
    assert attentions() == ["ticket.8627.agent.attention.ownership-unreadable"]
  end

  test "an expired backoff retries silently, and a readable record resolves the attention" do
    issue = ticket("8628")
    :ok = AgentPubSub.subscribe_agent(issue.identifier)
    failed = {:declined, :unknown, {:rest_fallback_failed, :graphql, :rest}}

    reads = Enum.reduce(1..5, %{}, fn _, reads -> OwnershipReadBackoff.observe(reads, issue, failed, 0) end)
    assert OwnershipReadBackoff.holding?(reads, issue.id, 899_999)
    refute OwnershipReadBackoff.holding?(reads, issue.id, 900_000)

    reads = OwnershipReadBackoff.observe(reads, issue, failed, 900_000)
    assert OwnershipReadBackoff.holding?(reads, issue.id, 900_001)
    # A capacity denial never read the ref, so it neither counts nor resets.
    assert OwnershipReadBackoff.observe(reads, issue, {:deny, :no_slot}, 900_002) == reads

    assert OwnershipReadBackoff.observe(reads, issue, {:declined, :not_owner, :holder}, 1_800_000) == %{}

    assert_receive {:alert, %{name: "ticket.8628.agent.attention.ownership-unreadable", needs_attention: true}}, 2_000
    assert_receive {:alert, %{name: "ticket.8628.agent.attention.ownership-unreadable.resolved"}}, 2_000
    assert attentions() == []
  end

  test "another failure breaks a streak, and a failed re-read counts as a double failure" do
    issue = ticket("8629")
    :ok = AgentPubSub.subscribe_agent(issue.identifier)
    failed = {:declined, :unknown, {:rest_fallback_failed, :graphql, :rest}}
    observe = fn result, reads -> OwnershipReadBackoff.observe(reads, issue, result, 0) end

    reads = Enum.reduce(List.duplicate(failed, 4), %{}, observe)
    reads = observe.({:declined, :unknown, :timeout}, reads)
    assert reads == %{}

    reread = {:declined, :unknown, {:reread, {:rest_fallback_failed, :graphql, :rest}}}
    reads = Enum.reduce(List.duplicate(reread, 5), reads, observe)
    assert OwnershipReadBackoff.holding?(reads, issue.id, 0)
    assert observe.({:declined, :unknown, :timeout}, reads) == reads
    assert attentions() == ["ticket.8629.agent.attention.ownership-unreadable"]
  end

  test "each REST fallback request carries a short timeout" do
    test = self()

    request_fun = fn request ->
      if request.url == Transport.graphql_url() do
        @server_error
      else
        send(test, {:timeout_ms, request[:timeout_ms]})
        healthy_rest("9").(request.url |> String.split("/repos/Acme/Widgets") |> List.last())
      end
    end

    assert {:ok, _} = read(request_fun).("Acme/Widgets", "9", [])
    for _ <- 1..3, do: assert_received({:timeout_ms, 5_000})
  end

  test "REST reports a missing ref as unowned only when the repository is readable" do
    absent = fn
      "" -> {:ok, %{status: 200, body: %{"node_id" => "R_1"}}}
      "/git/ref/" <> _ -> {:ok, %{status: 404, body: %{"message" => "Not Found"}}}
    end

    assert {:ok, %{oid: nil, record: nil, repository_id: "R_1"}} = read(github(absent)).("Acme/Widgets", "9", [])

    hidden = fn _ -> {:ok, %{status: 404, body: %{"message" => "Not Found"}}} end
    assert {:unknown, {:rest_fallback_failed, {:graphql, _}, _}} = read(github(hidden)).("Acme/Widgets", "9", [])
  end

  test "a GraphQL 5xx falls back too, and a rate error does not" do
    test = self()

    answer = fn graphql ->
      fn request ->
        send(test, {:request, request.method, request.url})
        if request.url == Transport.graphql_url(), do: graphql, else: healthy_rest("9").(request.url |> String.split("/repos/Acme/Widgets") |> List.last())
      end
    end

    five_hundred = {:ok, %{status: 502, headers: %{}, body: %{"message" => "bad gateway"}}}
    assert {:ok, %{record: %Record{ticket: "9"}}} = read(answer.(five_hundred)).("Acme/Widgets", "9", [])
    assert requests() == 4

    limited = {:ok, %{status: 429, headers: %{}, body: %{"message" => "slow down"}}}
    assert {:unknown, _} = read(answer.(limited)).("Acme/Widgets", "9", [])
    assert requests() == 1
  end
end
