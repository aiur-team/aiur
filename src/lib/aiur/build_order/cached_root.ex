defmodule Aiur.BuildOrder.CachedRoot do
  @moduledoc "Build Order fallback from issue, membership, and dependency observations already held by the daemon."

  alias Aiur.{Bounded, TrackerIdentity}
  alias Aiur.BuildOrder.{Catalog, CatalogStore, Dependency, Member, ProviderHealth, RootSummary, SelectedRoot}
  alias Aiur.BuildOrder.GraphProjection.Snapshot
  alias Aiur.GitHub.Access

  @spec project(Snapshot.t(), Snapshot.t()) :: Snapshot.t()
  def project(
        %Snapshot{scope: {:selected, identity}, repository: repository, authority_epoch: epoch} = selected,
        %Snapshot{data: %Catalog{} = catalog, repository: repository, authority_epoch: epoch} = snapshot
      ) do
    with %RootSummary{member_count: count} = root when is_integer(count) and count > 0 <- catalog_root(catalog, identity),
         numbers when length(numbers) == count <- Map.get(CatalogStore.member_numbers(repository), String.to_integer(identity.identifier), []),
         members when length(members) == count <- Enum.flat_map(numbers, &member(&1, root, repository)) do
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

  defp member(number, root, {owner, repo} = repository) do
    with %{} = issue <- Access.data(Access.key(:issue, owner, repo, number)),
         {:ok, identity} <- TrackerIdentity.from_github(issue, repository, repository) do
      labels = Access.data(Access.key(:issue_labels, owner, repo, number)) || issue["labels"] || []
      dependencies = edges(identity, repository)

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

  defp edges(identity, {owner, repo}) do
    case Access.data(Access.key(:issue_blocked_by, owner, repo, identity.identifier)) do
      rows when is_list(rows) -> Enum.flat_map(rows, &dependency(&1, identity))
      _missing -> []
    end
  end

  defp dependency(%{"html_url" => url} = row, identity) do
    with {:ok, %{owner: owner, repository: repo}} <- Bounded.github_issue_repository(url),
         {:ok, target} <- TrackerIdentity.from_github(row, {owner, repo}, {owner, repo}) do
      [Dependency.new(identity, target, url)]
    else
      _unresolved -> []
    end
  end

  defp dependency(_row, _identity), do: []

  defp timestamp(value) when is_binary(value) do
    case DateTime.from_iso8601(value) do
      {:ok, date, _offset} -> date
      _invalid -> nil
    end
  end

  defp timestamp(_value), do: nil
end
