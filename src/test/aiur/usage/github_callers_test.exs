defmodule Aiur.Usage.GitHubCallersTest do
  use ExUnit.Case, async: true

  import Aiur.GitHub.QuotaTestSupport

  alias Aiur.GitHub.Quota
  alias Aiur.Usage.CLI

  @tag :tmp_dir
  test "usage lists daemon REST calls and governed gh in text and JSON", %{tmp_dir: tmp_dir} do
    now = DateTime.utc_now()
    path = Path.join(tmp_dir, "agent-requests.tsv")
    File.write!(path, "#{DateTime.to_unix(now)}\tticket:1571\twrite\tcore\tissue edit\n")

    quota =
      start_quota(
        clock: fn -> now end,
        refresh?: false,
        stale_broker_path: nil,
        shell_log_path: path
      )

    url = "/repos/owner/repo/issues/1571/labels"
    req = Map.put(request(:post, url), :caller, :merge_reconciliation)
    Quota.observe(quota, req, {:ok, %{status: 200}})
    Quota.observe(quota, req, {:ok, %{status: 200}})
    Quota.observe(quota, request(:get, url), {:ok, %{status: 304}})
    {:ok, anonymous} = response("core", 60, 60, DateTime.add(now, 3600, :second))

    Quota.observe(
      quota,
      anonymous_request("/repos/owner/repo/contents/CODEOWNERS"),
      {:ok, %{anonymous | status: 304}}
    )

    Quota.observe(
      quota,
      graphql_request("query Example { viewer { login } }", %{}),
      {:ok, %{status: 200}}
    )

    assert {:ok, payload} = CLI.payload("github", github_quota: Quota.snapshot(quota))

    assert [merge, worker, cache_hit, anonymous, graphql] =
             payload["provider"]["fields"]["callers"]

    assert %{
             "caller" => "merge_reconciliation",
             "resource" => "core",
             "calls" => 2,
             "points" => 2,
             "points_per_hour" => 2.0,
             "share_of_attributed" => 0.6667
           } = merge

    assert %{
             "caller" => "agent-shell:gh issue edit",
             "calls" => 1,
             "share_of_attributed" => 0.3333
           } = worker

    assert %{
             "resource" => "core",
             "calls" => 1,
             "points" => 0,
             "share_of_attributed" => zero_share
           } = cache_hit

    assert zero_share == 0.0

    assert %{
             "resource" => "core:anonymous",
             "points_per_hour" => nil,
             "share_of_attributed" => nil
           } = anonymous

    assert %{"resource" => "graphql", "share_of_attributed" => 1.0} = graphql

    human = CLI.render(payload, "github")

    assert human =~
             "core  merge_reconciliation  calls=2  points=2  points/hr=2.0  share of attributed=66.67%"

    assert human =~ "core  agent-shell:gh issue edit"

    assert human =~
             "core:anonymous  rest:GET /repos/owner/repo/contents/CODEOWNERS  calls=1  points=0  points/hr=unknown  share of attributed=unknown"
  end
end
