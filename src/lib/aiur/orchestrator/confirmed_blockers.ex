defmodule Aiur.Orchestrator.ConfirmedBlockers do
  @moduledoc false

  alias Aiur.AgentRunner.DeclaredBlockers
  alias Aiur.GitHub.Tracker
  alias Aiur.Issue
  alias Aiur.StartTrigger.ProgressStore

  @spec holding(Issue.t()) :: [map()]
  def holding(%Issue{} = issue) do
    for {id, confirmed_at} <- DeclaredBlockers.confirmed(issue.identifier || issue.id),
        not resolved?(id, confirmed_at),
        do: %{id: id, identifier: id, state: nil, confirmed?: true}
  end

  defp resolved?(id, confirmed_at), do: Tracker.confirmed_blocker_resolved?(id, confirmed_at, ProgressStore.lookup(id))
end
