defmodule Aiur.Events.GithubCIPollerRecheckTimeoutTest do
  use Aiur.TestSupport
  import Aiur.TestSupport.CIPollerFixture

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
end
