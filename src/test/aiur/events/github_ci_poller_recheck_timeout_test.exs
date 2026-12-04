defmodule Aiur.Events.GithubCIPollerRecheckTimeoutTest do
  use Aiur.TestSupport
  import Aiur.TestSupport.CIPollerFixture

  alias Aiur.Events.GithubCIPoller.CurrentPullRequestRecheck
  alias Aiur.GitHub.ResourceStore

  defmodule BlockingRequest do
    use GenServer

    def start_link(owner), do: GenServer.start_link(__MODULE__, owner)

    @impl GenServer
    def init(owner), do: {:ok, owner}

    @impl GenServer
    def handle_call(:block, _from, owner) do
      send(owner, :request_blocked)
      {:noreply, owner}
    end
  end

  setup :ci_poller_env

  test "a stalled shared final listing is bounded by target deadlines" do
    parent = self()
    {:ok, blocking_request} = BlockingRequest.start_link(parent)

    request_fun = fn %{url: url} = request ->
      cond do
        String.contains?(url, "/pulls?") and is_nil(Map.get(request, :etag)) ->
          {:ok,
           %{
             status: 200,
             headers: [{"etag", ~s("open-prs-v1")}],
             body: [
               %{"number" => 71, "head" => pr_head("aiur/42", "sha-42"), "base" => %{"ref" => "main"}},
               %{"number" => 72, "head" => pr_head("aiur/43", "sha-43"), "base" => %{"ref" => "main"}}
             ]
           }}

        String.contains?(url, "/pulls?") ->
          GenServer.call(blocking_request, :block, :infinity)

        String.contains?(url, "/check-runs?") ->
          {:ok, %{status: 200, body: %{"check_runs" => []}}}

        String.ends_with?(url, "/status") ->
          {:ok, %{status: 200, body: %{"state" => "success", "statuses" => []}}}
      end
    end

    poll_task = Task.async(fn -> poll(["42", "43"], request_fun: request_fun, base_branch: "main", timeout: 500) end)
    receive_barrier(:request_blocked)

    assert {:ok, %{errors: [{"42", {:target, {:exit, :timeout}}}, {"43", {:target, {:exit, :timeout}}}], results: results}} =
             Task.await(poll_task, 1_000)

    assert Enum.all?(results, &(&1.pending_reason == :ci_lookup_unavailable))
  end

  test "a queued target gets its own timeout after a prior target stalls" do
    parent = self()
    {:ok, blocking_request} = BlockingRequest.start_link(parent)

    request_fun = fn %{url: url} ->
      cond do
        String.contains?(url, "/pulls?") ->
          {:ok,
           %{
             status: 200,
             headers: [{"etag", ~s("open-prs-v1")}],
             body: [
               %{"number" => 71, "head" => pr_head("aiur/42", "sha-42"), "base" => %{"ref" => "main"}},
               %{"number" => 72, "head" => pr_head("aiur/43", "sha-43"), "base" => %{"ref" => "main"}}
             ]
           }}

        String.contains?(url, "/check-runs?") and String.contains?(url, "/sha-42/") ->
          GenServer.call(blocking_request, :block, :infinity)

        String.contains?(url, "/check-runs?") ->
          {:ok, %{status: 200, body: %{"check_runs" => []}}}

        String.ends_with?(url, "/status") ->
          {:ok, %{status: 200, body: %{"state" => "success", "statuses" => []}}}
      end
    end

    poll_task =
      Task.async(fn ->
        poll(["42", "43"],
          request_fun: request_fun,
          base_branch: "main",
          max_concurrency: 1,
          timeout: 300
        )
      end)

    receive_barrier(:request_blocked)

    assert {:ok,
            %{
              errors: [{"42", {:target, {:exit, :timeout}}}],
              results: [
                %{target: "42", pending_reason: :ci_lookup_unavailable},
                %{target: "43", decision: :passed}
              ]
            }} = Task.await(poll_task, 1_500)
  end

  test "a result completed after its deadline is rejected even while an earlier task is awaited" do
    key = ResourceStore.key_for_repo(:branch_pull_request_listing_all, "owner/repo", "open:1")
    ResourceStore.drop_data(key)
    on_exit(fn -> ResourceStore.drop_data(key) end)

    parent = self()
    now = System.monotonic_time(:millisecond)
    late_deadline = now + 3_000

    request_fun = fn %{url: url} ->
      assert String.contains?(url, "/pulls?")

      {:ok,
       %{
         status: 200,
         body: [
           %{"number" => 71, "head" => pr_head("aiur/42", "sha-42"), "base" => %{"ref" => "main"}},
           %{"number" => 72, "head" => pr_head("aiur/43", "sha-43"), "base" => %{"ref" => "main"}}
         ]
       }}
    end

    opts = [repo: "owner/repo", request_fun: request_fun]
    long_opts = Keyword.put(opts, :target_deadline_ms, now + 6_000)
    short_opts = Keyword.put(opts, :target_deadline_ms, late_deadline)

    pending = [
      {:current_pr_recheck, "42", 71, "sha-42", [], %{}, long_opts},
      {:current_pr_recheck, "43", 72, "sha-43", [], %{}, short_opts}
    ]

    complete = fn target, _pr_number, _current_pr, _observed_sha, _check_runs, _status, _target_opts ->
      send(parent, {:completion_started, target, self()})
      receive do: (:release -> %{target: target, decision: :passed})
    end

    resolve_task = Task.async(fn -> CurrentPullRequestRecheck.resolve(pending, opts, complete, fn target, reason -> %{target: target, decision: :pending, error: reason} end) end)

    completions =
      for _ <- 1..2, into: %{} do
        {:completion_started, target, pid} = receive_barrier({:completion_started, _target, _pid})
        {target, pid}
      end

    timer = Task.async(fn -> receive do: (:stop -> :stopped) end)
    assert nil == Task.yield(timer, max(0, late_deadline - System.monotonic_time(:millisecond) + 50))
    Task.shutdown(timer, :brutal_kill)

    send(Map.fetch!(completions, "42"), :release)
    send(Map.fetch!(completions, "43"), :release)

    assert [
             %{target: "42", decision: :passed},
             %{target: "43", decision: :pending, error: {:target, {:exit, :timeout}}}
           ] = Task.await(resolve_task, 1_000)
  end
end
