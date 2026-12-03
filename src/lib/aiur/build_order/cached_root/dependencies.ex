defmodule Aiur.BuildOrder.CachedRoot.Dependencies do
  @moduledoc false

  alias Aiur.{Bounded, TrackerIdentity}
  alias Aiur.BuildOrder.Dependency
  alias Aiur.GitHub.Access

  @spec changes(TrackerIdentity.repository()) :: map()
  def changes({owner, repo}) do
    name = String.downcase(owner <> "/" <> repo)

    Access.list(:issue_dependency, owner, repo)
    |> Enum.flat_map(fn
      {_, %{data: %{"blocked_issue_repo" => blocked_repo, "blocking_issue_repo" => blocker_repo} = edge} = entry}
      when is_binary(blocked_repo) and is_binary(blocker_repo) ->
        if String.downcase(blocked_repo) == name and String.downcase(blocker_repo) == name, do: [{edge, entry.fetched_at_ms}], else: []

      _unknown ->
        []
    end)
    |> Enum.group_by(fn {edge, _at} -> edge["blocked_issue_number"] end)
  end

  @spec for_issue(TrackerIdentity.t(), TrackerIdentity.repository(), list()) :: [Dependency.t()]
  def for_issue(identity, {owner, repo} = repository, changes) do
    {rows, read_at} =
      case Access.fetch_resource(Access.key(:issue_blocked_by, owner, repo, identity.identifier)) do
        {:ok, %{data: rows, fetched_at_ms: read_at}} when is_list(rows) -> {rows, read_at}
        _unavailable -> {[], -1}
      end

    blockers =
      rows
      |> Enum.flat_map(&local_blocker(&1, repository))
      |> Map.new()

    changes
    |> Enum.reduce(blockers, &apply_change(&1, &2, read_at, repository))
    |> Enum.sort_by(&elem(&1, 0))
    |> Enum.map(fn {_number, {blocker, url}} -> Dependency.new(identity, blocker, url) end)
  end

  defp apply_change({%{"blocking_issue_number" => number, "present" => false}, at}, blockers, read_at, _repository) when at >= read_at,
    do: Map.delete(blockers, number)

  defp apply_change({%{"blocking_issue_number" => number, "present" => true}, at}, blockers, read_at, {owner, repo} = repository) when at >= read_at do
    issue = Access.data(Access.key(:issue, owner, repo, number))
    Map.merge(blockers, Map.new(local_blocker(issue, repository)))
  end

  defp apply_change(_old, blockers, _read_at, _repository), do: blockers

  defp local_blocker(%{"html_url" => url, "number" => number} = issue, {owner, repo} = repository) when is_integer(number) do
    with {:ok, %{owner: target_owner, repository: target_repo}} <- Bounded.github_issue_repository(url),
         true <- String.downcase(target_owner) == String.downcase(owner) and String.downcase(target_repo) == String.downcase(repo),
         {:ok, identity} <- TrackerIdentity.from_github(issue, repository, repository) do
      [{number, {identity, url}}]
    else
      _unknown -> []
    end
  end

  defp local_blocker(_issue, _repository), do: []
end
