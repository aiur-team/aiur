defmodule Aiur.TestSupport.OwnershipGitStub do
  @moduledoc """
  In-memory git: blobs/trees/commits plus refs whose updateRefs compare-and-set is one atomic step.

  Reads behave as GitHub does for `refs/aiur/*` (#8799): GraphQL `ref` and `refs(refPrefix:)`
  answer null and empty there, while `object(expression:)`, `object(oid:)` and REST
  `git/matching-refs` resolve it.
  """
  use Agent

  alias Aiur.GitHub.Transport

  @zero String.duplicate("0", 40)

  def start, do: Agent.start_link(fn -> %{refs: %{}, objects: %{}, log: [], inject: [], n: 0, fail_page: nil, batches: 0, etags: false, barrier: nil, arrived: 0, waiting: []} end)

  def fail_page(agent, n), do: Agent.update(agent, &%{&1 | fail_page: n})

  def inject(agent, faults), do: Agent.update(agent, &%{&1 | inject: faults})
  def barrier(agent, n), do: Agent.update(agent, &%{&1 | barrier: n})
  def log(agent), do: Agent.get(agent, &Enum.reverse(&1.log))
  def ref(agent, name), do: Agent.get(agent, & &1.refs[name])
  def commit(agent, sha), do: Agent.get(agent, & &1.objects[sha])

  def blob_of(agent, commit_sha) do
    Agent.get(agent, fn s ->
      %{tree: tree} = s.objects[commit_sha]
      s.objects[s.objects[tree].blob].content
    end)
  end

  def put_ref(agent, name, content) do
    Agent.update(agent, fn s ->
      {s, blob} = store(s, "b", %{content: content})
      {s, tree} = store(s, "t", %{blob: blob})
      {s, commit} = store(s, "c", %{tree: tree, parents: []})
      %{s | refs: Map.put(s.refs, name, commit)}
    end)
  end

  @doc "Makes the ref listing carry an ETag and answer 304. Use a repo name no other test lists."
  def etags(agent), do: Agent.update(agent, &%{&1 | etags: true})

  def request_fun(agent), do: fn req -> handle(agent, req) end

  defp handle(agent, req) do
    Agent.update(agent, &%{&1 | log: [req | &1.log]})

    cond do
      req.method == :get -> matching_refs(agent, req)
      String.ends_with?(req.url, "/git/blobs") -> object(agent, "b", %{content: req.body["content"]})
      String.ends_with?(req.url, "/git/trees") -> object(agent, "t", %{blob: hd(req.body["tree"])["sha"]})
      String.ends_with?(req.url, "/git/commits") -> object(agent, "c", %{tree: req.body["tree"], parents: req.body["parents"]})
      req.url == Transport.graphql_url() and req.body["query"] =~ "updateRefs" -> update(agent, req.body["variables"]["input"])
      req.url == Transport.graphql_url() -> query(agent, req.body["query"], req.body["variables"])
    end
  end

  defp store(s, prefix, object) do
    sha = Base.encode16(prefix <> Integer.to_string(s.n), case: :lower)
    {%{s | n: s.n + 1, objects: Map.put(s.objects, sha, object)}, sha}
  end

  defp object(agent, prefix, object) do
    sha = Agent.get_and_update(agent, fn s -> store(s, prefix, object) |> then(fn {s, sha} -> {sha, s} end) end)
    {:ok, %{status: 201, body: %{"sha" => sha}}}
  end

  defp matching_refs(agent, req) do
    [_, path] = String.split(req.url, "/git/matching-refs/")

    refs =
      Agent.get(agent, fn s ->
        for {name, sha} <- Enum.sort(s.refs), String.starts_with?(name, "refs/" <> path), do: %{"ref" => name, "object" => %{"sha" => sha}}
      end)

    listing(Agent.get(agent, & &1.etags), refs, req[:etag])
  end

  defp listing(false, refs, _sent), do: {:ok, %{status: 200, body: refs}}

  defp listing(true, refs, sent) do
    case "W/#{:erlang.phash2(refs)}" do
      ^sent -> {:ok, %{status: 304, headers: [{"etag", sent}], body: ""}}
      etag -> {:ok, %{status: 200, headers: [{"etag", etag}], body: refs}}
    end
  end

  defp query(agent, query, vars) do
    cond do
      query =~ "object(oid:" -> batch(agent, query)
      query =~ "refPrefix" -> data(%{"refs" => %{"nodes" => [], "pageInfo" => %{"hasNextPage" => false}}})
      true -> read(agent, vars)
    end
  end

  defp batch(agent, query) do
    n = Agent.get_and_update(agent, &{&1.batches + 1, %{&1 | batches: &1.batches + 1}})

    if Agent.get(agent, & &1.fail_page) == n do
      {:ok, %{status: 502, headers: %{}, body: %{"message" => "bad gateway"}}}
    else
      data(commit_nodes(agent, Regex.scan(~r/(o\d+): object\(oid:"([0-9a-f]+)"\)/, query)))
    end
  end

  defp commit_nodes(agent, wanted), do: Agent.get(agent, fn s -> Map.new(wanted, fn [_, name, oid] -> {name, commit_node(s, oid)} end) end)

  # `ref` stays null whatever was asked: it never resolves this namespace.
  defp read(agent, %{"qualified" => name}) do
    Agent.get(agent, fn s ->
      sha = s.refs[name]
      data(%{"id" => "R_stub", "ref" => nil, "head" => sha && commit_node(s, sha)})
    end)
  end

  defp commit_node(s, sha) do
    text = s.objects[s.objects[sha].tree].blob |> then(&s.objects[&1].content)
    %{"oid" => sha, "file" => %{"object" => %{"text" => text}}}
  end

  defp data(repository), do: {:ok, %{status: 200, body: %{"data" => %{"repository" => repository}}}}

  defp update(agent, %{"refUpdates" => [%{"name" => name, "beforeOid" => before, "afterOid" => new}]}) do
    wait_at_barrier(agent)
    fault = Agent.get_and_update(agent, fn s -> {List.first(s.inject), %{s | inject: Enum.drop(s.inject, 1)}} end)

    case fault do
      :timeout_before -> {:error, %Req.TransportError{reason: :timeout}}
      {:graphql_before, message} -> errors([%{"message" => message}])
      {:status_before, status, message} -> {:ok, %{status: status, headers: %{}, body: %{"message" => message}}}
      _ -> apply_update(agent, fault, name, before, new)
    end
  end

  defp apply_update(agent, fault, name, before, new) do
    result =
      Agent.get_and_update(agent, fn s ->
        current = s.refs[name] || @zero

        if current == before,
          do: {:applied, %{s | refs: Map.put(s.refs, name, new)}},
          else: {if(before == @zero, do: :create_lost, else: :advance_lost), s}
      end)

    case {result, fault} do
      {:applied, :timeout_after} -> {:error, %Req.TransportError{reason: :timeout}}
      {:applied, {:status_after, status}} -> {:ok, %{status: status, headers: %{}, body: %{"message" => "boom"}}}
      {:applied, _} -> {:ok, %{status: 200, body: %{"data" => %{"updateRefs" => %{}}}}}
      # The real loser shapes from MPG-101: a create loser is indistinguishable from a server fault.
      {:create_lost, _} -> errors([%{"message" => "Something went wrong while executing your query on 2026-11-06. Please include `X`"}])
      {:advance_lost, _} -> errors([%{"type" => "UNPROCESSABLE", "message" => "rejecting non-fast forward update"}])
    end
  end

  defp errors(list), do: {:ok, %{status: 200, body: %{"errors" => list}}}

  # Event barrier: the nth arrival releases every parked caller; no polling.
  defp wait_at_barrier(agent) do
    me = self()

    release =
      Agent.get_and_update(agent, fn s ->
        arrived = s.arrived + 1
        waiting = [me | s.waiting]

        cond do
          is_nil(s.barrier) -> {:pass, %{s | arrived: arrived}}
          arrived >= s.barrier -> {{:release, waiting -- [me]}, %{s | arrived: arrived, waiting: []}}
          true -> {:wait, %{s | arrived: arrived, waiting: waiting}}
        end
      end)

    case release do
      :pass -> :ok
      {:release, pids} -> Enum.each(pids, &send(&1, {:barrier_open, agent}))
      :wait -> receive do: ({:barrier_open, ^agent} -> :ok)
    end
  end
end
