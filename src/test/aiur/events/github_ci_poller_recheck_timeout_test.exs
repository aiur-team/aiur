# Cohesion: these cases cover the shared CI recheck lifecycle, its deadline
# boundaries, and the completion concurrency cap through one poll fixture.
defmodule Aiur.Events.GithubCIPollerRecheckTimeoutTest do
  use Aiur.TestSupport
  import Aiur.TestSupport.CIPollerFixture

  alias Aiur.Events.GithubCIPoller.CurrentPullRequestRecheck
  alias Aiur.GitHub.ResourceStore
  alias Aiur.TestSupport.CIPollerFixture.BlockingRequest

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

  test "a stalled sibling's initial check read does not expire a ready final recheck" do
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

    poll_task = Task.async(fn -> poll(["42", "43"], request_fun: request_fun, base_branch: "main", timeout: 300) end)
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

  test "final completion work respects the poll concurrency cap" do
    key = ResourceStore.key_for_repo(:branch_pull_request_listing_all, "owner/repo", "open:1")
    ResourceStore.drop_data(key)
    on_exit(fn -> ResourceStore.drop_data(key) end)

    parent = self()
    targets = Enum.map(1..5, &Integer.to_string/1)

    request_fun = fn %{url: url} ->
      assert String.contains?(url, "/pulls?")

      {:ok,
       %{
         status: 200,
         body:
           Enum.map(targets, fn target ->
             %{
               "number" => String.to_integer(target),
               "head" => pr_head("aiur/#{target}", "sha-#{target}"),
               "base" => %{"ref" => "main"}
             }
           end)
       }}
    end

    now = System.monotonic_time(:millisecond)
    deadline = now + 5_000

    opts = [
      repo: "owner/repo",
      request_fun: request_fun,
      max_concurrency: 2,
      completion_task_starter: fn target, fun ->
        send(parent, {:completion_task_started, target})
        Task.async(fun)
      end,
      completion_batch_started: fn -> send(parent, :completion_batch_started) end
    ]

    pending =
      Enum.map(targets, fn target ->
        pr_number = String.to_integer(target)
        target_opts = Keyword.put(Keyword.drop(opts, [:completion_task_starter, :completion_batch_started]), :target_deadline_ms, deadline)
        {:current_pr_recheck, target, pr_number, "sha-#{target}", [], %{}, target_opts}
      end)

    complete = fn target, _pr_number, _pr, _head, _runs, _status, _opts ->
      send(parent, {:completion_started, target, self()})
      receive do: (:release -> %{target: target, decision: :passed})
    end

    resolver =
      Task.async(fn ->
        CurrentPullRequestRecheck.resolve(pending, opts, complete, fn target, reason ->
          %{target: target, decision: :pending, error: reason}
        end)
      end)

    assert ["1", "2"] = for(_ <- 1..2, do: receive_barrier({:completion_task_started, _target}) |> elem(1))
    receive_barrier(:completion_batch_started)

    completions =
      for _ <- 1..2, into: %{} do
        {:completion_started, target, pid} = receive_barrier({:completion_started, _target, _pid})
        {target, pid}
      end

    first_pid = Map.fetch!(completions, "1")
    second_pid = Map.fetch!(completions, "2")
    refute_received {:completion_task_started, _target}
    Enum.each([first_pid, second_pid], &send(&1, :release))

    assert ["3", "4"] = for(_ <- 1..2, do: receive_barrier({:completion_task_started, _target}) |> elem(1))
    receive_barrier(:completion_batch_started)

    completions =
      for _ <- 1..2, into: %{} do
        {:completion_started, target, pid} = receive_barrier({:completion_started, _target, _pid})
        {target, pid}
      end

    third_pid = Map.fetch!(completions, "3")
    fourth_pid = Map.fetch!(completions, "4")
    refute_received {:completion_task_started, _target}
    Enum.each([third_pid, fourth_pid], &send(&1, :release))

    assert {:completion_task_started, "5"} = receive_barrier({:completion_task_started, _target})
    receive_barrier(:completion_batch_started)
    {:completion_started, _, final_pid} = receive_barrier({:completion_started, _target, _pid})
    refute_received {:completion_task_started, _target}
    send(final_pid, :release)

    assert Enum.map(Task.await(resolver, 1_000), & &1.decision) == List.duplicate(:passed, 5)
  end

  test "queued completion work does not start after its target deadline" do
    key = ResourceStore.key_for_repo(:branch_pull_request_listing_all, "owner/repo", "open:1")
    ResourceStore.drop_data(key)
    on_exit(fn -> ResourceStore.drop_data(key) end)

    parent = self()
    targets = ["42", "43", "44"]

    request_fun = fn %{url: url} ->
      assert String.contains?(url, "/pulls?")

      {:ok,
       %{
         status: 200,
         body:
           Enum.map(targets, fn target ->
             %{"number" => 71, "head" => pr_head("aiur/#{target}", "sha-#{target}"), "base" => %{"ref" => "main"}}
           end)
       }}
    end

    deadline = System.monotonic_time(:millisecond) + 500

    opts = [
      repo: "owner/repo",
      request_fun: request_fun,
      max_concurrency: 1,
      completion_task_starter: fn target, fun ->
        send(parent, {:completion_task_started, target})
        Task.async(fun)
      end
    ]

    pending =
      Enum.map(targets, fn target ->
        {:current_pr_recheck, target, 71, "sha-#{target}", [], %{}, Keyword.put(opts, :target_deadline_ms, deadline)}
      end)

    complete = fn target, _pr_number, _pr, _head, _runs, _status, _opts ->
      send(parent, {:completion_started, target, self()})
      receive do: (:release -> %{target: target, decision: :passed})
    end

    resolver =
      Task.async(fn ->
        CurrentPullRequestRecheck.resolve(pending, opts, complete, fn target, reason ->
          %{target: target, decision: :pending, error: reason}
        end)
      end)

    assert {:completion_task_started, "42"} = receive_barrier({:completion_task_started, _target})
    assert {:completion_started, "42", _pid} = receive_barrier({:completion_started, _target, _pid})
    timer = Task.async(fn -> receive do: (:stop -> :stopped) end)
    assert nil == Task.yield(timer, max(0, deadline - System.monotonic_time(:millisecond) + 50))
    Task.shutdown(timer, :brutal_kill)

    assert [
             %{target: "42", decision: :pending, error: {:target, {:exit, :timeout}}},
             %{target: "43", decision: :pending, error: {:target, {:exit, :timeout}}},
             %{target: "44", decision: :pending, error: {:target, {:exit, :timeout}}}
           ] = Task.await(resolver, 1_000)

    refute_received {:completion_started, "43", _pid}
    refute_received {:completion_started, "44", _pid}
    refute_received {:completion_task_started, _target}
  end
end
