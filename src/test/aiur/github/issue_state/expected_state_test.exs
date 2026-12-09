defmodule Aiur.GitHub.IssueState.ExpectedStateTest do
  use Aiur.TestSupport

  alias Aiur.GitHub.Issues
  alias Aiur.GitHub.IssueState
  alias Aiur.GitHub.ResourceStore

  @token_cache_key {Aiur.GitHub.Access.Token, :resolved_token}

  setup do
    prev_token = System.get_env("GITHUB_TOKEN")
    prev_cached_token = :persistent_term.get(@token_cache_key, :unset)
    :persistent_term.erase(@token_cache_key)
    System.put_env("GITHUB_TOKEN", "test-gh-token")

    on_exit(fn ->
      restore_env("GITHUB_TOKEN", prev_token)

      case prev_cached_token do
        :unset -> :persistent_term.erase(@token_cache_key)
        token -> :persistent_term.put(@token_cache_key, token)
      end
    end)

    write_workflow_file!(Workflow.workflow_file_path(),
      tracker_kind: "github",
      tracker_repo: "owner/repo",
      tracker_label_prefix: "sym"
    )

    ResourceStore.reset()
    on_exit(&ResourceStore.reset/0)
    :ok
  end

  describe "update_issue_state/3" do
    test "expected_state :none writes todo on a marker-only issue" do
      test_pid = self()
      {:ok, labels} = Agent.start_link(fn -> ["sym:watch"] end)

      request_fun = fn request ->
        send(test_pid, {:request, request})

        case request.method do
          :get ->
            current_labels = Agent.get(labels, & &1)
            body = %{"state" => "open", "labels" => Enum.map(current_labels, &%{"name" => &1})}
            {:ok, %{status: 200, body: body}}

          :post ->
            assert request.body == %{"labels" => ["sym:todo"]}
            Agent.update(labels, &Enum.uniq(request.body["labels"] ++ &1))
            {:ok, %{status: 200}}

          :delete ->
            label = request.url |> String.split("/") |> List.last() |> URI.decode()
            Agent.update(labels, &List.delete(&1, label))
            {:ok, %{status: 200}}
        end
      end

      assert :ok = IssueState.update_issue_state("42", "todo", expected_state: :none, request_fun: request_fun)
      assert_received {:request, %{method: :get}}
      assert_received {:request, %{method: :get}}
      assert_received {:request, %{method: :get}}
      assert_received {:request, %{method: :post, body: %{"labels" => ["sym:todo"]}}}
      refute_received {:request, %{method: :delete}}
    end

    test "expected_state :none refuses a state appearing before revalidation" do
      test_pid = self()
      gets = :ets.new(:gets, [:set, :private])

      request_fun = fn request ->
        send(test_pid, {:request, request})
        assert request.method == :get
        count = :ets.update_counter(gets, :count, 1, {:count, 0})
        labels = if count == 1, do: ["sym:watch"], else: ["sym:watch", "sym:in-progress"]
        {:ok, %{status: 200, body: %{"state" => "open", "labels" => Enum.map(labels, &%{"name" => &1})}}}
      end

      assert {:error, {:stale_issue_state, :none, "in-progress"}} =
               IssueState.update_issue_state("42", "todo", expected_state: :none, request_fun: request_fun)

      assert_received {:request, %{method: :get}}
      assert_received {:request, %{method: :get}}
      refute_received {:request, _}
    end

    test "rejects a stale expected state before mutating labels" do
      test_pid = self()

      request_fun = fn request ->
        send(test_pid, {:request, request})

        {:ok,
         %{
           status: 200,
           body: %{
             "state" => "open",
             "labels" => [%{"name" => "sym:rework"}]
           }
         }}
      end

      assert {:error, {:stale_issue_state, "ci-wait", "rework"}} =
               IssueState.update_issue_state("42", "in-progress",
                 expected_state: "ci-wait",
                 request_fun: request_fun
               )

      assert_receive {:request, %{method: :get}}, 1000
      refute_receive {:request, %{method: _method}}, 100
    end

    test "refuses a merge handoff when an operator park appears before revalidation" do
      test_pid = self()
      gets = :ets.new(:park_race_gets, [:set, :private])

      request_fun = fn request ->
        send(test_pid, {:request, request})

        cond do
          request.method == :get and String.contains?(request.url, "/pulls?") ->
            {:ok, %{status: 200, body: [], headers: []}}

          request.method == :get ->
            count = :ets.update_counter(gets, :count, 1, {:count, 0})
            labels = if count == 1, do: ["sym:in-progress"], else: ["sym:in-progress", "needs-triage"]
            {:ok, %{status: 200, body: %{"state" => "open", "labels" => Enum.map(labels, &%{"name" => &1})}}}

          true ->
            flunk("unexpected write: #{inspect(request)}")
        end
      end

      assert {:error, {:operator_hold, "needs-triage"}} =
               IssueState.update_issue_state("42", "human-review",
                 expected_state: "in-progress",
                 refuse_labels: ["needs-triage", "human:todo", "sym:paused", "sym:parked"],
                 request_fun: request_fun
               )

      assert_received {:request, %{method: :get}}
      assert_received {:request, %{method: :get}}
      refute_received {:request, %{method: :post}}
      refute_received {:request, %{method: :delete}}
    end

    test "expected_state :none refuses existing single or multiple state labels" do
      for states <- [["in-progress"], ["todo", "in-progress"]] do
        request_fun = fn request ->
          assert request.method == :get
          {:ok, %{status: 200, body: %{"state" => "open", "labels" => Enum.map(states, &%{"name" => "sym:#{&1}"})}}}
        end

        assert {:error, {:stale_issue_state, :none, actual}} =
                 IssueState.update_issue_state("42", "todo", expected_state: :none, request_fun: request_fun)

        assert actual in states
        ResourceStore.reset()
      end
    end

    test "regression guard: expected_state :none refuses a closed issue" do
      body = %{"state" => "closed", "labels" => [%{"name" => "sym:watch"}]}

      request_fun = fn request ->
        assert request.method == :get
        {:ok, %{status: 200, body: body}}
      end

      assert {:error, {:no_state_label_written, ^body}} =
               IssueState.update_issue_state("42", "todo", expected_state: :none, request_fun: request_fun)

      refute_received {:request, %{method: :post}}
      refute_received {:request, %{method: :delete}}
    end

    test "closed precondition accepts a cancelled issue and removes residue without closing it again" do
      for {number, extra} <- [{"42", []}, {"43", ["sym:epic"]}] do
        preserved = ~w(sym:cancelled sym:watch) ++ extra
        {:ok, labels} = Agent.start_link(fn -> ["Sym:queued" | preserved] end)

        request_fun = fn
          %{method: :get} ->
            body = %{"state" => "closed", "labels" => Agent.get(labels, &Enum.map(&1, fn name -> %{"name" => name} end))}
            {:ok, %{status: 200, body: body}}

          %{method: :delete, url: url} ->
            assert URI.decode(url) =~ "/labels/Sym:queued"
            remaining = Agent.get_and_update(labels, fn names -> {names -- ["Sym:queued"], names -- ["Sym:queued"]} end)
            {:ok, %{status: 200, body: Enum.map(remaining, &%{"name" => &1})}}
        end

        assert :ok =
                 IssueState.update_issue_state(number, "cancelled",
                   expected_state: "Closed",
                   clear_terminal_state_labels: ["sym:queued"],
                   closed_lifecycle_only: true,
                   request_fun: request_fun
                 )

        assert Agent.get(labels, & &1) == preserved
      end
    end

    test "revalidates expected state after the human-review gate" do
      test_pid = self()
      issue_gets = :ets.new(:issue_gets, [:set, :public])
      :ets.insert(issue_gets, {:count, 0})

      request_fun = fn request ->
        send(test_pid, {:request, request})

        cond do
          request.method == :get and String.contains?(request.url, "/issues/42") ->
            [{:count, count}] = :ets.lookup(issue_gets, :count)
            :ets.insert(issue_gets, {:count, count + 1})

            if count == 0 do
              {:ok, %{status: 200, headers: [{"etag", "stale-validator"}], body: %{"state" => "open", "labels" => [%{"name" => "sym:ci-wait"}]}}}
            else
              refute Map.has_key?(request, :etag)
              {:ok, %{status: 200, body: %{"state" => "open", "labels" => [%{"name" => "sym:rework"}]}}}
            end

          request.method == :get and String.contains?(request.url, "/pulls?") ->
            {:ok, %{status: 200, body: [], headers: []}}

          true ->
            flunk("unexpected request: #{inspect(request)}")
        end
      end

      assert {:error, {:stale_issue_state, "ci-wait", "rework"}} =
               IssueState.update_issue_state("42", "human-review",
                 expected_state: "ci-wait",
                 request_fun: request_fun
               )

      assert_receive {:request, %{method: :get, url: issue_url}}, 1000
      assert issue_url =~ "/issues/42"
      refute_receive {:request, %{method: :get, url: ^issue_url, etag: _etag}}, 100
      # One open-pull-request listing, not two: the `head=<owner>:aiur/42` probe
      # that used to run in front of it matched only branches the listing's own
      # filter already accepts, so it was a billed request that answered nothing
      # the next one did not.
      assert_receive {:request, %{method: :get, url: ticket_pull_url}}, 1000
      assert ticket_pull_url =~ "/pulls?"
      refute ticket_pull_url =~ "head="
      assert_receive {:request, %{method: :get, url: ^issue_url}}, 1000
      refute_receive {:request, %{method: _method}}, 100
    end

    # #5180: Build Order reconciliation files the body with `"labels" => []`, and
    # the poll's `304` against its own ETag used to stamp that ETag beside it. The
    # guarded read then got a `304` for the labelless body and saw no state.
    test "a poll 304 cannot vouch for a reconciliation body it never saw" do
      labels = Enum.map(~w(sym:in-progress sym:queued), &%{"name" => &1})
      {:ok, current_labels} = Agent.start_link(fn -> Enum.map(labels, & &1["name"]) end)
      body = %{"number" => 42, "state" => "open", "updated_at" => "2026-10-18T21:42:13Z", "labels" => labels}
      key = ResourceStore.key(:issue, "owner", "repo", "42")

      request_fun = fn
        %{method: :get, etag: ~s("v1")} ->
          {:ok, %{status: 304, headers: [{"etag", ~s("v1")}]}}

        %{method: :get} ->
          fresh_body = Map.put(body, "labels", Agent.get(current_labels, & &1) |> Enum.map(&%{"name" => &1}))
          {:ok, %{status: 200, headers: [{"etag", ~s("v1")}], body: fresh_body}}

        %{method: :post, body: %{"labels" => [label]}} ->
          Agent.update(current_labels, &Enum.uniq([label | &1]))
          {:ok, %{status: 200, body: [%{"name" => label}]}}

        %{method: :delete, url: url} ->
          label = url |> String.split("/") |> List.last() |> URI.decode()
          Agent.update(current_labels, &List.delete(&1, label))
          surviving_labels = Agent.get(current_labels, &Enum.map(&1, fn item -> %{"name" => item} end))
          {:ok, %{status: 200, body: surviving_labels}}
      end

      assert {:ok, [%{state: "in-progress"}], cache} = Issues.fetch_issue_states_by_ids_conditional(["42"], %{}, request_fun: request_fun)
      ResourceStore.deposit_unless_older(key, %{body | "labels" => []}, source: :reconciliation, version: body["updated_at"], etag: :derive)
      assert {:ok, [%{state: "in-progress"}], _cache} = Issues.fetch_issue_states_by_ids_conditional(["42"], cache, request_fun: request_fun)

      assert :ok = IssueState.update_issue_state("42", "todo", expected_state: "in-progress", request_fun: request_fun)
    end
  end
end
