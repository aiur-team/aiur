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

  @spec for_issue(TrackerIdentity.t(), TrackerIdentity.repository(), list(), {[Dependency.t()], integer()}) :: [Dependency.t()]
  def for_issue(identity, repository, changes, retained) do
    {blockers, read_at} = baseline(identity, repository, retained)

    changes
    |> Enum.reduce(blockers, &apply_change(&1, &2, read_at, repository))
    |> Enum.sort_by(&elem(&1, 0))
    |> Enum.map(fn {_number, {blocker, url}} -> Dependency.new(identity, blocker, url) end)
  end

  defp baseline(identity, {owner, repo} = repository, {retained, observed_at}) do
    case Access.fetch_resource(Access.key(:issue_blocked_by, owner, repo, identity.identifier)) do
      {:ok, %{data: rows, fetched_at_ms: read_at}} when is_list(rows) and read_at >= observed_at ->
        {Map.new(Enum.flat_map(rows, &local_blocker(&1, repository))), read_at}

      _missing_or_older ->
        {Map.new(Enum.flat_map(retained, &retained_blocker(&1, repository))), observed_at}
    end
  end

  defp retained_blocker(%Dependency{source_connection: :blocked_by, blocker_identity: %TrackerIdentity{kind: :github, status: :joinable} = blocker, url: url}, {owner, repo}) do
    if String.downcase(blocker.owner) == String.downcase(owner) and String.downcase(blocker.repository) == String.downcase(repo),
      do: [{String.to_integer(blocker.identifier), {blocker, url}}],
      else: []
  end

  defp retained_blocker(_edge, _repository), do: []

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
         {:ok, identity} <- blocker_identity(issue, repository) do
      [{number, {identity, url}}]
    else
      _unknown -> []
    end
  end

  defp local_blocker(_issue, _repository), do: []

  defp blocker_identity(%{"node_id" => id} = issue, repository) when is_binary(id) and id != "",
    do: TrackerIdentity.from_github(issue, repository, repository)

  defp blocker_identity(%{"number" => number}, {owner, repo} = repository) do
    case Access.data(Access.key(:issue, owner, repo, number)) do
      %{} = issue -> TrackerIdentity.from_github(issue, repository, repository)
      _missing -> :error
    end
  end
end
