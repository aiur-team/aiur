defmodule Aiur.BuildOrder.CachedRootTest do
  use Aiur.TestSupport

  alias Aiur.BuildOrder.{CachedRoot, Catalog, ProviderHealth, RootSummary, SelectedRoot}
  alias Aiur.BuildOrder.GraphProjection.Snapshot
  alias Aiur.GitHub.ResourceStore
  alias Aiur.TrackerIdentity

  @repository {"owner", "repo"}

  test "a cold selected graph uses observed membership and dependencies while exposing incomplete evidence" do
    {root_issue, root_identity} = issue(94_201)
    {first, first_identity} = issue(94_202)
    {second, second_identity} = issue(94_203)
    healthy = ProviderHealth.new(1, :healthy, true)
    root = RootSummary.new(%{identity: root_identity, title: root_issue["title"], url: root_issue["html_url"], member_count: 2})
    catalog = %Snapshot{scope: :catalog, repository: @repository, generation: 1, data: Catalog.new([root], healthy), health: healthy}
    selected = %Snapshot{scope: {:selected, root_identity}, repository: @repository, generation: :unknown, health: %ProviderHealth{}}

    membership = %{"present" => true, "parent_issue_number" => 94_201, "parent_issue_repo" => "owner/repo", "sub_issue_repo" => "owner/repo"}
    record(:sub_issue, "94201:94202", Map.put(membership, "sub_issue_number", 94_202))
    record(:sub_issue, "94201:94203", Map.put(membership, "sub_issue_number", 94_203))
    record(:issue, 94_202, first)
    assert CachedRoot.project(selected, catalog) == selected

    record(:issue, 94_203, second)
    edge = %{"present" => true, "blocked_issue_number" => 94_203, "blocking_issue_number" => 94_202, "blocked_issue_repo" => "owner/repo", "blocking_issue_repo" => "owner/repo"}
    record(:issue_dependency, "94203:94202", edge)

    assert %Snapshot{
             health: %ProviderHealth{state: :stale, complete?: false},
             data: %SelectedRoot{
               members: [
                 %{identity: ^first_identity},
                 %{identity: ^second_identity, dependencies: [%{blocker_identity: ^first_identity, blocked_identity: ^second_identity}]}
               ]
             }
           } = CachedRoot.project(selected, catalog)

    blocked_by_key = ResourceStore.key(:issue_dependency, "owner", "repo", "94203:94202")
    ResourceStore.forget(blocked_by_key)
    record(:issue_blocked_by, 94_203, [Map.delete(first, "node_id")])

    assert %Snapshot{data: %SelectedRoot{members: [_, %{dependencies: [%{blocker_identity: ^first_identity}]}]}} =
             retained = CachedRoot.project(selected, catalog)

    retained = put_in(retained.health.observed_at, DateTime.add(DateTime.utc_now(), -10, :second))
    ResourceStore.forget(ResourceStore.key(:issue_blocked_by, "owner", "repo", 94_203))

    assert %Snapshot{data: %SelectedRoot{members: [_, %{dependencies: [%{blocker_identity: ^first_identity}]}]}} =
             CachedRoot.project(retained, catalog)

    record(:issue_dependency, "94203:94202", Map.put(edge, "present", false))
    assert %Snapshot{data: %SelectedRoot{members: [_, %{dependencies: []}]}} = CachedRoot.project(retained, catalog)

    record(:sub_issue, "94201:94202", Map.merge(membership, %{"sub_issue_number" => 94_202, "present" => false}))
    record(:sub_issue, "94201:94203", Map.merge(membership, %{"sub_issue_number" => 94_203, "present" => false}))
    empty_catalog = %{catalog | data: Catalog.new([%{root | member_count: 0}], healthy)}
    assert %Snapshot{data: %SelectedRoot{members: []}, health: %ProviderHealth{complete?: false}} = CachedRoot.project(retained, empty_catalog)
  end

  defp issue(number) do
    raw = %{
      "number" => number,
      "node_id" => "NODE-#{number}",
      "title" => "Ticket #{number}",
      "html_url" => "https://github.com/owner/repo/issues/#{number}",
      "state" => "open",
      "updated_at" => DateTime.utc_now() |> DateTime.to_iso8601()
    }

    {:ok, identity} = TrackerIdentity.from_github(raw, @repository, @repository)
    {raw, identity}
  end

  defp record(type, id, body) do
    key = ResourceStore.key(type, "owner", "repo", id)
    on_exit(fn -> ResourceStore.forget(key) end)
    assert :ok = ResourceStore.put_resource(key, body, source: :fetch, version: DateTime.utc_now() |> DateTime.to_iso8601())
  end
end
