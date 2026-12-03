defmodule Aiur.GitHub.RequestOriginTest do
  use ExUnit.Case, async: true

  alias Aiur.GitHub.RequestOrigin

  test "identifies Phoenix LiveView processes without relying on a caller name" do
    {:label, previous_label} = Process.info(self(), :label)
    Process.set_label({Phoenix.LiveView, AiurWeb.DashboardLive, "lv:test"})

    try do
      assert RequestOrigin.view_originated?()
      assert RequestOrigin.mark(%{caller: :issue_relationships}).view_originated?
      assert Task.async(fn -> RequestOrigin.view_originated?() end) |> Task.await()
      refute RequestOrigin.carry(false, fn -> RequestOrigin.view_originated?() end)
    after
      Process.set_label(previous_label)
    end
  end

  test "attributes the paid request to its dashboard page through an async boundary" do
    request = %{method: :get, url: "https://api.github.com/repos/owner/repo/issues/7", caller: :issue_detail}
    response = {:ok, %{status: 200, headers: [], body: %{}}}
    quota = start_supervised!({Aiur.GitHub.Quota, name: nil, refresh?: false, hold_dir: nil, request_log_path: nil, shell_log_path: nil, stale_broker_path: nil})

    Task.async(fn ->
      RequestOrigin.set_dashboard_page(:features)
      Task.async(fn -> Aiur.GitHub.Quota.observe(quota, request, response) end) |> Task.await()
    end)
    |> Task.await()

    Aiur.GitHub.Quota.observe(quota, request, response)

    rows = Aiur.GitHub.Quota.snapshot!(quota).callers
    assert %{calls: 1, points: 1, view_calls: 1} = Enum.find(rows, &(&1.caller == "dashboard:features"))
    assert %{calls: 1, points: 1, view_calls: 0} = Enum.find(rows, &(&1.caller == "issue_detail"))
  end

  test "carries and restores a captured origin across an asynchronous boundary" do
    refute RequestOrigin.view_originated?()

    assert RequestOrigin.carry(true, fn -> RequestOrigin.view_originated?() end)
    refute RequestOrigin.view_originated?()
    refute RequestOrigin.mark(%{view_originated?: true}).view_originated?
  end
end
