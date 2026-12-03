defmodule Aiur.BuildOrder.CachedRootTest do
  use Aiur.TestSupport

  alias Aiur.BuildOrder.{CachedRoot, Catalog, ProviderHealth, RootSummary, SelectedRoot}
  alias Aiur.BuildOrder.GraphProjection.Snapshot
  alias Aiur.GitHub.ResourceStore
  alias Aiur.TrackerIdentity

  @repository {"owner", "repo"}

  test "a cold selected graph uses observed membership and dependencies while exposing incomplete evidence" do
    {root_issue, root_identity} = issue(94201)
    {first, first_identity} = issue(94202)
    {second, second_identity} = issue(94203)
    healthy = ProviderHealth.new(1, :healthy, true)
    root = RootSummary.new(%{identity: root_identity, title: root_issue["title"], url: root_issue["html_url"], member_count: 2})
    catalog = %Snapshot{scope: :catalog, repository: @repository, generation: 1, data: Catalog.new([root], healthy), health: healthy}
    selected = %Snapshot{scope: {:selected, root_identity}, repository: @repository, generation: :unknown, health: %ProviderHealth{}}

    record(:sub_issue, "94201:94202", %{"present" => true, "parent_issue_number" => 94201, "sub_issue_number" => 94202})
    record(:sub_issue, "94201:94203", %{"present" => true, "parent_issue_number" => 94201, "sub_issue_number" => 94203})
    record(:issue, 94202, first)
    assert CachedRoot.project(selected, catalog) == selected

    record(:issue, 94203, second)
    record(:issue_blocked_by, 94203, [first])

    assert %Snapshot{
             health: %ProviderHealth{state: :stale, complete?: false},
             data: %SelectedRoot{
               members: [
                 %{identity: ^first_identity},
                 %{identity: ^second_identity, dependencies: [%{blocker_identity: ^first_identity, blocked_identity: ^second_identity}]}
               ]
             }
           } = CachedRoot.project(selected, catalog)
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
