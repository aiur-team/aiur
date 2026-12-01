defmodule Aiur.Retention.Policy do
  @moduledoc "Aggregates reclaimable auxiliary-data candidates."

  @spec report([map()]) :: %{reclaimable_bytes: non_neg_integer(), rules: map(), candidates: [map()]}
  def report(candidates) do
    by_rule = Enum.group_by(candidates, & &1.rule)

    %{
      reclaimable_bytes: Enum.reduce(candidates, 0, &(&1.bytes + &2)),
      rules: Map.new(by_rule, fn {rule, rows} -> {rule, Enum.reduce(rows, 0, &(&1.bytes + &2))} end),
      candidates: candidates
    }
  end
end
