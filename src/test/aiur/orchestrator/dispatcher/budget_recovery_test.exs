defmodule Aiur.Orchestrator.Dispatcher.BudgetRecoveryTest do
  use Aiur.DispatcherTestSupport

  import ExUnit.CaptureLog

  alias Aiur.GitHub.{Budget, CredentialHeadroom}

  defmodule ClaimTracker do
    def update_issue_state(_id, "in-progress", _opts), do: :ok
  end

  test "a ticket held at the minute cap dispatches on the next cycle once GitHub shows headroom" do
    root = Aiur.TestSupport.tmp_root!("dispatch-minute-budget")
    on_exit(fn -> Aiur.TestCleanup.rm_rf!(root) end)
    on_exit(&CredentialHeadroom.reset/0)
    opts = [enabled?: true, state_dir: root, consumer_key: "daemon:dispatch-test", requests_per_minute: 1, stagger_ms: 0, timeout_ms: 2_000]
    candidate = %{issue("minute-budget") | selected_backend: "codex"}
    request = %{method: :get, token: "dispatch-minute-budget", url: "https://api.github.com/repos/owner/repo/issues/8504"}
    reset = DateTime.utc_now() |> DateTime.truncate(:second) |> DateTime.add(600, :second)
    state = %State{max_concurrent_agents: 4, effective_concurrent_agents: 4}
    assert {:ok, lease} = Budget.acquire(request, opts)
    assert :ok = Budget.release(lease, opts)

    observe_window(request, 2_500, reset)

    {held, log} = with_log(fn -> dispatch(state, candidate, request, opts) end)
    assert held.dispatch_declines[candidate.id] == :github_budget_hold
    refute Map.has_key?(held.running, candidate.id)
    assert log =~ "local_minute_used: 1"
    assert log =~ "local_minute_limit: 1"
    assert log =~ "github_remaining: 2500"
    assert log =~ "github_reset_at: #{inspect(reset)}"

    observe_window(request, 4_763, reset)

    dispatched = dispatch(held, candidate, request, opts)
    receive_barrier({:started, id})
    assert id == candidate.id
    assert Map.has_key?(dispatched.running, candidate.id)
    refute Map.has_key?(dispatched.dispatch_declines, candidate.id)
  end

  defp dispatch(state, candidate, request, opts) do
    test = self()

    Dispatcher.choose_issues(state, [candidate],
      local_hold_max_waits: 0,
      todo_dispatch_tracker: ClaimTracker,
      issue_fetcher: fn _ids ->
        case Budget.acquire(request, opts) do
          {:ok, lease} ->
            :ok = Budget.release(lease, opts)
            {:ok, [candidate]}

          {:hold, hold} ->
            {:error, {:aiur, :locally_held, hold}}
        end
      end,
      blocked_by_hydrator: fn value -> {:ok, value} end,
      runner: fn dispatched, _, _ ->
        send(test, {:started, dispatched.id})
        :ok
      end
    )
  end

  defp observe_window(request, remaining, reset) do
    headers = [
      {"x-ratelimit-resource", "core"},
      {"x-ratelimit-limit", "5000"},
      {"x-ratelimit-remaining", Integer.to_string(remaining)},
      {"x-ratelimit-reset", Integer.to_string(DateTime.to_unix(reset))}
    ]

    CredentialHeadroom.observe(request, {:ok, %{status: 200, headers: headers}})
  end
end
