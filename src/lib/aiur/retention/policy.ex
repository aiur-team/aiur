defmodule Aiur.Retention.Policy do
  @moduledoc "Pure candidate selection and reclaimable-space accounting."

  @type workspace :: %{
          required(:path) => Path.t(),
          required(:repository) => String.t(),
          required(:ticket_state) => String.t(),
          required(:closed_at) => DateTime.t() | nil,
          required(:labels) => [String.t()],
          required(:modified_at) => DateTime.t(),
          optional(:bytes) => non_neg_integer()
        }

  @spec workspace_candidates([workspace()], keyword()) :: [map()]
  def workspace_candidates(workspaces, opts) do
    now = Keyword.fetch!(opts, :now)
    days = Keyword.fetch!(opts, :closed_days)
    newest_count = Keyword.fetch!(opts, :newest_per_repository)
    cutoff = DateTime.add(now, -days * 86_400, :second)
    newest = newest_paths(workspaces, newest_count)

    workspaces
    |> Enum.filter(&eligible_workspace?(&1, cutoff, newest))
    |> Enum.map(fn workspace ->
      %{path: workspace.path, repository: workspace.repository, rule: :closed_workspace, bytes: Map.get(workspace, :bytes, 0)}
    end)
  end

  @spec report([map()]) :: %{reclaimable_bytes: non_neg_integer(), rules: map(), candidates: [map()]}
  def report(candidates) do
    by_rule = Enum.group_by(candidates, & &1.rule)

    %{reclaimable_bytes: Enum.reduce(candidates, 0, &(&1.bytes + &2)), rules: Map.new(by_rule, fn {rule, rows} -> {rule, Enum.reduce(rows, 0, &(&1.bytes + &2))} end), candidates: candidates}
  end

  defp eligible_workspace?(workspace, cutoff, newest) do
    workspace.ticket_state in ["closed", "done"] and
      match?(%DateTime{}, workspace.closed_at) and DateTime.compare(workspace.closed_at, cutoff) != :gt and
      not protected_label?(workspace.labels) and workspace.path not in newest
  end

  defp protected_label?(labels) do
    Enum.any?(labels, fn label ->
      normalized = String.downcase(label)

      normalized in ["keep", "paused", "parked", "agent:paused", "agent:parked", "nuc:parked"] or String.ends_with?(normalized, ":keep") or String.ends_with?(normalized, ":paused") or
        String.ends_with?(normalized, ":parked")
    end)
  end

  defp newest_paths(workspaces, count) do
    workspaces
    |> Enum.group_by(& &1.repository)
    |> Enum.flat_map(fn {_repository, rows} ->
      rows
      |> Enum.sort_by(&DateTime.to_unix(&1.modified_at), :desc)
      |> Enum.take(count)
      |> Enum.map(& &1.path)
    end)
  end
end
