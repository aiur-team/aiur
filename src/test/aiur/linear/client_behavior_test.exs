defmodule Aiur.Linear.ClientBehaviorTest do
  use Aiur.TestSupport

  test "linear issue helpers" do
    issue = %Issue{
      id: "abc",
      labels: ["frontend", "infra"],
      assigned_to_worker: false
    }

    assert Issue.label_names(issue) == ["frontend", "infra"]
    assert issue.labels == ["frontend", "infra"]
    refute issue.assigned_to_worker
  end

  test "linear client normalizes blockers from inverse relations" do
    raw_issue = %{
      "id" => "issue-1",
      "identifier" => "MT-1",
      "title" => "Blocked todo",
      "description" => "Needs dependency",
      "priority" => 2,
      "state" => %{"name" => "Todo"},
      "branchName" => "mt-1",
      "url" => "https://example.org/issues/MT-1",
      "assignee" => %{
        "id" => "user-1"
      },
      "labels" => %{"nodes" => [%{"name" => "Backend"}]},
      "inverseRelations" => %{
        "nodes" => [
          %{
            "type" => "blocks",
            "issue" => %{
              "id" => "issue-2",
              "identifier" => "MT-2",
              "state" => %{"name" => "In Progress"}
            }
          },
          %{
            "type" => "relatesTo",
            "issue" => %{
              "id" => "issue-3",
              "identifier" => "MT-3",
              "state" => %{"name" => "Done"}
            }
          }
        ]
      },
      "createdAt" => "2026-01-01T00:00:00Z",
      "completedAt" => "2026-01-03T00:00:00Z",
      "updatedAt" => "2026-01-02T00:00:00Z"
    }

    issue = Client.normalize_issue_for_test(raw_issue, "user-1")

    assert issue.blocked_by == [%{id: "issue-2", identifier: "MT-2", state: "In Progress"}]
    assert issue.labels == ["backend"]
    assert issue.priority == 2
    assert issue.state == "Todo"
    assert issue.assignee_id == "user-1"
    assert issue.assigned_to_worker
    assert issue.closed_at == ~U[2026-01-03 00:00:00Z]
  end

  test "linear's 0 (No priority) normalizes to nil so it does not outrank Urgent" do
    issue = Client.normalize_issue_for_test(%{"id" => "issue-0", "identifier" => "MT-0", "title" => "t", "state" => %{"name" => "Todo"}, "priority" => 0}, nil)

    assert issue.priority == nil
  end

  test "linear client marks explicitly unassigned issues as not routed to worker" do
    raw_issue = %{
      "id" => "issue-99",
      "identifier" => "MT-99",
      "title" => "Someone else's task",
      "state" => %{"name" => "Todo"},
      "assignee" => %{
        "id" => "user-2"
      }
    }

    issue = Client.normalize_issue_for_test(raw_issue, "user-1")

    refute issue.assigned_to_worker
  end

  test "linear client pagination merge helper preserves issue ordering" do
    issue_page_1 = [
      %Issue{id: "issue-1", identifier: "MT-1"},
      %Issue{id: "issue-2", identifier: "MT-2"}
    ]

    issue_page_2 = [
      %Issue{id: "issue-3", identifier: "MT-3"}
    ]

    merged = Client.merge_issue_pages_for_test([issue_page_1, issue_page_2])

    assert Enum.map(merged, & &1.identifier) == ["MT-1", "MT-2", "MT-3"]
  end

  test "linear client paginates issue state fetches by id beyond one page" do
    issue_ids = Enum.map(1..55, &"issue-#{&1}")
    first_batch_ids = Enum.take(issue_ids, 50)
    second_batch_ids = Enum.drop(issue_ids, 50)

    raw_issue = fn issue_id ->
      suffix = String.replace_prefix(issue_id, "issue-", "")

      %{
        "id" => issue_id,
        "identifier" => "MT-#{suffix}",
        "title" => "Issue #{suffix}",
        "description" => "Description #{suffix}",
        "state" => %{"name" => "In Progress"},
        "labels" => %{"nodes" => []},
        "inverseRelations" => %{"nodes" => []}
      }
    end

    graphql_fun = fn query, variables ->
      send(self(), {:fetch_issue_states_page, query, variables})

      body = %{
        "data" => %{
          "issues" => %{
            "nodes" => Enum.map(variables.ids, raw_issue)
          }
        }
      }

      {:ok, body}
    end

    assert {:ok, issues} = Client.fetch_issue_states_by_ids_for_test(issue_ids, graphql_fun)

    assert Enum.map(issues, & &1.id) == issue_ids

    assert_receive {:fetch_issue_states_page, query, %{ids: ^first_batch_ids, identifiers: ^first_batch_ids, first: 50, relationFirst: 50}}, 1000

    assert query =~ "AiurLinearIssuesById"
    assert query =~ "identifier: {in: $identifiers}"

    assert_receive {:fetch_issue_states_page, ^query, %{ids: ^second_batch_ids, identifiers: ^second_batch_ids, first: 5, relationFirst: 50}}, 1000
  end

  test "linear client logs response bodies for non-200 graphql responses" do
    log =
      ExUnit.CaptureLog.capture_log(fn ->
        assert {:error, {:linear_api_status, 400}} =
                 Client.graphql(
                   "query Viewer { viewer { id } }",
                   %{},
                   request_fun: fn _payload, _headers ->
                     {:ok,
                      %{
                        status: 400,
                        body: %{
                          "errors" => [
                            %{
                              "message" => "Variable \"$ids\" got invalid value",
                              "extensions" => %{"code" => "BAD_USER_INPUT"}
                            }
                          ]
                        }
                      }}
                   end
                 )
      end)

    assert log =~ "Linear GraphQL request failed status=400"
    assert log =~ ~s(body=%{"errors" => [%{"extensions" => %{"code" => "BAD_USER_INPUT"})
    assert log =~ "Variable \\\"$ids\\\" got invalid value"
  end

  test "linear client can suppress auth-only graphql response logs" do
    request_fun = fn _payload, _headers ->
      {:ok,
       %{
         status: 401,
         body: %{"errors" => [%{"message" => "Authentication required, not authenticated"}]}
       }}
    end

    auth_log =
      ExUnit.CaptureLog.capture_log(fn ->
        assert {:error, {:linear_api_status, 401}} =
                 Client.graphql(
                   "query Viewer { viewer { id } }",
                   %{},
                   operation_name: "QuietAuthIsolation",
                   request_fun: request_fun,
                   quiet_auth_errors?: true
                 )
      end)

    # Regression for #1149. `capture_log/1` captures the global Logger, so any
    # background process logging during the window (e.g. GithubCommentsPoller's
    # "target refresh skipped" warning) lands in `auth_log` too. Assert that the
    # client stayed quiet about *this* request rather than that nothing at all
    # logged — an emptiness check fails on unrelated concurrent output.
    refute auth_log =~
             "Linear GraphQL request failed status=401 operation=QuietAuthIsolation"

    outage_log =
      ExUnit.CaptureLog.capture_log(fn ->
        assert {:error, {:linear_api_status, 500}} =
                 Client.graphql(
                   "query Viewer { viewer { id } }",
                   %{},
                   request_fun: fn _payload, _headers ->
                     {:ok, %{status: 500, body: %{"errors" => [%{"message" => "temporary outage"}]}}}
                   end,
                   quiet_auth_errors?: true
                 )
      end)

    assert outage_log =~ "Linear GraphQL request failed status=500"
    assert outage_log =~ "temporary outage"
  end
end
