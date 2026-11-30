defmodule Aiur.Gateway.Placement do
  @moduledoc "Bridges dispatch facts and the bundled Rust gateway placement policy."

  alias Aiur.Gateway.{Capabilities, PlacementFacts}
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
    case Capabilities.requirements(issue) do
      [] -> :unchanged
      requirements -> place_unassigned(observed, String.downcase(repo), self, issue, requirements, opts)
    end
  end

  defp place_unassigned(observed, repo, self, issue, requirements, opts) do
    if Projection.gateway_labels(issue.labels) == [] and available_owner?(observed) do
      pick(repo, self, issue, requirements, opts)
    else
      check_local(requirements, opts)
    end
  end

  defp available_owner?(%{record: nil}), do: true
  defp available_owner?(%{record: %{state: "released"}}), do: true
  defp available_owner?(_), do: false

  defp check_local(requirements, opts) do
    capabilities = Keyword.get_lazy(opts, :placement_capabilities, &Capabilities.advertised/0)
    local = %{capabilities: capabilities, priority: nil, slots: 0}

    case policy("check", requirements, [local]) do
      {:ok, "local"} -> :unchanged
      {:ok, "none"} -> {:hold, {:requirements_not_met, requirements}}
      :error -> {:hold, :policy_unavailable}
    end
  end

  defp pick(repo, self, issue, requirements, opts) do
    slots = Keyword.get(opts, :placement_slots, 0)
    local = PlacementFacts.local(repo, self, slots)
    local = %{local | capabilities: Keyword.get(opts, :placement_capabilities, local.capabilities)}
    live = Keyword.get(opts, :placement_live_instances, [])
    peers = PlacementFacts.peers(live, repo, issue, self.gateway_id)
    candidates = Enum.sort_by([local | peers], &{&1.gateway_id, &1.daemon_key})

    case policy("rank", requirements, candidates) do
      {:ok, "none"} -> {:hold, {:no_eligible_gateway, requirements}}
      {:ok, result} -> selected(result, candidates, requirements, self)
      :error -> {:hold, :policy_unavailable}
    end
  end

  defp selected(result, candidates, requirements, self) do
    with [index, count] <- String.split(result, " "),
         {index, ""} when index >= 0 <- Integer.parse(index),
         %{} = target <- Enum.at(candidates, index) do
      reason = "#{count} eligible; priority #{target.priority || "unset"}; #{target.slots} free slot(s); matches #{Enum.join(requirements, ", ")}"
      target = Map.take(target, [:gateway_id, :gateway_label, :daemon_key])
      kind = if target.gateway_id == self.gateway_id, do: "dispatch", else: "transfer"
      actor = %{kind: "daemon", id: self.daemon_key}

      {:place, Map.merge(target, %{actor: actor, reason: kind, note: String.slice("Automatic placement: " <> reason, 0, 500)})}
    else
      _ -> {:hold, :policy_unavailable}
    end
  end

  defp policy(mode, requirements, candidates) do
    rows = Enum.map(candidates, &Enum.join([&1.priority || "", &1.slots | &1.capabilities], ","))
    executable = Application.app_dir(:aiur, "priv/gateway-placement-policy")

    case System.cmd(executable, [mode | requirements] ++ ["--" | rows]) do
      {output, 0} -> {:ok, String.trim(output)}
      _ -> :error
    end
  rescue
    _ in [ArgumentError, ErlangError] -> :error
  end
end
