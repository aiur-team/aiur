defmodule Aiur.MainWatch.FixerQualityTest do
  use Aiur.TestSupport

  alias Aiur.CI.FailureDigest
  alias Aiur.MainWatch
  alias Aiur.MainWatch.{Fixer, Persistence}

  @watch %{on_red: "dispatch_fixer", fixer_label: "main-fix"}
  @red String.duplicate("a", 40)
  @signature String.duplicate("b", 64)

  setup do
    write_workflow_file!(Aiur.Workflow.workflow_file_path(), tracker_kind: "github", tracker_repo: "owner/repo")
    :ok
  end

  test "last green is a successful run on an earlier main commit, not a cancelled or skipped run" do
    body = file_ticket()
    assert body =~ "Last green: green"
    refute body =~ "Last green: cancelled"
    refute body =~ "Last green: skipped"
  end

  test "an earlier successful run on the red SHA does not blame older merges" do
    body = file_ticket(same_sha_success: true)
    assert body =~ "Last green: #{@red}"
    refute body =~ "PR #11"
    refute body =~ "PR #12"
  end

  test "ticket names failed jobs and test failures from their logs" do
    body = file_ticket()
    assert body =~ "browser tests"
    assert body =~ "tests/shop.spec.ts:17:3"
    assert body =~ "checkout works"
    assert body =~ "unit tests"
    assert body =~ "src/cart.test.ts"
    refute body =~ "unrelated secret from another log line"
  end

  test "suspects come from the green-to-red range and report overlap with test imports" do
    body = file_ticket()
    assert body =~ "PR #11"
    assert body =~ "touches failing test or import"
    assert body =~ "PR #12"
    assert body =~ "no matching test or import"
    refute body =~ "PR #99"
    refute body =~ "PR #77"
  end

  test "reproduction uses the repository package manager instead of mix" do
    body = file_ticket()
    assert body =~ "pnpm --filter '!ogm' -r --if-present run test"
    assert body =~ "pnpm -r --if-present run test:browser"
    refute body =~ "mix test"
  end

  test "pnpm workspace failures resolve their package path and escaped color codes" do
    request = fn %{url: url} = call ->
      case URI.parse(url).path do
        "/repos/owner/repo/actions/jobs/402/logs" ->
          ok("##[group]@ogm/builder@0.0.0 : test services/builder\n^[[41m^[[1m FAIL ^[[22m^[[49m test/intake/feature-role-routing.test.ts^[[2m > ^[[22mretains gameplay roles\n##[endgroup]\n")

        "/repos/owner/repo/pulls/11/files" ->
          ok([%{"filename" => "services/builder/src/intake/prompt.ts", "status" => "modified"}])

        "/repos/owner/repo/contents/services/builder/test/intake/feature-role-routing.test.ts" ->
          file("import { prompt } from '../../src/intake/prompt.js';\n")

        "/repos/owner/repo/contents/services/builder/src/intake/prompt.ts" ->
          file("export const prompt = 'ok';\n")

        _ ->
          request(call)
      end
    end

    body = file_ticket(request_fun: request)
    assert body =~ "test/intake/feature-role-routing.test.ts > retains gameplay roles"
    assert body =~ "PR #11: touches failing test or import"
    refute body =~ "^[["
  end

  test "a missing browser CI step is unknown instead of a unit-only command" do
    request = fn %{url: url} = call ->
      if URI.parse(url).path == "/repos/owner/repo/actions/runs/40" do
        {:ok, %{status: 403, body: %{}, headers: []}}
      else
        request(call)
      end
    end

    body = file_ticket(request_fun: request)
    assert body =~ "Unknown; inspect the repository's CI workflow."
    refute body =~ "pnpm test"
  end

  test "a unit-only failure can use the repository package manager" do
    request = fn %{url: url} = call ->
      case URI.parse(url).path do
        "/repos/owner/repo/actions/runs/40" ->
          {:ok, %{status: 403, body: %{}, headers: []}}

        "/repos/owner/repo/actions/runs/40/attempts/2/jobs" ->
          ok(%{"total_count" => 1, "jobs" => [%{"id" => 402, "name" => "unit tests", "conclusion" => "failure"}]})

        _ ->
          request(call)
      end
    end

    body = file_ticket(request_fun: request)
    assert body =~ "pnpm test"
    refute body =~ "mix test"
  end

  test "unreadable imports make negative overlap unknown" do
    request = fn %{url: url} = call ->
      case URI.parse(url).path do
        "/repos/owner/repo/contents/tests/shop.spec.ts" -> file("import { item } from '../src/catalog.ts';\n")
        "/repos/owner/repo/contents/src/cart.test.ts" -> file("export {};\n")
        "/repos/owner/repo/contents/src/catalog.ts" -> {:ok, %{status: 403, body: %{}, headers: []}}
        _ -> request(call)
      end
    end

    body = file_ticket(request_fun: request)
    assert body =~ "PR #11: touches failing test or import"
    assert body =~ "PR #12: test/import overlap unknown"
    refute body =~ "no matching test or import"
  end

  test "an extensionless import resolves before deciding whether a changed file matches" do
    request = fn %{url: url} = call ->
      if URI.parse(url).path == "/repos/owner/repo/pulls/11/files" do
        ok([%{"filename" => "src/catalog.js", "status" => "modified"}])
      else
        request(call)
      end
    end

    body = file_ticket(request_fun: request)
    assert body =~ "PR #11: no matching test or import"
    refute body =~ "PR #11: touches failing test or import"
  end

  test "unresolved package imports cannot prove a PR is unrelated" do
    request = fn %{url: url} = call ->
      if URI.parse(url).path == "/repos/owner/repo/contents/src/catalog.ts" do
        file("import { item } from '@workspace/shared';\n")
      else
        request(call)
      end
    end

    body = file_ticket(request_fun: request)
    assert body =~ "PR #11: touches failing test or import"
    assert body =~ "PR #12: test/import overlap unknown"
    refute body =~ "no matching test or import"
  end

  test "truncated failure excerpts cannot prove a PR is unrelated" do
    request = fn %{url: url} = call ->
      if URI.parse(url).path == "/repos/owner/repo/actions/jobs/402/logs" do
        ok(Enum.map_join(1..21, "\n", &"FAIL src/cart.test.ts > case #{&1}"))
      else
        request(call)
      end
    end

    body = file_ticket(request_fun: request)
    assert body =~ "unit tests (test list truncated)"
    assert body =~ "PR #12: test/import overlap unknown"
    refute body =~ "no matching test or import"
  end

  test "an incomplete ticket gets one retry when a failed job log becomes available" do
    store = start_supervised!({Agent, fn -> %{issues: [], comments: [], receipts: %{}, log_reads: 0} end})

    request = fn %{url: url} = call ->
      if URI.parse(url).path == "/repos/owner/repo/actions/jobs/402/logs" do
        reads = Agent.get_and_update(store, &{&1.log_reads, %{&1 | log_reads: &1.log_reads + 1}})
        if reads == 0, do: {:ok, %{status: 403, body: %{}, headers: []}}, else: request(call)
      else
        request(call)
      end
    end

    {observation, opts} = file_ticket(request_fun: request, options_only: true)

    opts =
      opts
      |> Keyword.put(:now_fun, fn -> 0 end)
      |> Keyword.put(:fixer_open, fn _, _ -> {:ok, Agent.get(store, & &1.issues)} end)
      |> Keyword.put(:fixer_create, fn issue, _ ->
        issue = issue |> Map.put("number", 1) |> Map.update!("labels", fn labels -> Enum.map(labels, &%{"name" => &1}) end)
        Agent.update(store, &%{&1 | issues: [issue]})
        {:ok, issue}
      end)
      |> Keyword.put(:fixer_comment, fn _, body, _ ->
        Agent.update(store, fn state ->
          [issue] = state.issues
          %{state | issues: [%{issue | "body" => issue["body"] <> "\n" <> body}], comments: state.comments ++ [body]}
        end)
      end)
      |> Keyword.put(:fixer_read, fn key -> Agent.get(store, &Map.get(&1.receipts, key, :miss)) end)
      |> Keyword.put(:fixer_write, fn key -> Agent.update(store, &put_in(&1, [:receipts, key], {:ok, %{data: %{"done" => true}}})) end)

    assert :ok = Fixer.reconcile([observation], @watch, opts)
    [issue] = Agent.get(store, & &1.issues)
    assert issue["body"] =~ "evidence=incomplete"
    assert :ok = Fixer.reconcile([observation], @watch, opts)
    assert [updated] = Agent.get(store, & &1.comments)
    assert updated =~ "evidence=complete"
    assert updated =~ "src/cart.test.ts"
    assert :ok = Fixer.reconcile([observation], @watch, opts)
    assert Agent.get(store, &length(&1.comments)) == 1
    assert Agent.get(store, & &1.log_reads) == 2
  end

  test "evidence cannot exhaust the calls needed to file the ticket" do
    count = start_supervised!({Agent, fn -> 0 end})
    remaining = fn -> max(12 - Agent.get(count, & &1), 0) end
    parent = self()

    request = fn call ->
      Agent.update(count, &(&1 + 1))
      request(call)
    end

    {observation, opts} = file_ticket(request_fun: request, options_only: true)

    opts =
      opts
      |> Keyword.put(:main_watch_requests_left, remaining)
      |> Keyword.put(:fixer_create, fn issue, _ ->
        if remaining.() > 0 do
          send(parent, {:budgeted_issue, issue})
          {:ok, issue}
        else
          {:error, :budget_exhausted}
        end
      end)

    assert :ok = Fixer.reconcile([observation], @watch, opts)
    assert_received {:budgeted_issue, issue}
    assert issue["body"] =~ "evidence=incomplete"
  end

  test "an unreadable PR diff leaves its overlap unknown" do
    request = fn %{url: url} = call ->
      if URI.parse(url).path == "/repos/owner/repo/pulls/12/files" do
        {:ok, %{status: 403, body: %{}, headers: []}}
      else
        request(call)
      end
    end

    body = file_ticket(request_fun: request)
    assert body =~ "PR #12: test/import overlap unknown"
    assert body =~ "evidence=incomplete"
    refute body =~ "PR #12: no matching test or import"
  end

  test "test paths in logs cannot escape the repository contents endpoint" do
    request = fn %{url: url} = call ->
      path = URI.parse(url).path
      send(self(), {:requested_path, path})

      if path == "/repos/owner/repo/actions/jobs/402/logs" do
        ok("FAIL ../../outside.test.ts > untrusted path\n")
      else
        request(call)
      end
    end

    body = file_ticket(request_fun: request)
    assert body =~ "../../outside.test.ts"
    refute_received {:requested_path, "/repos/owner/repo/contents/../../outside.test.ts"}
    assert body =~ "PR #12: test/import overlap unknown"
  end

  test "missing successful runs and unreadable package metadata remain unknown" do
    request = fn %{url: url} = call ->
      if URI.parse(url).path in ["/repos/owner/repo/contents/package.json", "/repos/owner/repo/contents/.github/workflows/ci.yml"] do
        {:ok, %{status: 403, body: %{}, headers: []}}
      else
        request(call)
      end
    end

    body = file_ticket(request_fun: request, successful_runs: false)
    assert body =~ "Last green: unknown"
    assert body =~ "The merge range or its PR associations are incomplete."
    assert body =~ "Unknown; inspect the repository's CI workflow."
    refute body =~ "mix test"
  end

  test "the watcher passes its actual run census into the fixer ticket" do
    body = file_ticket(via_watcher: true)
    assert body =~ "Last green: green"
    assert body =~ "tests/shop.spec.ts:17:3"
    assert body =~ "PR #11: touches failing test or import"
    assert body =~ "pnpm --filter '!ogm' -r --if-present run test"
  end

  defp file_ticket(overrides \\ []) do
    observation = %{
      sha: @red,
      completed_at: 1,
      run_fingerprint: [{"ci", 40, 2, 4, "completed", "failure", 0, 1}],
      last_green_sha: "cancelled",
      run_urls: ["https://github.com/owner/repo/actions/runs/40"],
      checks: [%{name: "browser tests", conclusion: "failure"}],
      digest: %FailureDigest{signature: @signature, tests: :unknown},
      suspect_merges: %{pull_requests: [%{number: 99, early: false}], complete: true}
    }

    context = %{
      branch: "main",
      commits: [@red | ~w(cancelled skipped green older)],
      early_merges: [],
      runs: [
        run(40, @red, "failure", 2),
        run(39, "cancelled", "cancelled", 1),
        run(38, "skipped", "skipped", 1),
        run(37, "green", "success", 1),
        run(36, "older", "success", 1)
      ]
    }

    context = if Keyword.get(overrides, :successful_runs, true), do: context, else: %{context | runs: Enum.reject(context.runs, &(&1.conclusion == "success"))}
    context = if Keyword.get(overrides, :same_sha_success, false), do: %{context | runs: [run(39, @red, "success", 1) | context.runs]}, else: context

    parent = self()

    opts = [
      token: "test-token",
      request_fun: Keyword.get(overrides, :request_fun, &request/1),
      fixer_context: context,
      fixer_open: fn _, _ -> {:ok, []} end,
      fixer_create: fn issue, _ ->
        send(parent, {:issue, issue})
        {:ok, issue}
      end,
      fixer_refresh: fn -> :ok end,
      fixer_read: fn _ -> :miss end,
      fixer_write: fn _ -> :ok end,
      fixer_snapshot: fn -> %{running: [], idle: []} end
    ]

    if Keyword.get(overrides, :options_only, false) do
      {observation, opts}
    else
      run_fixer(overrides, observation, context, opts)
    end
  end

  defp run_fixer(overrides, observation, context, opts) do
    if Keyword.get(overrides, :via_watcher, false) do
      result = %{observations: [observation], runs: context.runs, commits: context.commits, actions_write: false, merge_groups: []}

      watcher_opts = [
        name: nil,
        subscribe: false,
        config: Map.merge(@watch, %{workflows: ["ci"], canary_minutes: 0}),
        repo: "owner/repo",
        branch: "main",
        actions_write: false,
        interval_ms: 60_000,
        load_fun: fn _, _ -> Persistence.empty() end,
        poll_fun: fn _, _, _ -> {:ok, result} end,
        suspects_fun: fn _, _, _, _, _ -> [] end,
        save_fun: fn _, _, _ -> :ok end,
        emit_fun: fn _, _ -> :ok end
      ]

      start_supervised!({MainWatch, watcher_opts ++ Keyword.delete(opts, :fixer_context)})
      receive_barrier({:issue, issue})
      issue["body"]
    else
      assert :ok = Fixer.reconcile([observation], @watch, opts)
      assert_received {:issue, issue}
      issue["body"]
    end
  end

  defp run(id, sha, conclusion, attempt) do
    %{
      id: id,
      sha: sha,
      name: "ci",
      status: "completed",
      conclusion: conclusion,
      attempt: attempt,
      event: "push",
      head_branch: "main",
      completed_at: id,
      url: "https://github.com/owner/repo/actions/runs/#{id}"
    }
  end

  defp request(%{url: url}), do: request_path(URI.parse(url).path)

  defp request_path("/repos/owner/repo/actions/runs/40/attempts/2/jobs") do
    ok(%{
      "total_count" => 2,
      "jobs" => [
        %{"id" => 401, "name" => "browser tests (web)", "conclusion" => "failure", "steps" => [%{"name" => "Browser tests", "conclusion" => "failure"}]},
        %{
          "id" => 402,
          "name" => "unit tests",
          "conclusion" => "failure",
          "steps" => [%{"name" => "Run pnpm --filter '!ogm' -r --if-present run test", "conclusion" => "failure"}]
        }
      ]
    })
  end

  defp request_path("/repos/owner/repo/actions/runs/40"), do: ok(%{"path" => ".github/workflows/ci.yml@refs/heads/main"})

  defp request_path("/repos/owner/repo/actions/jobs/401/logs") do
    date = Date.utc_today() |> Date.to_iso8601()
    ok("#{date}T00:00:00Z unrelated secret from another log line\n#{date}T00:00:01Z ✘  1 tests/shop.spec.ts:17:3 › checkout works (3s)\n")
  end

  defp request_path("/repos/owner/repo/actions/jobs/402/logs") do
    date = Date.utc_today() |> Date.to_iso8601()
    ok("#{date}T00:00:00Z  FAIL  src/cart.test.ts > cart > adds item\n")
  end

  defp request_path("/repos/owner/repo/commits/#{@red}/pulls"), do: ok([pr(11, @red), pr(77, "older")])
  defp request_path("/repos/owner/repo/commits/cancelled/pulls"), do: ok([pr(12, "cancelled")])
  defp request_path("/repos/owner/repo/commits/skipped/pulls"), do: ok([])
  defp request_path("/repos/owner/repo/pulls/11/files"), do: ok([%{"filename" => "src/catalog.ts", "status" => "modified"}])
  defp request_path("/repos/owner/repo/pulls/12/files"), do: ok([%{"filename" => "README.md", "status" => "modified"}])
  defp request_path("/repos/owner/repo/contents/tests/shop.spec.ts"), do: file("import { item } from '../src/catalog';\n")
  defp request_path("/repos/owner/repo/contents/src/cart.test.ts"), do: file("import { item } from './catalog';\n")
  defp request_path("/repos/owner/repo/contents/src/catalog.ts"), do: file("export const item = 1;\n")

  defp request_path("/repos/owner/repo/contents/.github/workflows/ci.yml") do
    file("""
    jobs:
      browser:
        name: browser tests (${{ matrix.shard }})
        steps:
          - name: Browser tests
            run: pnpm -r --workspace-concurrency=1 "${filters[@]}" --if-present run test:browser "${test_args[@]}"
      unit:
        name: unit tests
        steps:
          - run: pnpm --filter '!ogm' -r --if-present run test
    """)
  end

  defp request_path("/repos/owner/repo/contents/package.json"), do: file(~s({"packageManager":"pnpm@9.0.0","scripts":{"test":"vitest run"}}))
  defp request_path(_), do: {:ok, %{status: 404, body: %{"message" => "not found"}, headers: []}}

  defp pr(number, sha), do: %{"number" => number, "html_url" => "https://example.test/pr/#{number}", "merged_at" => DateTime.utc_now() |> DateTime.to_iso8601(), "merge_commit_sha" => sha}
  defp file(text), do: ok(%{"encoding" => "base64", "content" => Base.encode64(text)})
  defp ok(body), do: {:ok, %{status: 200, body: body, headers: []}}
end
