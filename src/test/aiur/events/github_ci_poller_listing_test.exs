defmodule Aiur.Events.GithubCIPollerListingTest do
  use Aiur.TestSupport
  import Aiur.TestSupport.CIPollerFixture

  alias Aiur.GitHub.ResourceStore
  alias Aiur.TestSupport.CIPollerFixture.BlockingRequest

  setup :ci_poller_env

  test "uses one shared listing before and after parallel check reads" do
    key = ResourceStore.key_for_repo(:branch_pull_request_listing_all, "owner/repo", "open:1")
    ResourceStore.drop_data(key)
    on_exit(fn -> ResourceStore.drop_data(key) end)

    parent = self()
    {:ok, listing_reads} = Agent.start_link(fn -> [] end)
    {:ok, request_events} = Agent.start_link(fn -> [] end)
    etag = ~s("open-prs-v1")

    request_fun = fn %{url: url} = request ->
      cond do
        String.contains?(url, "/pulls?") ->
          Agent.update(listing_reads, &[Map.get(request, :etag) | &1])
          Agent.update(request_events, &[:pull_request_listing | &1])

          case Map.get(request, :etag) do
            nil ->
              {:ok,
               %{
                 status: 200,
                 headers: [{"etag", etag}],
                 body: [
                   %{"number" => 71, "head" => pr_head("aiur/42", "sha-42"), "base" => %{"ref" => "main"}},
                   %{"number" => 72, "head" => pr_head("aiur/43", "sha-43"), "base" => %{"ref" => "main"}}
                 ]
               }}

            ^etag ->
              {:ok, %{status: 304, headers: [{"etag", etag}]}}
          end

        String.contains?(url, "/check-runs?") ->
          sha = String.split(url, "/") |> Enum.at(-2)
          Agent.update(request_events, &[{:check_runs, sha} | &1])
          send(parent, {:check_runs, sha})
          {:ok, %{status: 200, body: %{"check_runs" => []}}}

        String.ends_with?(url, "/status") ->
          sha = String.split(url, "/") |> Enum.at(-2)
          Agent.update(request_events, &[{:commit_status, sha} | &1])
          send(parent, {:commit_status, sha})
          {:ok, %{status: 200, body: %{"state" => "success", "statuses" => []}}}
      end
    end

    assert {:ok, %{errors: [], results: results}} = poll(["42", "43"], request_fun: request_fun, base_branch: "main")
    assert length(results) == 2
    assert [nil, ^etag] = Agent.get(listing_reads, &Enum.reverse/1)
    [first_event | remaining_events] = Agent.get(request_events, &Enum.reverse/1)
    [last_event] = Enum.take(remaining_events, -1)
    assert first_event == :pull_request_listing
    assert last_event == :pull_request_listing

    assert MapSet.new(Enum.drop(remaining_events, -1)) ==
             MapSet.new([
               {:check_runs, "sha-42"},
               {:commit_status, "sha-42"},
               {:check_runs, "sha-43"},
               {:commit_status, "sha-43"}
             ])

    reads =
      for _ <- 1..4 do
        receive_barrier({kind, target})
        assert kind in [:check_runs, :commit_status]
        {kind, target}
      end

    assert MapSet.new(reads) ==
             MapSet.new([
               {:check_runs, "sha-42"},
               {:commit_status, "sha-42"},
               {:check_runs, "sha-43"},
               {:commit_status, "sha-43"}
             ])

    assert [nil, ^etag] = Agent.get(listing_reads, &Enum.reverse/1)
  end

  test "a slow base repair in one final recheck does not delay another target" do
    parent = self()
    {:ok, blocking_request} = BlockingRequest.start_link(parent)
    etag = ~s("open-prs-v1")

    request_fun = fn %{url: url} = request ->
      cond do
        String.contains?(url, "/pulls?") and is_nil(Map.get(request, :etag)) ->
          {:ok,
           %{
             status: 200,
             headers: [{"etag", etag}],
             body: [
               %{"number" => 71, "head" => pr_head("aiur/42", "sha-42"), "base" => %{"ref" => "main"}},
               %{"number" => 72, "head" => pr_head("aiur/43", "sha-43"), "base" => %{"ref" => "main"}}
             ]
           }}

        String.contains?(url, "/pulls?") ->
          {:ok,
           %{
             status: 200,
             headers: [{"etag", ~s("open-prs-v2")}],
             body: [
               %{"number" => 71, "head" => pr_head("aiur/42", "sha-42"), "base" => %{"ref" => "wrong-base"}},
               %{"number" => 72, "head" => pr_head("aiur/43", "sha-43"), "base" => %{"ref" => "main"}}
             ]
           }}

        String.contains?(url, "/check-runs?") ->
          {:ok, %{status: 200, body: %{"check_runs" => []}}}

        String.ends_with?(url, "/status") ->
          {:ok, %{status: 200, body: %{"state" => "success", "statuses" => []}}}

        request.method == :patch and String.ends_with?(url, "/pulls/71") ->
          GenServer.call(blocking_request, :block, :infinity)
          {:ok, %{status: 200, body: %{"base" => %{"ref" => "main"}, "head" => %{"sha" => "sha-42"}}}}
      end
    end

    poll_task = Task.async(fn -> poll(["42", "43"], request_fun: request_fun, base_branch: "main", timeout: 500) end)
    receive_barrier(:request_blocked)

    case Task.yield(poll_task, 750) do
      {:ok, {:ok, %{errors: [{"42", {:target, {:exit, :timeout}}}], results: results}}} ->
        assert [
                 %{target: "42", error: {:target, {:exit, :timeout}}, pending_reason: :ci_lookup_unavailable},
                 %{target: "43", decision: :passed}
               ] = results

      nil ->
        Task.shutdown(poll_task, :brutal_kill)
        flunk("poll did not preserve per-target timeout isolation")

      other ->
        flunk("unexpected poll result: #{inspect(other)}")
    end
  end
end
