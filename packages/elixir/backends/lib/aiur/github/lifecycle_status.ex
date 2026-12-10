defmodule Aiur.GitHub.LifecycleStatus do
  @moduledoc "Reads the Beads status independently of the GitHub workflow phase."

  alias Aiur.GitHub.LabelNames

  @categories %{
    "open" => "active",
    "in_progress" => "wip",
    "blocked" => "wip",
    "deferred" => "frozen",
    "closed" => "done"
  }

  @legacy %{
    "todo" => "open",
    "rework" => "open",
    "in-progress" => "in_progress",
    "ci-wait" => "in_progress",
    "human-review" => "in_progress",
    "merging" => "in_progress",
    "error" => "blocked",
    "budget-exhausted" => "deferred",
    "done" => "closed",
    "cancelled" => "closed",
    "needs-triage" => "deferred"
  }

  @spec read(String.t() | nil, [String.t()], [String.t()], String.t()) :: {String.t() | nil, String.t() | nil}
  def read("closed", _labels, _legacy_states, _prefix), do: {"closed", "done"}

  def read(github_state, labels, legacy_states, prefix) do
    status =
      case Enum.uniq(for "status:" <> name <- labels, is_map_key(@categories, name), do: name) do
        [canonical] -> canonical
        [] -> legacy(labels, legacy_states, prefix, github_state == "open")
        _conflict -> nil
      end

    {status, @categories[status]}
  end

  defp legacy(labels, states, prefix, open?) do
    holds = ["needs-triage", "human:todo"] ++ LabelNames.paused_labels(prefix) ++ LabelNames.parked_labels(prefix) ++ LabelNames.queued_labels(prefix)

    case states do
      [state] -> if Enum.any?(holds, &(&1 in labels)), do: "deferred", else: claimed(@legacy[state], labels, prefix)
      [] -> if Enum.any?(holds, &(&1 in labels)) or (open? and not foreign_workflow?(labels, prefix)), do: "deferred"
      _conflict -> nil
    end
  end

  # Beads: a claim sets in_progress. An `aiur take` hold is the Executor's claim on a ready ticket.
  defp claimed("open", labels, prefix) do
    if Enum.any?(labels, &String.starts_with?(&1, LabelNames.executor_label_prefix(prefix))), do: "in_progress", else: "open"
  end

  defp claimed(status, _labels, _prefix), do: status

  defp foreign_workflow?(labels, prefix) do
    Enum.any?(labels, fn label ->
      case String.split(label, ":", parts: 2) do
        [owner, state] when owner != prefix -> is_map_key(@legacy, state) or state == "canceled"
        _label -> false
      end
    end)
  end
end
