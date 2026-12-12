defmodule Aiur.Gateway.FleetShares do
  @moduledoc "Maps fresh registered-gateway occupancy to this project's queue sets."

  alias Aiur.Gateway.{Identity, PlacementCache, SnapshotCache}
  alias Aiur.GitHub.Config, as: GitHubConfig
  alias Aiur.Orchestrator.{MachineGrant, SnapshotStore, State}
  alias Aiur.Orchestrator.SnapshotCache, as: OrchestratorCache
  alias Aiur.Project
  alias Aiur.Project.Context

  @transport_max_age_ms 30_000
  @max_source_age_ms 7_200_000

  @doc "The compact, bounded holder observation carried by a local gateway snapshot."
  @spec local_usage() :: map() | nil
  def local_usage do
    server = Project.whereis(Aiur.Orchestrator)

    with {:current, _, _} <- SnapshotStore.read(server, 1_000),
         %{source_state: %State{} = state, observed_at: %DateTime{} = observed} <- OrchestratorCache.get(server),
         holders = MachineGrant.holder_ids(state),
         true <- Enum.all?(holders, &ticket?/1) do
      at = DateTime.to_unix(observed, :millisecond)
      %{"observed_at_ms" => at, "valid_until_ms" => at + min(SnapshotStore.stale_age_ceiling_ms(), @max_source_age_ms), "holders" => Enum.map(holders, &to_string/1)}
    else
      _ -> nil
    end
  end

  @doc "Returns peer occupancy, `:pending` during a cold policy, or `:unavailable` on failure."
  @spec remote(map(), keyword()) :: {:ok, map()} | :pending | :unavailable
  def remote(snapshot, opts \\ []) do
    cache = Keyword.get(opts, :cache, PlacementCache)
    gateway_cache = Keyword.get(opts, :gateway_cache, SnapshotCache)
    repo = Keyword.get_lazy(opts, :repo, fn -> Context.current_id() || GitHubConfig.repo() end)
    own = Keyword.get_lazy(opts, :gateway_id, fn -> Identity.current().gateway_id end)

    with true <- is_binary(repo) and repo != "",
         gateways when is_list(gateways) <- SnapshotCache.peers(gateway_cache),
         {args, deadlines} <- arguments(snapshot, gateways, String.downcase(repo), own),
         {:ok, output} <- evaluate(cache, args),
         {:ok, peers} <- decode(output, deadlines) do
      {:ok, peers}
    else
      :pending -> :pending
      _ -> :unavailable
    end
  rescue
    _ -> :unavailable
  catch
    :exit, _ -> :unavailable
  end

  defp evaluate(_cache, []), do: {:ok, ""}
  defp evaluate(cache, args), do: PlacementCache.fleet(cache, args)

  defp arguments(snapshot, gateways, repo, own) do
    wall = System.system_time(:millisecond)
    monotonic = System.monotonic_time(:millisecond)

    peers =
      gateways
      |> Enum.filter(fn gateway -> is_binary(gateway.id) and gateway.id != own and gateway.connectivity == "online" end)
      |> Enum.sort_by(& &1.id)
      |> Enum.flat_map(&peer_usage(&1, repo, wall, monotonic))
      |> Enum.with_index()

    records = for {{holders, _until}, index} <- peers, holder <- holders, do: "p:#{index}:#{holder}"
    deadlines = Map.new(peers, fn {{_holders, until}, index} -> {Integer.to_string(index), until} end)
    tickets = records |> Enum.map(&List.last(String.split(&1, ":"))) |> Enum.uniq()
    sets = MapSet.new(snapshot.sets, & &1.id)

    members =
      for ticket <- tickets,
          group = get_in(snapshot, [:members, ticket, :set_id]),
          MapSet.member?(sets, group),
          do: "m:#{ticket}:#{group}"

    {Enum.sort(members) ++ Enum.sort(records), deadlines}
  end

  defp peer_usage(%{snapshot: %{"projects" => projects}, observed_at: received}, repo, wall, monotonic)
       when is_list(projects) and is_integer(received) do
    project = Enum.find(projects, fn row -> is_binary(row["repo"]) and String.downcase(row["repo"]) == repo end)

    with %{"initiative_usage" => %{"holders" => holders, "observed_at_ms" => observed, "valid_until_ms" => source_until}} <- project,
         true <- is_list(holders) and Enum.all?(holders, &ticket?/1),
         true <- is_integer(observed) and is_integer(source_until),
         true <- observed <= wall + 5_000 and received <= wall + 5_000,
         true <- source_until > observed and source_until - observed <= @max_source_age_ms,
         ttl when ttl > 0 <- min(source_until - wall, @transport_max_age_ms - max(wall - received, 0)) do
      [{holders, monotonic + ttl}]
    else
      _ -> []
    end
  rescue
    _ -> []
  end

  defp peer_usage(_, _, _, _), do: []

  defp ticket?(n) when is_integer(n), do: n > 0
  defp ticket?(s) when is_binary(s), do: Regex.match?(~r/^(?:pr-)?[1-9][0-9]*$/, s)
  defp ticket?(_), do: false

  defp decode("", _deadlines), do: {:ok, %{}}

  defp decode(output, deadlines) do
    output
    |> String.split("\n", trim: true)
    |> Enum.reduce_while({:ok, %{}}, fn line, {:ok, peers} ->
      with [id, group, count] <- String.split(line, "\t"),
           until when is_integer(until) <- deadlines[id],
           {count, ""} when count > 0 <- Integer.parse(count) do
        peer = Map.get(peers, id, %{until: until, groups: %{}})
        {:cont, {:ok, put_in(peers, [id], %{peer | groups: Map.put(peer.groups, group, count)})}}
      else
        _ -> {:halt, :error}
      end
    end)
  end
end
