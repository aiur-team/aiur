defmodule Aiur.Gateway.Allocation do
  @moduledoc """
  Pure slot allocation across work groups (MPG-401). Walks the groups in priority
  order and gives each as many new starts as it can use, up to its own and its
  project's hard maximum. Slots a group cannot use fall through to the next one.
  Nothing running is ever stopped: grants are new starts only. No I/O, no clock.
  """

  @type project_id :: String.t()
  @type group :: {project_id(), String.t() | :none}
  @type demand :: %{ready: non_neg_integer(), promoted: non_neg_integer()}

  @spec allocate(non_neg_integer(), %{optional(group()) => demand()}, [group()], map(), %{optional(group()) => non_neg_integer()}) ::
          %{optional(group()) => pos_integer()}
  def allocate(capacity, demands, priorities, limits, running) do
    {order, free} = initial(capacity, demands, priorities, running)
    {grants, free} = pass(order, &promoted/2, demands, limits, running, {%{}, free})
    {grants, _free} = pass(order, &ready/2, demands, limits, running, {grants, free})
    grants
  end

  @doc """
  Allocates slots by relative project weights. `service` is slot time per
  project and determines fair access over time, including one-slot machines. Callers
  must normalize service when a project becomes ready or its weight changes so
  idle time does not accumulate credit. Promotions precede ordinary starts,
  feature order breaks ties within a project, and grants never preempt running
  agents.
  """
  @spec allocate(non_neg_integer(), %{optional(group()) => demand()}, [group()], map(), %{optional(group()) => non_neg_integer()}, %{optional(project_id()) => pos_integer()}, %{
          optional(project_id()) => non_neg_integer()
        }) :: %{optional(group()) => pos_integer()}
  def allocate(capacity, demands, priorities, limits, running, weights, service) do
    {order, free} = initial(capacity, demands, priorities, running)
    context = %{demands: demands, limits: limits, running: running, weights: weights, service: service}
    context = Map.put(context, :quotas, quotas(capacity, order, context))
    {grants, free} = weighted_pass(order, :promoted, context, {%{}, free})
    {grants, _free} = weighted_pass(order, :ready, context, {grants, free})
    grants
  end

  defp weighted_pass(_order, _kind, _context, {grants, 0}), do: {grants, 0}

  defp weighted_pass(order, kind, context, {grants, free}) do
    case Enum.reduce(order, nil, &choose(&1, &2, kind, context, grants)) do
      nil -> {grants, free}
      group -> weighted_pass(order, kind, context, {Map.update(grants, group, 1, &(&1 + 1)), free - 1})
    end
  end

  defp choose({project, _} = group, best, kind, context, grants) do
    demand = Map.get(context.demands, group, %{ready: 0, promoted: 0})
    granted = Map.get(grants, group, 0)
    wanted = if kind == :promoted, do: min(demand.promoted, demand.ready), else: demand.ready
    group_used = Map.get(context.running, group, 0) + granted
    project_used = used(context.running, project) + used(grants, project)

    within_share = kind == :promoted or project_used < Map.get(context.quotas, project, 0)

    if wanted > granted and headroom(context.limits, group, group_used) > 0 and headroom(context.limits, project, project_used) > 0 and within_share do
      if best == nil or preferred?(project, elem(best, 0), context, grants), do: group, else: best
    else
      best
    end
  end

  defp preferred?(project, other, context, grants) do
    project_weight = Map.get(context.weights, project, 1)
    other_weight = Map.get(context.weights, other, 1)
    project_used = used(context.running, project) + used(grants, project)
    other_used = used(context.running, other) + used(grants, other)
    occupancy = compare(project_used * other_weight, other_used * project_weight)
    service = compare(Map.get(context.service, project, 0) * other_weight, Map.get(context.service, other, 0) * project_weight)
    service == :less or (service == :equal and occupancy == :less)
  end

  defp compare(a, b) when a < b, do: :less
  defp compare(a, b) when a > b, do: :greater
  defp compare(_a, _b), do: :equal

  defp initial(capacity, demands, priorities, running) do
    unlisted = demands |> Map.keys() |> Enum.reject(&(&1 in priorities)) |> Enum.sort()
    {priorities ++ unlisted, max(capacity - Enum.sum(Map.values(running)), 0)}
  end

  defp quotas(capacity, order, context) do
    eligible = Enum.filter(order, &eligible?(&1, context))
    projects = eligible |> Enum.map(&elem(&1, 0)) |> Enum.uniq()
    inactive = for {{p, _}, n} <- context.running, p not in projects, reduce: 0, do: (sum -> sum + n)
    caps = Map.new(projects, &{&1, project_cap(&1, eligible, context)})
    distribute(caps, max(capacity - inactive, 0), context.weights, %{})
  end

  defp eligible?({project, _} = group, context) do
    demand = Map.get(context.demands, group, %{ready: 0})

    demand.ready > 0 and headroom(context.limits, group, Map.get(context.running, group, 0)) > 0 and
      headroom(context.limits, project, used(context.running, project)) > 0
  end

  defp project_cap(project, groups, context) do
    running = used(context.running, project)

    demand =
      for {p, _} = group <- groups, p == project, reduce: 0 do
        sum -> sum + min(context.demands[group].ready, headroom(context.limits, group, Map.get(context.running, group, 0)))
      end

    min(running + demand, Map.get(context.limits, project, :infinity))
  end

  defp distribute(caps, _capacity, _weights, result) when map_size(caps) == 0, do: result

  defp distribute(caps, capacity, weights, result) do
    total_weight = Enum.sum(for project <- Map.keys(caps), do: Map.get(weights, project, 1))
    saturated = for {project, cap} <- caps, cap * total_weight <= capacity * Map.get(weights, project, 1), do: {project, cap}

    if saturated == [] do
      Map.merge(
        result,
        Map.new(caps, fn {project, cap} ->
          weighted = capacity * Map.get(weights, project, 1)
          {project, min(cap, div(weighted + total_weight - 1, total_weight))}
        end)
      )
    else
      removed = Map.new(saturated)
      distribute(Map.drop(caps, Map.keys(removed)), capacity - Enum.sum(Map.values(removed)), weights, Map.merge(result, removed))
    end
  end

  defp promoted(d, _granted), do: min(d.promoted, d.ready)
  defp ready(d, granted), do: d.ready - granted

  defp pass(order, want_fun, demands, limits, running, acc) do
    Enum.reduce(order, acc, fn {project, _} = group, {grants, free} ->
      d = Map.get(demands, group, %{ready: 0, promoted: 0})
      granted = Map.get(grants, group, 0)
      used_group = Map.get(running, group, 0) + granted
      used_project = used(running, project) + used(grants, project)

      n =
        Enum.min([
          want_fun.(d, granted),
          free,
          headroom(limits, group, used_group),
          headroom(limits, project, used_project)
        ])

      if n > 0, do: {Map.put(grants, group, granted + n), free - n}, else: {grants, free}
    end)
  end

  defp used(counts, project), do: for({{^project, _}, n} <- counts, reduce: 0, do: (acc -> acc + n))

  # :infinity sorts above every integer, so Enum.min ignores a missing limit.
  defp headroom(limits, key, used) do
    case Map.fetch(limits, key) do
      {:ok, limit} -> max(limit - used, 0)
      :error -> :infinity
    end
  end
end
