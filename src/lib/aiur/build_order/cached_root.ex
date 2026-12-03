defmodule Aiur.BuildOrder.CachedRoot do
  @moduledoc "Build Order fallback from issue, membership, and dependency observations already held by the daemon."

  alias Aiur.TrackerIdentity
  alias Aiur.BuildOrder.{Catalog, Member, ProviderHealth, RootSummary, SelectedRoot}
  alias Aiur.BuildOrder.CachedRoot.Dependencies
  alias Aiur.BuildOrder.GraphProjection.Snapshot
  alias Aiur.GitHub.Access

  @spec project(Snapshot.t(), Snapshot.t()) :: Snapshot.t()
  def project(
        %Snapshot{scope: {:selected, identity}, repository: repository, authority_epoch: epoch} = selected,
        %Snapshot{data: %Catalog{} = catalog, repository: repository, authority_epoch: epoch} = snapshot
      ) do
    with %RootSummary{member_count: count} = root when is_integer(count) and count > 0 <- catalog_root(catalog, identity),
         numbers when length(numbers) == count <- member_numbers(repository, String.to_integer(identity.identifier)),
         members when length(members) == count <- members(numbers, root, repository) do
      health = ProviderHealth.new(snapshot.generation, :stale, false, observed_at: snapshot.health.observed_at, failure: :partial_graph_observations)
      %{selected | generation: snapshot.generation, data: SelectedRoot.new(root, members, health), health: health}
    else
      _unavailable -> selected
    end
  end

  def project(selected, _catalog), do: selected

  defp catalog_root(catalog, identity) do
    case Catalog.select(catalog, identity) do
      {status, root} when status in [:ok, :provider_stale] -> root
      _unknown -> nil
    end
  end

  defp member_numbers({owner, repo}, root) do
    case Access.membership_snapshot(owner, repo) do
      {:ok, entries} ->
        for {_key, %{data: %{"present" => true, "parent_issue_number" => ^root, "sub_issue_number" => number} = edge}} <- entries,
            local_membership?(edge, owner <> "/" <> repo),
            do: number

      _unavailable ->
        []
    end
  end

  defp local_membership?(%{"parent_issue_repo" => parent, "sub_issue_repo" => member}, repository) when is_binary(parent) and is_binary(member),
    do: String.downcase(parent) == String.downcase(repository) and String.downcase(member) == String.downcase(repository)

  defp local_membership?(_edge, _repository), do: false

  defp members(numbers, root, repository) do
    changes = Dependencies.changes(repository)
    numbers |> Enum.sort() |> Enum.flat_map(&member(&1, root, repository, Map.get(changes, &1, [])))
  end

  defp member(number, root, {owner, repo} = repository, changes) do
    with %{} = issue <- Access.data(Access.key(:issue, owner, repo, number)),
         {:ok, identity} <- TrackerIdentity.from_github(issue, repository, repository) do
      labels = Access.data(Access.key(:issue_labels, owner, repo, number)) || issue["labels"] || []
      dependencies = Dependencies.for_issue(identity, repository, changes)

      [
        Member.new(%{
          identity: identity,
          parent_identity: root.identity,
          title: issue["title"],
          url: issue["html_url"],
          labels: for(%{"name" => name} <- List.wrap(labels), do: name),
          state: issue["state"],
          state_reason: issue["state_reason"],
          created_at: timestamp(issue["created_at"]),
          updated_at: timestamp(issue["updated_at"]),
          dependencies: dependencies,
          connection_counts: %{blocked_by: length(dependencies), blocking: 0}
        })
      ]
    else
      _missing -> []
    end
  end

  defp timestamp(value) when is_binary(value) do
    case DateTime.from_iso8601(value) do
      {:ok, date, _offset} -> date
      _invalid -> nil
    end
  end

  defp timestamp(_value), do: nil
end
