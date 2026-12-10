defmodule Aiur.GitHub.CIRecoveryObservationTest do
  use Aiur.TestSupport

  import Aiur.GitHub.ClientTestSupport, only: [setup_client: 0]

  alias Aiur.GitHub.{CIRecovery, ResourceStore}

  setup do
    setup_client()
  end

  test "pending rerun reads wait for the per-head backoff and revalidate with an ETag" do
    parent = self()
    id = System.unique_integer([:positive])
    run = %{"head_sha" => "first", "status" => "in_progress", "run_attempt" => 2}

    request = fn %{url: url} = call ->
      assert url =~ "/actions/runs/#{id}"
      send(parent, {:run_read, call[:etag]})
      if call[:etag], do: {:ok, %{status: 304}}, else: {:ok, %{status: 200, body: run, headers: [{"etag", "rerun"}]}}
    end

    opts = [request_fun: request]
    previous = %{"id" => id, "attempt" => 1}
    assert {:ok, ^run} = CIRecovery.poll_rerun(previous, "first", opts)
    assert_received {:run_read, nil}
    assert {:ok, ^run} = CIRecovery.poll_rerun(previous, "first", opts)
    refute_received {:run_read, _}

    key = ResourceStore.key_for_repo(:ci_rerun_observation, "owner/repo", "first:#{id}:1")
    assert {:ok, entry} = ResourceStore.fetch(key)
    true = :ets.insert(ResourceStore.Table, {key, %{entry | fetched_at_ms: entry.fetched_at_ms - 60_001}})

    assert {:ok, ^run} = CIRecovery.poll_rerun(previous, "first", opts)
    assert_received {:run_read, "rerun"}
    assert {:ok, ^run} = CIRecovery.poll_rerun(previous, "next", opts)
    assert_received {:run_read, nil}
  end
end
