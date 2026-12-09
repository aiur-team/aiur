defmodule Aiur.GitHub.TrackerBlockedByTest do
  use Aiur.TestSupport
  alias Aiur.GitHub.{BoundedBlockedBy, ResourceStore, Tracker}

  @token_key {Aiur.GitHub.Access.Token, :resolved_token}

  setup do
    write_workflow_file!(Workflow.workflow_file_path(), tracker_kind: "github", tracker_repo: "owner/repo")
    previous = :persistent_term.get(@token_key, :unset)
    :persistent_term.put(@token_key, nil)
    ResourceStore.reset()

    on_exit(fn ->
      ResourceStore.reset()
      if previous == :unset, do: :persistent_term.erase(@token_key), else: :persistent_term.put(@token_key, previous)
    end)

    :ok
  end

  test "fresh held edges succeed without credentials or a request" do
    put_blockers([%{"number" => 3, "state" => "open", "repository_url" => "https://api.github.com/repos/owner/repo"}])
    assert Tracker.blocked_by("77") == {:ok, ["3"]}
    assert Aiur.Tracker.blocked_by("77") == {:ok, ["3"]}
    assert Tracker.blocked_by("unheld") == {:error, :missing_github_token}
  end

  test "external and malformed edges cannot become local issue numbers" do
    put_blockers([%{"number" => 3, "state" => "open", "repository_url" => "https://api.github.com/repos/other/repo"}])
    assert Tracker.blocked_by("77") == {:error, :external_edge}
    put_blockers([%{"number" => 3, "state" => "open"}])
    assert Tracker.blocked_by("77") == {:error, :invalid_native_edge}
  end

  test "empty edge lists succeed and unsupported tracker facade fails closed" do
    put_blockers([])
    assert Tracker.blocked_by("77") == {:ok, []}
    write_workflow_file!(Workflow.workflow_file_path(), tracker_kind: "linear")
    assert Aiur.Tracker.blocked_by("77") == {:error, :unsupported}
  end

  test "a closed issue is never read: no held edges means no prerequisites, not a fetch" do
    ResourceStore.put_resource(ResourceStore.key(:issue, "owner", "repo", "88"), %{"number" => 88, "state" => "closed"}, source: :fetch)
    assert Tracker.blocked_by("88") == {:ok, []}
    assert Tracker.blocked_by("89") == {:error, :missing_github_token}
  end

  test "a reopened or stale-closed issue is read again, not served as closed" do
    key = ResourceStore.key(:issue, "owner", "repo", "90")
    ResourceStore.put_resource(key, %{"number" => 90, "state" => "closed"}, source: :fetch)
    assert Tracker.blocked_by("90") == {:ok, []}
    ResourceStore.put_resource(key, %{"number" => 90, "state" => "open"}, source: :fetch)
    assert Tracker.blocked_by("90") == {:error, :missing_github_token}

    ResourceStore.put_resource(key, %{"number" => 90, "state" => "closed"}, source: :fetch)
    [{^key, entry}] = :ets.lookup(ResourceStore.Table, key)
    stale_at_ms = System.system_time(:millisecond) - BoundedBlockedBy.max_age_ms() - 1
    :ets.insert(ResourceStore.Table, {key, %{entry | fetched_at_ms: stale_at_ms}})
    assert Tracker.blocked_by("90") == {:error, :missing_github_token}
  end

  defp put_blockers(blockers) do
    ResourceStore.put_resource(ResourceStore.key(:issue_blocked_by, "owner", "repo", "77"), blockers, source: :fetch)

    for blocker <- blockers do
      repo = if blocker["repository_url"] == "https://api.github.com/repos/other/repo", do: "other", else: "owner"
      ResourceStore.put_resource(ResourceStore.key(:issue, repo, "repo", "3"), blocker, source: :fetch)
    end
  end
end
