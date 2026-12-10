defmodule Aiur.GitHub.Quota.CallerCeilingTest do
  use Aiur.TestSupport

  import Aiur.GitHub.QuotaTestSupport

  alias Aiur.GitHub.Quota

  test "quota timer alerts once for a billed Core caller above 20 percent of the hourly limit" do
    parent = self()
    now = DateTime.utc_now() |> DateTime.truncate(:second)
    reset = DateTime.add(now, 3540)

    quota =
      start_quota(
        clock: fn -> now end,
        emit_fun: fn topic, opts ->
          send(parent, {:alert, topic, opts})
          :ok
        end
      )

    core = fn status ->
      {:ok, %{status: status, headers: [{"x-ratelimit-resource", "core"}, {"x-ratelimit-limit", "5000"}, {"x-ratelimit-remaining", "4000"}, {"x-ratelimit-reset", "#{DateTime.to_unix(reset)}"}]}}
    end

    for _ <- 1..17 do
      Quota.observe(quota, Map.put(request(:get, "/repos/owner/repo/pulls"), :caller, "branch_poll"), core.(200))
      Quota.observe(quota, Map.put(request(:get, "/repos/owner/repo/issues"), :caller, "unchanged_poll"), core.(304))
    end

    send(quota, :check_sample_freshness)

    assert_receive {:alert, "system.github.quota.core.caller_ceiling." <> _id = topic, opts}, 1000
    assert opts[:needs_attention]
    assert opts[:message] =~ "branch_poll is using 1020.0 points/hour (ceiling 1000.0 points/hour)"

    send(quota, :check_sample_freshness)
    Quota.snapshot(quota)
    refute_received {:alert, ^topic, _opts}
    refute_received {:alert, "system.github.quota.core.caller_ceiling." <> _, _opts}
  end
end
