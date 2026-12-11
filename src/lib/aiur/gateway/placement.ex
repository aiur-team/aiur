defmodule Aiur.Gateway.Placement do
  @moduledoc "Bridges dispatch facts and the bundled Rust gateway placement policy."

  alias Aiur.Gateway.{Capabilities, PlacementCache, PlacementFacts}
  alias Aiur.Ownership.Projection

  @type plan :: :unchanged | {:place, map()} | {:hold, term()}

  @spec check(map(), keyword()) :: :unchanged | {:hold, term()}
  def check(issue, opts) do
    case Capabilities.requirements(issue) do
      [] -> :unchanged
      requirements -> check_local(requirements, opts)
    end
  end

  @spec plan(map(), String.t(), map(), Aiur.Issue.t(), keyword()) :: plan()
  def plan(observed, repo, self, issue, opts) do
    requirements = Capabilities.requirements(issue)

    if requirements == [] and Keyword.get(opts, :placement_live_instances, []) == [] do
      :unchanged
    else
      place_unassigned(observed, String.downcase(repo), self, issue, requirements, opts)
    end
  end

  defp place_unassigned(observed, repo, self, issue, requirements, opts) do
    if Projection.gateway_labels(issue.labels) == [] and available_owner?(observed) do
      pick(repo, self, issue, requirements, opts)
    else
      if requirements == [], do: :unchanged, else: check_local(requirements, opts)
    end
  end

  defp available_owner?(%{record: nil}), do: true
  defp available_owner?(%{record: %{state: "released"}}), do: true
  defp available_owner?(_), do: false

  defp check_local(requirements, opts) do
    cache = Keyword.get(opts, :placement_cache, PlacementCache)

    case PlacementCache.facts(cache) do
      {:ok, facts} ->
        local = %{capabilities: capabilities(facts, opts), priority: nil, slots: 0}

        case policy(cache, "check", requirements, [local]) do
          {:ok, "local"} -> :unchanged
          {:ok, "none"} -> {:hold, {:requirements_not_met, requirements}}
          other -> hold(other)
        end

      other ->
        hold(other)
    end
  end

  defp pick(repo, self, issue, requirements, opts) do
    cache = Keyword.get(opts, :placement_cache, PlacementCache)

    case PlacementCache.facts(cache) do
      {:ok, facts} ->
        candidates = candidates(repo, self, issue, facts, opts)
        rank(cache, requirements, candidates, self)

      other ->
        hold(other)
    end
  end

  defp rank(_cache, [], [_local], _self), do: :unchanged

  defp rank(cache, requirements, candidates, self) do
    case policy(cache, "rank", requirements, candidates) do
      {:ok, "none"} -> {:hold, {:no_eligible_gateway, requirements}}
      {:ok, result} -> selected(result, candidates, requirements, self)
      other -> hold(other)
    end
  end

  defp candidates(repo, self, issue, facts, opts) do
    local = Map.merge(self, %{capabilities: capabilities(facts, opts), priority: facts.priorities[repo], slots: Keyword.get(opts, :placement_slots, 0)})
    peers = PlacementFacts.peers(Keyword.get(opts, :placement_live_instances, []), repo, issue, self.gateway_id, facts.pins)
    Enum.sort_by([local | peers], &{&1.gateway_id, &1.daemon_key})
  end

  defp capabilities(facts, opts), do: Keyword.get(opts, :placement_capabilities, facts.capabilities)

  defp hold(:pending), do: {:hold, :policy_pending}
  defp hold(_), do: {:hold, :policy_unavailable}

  defp selected(result, candidates, requirements, self) do
    with [index, count] <- String.split(result, " "),
         {index, ""} when index >= 0 <- Integer.parse(index),
         %{} = target <- Enum.at(candidates, index) do
      matching = if requirements == [], do: "no capability requirements", else: "matches #{Enum.join(requirements, ", ")}"
      reason = "#{count} eligible; priority #{target.priority || "unset"}; #{target.slots} free slot(s); #{matching}"
      target = Map.take(target, [:gateway_id, :gateway_label, :daemon_key])
      kind = if target.gateway_id == self.gateway_id, do: "dispatch", else: "transfer"
      actor = %{kind: "daemon", id: self.daemon_key}

      {:place, Map.merge(target, %{actor: actor, reason: kind, note: String.slice("Automatic placement: " <> reason, 0, 500)})}
    else
      _ -> {:hold, :policy_unavailable}
    end
  end

  defp policy(cache, mode, requirements, candidates) do
    rows = Enum.map(candidates, &Enum.join([&1.priority || "", &1.slots | Enum.sort(&1.capabilities)], ","))
    PlacementCache.decision(cache, [mode | Enum.sort(requirements)] ++ ["--" | rows])
  end
end
