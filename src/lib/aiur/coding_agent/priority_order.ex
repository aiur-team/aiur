defmodule Aiur.CodingAgent.PriorityOrder do
  @moduledoc """
  Orders headroom candidates by `agent.priority`, including `backend@account` entries.

  A candidate takes the index of the first entry naming its `backend@account`, else its
  bare backend, so one order can interleave accounts and backends. The stable sort keeps
  routing order within one index.
  """

  alias Aiur.Config
  alias Aiur.Config.RoutingValue

  @doc "Candidates with `:priority_index` set, sorted by it. Pass `priority:` to override the configured entries."
  @spec order([map()], keyword()) :: [map()]
  def order(candidates, opts) do
    entries = Keyword.get_lazy(opts, :priority, &configured/0)

    candidates
    |> Enum.map(&Map.put(&1, :priority_index, index(entries, &1)))
    |> Enum.sort_by(& &1.priority_index)
  end

  defp index(entries, candidate) do
    Enum.find_index(entries, fn entry ->
      RoutingValue.routing_backend(entry) == candidate.backend and RoutingValue.routing_account(entry) in [nil, candidate.account]
    end) || length(entries)
  end

  defp configured do
    Config.agent_priority()
  rescue
    _ -> []
  end
end
