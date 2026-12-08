defmodule Aiur.Gateway.ReconciledView do
  @moduledoc "Read-only, repository-qualified gateway view with ticket ownership from observed GitHub refs."

  alias Aiur.Gateway.SnapshotCache

  @policy_timeout 2_000

  @spec current(String.t()) :: map()
  def current(gateway \\ "all") do
    gateways = SnapshotCache.gateways()
    view = build(gateways, System.system_time(:millisecond))

    if gateway == "all", do: view, else: filter(view, gateway)
  end

  defp filter(view, gateway) do
    selected = Enum.filter(view.gateways, &(&1.name == gateway or &1.id == gateway))
    names = MapSet.new(selected, & &1.name)
    ids = MapSet.new(selected, & &1.id)

    projects =
      for project <- view.projects,
          sources = Enum.filter(project.sources, &MapSet.member?(names, &1["gateway"])),
          sources != [] do
        tickets = project.tickets && Enum.filter(project.tickets, &MapSet.member?(ids, &1["owner_gateway_id"] || &1["gateway_id"]))
        %{project | tickets: tickets, sources: sources}
      end

    %{view | gateways: selected, projects: projects}
  end

  @spec build([map()], integer()) :: map()
  def build(gateways, now) do
    by_repo =
      for gateway <- gateways,
          %{"repo" => repo} = project <- get_in(gateway, [:snapshot, "projects"]) || [],
          is_binary(repo),
          do: {String.downcase(repo), {gateway, project}}

    labels = Map.new(gateways, &{&1.id, &1.label})

    %{
      contract: "aiur.gateway.reconciled",
      version: 1,
      gateways: Enum.map(gateways, &gateway_row(&1, now)),
      projects: by_repo |> Enum.group_by(&elem(&1, 0), &elem(&1, 1)) |> Enum.sort() |> parallel(&project(&1, labels, now))
    }
  end

  # Each project runs its own bounded policy call, so one slow project does not add
  # its timeout to every other project.
  defp parallel(groups, fun) do
    groups |> Task.async_stream(fun, timeout: :infinity, ordered: true) |> Enum.map(fn {:ok, project} -> project end)
  end

  defp gateway_row(gateway, now) do
    gateway
    |> Map.take([:name, :id, :label, :connectivity, :observed_at])
    |> Map.put(:age_ms, age(gateway.observed_at, now))
    |> Map.put(:budget, get_in(gateway, [:snapshot, "budget"]))
    |> Map.put(:commands, commands(gateway, nil))
  end

  defp age(nil, _now), do: nil
  defp age(at, now), do: max(now - at, 0)

  defp project({repo, observations}, labels, now) do
    candidates =
      for {gateway, project} <- observations,
          %{"identifier" => id} = ticket <- project["tickets"] || [],
          is_binary(id),
          do: {gateway, project, ticket}

    %{
      repo: repo,
      tickets: if(Enum.any?(observations, fn {_gateway, project} -> is_list(project["tickets"]) end), do: select_tickets(candidates, labels)),
      sources: Enum.map(observations, &project_source(&1, repo, now))
    }
  end

  defp project_source({gateway, project}, repo, now) do
    project
    |> Map.take(~w(freshness observed_at queue alerts))
    |> Map.put("age_ms", age(observed_ms(project), now))
    |> Map.put("gateway", gateway.name)
    |> Map.put("gateway_id", gateway.id)
    |> Map.put("commands", commands(gateway, repo))
  end

  defp commands(gateway, repo) do
    case get_in(gateway, [:snapshot, "commands"]) do
      %{"entries" => entries} = page -> %{page | "entries" => command_entries(entries, repo, gateway.snapshot["projects"])}
      _ -> nil
    end
  end

  defp command_entries(entries, nil, projects) do
    repos = for %{"repo" => repo} <- projects, do: String.downcase(repo)
    Enum.reject(entries, &(&1["repo"] in repos))
  end

  defp command_entries(entries, repo, _projects), do: Enum.filter(entries, &(&1["repo"] == repo))

  defp select_tickets([], _labels), do: []

  # The policy runs in a task so a hung binary cannot hold the caller. The caller
  # owns the input file: a killed task never reaches its own cleanup.
  defp select_tickets(candidates, labels) do
    {policy, timeout} = policy()
    path = Path.join(System.tmp_dir!(), "aiur-reconcile-" <> Base.url_encode64(:crypto.strong_rand_bytes(16), padding: false))

    try do
      task = Task.async(fn -> run_policy(policy, path, candidates, labels) end)

      case Task.yield(task, timeout) || Task.shutdown(task, :brutal_kill) do
        {:ok, tickets} -> tickets
        _timed_out -> nil
      end
    after
      File.rm(path)
    end
  end

  defp policy do
    config = Application.get_env(:aiur, __MODULE__, [])
    {config[:policy] || Application.app_dir(:aiur, "priv/gateway-reconcile-policy"), config[:policy_timeout] || @policy_timeout}
  end

  # Any failure, including malformed output, degrades to no ticket list instead of a 500.
  defp run_policy(policy, path, candidates, labels) do
    with :ok <- Aiur.Fs.atomic_write(path, Enum.map_join(candidates, "\n", &candidate_line/1), mode: 0o600),
         {output, 0} <- System.cmd(policy, [path]) do
      candidates = List.to_tuple(candidates)
      output |> String.split("\n", trim: true) |> Enum.map(&selected_ticket(&1, candidates, labels))
    else
      _ -> nil
    end
  rescue
    _error -> nil
  end

  defp candidate_line({gateway, project, ticket}) do
    observed = observed_ms(project) || 0
    ownership = ticket["ownership"] || %{}
    online = if gateway.connectivity == "online" and project["freshness"] == "current", do: 1, else: 0
    active = if ticket["activity"] == "running", do: 1, else: 0
    Enum.join([encode(ticket["identifier"]), encode(gateway.id), online, active, observed, ownership["epoch"], encode(ownership["gateway_id"])], "\t")
  end

  defp observed_ms(project) do
    case DateTime.from_iso8601(project["observed_at"] || "") do
      {:ok, time, _offset} -> DateTime.to_unix(time, :millisecond)
      _ -> nil
    end
  end

  defp selected_ticket(line, candidates, labels) do
    [index, encoded_owner] = String.split(line, "\t", parts: 2)
    {gateway, _project, ticket} = elem(candidates, String.to_integer(index))
    owner = if encoded_owner != "", do: Base.url_decode64!(encoded_owner, padding: false)

    ticket
    |> Map.delete("ownership")
    |> Map.put("owner_gateway_id", owner)
    |> Map.put("owner_gateway", labels[owner] || owner)
    |> Map.put("gateway", gateway.name)
    |> Map.put("gateway_id", gateway.id)
  end

  defp encode(nil), do: ""
  defp encode(value), do: Base.url_encode64(value, padding: false)
end
