defmodule Aiur.GitHub.IssueDependenciesTest do
  use Aiur.TestSupport

  alias Aiur.GitHub.IssueDependencies
  alias Aiur.GitHub.ResourceStore
  alias Aiur.Workflow

  setup do
    prev_token = System.get_env("GITHUB_TOKEN")
    System.put_env("GITHUB_TOKEN", "test-gh-token")

    write_workflow_file!(Workflow.workflow_file_path(),
      tracker_kind: "github",
      tracker_repo: "owner/repo",
      tracker_label_prefix: "aiur"
    )

    ResourceStore.reset()
    on_exit(fn -> ResourceStore.reset() end)
    on_exit(fn -> restore_env("GITHUB_TOKEN", prev_token) end)
    :ok
  end

  describe "declare/3" do
    test "happy path: non-cyclic blocker → POSTs and returns issue" do
      request_fun = fn req ->
        cond do
          # fetch_blocker (fetch_issue_raw)
          req.method == :get and String.contains?(req.url, "/issues/80") and
              not String.contains?(req.url, "dependencies") ->
            {:ok, %{status: 200, headers: [], body: %{"id" => 80_001, "number" => 80}}}

          # check_not_already_present: blocked_by of current
          req.method == :get and String.contains?(req.url, "/issues/7/dependencies/blocked_by") ->
            {:ok, %{status: 200, headers: [], body: []}}

          # cycle_check BFS: fetch_blocking on blocker
          req.method == :get and String.contains?(req.url, "/issues/80/dependencies/blocking") ->
            {:ok, %{status: 200, headers: [], body: []}}

          req.method == :post ->
            {:ok, %{status: 201, headers: [], body: %{"id" => 80_001, "number" => 80}}}
        end
      end

      assert {:ok, %{"id" => 80_001}} = IssueDependencies.declare(7, 80, request_fun: request_fun)
    end

    test "blocker_not_found when fetch returns 404" do
      request_fun = fn _ -> {:ok, %{status: 404, headers: [], body: ""}} end
      assert {:error, :blocker_not_found} = IssueDependencies.declare(7, 80, request_fun: request_fun)
    end

    test "cycle_detected via BFS when blocker transitively blocks current" do
      request_fun = fn req ->
        cond do
          # fetch blocker (#80)
          String.contains?(req.url, "/issues/80") and not String.contains?(req.url, "dependencies") ->
            {:ok, %{status: 200, headers: [], body: %{"id" => 80_001, "number" => 80}}}

          # check_not_already_present
          String.contains?(req.url, "/issues/7/dependencies/blocked_by") ->
            {:ok, %{status: 200, headers: [], body: []}}

          # 80 blocks 90
          String.contains?(req.url, "/issues/80/dependencies/blocking") ->
            {:ok, %{status: 200, headers: [], body: [%{"number" => 90}]}}

          # 90 blocks 7 (the current issue)
          String.contains?(req.url, "/issues/90/dependencies/blocking") ->
            {:ok, %{status: 200, headers: [], body: [%{"number" => 7}]}}

          # 7 blocks nothing
          String.contains?(req.url, "/issues/7/dependencies/blocking") ->
            {:ok, %{status: 200, headers: [], body: []}}
        end
      end

      assert {:error, :cycle_detected} = IssueDependencies.declare(7, 80, request_fun: request_fun)
    end

    test "GraphQL cycle checks paginate blocking dependencies before declaring" do
      request_fun = fn req ->
        cond do
          String.contains?(req.url, "/issues/80") and not String.contains?(req.url, "dependencies") ->
            {:ok, %{status: 200, headers: [], body: %{"id" => 80_001, "number" => 80}}}

          String.contains?(req.url, "/issues/7/dependencies/blocked_by") ->
            {:ok, %{status: 200, headers: [], body: []}}

          true ->
            flunk("unexpected REST request: #{inspect(req)}")
        end
      end

      graph_request_fun = fn %{body: %{"query" => query, "variables" => variables}} ->
        body =
          cond do
            String.contains?(query, "issue_80") and is_nil(variables["after_80"]) ->
              %{
                "data" => %{
                  "repository" => %{
                    "issue_80" => %{
                      "blocking" => %{
                        "nodes" => Enum.map(1..100, &%{"number" => &1 + 100}),
                        "pageInfo" => %{"hasNextPage" => true, "endCursor" => "page-2"}
                      }
                    }
                  }
                }
              }

            String.contains?(query, "issue_80") and variables["after_80"] == "page-2" ->
              %{
                "data" => %{
                  "repository" => %{
                    "issue_80" => %{
                      "blocking" => %{
                        "nodes" => [%{"number" => 7}],
                        "pageInfo" => %{"hasNextPage" => false, "endCursor" => nil}
                      }
                    }
                  }
                }
              }

            true ->
              flunk("unexpected GraphQL request: #{inspect(%{query: query, variables: variables})}")
          end

        {:ok, %{status: 200, headers: [], body: body}}
      end

      assert {:error, :cycle_detected} =
               IssueDependencies.declare(7, 80,
                 request_fun: request_fun,
                 graph_request_fun: graph_request_fun
               )
    end

    test "idempotent: blocker already present returns :already_present" do
      request_fun = fn req ->
        cond do
          String.contains?(req.url, "/issues/80") and not String.contains?(req.url, "dependencies") ->
            {:ok, %{status: 200, headers: [], body: %{"id" => 80_001, "number" => 80}}}

          # already present in blocked_by
          String.contains?(req.url, "/issues/7/dependencies/blocked_by") ->
            {:ok, %{status: 200, headers: [], body: [%{"id" => 80_001, "number" => 80}]}}
        end
      end

      assert {:ok, :already_present} = IssueDependencies.declare(7, 80, request_fun: request_fun)
    end

    test "already-declared blocker wins over a stale daemon edge cache before cycle traversal" do
      key = ResourceStore.key(:issue_blocked_by, "owner", "repo", 7)
      ResourceStore.put_resource(key, [])

      request_fun = fn req ->
        cond do
          String.contains?(req.url, "/issues/80") and not String.contains?(req.url, "dependencies") ->
            {:ok, %{status: 200, headers: [], body: %{"id" => 80_001, "number" => 80}}}

          String.contains?(req.url, "/issues/7/dependencies/blocked_by") ->
            send(self(), {:native_blocked_by_read, req})
            {:ok, %{status: 200, headers: [], body: [%{"id" => 80_001, "number" => 80}]}}
        end
      end

      graph_request_fun = fn _req -> flunk("cycle traversal must not run for an existing native edge") end

      assert {:ok, :already_present} =
               IssueDependencies.declare(7, 80, request_fun: request_fun, graph_request_fun: graph_request_fun)

      assert_received {:native_blocked_by_read, request}
      refute Map.has_key?(request, :etag)
    end

    test "already-declared blocker on a later REST page is idempotent, not a cycle" do
      next_url = "https://api.github.com/repos/owner/repo/issues/7/dependencies/blocked_by?page=2"

      request_fun = fn req ->
        cond do
          String.contains?(req.url, "/issues/80") and not String.contains?(req.url, "dependencies") ->
            {:ok, %{status: 200, headers: [], body: %{"id" => 80_001, "number" => 80}}}

          String.contains?(req.url, "/issues/7/dependencies/blocked_by") and String.contains?(req.url, "page=2") ->
            {:ok, %{status: 200, headers: [], body: [%{"id" => 80_001, "number" => 80}]}}

          String.contains?(req.url, "/issues/7/dependencies/blocked_by") ->
            {:ok, %{status: 200, headers: [{"link", "<#{next_url}>; rel=\"next\""}], body: Enum.map(1..30, &%{"id" => &1, "number" => &1})}}
        end
      end

      graph_request_fun = fn _req -> flunk("cycle traversal must not run for an existing edge on page two") end

      assert {:ok, :already_present} =
               IssueDependencies.declare(7, 80, request_fun: request_fun, graph_request_fun: graph_request_fun)
    end

    test "transient BFS error returns :cycle_check_inconclusive (does NOT optimistically POST)" do
      request_fun = fn req ->
        cond do
          String.contains?(req.url, "/issues/80") and not String.contains?(req.url, "dependencies") ->
            {:ok, %{status: 200, headers: [], body: %{"id" => 80_001, "number" => 80}}}

          String.contains?(req.url, "/issues/7/dependencies/blocked_by") ->
            {:ok, %{status: 200, headers: [], body: []}}

          # Mid-BFS transient failure
          String.contains?(req.url, "/issues/80/dependencies/blocking") ->
            {:ok, %{status: 502, headers: [], body: ""}}
        end
      end

      assert {:error, :cycle_check_inconclusive} =
               IssueDependencies.declare(7, 80, request_fun: request_fun)
    end

    test "permission_denied on POST 403" do
      request_fun = fn req ->
        cond do
          req.method == :post ->
            {:ok, %{status: 403, headers: [], body: ""}}

          String.contains?(req.url, "/issues/80") and not String.contains?(req.url, "dependencies") ->
            {:ok, %{status: 200, headers: [], body: %{"id" => 80_001, "number" => 80}}}

          String.contains?(req.url, "/issues/7/dependencies/blocked_by") ->
            {:ok, %{status: 200, headers: [], body: []}}

          String.contains?(req.url, "/issues/80/dependencies/blocking") ->
            {:ok, %{status: 200, headers: [], body: []}}
        end
      end

      assert {:error, :permission_denied} = IssueDependencies.declare(7, 80, request_fun: request_fun)
    end

    test "a POST 422 keeps its upstream validation cause when the cycle check found none" do
      request_fun = fn req ->
        cond do
          req.method == :post ->
            {:ok, %{status: 422, headers: [], body: %{"message" => "Validation Failed", "errors" => [%{"code" => "invalid"}]}}}

          String.contains?(req.url, "/issues/80") and not String.contains?(req.url, "dependencies") ->
            {:ok, %{status: 200, headers: [], body: %{"id" => 80_001, "number" => 80}}}

          String.contains?(req.url, "/issues/7/dependencies/blocked_by") ->
            {:ok, %{status: 200, headers: [], body: []}}

          String.contains?(req.url, "/issues/80/dependencies/blocking") ->
            {:ok, %{status: 200, headers: [], body: []}}
        end
      end

      assert {:error, {:github, :http, %{status: 422}}} = IssueDependencies.declare(7, 80, request_fun: request_fun)
    end

    test "rate-limited POST 403 stays rate_limited" do
      request_fun = fn req ->
        cond do
          req.method == :post ->
            {:ok, rate_limited_403_response()}

          String.contains?(req.url, "/issues/80") and not String.contains?(req.url, "dependencies") ->
            {:ok, %{status: 200, headers: [], body: %{"id" => 80_001, "number" => 80}}}

          String.contains?(req.url, "/issues/7/dependencies/blocked_by") ->
            {:ok, %{status: 200, headers: [], body: []}}

          String.contains?(req.url, "/issues/80/dependencies/blocking") ->
            {:ok, %{status: 200, headers: [], body: []}}
        end
      end

      assert {:error, :rate_limited} = IssueDependencies.declare(7, 80, request_fun: request_fun)
    end
  end

  describe "unblock/3" do
    test "DELETE 200 with an issue body returns verified removal" do
      blocker = %{"id" => 80_001, "number" => 80, "state" => "closed"}

      request_fun = fn %{method: method, url: url} ->
        case {method, URI.parse(url).path} do
          {:get, "/repos/owner/repo/issues/80"} ->
            {:ok, %{status: 200, body: blocker}}

          {:delete, "/repos/owner/repo/issues/7/dependencies/blocked_by/80001"} ->
            send(self(), :dependency_deleted)
            {:ok, %{status: 200, body: blocker}}

          {:get, "/repos/owner/repo/issues/7/dependencies/blocked_by"} ->
            assert_received :dependency_deleted
            send(self(), :removal_checked)
            {:ok, %{status: 200, body: []}}
        end
      end

      assert {:ok, :removed} = IssueDependencies.unblock(7, 80, request_fun: request_fun)
      assert_received :removal_checked
    end

    test "happy path: deletes and verifies the blocker is absent" do
      request_fun = fn req ->
        cond do
          String.contains?(req.url, "/issues/80") and not String.contains?(req.url, "dependencies") ->
            {:ok, %{status: 200, headers: [], body: %{"id" => 80_001, "number" => 80}}}

          req.method == :delete ->
            {:ok, %{status: 204, headers: [], body: ""}}

          String.contains?(req.url, "/issues/7/dependencies/blocked_by") ->
            {:ok, %{status: 200, headers: [], body: []}}
        end
      end

      assert {:ok, :removed} = IssueDependencies.unblock(7, 80, request_fun: request_fun)
    end

    test "404 on DELETE returns :not_present (idempotent)" do
      request_fun = fn req ->
        cond do
          String.contains?(req.url, "/issues/80") and not String.contains?(req.url, "dependencies") ->
            {:ok, %{status: 200, headers: [], body: %{"id" => 80_001, "number" => 80}}}

          req.method == :delete ->
            {:ok, %{status: 404, headers: [], body: ""}}

          String.contains?(req.url, "/issues/7/dependencies/blocked_by") ->
            {:ok, %{status: 200, headers: [], body: []}}
        end
      end

      assert {:ok, :not_present} = IssueDependencies.unblock(7, 80, request_fun: request_fun)
    end

    test "a stale held list is not served as the unblock verdict after a 404" do
      # The store holds the blocker from an earlier fetch — exactly the stale
      # state a store-backed confirming read would have served as a false
      # `:dependency_still_present` (review #2332). The post-write check must
      # revalidate against GitHub's truth.
      ResourceStore.put_resource(
        ResourceStore.key_for_repo(:issue_blocked_by, "owner/repo", 7),
        [%{"id" => 80_001, "number" => 80}],
        source: :fetch,
        etag: ~s("stale")
      )

      request_fun = fn req ->
        cond do
          String.contains?(req.url, "/issues/80") and not String.contains?(req.url, "dependencies") ->
            {:ok, %{status: 200, headers: [], body: %{"id" => 80_001, "number" => 80}}}

          req.method == :delete ->
            {:ok, %{status: 404, headers: [], body: ""}}

          String.contains?(req.url, "/issues/7/dependencies/blocked_by") ->
            # The edge is already gone: the confirming read answers a fresh list
            # that no longer names the blocker.
            {:ok, %{status: 200, headers: [], body: []}}
        end
      end

      assert {:ok, :not_present} = IssueDependencies.unblock(7, 80, request_fun: request_fun)
    end

    test "a 304 from the confirming read keeps a really-present dependency reported present" do
      ResourceStore.put_resource(
        ResourceStore.key_for_repo(:issue_blocked_by, "owner/repo", 7),
        [%{"id" => 80_001, "number" => 80}],
        source: :fetch,
        etag: ~s("current")
      )

      request_fun = fn req ->
        cond do
          String.contains?(req.url, "/issues/80") and not String.contains?(req.url, "dependencies") ->
            {:ok, %{status: 200, headers: [], body: %{"id" => 80_001, "number" => 80}}}

          req.method == :delete ->
            {:ok, %{status: 404, headers: [], body: ""}}

          String.contains?(req.url, "/issues/7/dependencies/blocked_by") ->
            # GitHub agrees the list is unchanged, so the blocker is really still
            # there even though the DELETE 404'd.
            {:ok, %{status: 304, headers: []}}
        end
      end

      assert {:error, :dependency_still_present} = IssueDependencies.unblock(7, 80, request_fun: request_fun)
    end

    test "does not report removal while the blocker remains after DELETE" do
      request_fun = fn req ->
        cond do
          String.contains?(req.url, "/issues/80") and not String.contains?(req.url, "dependencies") ->
            {:ok, %{status: 200, headers: [], body: %{"id" => 80_001, "number" => 80}}}

          req.method == :delete ->
            {:ok, %{status: 204, headers: [], body: ""}}

          String.contains?(req.url, "/issues/7/dependencies/blocked_by") ->
            {:ok, %{status: 200, headers: [], body: [%{"id" => 80_001, "number" => 80}]}}
        end
      end

      assert {:error, :dependency_still_present} =
               IssueDependencies.unblock(7, 80, request_fun: request_fun)
    end

    test "distinguishes a malformed DELETE 404 when the blocker remains" do
      request_fun = fn req ->
        cond do
          String.contains?(req.url, "/issues/80") and not String.contains?(req.url, "dependencies") ->
            {:ok, %{status: 200, headers: [], body: %{"id" => 80_001, "number" => 80}}}

          req.method == :delete ->
            {:ok, %{status: 404, headers: [], body: ""}}

          String.contains?(req.url, "/issues/7/dependencies/blocked_by") ->
            {:ok, %{status: 200, headers: [], body: [%{"id" => 80_001, "number" => 80}]}}
        end
      end

      assert {:error, :dependency_still_present} =
               IssueDependencies.unblock(7, 80, request_fun: request_fun)
    end

    test "rate-limited DELETE 403 stays rate_limited" do
      request_fun = fn req ->
        cond do
          String.contains?(req.url, "/issues/80") and not String.contains?(req.url, "dependencies") ->
            {:ok, %{status: 200, headers: [], body: %{"id" => 80_001, "number" => 80}}}

          req.method == :delete ->
            {:ok, rate_limited_403_response()}
        end
      end

      assert {:error, :rate_limited} = IssueDependencies.unblock(7, 80, request_fun: request_fun)
    end
  end

  describe "declared?/3" do
    test "reads authoritative presence and absence" do
      request_fun = fn req ->
        cond do
          String.contains?(req.url, "/issues/80") and not String.contains?(req.url, "dependencies") ->
            {:ok, %{status: 200, headers: [], body: %{"id" => 80_001, "number" => 80}}}

          String.contains?(req.url, "/issues/7/dependencies/blocked_by") ->
            {:ok, %{status: 200, headers: [], body: [%{"id" => 80_001, "number" => 80}]}}

          String.contains?(req.url, "/issues/8/dependencies/blocked_by") ->
            {:ok, %{status: 200, headers: [], body: []}}
        end
      end

      assert {:ok, true} = IssueDependencies.declared?(7, 80, request_fun: request_fun)
      assert {:ok, false} = IssueDependencies.declared?(8, 80, request_fun: request_fun)
    end
  end

  defp rate_limited_403_response do
    %{
      status: 403,
      headers: [{"x-ratelimit-remaining", "0"}],
      body: %{"message" => "API rate limit exceeded"}
    }
  end
end
